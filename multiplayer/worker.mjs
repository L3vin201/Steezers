import { DurableObject } from 'cloudflare:workers';

const protocol = 'steezers.v1';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const parks = new Set(['hillstreet', 'gapyard', 'plaza', 'backyard', 'skatepark', 'mega-ramp']);
const hostEvents = new Set(['park', 'kick', 'end']);
const crewEvents = new Set(['chat', 'cg', 'bye', ...hostEvents]);
const maxCrew = 8;
const maxPublic = 12;
const publicRooms = 4;
const maxMessageSize = 16_384;
const poseJoints = 91; // 19 quaternions and 5 joint positions (js/remote.js)

async function read(url, headers) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(4000) });
  return response.ok ? response.json() : null;
}

function originAllowed(env, origin) {
  return Boolean(origin && env.ALLOWED_ORIGINS?.split(',').some((entry) => entry.trim() === origin));
}

// Public deployment check. It never reads rider data or returns configuration values.
async function health(env, origin) {
  const reply = (status, reason) => Response.json({ status, ...(reason ? { reason } : {}) }, {
    status: status === 'ready' ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  });
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return reply('unavailable', 'supabase_configuration_missing');
  if (typeof env.ROOMS?.idFromName !== 'function') return reply('unavailable', 'room_binding_missing');
  if (origin && !originAllowed(env, origin)) return reply('unavailable', 'origin_not_allowed');
  try {
    const response = await fetch(`${env.SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: env.SUPABASE_ANON_KEY }, signal: AbortSignal.timeout(4000),
    });
    if (response.ok) return reply('ready');
    if (response.status === 401 || response.status === 403) return reply('unavailable', 'supabase_key_rejected');
  } catch { /* Auth endpoint unavailable. */ }
  return reply('unavailable', 'supabase_unreachable');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') return health(env, url.searchParams.get('origin'));
    const [, kind, id, extra] = url.pathname.split('/');
    const isPublic = kind === 'park';
    if (extra !== undefined || !(isPublic ? parks.has(id) : kind === 'crew' && uuid.test(id))) {
      return new Response('Unknown room', { status: 404 });
    }
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket required', { status: 426 });
    }
    const origin = request.headers.get('Origin');
    if (!originAllowed(env, origin)) {
      return new Response('Origin not allowed', { status: 403 });
    }
    const [version, token, third] = (request.headers.get('Sec-WebSocket-Protocol') || '').split(',').map((entry) => entry.trim());
    if (version !== protocol || third !== undefined || !token || token.length > 4096 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
      return new Response('Sign in first', { status: 401 });
    }
    if (!env.SUPABASE_ANON_KEY) return new Response('Service is not configured', { status: 503 });
    const headers = { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` };
    try {
      const user = await read(`${env.SUPABASE_URL}/auth/v1/user`, headers);
      if (!user || !uuid.test(user.id) || user.is_anonymous) return new Response('Invalid session', { status: 401 });
      const joined = isPublic ? Promise.resolve(null) : read(`${env.SUPABASE_URL}/rest/v1/party_sessions?select=host&id=eq.${id}&status=eq.open`, headers);
      const [profiles, sessions] = await Promise.all([
        read(`${env.SUPABASE_URL}/rest/v1/profiles?select=username&id=eq.${user.id}`, headers), joined,
      ]);
      const name = profiles?.[0]?.username;
      if (typeof name !== 'string' || (!isPublic && !sessions?.length)) return new Response('Room unavailable', { status: 403 });
      const roomHeaders = new Headers({
        Upgrade: 'websocket',
        'Sec-WebSocket-Protocol': protocol,
        'x-rider': user.id,
        'x-name': encodeURIComponent(name.slice(0, 24)),
        'x-host': sessions?.[0]?.host || '',
      });
      for (const name of ['Connection', 'Sec-WebSocket-Key', 'Sec-WebSocket-Version']) {
        const value = request.headers.get(name);
        if (value) roomHeaders.set(name, value);
      }
      // Preserve the upgrade request for the room and keep the rider's token at the Worker.
      const verified = new Request(request, { headers: roomHeaders });
      const room = (name) => env.ROOMS.get(env.ROOMS.idFromName(name));
      if (!isPublic) return room(`crew:${id}`).fetch(verified);
      for (let shard = 0; shard < publicRooms; shard++) {
        const response = await room(`park:${id}:${shard}`).fetch(verified);
        if (response.status !== 409) return response;
      }
      return new Response('Park is full', { status: 409 });
    } catch {
      return new Response('Could not connect', { status: 503 });
    }
  },
};

function boundedVector(value, length) {
  return Array.isArray(value) && value.length === length && value.every((n) => Number.isFinite(n) && Math.abs(n) <= 100000);
}

export class RideRoom extends DurableObject {
  fetch(request) {
    const [, kind, id] = new URL(request.url).pathname.split('/');
    const isPublic = kind === 'park';
    const rider = request.headers.get('x-rider');
    const sockets = this.ctx.getWebSockets();
    const prior = sockets.find((socket) => socket.deserializeAttachment().id === rider);
    if (!prior && sockets.length >= (isPublic ? maxPublic : maxCrew)) return new Response('Room is full', { status: 409 });
    const [client, socket] = new WebSocketPair();
    const name = decodeURIComponent(request.headers.get('x-name'));
    const host = request.headers.get('x-host') === rider;
    const meta = { id: rider, name, host, outfit: {}, state: 'lobby', park: '', joined: Date.now(), best: 0, bestTrick: '' };
    if (prior) prior.close(4001, 'Connected in another tab');
    this.ctx.acceptWebSocket(socket);
    socket.serializeAttachment({ id: rider, park: isPublic ? id : '', meta, rateAt: 0, count: 0 });
    if (prior) this.roomMessage({ event: 'bye', payload: { id: rider } }, socket);
    this.presence();
    socket.send(JSON.stringify({ event: 'ready' }));
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': protocol } });
  }

  webSocketMessage(socket, data) {
    if (typeof data !== 'string' || data.length > maxMessageSize) { socket.close(1009, 'Message too large'); return; }
    const peer = socket.deserializeAttachment();
    const now = Date.now();
    if (now - peer.rateAt >= 1000) { peer.rateAt = now; peer.count = 0; }
    peer.count++;
    socket.serializeAttachment(peer);
    if (peer.count > 30) { socket.close(1008, 'Message rate exceeded'); return; }
    let message;
    try { message = JSON.parse(data); } catch { return; }
    const { event, payload } = message || {};
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
    if (event === 'track') {
      const state = ['lobby', 'riding', 'paused'].includes(payload.state) ? payload.state : 'lobby';
      peer.meta = {
        ...peer.meta, state,
        park: state === 'lobby' ? '' : peer.park || String(payload.park || '').slice(0, 96),
        outfit: Object.fromEntries(Object.entries(payload.outfit || {}).slice(0, 40)
          .filter(([key, value]) => /^[a-zA-Z0-9_]{1,32}$/.test(key) && typeof value === 'string' && value.length <= 48)),
        best: peer.park ? 0 : Math.max(0, Math.min(1e9, Number(payload.best) || 0)),
        bestTrick: peer.park ? '' : String(payload.bestTrick || '').slice(0, 100),
      };
      socket.serializeAttachment(peer);
      this.presence();
      return;
    }
    if (event === 'pos') {
      if (peer.meta.state === 'lobby' || !peer.meta.park || payload.park !== peer.meta.park) return;
      if (!payload.lift && !payload.gone && (!Array.isArray(payload.f) || !payload.f.length || payload.f.length > 3 ||
          !payload.f.every((frame) => frame && boundedVector(frame.p, 3) && boundedVector(frame.pv, 3) && boundedVector(frame.q, 4) &&
            boundedVector(frame.j, poseJoints) &&
            Number.isFinite(frame.o) && frame.o >= -2000 && frame.o <= 0))) return;
      const t = Number(payload.t);
      if (!Number.isFinite(t) || t < 0) return;
      this.roomMessage({ event, payload: { id: peer.id, park: peer.meta.park, t, ps: peer.meta.state === 'paused' ? 1 : 0,
        ...(payload.lift ? { lift: 1 } : payload.gone ? { gone: true } : { f: payload.f.map(({ p, pv, q, j, o }) => ({ p, pv, q, j, o })) }),
      } }, socket, peer.meta.park);
      return;
    }
    // öffentlicher Park: Chat an alle im selben Park (Lodge → Chat), höchstens 1 Nachricht pro Sekunde
    if (peer.park && event === 'chat') {
      if (typeof payload.text !== 'string' || !payload.text.trim() || now - (peer.chatAt || 0) < 900) return;
      peer.chatAt = now;
      socket.serializeAttachment(peer);
      this.roomMessage({ event, payload: { mid: String(payload.mid || '').slice(0, 40), id: peer.id, name: peer.meta.name, kind: 'chat', text: payload.text.slice(0, 140), by: peer.id } }, socket, peer.park);
      return;
    }
    if (peer.park || !crewEvents.has(event) || (hostEvents.has(event) && !peer.meta.host)) return;
    if (event === 'kick' && uuid.test(payload.id) && payload.id !== peer.id) {
      const target = this.ctx.getWebSockets().find((other) => other.deserializeAttachment().id === payload.id);
      if (target && target.readyState === WebSocket.OPEN) {
        target.send(JSON.stringify({ event, payload: { id: payload.id, by: peer.id } }));
        target.close(4003, 'Removed from crew');
      }
      return;
    }
    const relay = { ...payload, by: peer.id };
    if (event === 'bye') relay.id = peer.id;
    if (event === 'chat') {
      if (typeof payload.text !== 'string' || !payload.text.trim()) return;
      Object.assign(relay, { id: peer.id, name: peer.meta.name, text: payload.text.slice(0, 200) });
    }
    this.roomMessage({ event, payload: relay }, socket);
  }

  roomMessage(message, sender = null, park = '') {
    const serialized = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === sender || socket.readyState !== WebSocket.OPEN) continue;
      if (!park || socket.deserializeAttachment().meta.park === park) {
        try { socket.send(serialized); } catch { /* Rider disconnected during fan-out. */ }
      }
    }
  }

  presence() {
    const members = this.ctx.getWebSockets().filter((socket) => socket.readyState === WebSocket.OPEN)
      .map((socket) => socket.deserializeAttachment().meta);
    this.roomMessage({ event: 'presence', payload: members });
  }

  webSocketClose(socket, code, reason) {
    socket.close([1005, 1006, 1015].includes(code) ? 1000 : code, reason);
    this.presence();
  }

  webSocketError(socket) {
    socket.close(1011, 'Connection interrupted');
    this.presence();
  }
}
