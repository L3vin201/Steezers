// Nachgebautes supabase-js für Browser-Tests (keine echte Datenbank)
const M = window.__mock || (window.__mock = { failUpdates: 0, failRpc: {}, calls: [], profile: null, xp: 0 });
const USER = { id: '11111111-1111-1111-1111-111111111111', email: 't@x' };
function builder(table) {
  const st = { table, op: 'select', patch: null, filters: [] };
  const run = async () => {
    M.calls.push({ table, op: st.op, patch: st.patch });
    if (table === 'profiles') {
      if (st.op === 'update') {
        if (M.failUpdates > 0) { M.failUpdates--; throw new TypeError('Failed to fetch'); }
        Object.assign(M.profile, JSON.parse(JSON.stringify(st.patch)));
        return { data: null, error: null };
      }
      return { data: st.single ? M.profile : [M.profile], error: null };
    }
    if (table === 'user_settings') {
      M.settings = M.settings || null;
      if (st.op === 'upsert') { M.settings = { ...(M.settings || {}), ...JSON.parse(JSON.stringify(st.patch)) }; return { data: null, error: null }; }
      if (st.op === 'select') return { data: st.single ? M.settings : (M.settings ? [M.settings] : []), error: null };
    }
    if (st.single) return { data: null, error: null };
    return { data: [], error: null };
  };
  const b = {
    select() { return b; }, eq() { return b; }, in() { return b; }, ilike() { return b; }, limit() { return b; }, order() { return b; }, or() { return b; },
    maybeSingle() { st.single = true; return b; }, single() { st.single = true; return b; },
    update(p) { st.op = 'update'; st.patch = p; return b; }, upsert(p) { st.op = 'upsert'; st.patch = p; return b; },
    insert(p) { st.op = 'insert'; st.patch = p; return b; }, delete() { st.op = 'delete'; return b; },
    then(res, rej) { return run().then(res, rej); },
  };
  return b;
}
export function createClient() {
  const ch = { on() { return ch; }, subscribe(cb) { if (cb) setTimeout(() => cb('SUBSCRIBED'), 0); return ch; }, track: async () => {}, untrack: async () => {}, send: async () => {}, presenceState: () => ({}), unsubscribe: async () => {} };
  return {
    auth: {
      getSession: async () => ({ data: { session: M.signedIn === false ? null : { user: USER } } }),
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
      signOut: async () => ({}),
    },
    from: (t) => builder(t),
    rpc: async (fn, args) => {
      M.calls.push({ rpc: fn, args });
      if (M.failRpc[fn] > 0) { M.failRpc[fn]--; throw new TypeError('Failed to fetch'); }
      if (fn === 'award_run_xp') { M.xp += 100; return { data: { gained: 100, xp: M.xp }, error: null }; }
      if (fn === 'claim_run_steez') return { data: { gained: 20, balance: 520 }, error: null };
      if (fn === 'my_steez') return { data: { balance: 500 }, error: null };
      if (fn === 'claim_gifts') return { data: [], error: null };
      if (fn === 'claim_weekly_rewards') return { data: { gained: 0, balance: 500, rewards: [] }, error: null };
      return { data: null, error: null };
    },
    channel: () => ch, removeChannel() {},
    storage: { from: () => ({ upload: async () => ({ error: null }), list: async () => ({ data: [] }), download: async () => ({ error: { message: 'none' } }) }) },
  };
}
