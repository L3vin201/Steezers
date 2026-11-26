import { auth } from './auth.js';
import { MULTIPLAYER_URL } from './config.js';

// Crew and public parks use the same connection and pose format.
export class RideConnection {
  constructor(kind, id) {
    this.url = new URL(MULTIPLAYER_URL);
    if (this.url.protocol !== 'https:' && !(this.url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(this.url.hostname))) {
      throw new Error('Multiplayer requires a secure endpoint');
    }
    this.url.protocol = this.url.protocol === 'https:' ? 'wss:' : 'ws:';
    this.url.pathname = `/${kind}/${encodeURIComponent(id)}`;
    this.url.search = '';
    this.url.hash = '';
    this.members = {};
    this.handlers = new Map();
  }

  on(type, { event }, fn) {
    this.handlers.set(type === 'presence' ? 'presence' : event, fn);
  }

  async subscribe(status) {
    try {
      const { data } = await auth.client.auth.getSession();
      if (this.closed) return;
      if (!data.session?.access_token) { status('CHANNEL_ERROR'); return; }
      const ws = new WebSocket(this.url, ['steezers.v1', data.session.access_token]);
      this.socket = ws;
      ws.addEventListener('message', ({ data }) => {
        let packet;
        try { packet = JSON.parse(data); } catch { return; }
        if (packet.event === 'ready') { this.ready = true; status('SUBSCRIBED'); return; }
        if (packet.event === 'presence') {
          this.members = Object.fromEntries(packet.payload.map((rider) => [rider.id, [rider]]));
        }
        this.handlers.get(packet.event)?.(packet);
      });
      ws.addEventListener('close', ({ code }) => {
        this.ready = false;
        this.members = {};
        if (this.closed) return;
        this.handlers.get('presence')?.();
        status(code === 4001 || code === 4003 ? 'REMOVED' : 'CLOSED');
      });
    } catch {
      if (!this.closed) status('CHANNEL_ERROR');
    }
  }

  presenceState() { return this.members; }

  track(payload) { return this.send({ event: 'track', payload }); }

  send({ event, payload }) {
    if (!this.ready || this.socket?.readyState !== WebSocket.OPEN || this.socket.bufferedAmount > 64 * 1024) {
      return Promise.resolve('error');
    }
    try {
      this.socket.send(JSON.stringify({ event, payload }));
      return Promise.resolve('ok');
    } catch {
      return Promise.resolve('error');
    }
  }

  close() {
    this.closed = true;
    this.ready = false;
    this.socket?.close();
  }
}
