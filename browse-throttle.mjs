import { waitForSignal, requestError } from './request-lifecycle.mjs';
// One application-wide gate for Browse requests; no API calls during cooldown.
export function createBrowseThrottle({ fetchImpl = fetch, consume, makeError, now = Date.now,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), intervalMs = 300,
  checkKnown = () => {}, beforeRequest = async () => {}, noteRequest = () => {}, on429 = async () => null, maxPending = 100 } = {}) {
  let queue = Promise.resolve(), nextStart = 0, cooldownUntil = 0, strikes = 0, pending = 0;
  const blocked = () => {
    const seconds = Math.max(1, Math.ceil((cooldownUntil - now()) / 1000));
    return makeError(429, 'eBay has temporarily rate-limited API requests. Please try again after the waiting period.', seconds);
  };
  const check = () => { if (now() < cooldownUntil) throw blocked(); };
  async function request(url, options, timeoutMs = 12000) {
    const signal=options?.signal;
    signal?.throwIfAborted();
    checkKnown(url);
    check();
    if(pending>=maxPending)throw requestError('SERVER_BUSY',503,'Search queue is busy. Please try again shortly.');
    pending++;
    const task = queue.then(async () => {
      signal?.throwIfAborted();
      checkKnown(url);
      check();
      await waitForSignal(beforeRequest(url),signal);
      if (nextStart > now()) await waitForSignal(sleep(nextStart - now()),signal);
      check();
      checkKnown(url);
      signal?.throwIfAborted();
      consume();
      noteRequest(url);
      nextStart = now() + intervalMs;
      const timeout=AbortSignal.timeout(timeoutMs);
      let response;
      try{response = await fetchImpl(url, { ...options, signal: signal?AbortSignal.any([signal,timeout]):timeout });}
      catch(error){
        if(signal?.aborted)throw signal.reason;
        if(timeout.aborted||error.name==='TimeoutError')throw requestError('UPSTREAM_TIMEOUT',504,'eBay took too long to respond. Please try again.');
        throw error;
      }
      if (response.status === 429) {
        const header = response.headers.get('retry-after')?.trim();
        const numeric = header && /^\d+(?:\.\d+)?$/.test(header) ? Number(header) : NaN;
        const date = header && !Number.isFinite(numeric) ? Date.parse(header) : NaN;
        const explicit = Number.isFinite(numeric) ? numeric : Number.isFinite(date) ? (date - now()) / 1000 : 0;
        const fallback = Math.min(3600, 60 * 2 ** Math.min(strikes++, 6));
        cooldownUntil = Math.max(cooldownUntil, now() + Math.max(30, explicit, fallback) * 1000);
        await response.body?.cancel().catch(() => {});
        const quotaError = await on429(url);
        throw quotaError || blocked();
      }
      if (response.ok) strikes = 0;
      return response;
    }).finally(()=>{pending--;});
    queue = task.then(() => {}, () => {});
    return waitForSignal(task,signal);
  }
  return { request, check, pending:()=>pending };
}
