import { AsyncLocalStorage } from 'node:async_hooks';
// Per-process aggregate counts only. No IPs, query text, tokens or item IDs.
export function createApiUsage(now = Date.now) {
  const storage = new AsyncLocalStorage();
  const startedAt = new Date(now()).toISOString();
  const totals = new Map();
  const empty = () => ({requests:0,browse:0,metadata:0,trading:0,oauth:0,analytics:0,cacheHits:0});
  function run(route, work) {
    const key = ['/api/research','/api/card-market','/api/listing','/api/search','/api/similar','/api/tcg-policy','/api/quota'].includes(route) ? route : 'other';
    const aggregate = totals.get(key) || empty();
    totals.set(key, aggregate);
    aggregate.requests++;
    return storage.run({aggregate, browse:0}, work);
  }
  function record(kind) {
    if (!['browse','metadata','trading','oauth','analytics','cacheHits'].includes(kind)) return;
    const state=storage.getStore();
    if (!state) return;
    state.aggregate[kind]++;
    if(kind==='browse') state.browse++;
  }
  function browseCalls() { return storage.getStore()?.browse || 0; }
  function summary() {
    return {scope:'current-server-process',startedAt,routes:[...totals.entries()].filter(([key])=>key!=='other').map(([route,counters])=>({route,...counters}))};
  }
  return {run,record,browseCalls,summary};
}
