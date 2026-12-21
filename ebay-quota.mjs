// Read application-wide Browse limits from eBay's Developer Analytics API.
// This quota is independent of the local process counter and survives restarts.
export function parseBrowseQuota(payload, now = Date.now()) {
  const resources = (payload?.rateLimits || [])
    .filter(api => String(api.apiName).toLowerCase() === 'browse' && String(api.apiContext).toLowerCase() === 'buy')
    .flatMap(api => api.resources || []);
  const rate = resources.find(resource => resource.name === 'buy.browse')?.rates?.find(rate => Number(rate.timeWindow) === 86400);
  if (!rate) return null;
  const { count, limit, remaining } = rate;
  const reset = Date.parse(rate.reset);
  if (![count, limit, remaining].every(Number.isSafeInteger) || count < 0 || limit < 1 || remaining < 0 || remaining > limit ||
      !Number.isFinite(reset) || reset <= now) return null;
  return { reportedCount: count, count, limit, remaining, resetAt: new Date(reset).toISOString(), checkedAt: new Date(now).toISOString(), estimated: false, source: 'ebay-analytics' };
}

export function createEbayQuota({ read, makeError, now = Date.now, ttlMs = 60000, failureTtlMs = 60000 } = {}) {
  let snapshot = null, pending = null, nextCheck = 0;
  const valid = () => snapshot && Date.parse(snapshot.resetAt) > now();
  const exhausted = () => valid() && snapshot.remaining === 0;
  const error = () => {
    const e = makeError(429, 'The daily eBay Browse API quota has been exhausted. Please try again after the reset time.',
      Math.max(1, Math.ceil((Date.parse(snapshot.resetAt) - now()) / 1000)));
    e.code = 'EBAY_DAILY_QUOTA';
    e.resetAt = snapshot.resetAt;
    return e;
  };
  function checkKnown() { if (exhausted()) throw error(); }
  async function status({ force = false } = {}) {
    if (exhausted() && !snapshot.estimated) return { ...snapshot };
    if (pending) return pending;
    if (!force && now() < nextCheck) return valid() ? { ...snapshot } : { source: 'unavailable' };
    pending = (async () => {
      try {
        const updated = parseBrowseQuota(await read(), now());
        if (!updated) throw Error('Browse quota unavailable');
        if (valid() && snapshot.resetAt === updated.resetAt) {
          const remaining = Math.min(snapshot.remaining, updated.remaining);
          const count = Math.max(snapshot.count, updated.count);
          snapshot = { ...updated, remaining, count, estimated: remaining !== updated.remaining || count !== updated.count };
        } else snapshot = updated;
        nextCheck = Math.min(now() + ttlMs, Date.parse(snapshot.resetAt));
        return { ...snapshot };
      } catch {
        // Never invent an available quota. Existing throttling still applies.
        nextCheck = now() + failureTtlMs;
        if (valid()) snapshot = { ...snapshot, stale: true };
        return valid() ? { ...snapshot } : { source: 'unavailable' };
      } finally { pending = null; }
    })();
    return pending;
  }
  async function beforeRequest() {
    checkKnown();
    await status();
    checkKnown();
  }
  function noteRequest() {
    if (!valid()) return;
    snapshot = { ...snapshot, count: snapshot.count + 1, remaining: Math.max(0, snapshot.remaining - 1), estimated: true };
  }
  async function on429() {
    await status({ force: true });
    return exhausted() ? error() : null;
  }
  return { status, checkKnown, beforeRequest, noteRequest, on429 };
}
