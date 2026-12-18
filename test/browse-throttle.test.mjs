import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowseThrottle } from '../browse-throttle.mjs';

function fixture(responses) {
  let t = 100000, used = 0;
  const starts = [], signals = [];
  const gate = createBrowseThrottle({
    fetchImpl: async (_, opts) => {
      starts.push(t); signals.push(opts.signal);
      return responses.shift() ?? new Response('{}');
    },
    consume: () => used++,
    makeError: (status, message, retryAfter) => Object.assign(new Error(message), { status, retryAfter }),
    now: () => t,
    sleep: async ms => { t += ms; },
  });
  return { gate, starts, signals, count: () => used, advance: ms => { t += ms; } };
}

test('concurrent Browse requests are paced and each actual send is counted', async () => {
  const f = fixture([]);
  await Promise.all(Array.from({length: 5}, () => f.gate.request('mock', {})));
  assert.deepEqual(f.starts, [100000,100300,100600,100900,101200]);
  assert.equal(f.count(), 5);
  assert.equal(f.signals.every(s => !s.aborted), true);
});

test('429 blocks pending and new calls without consuming additional budget', async () => {
  const f = fixture([new Response('{}', {status:429, headers:{'Retry-After':'90'}})]);
  const outcomes = await Promise.allSettled(Array.from({length:8}, () => f.gate.request('mock', {})));
  assert.equal(f.count(), 1);
  assert.ok(outcomes.every(r => r.status === 'rejected' && r.reason.status === 429 && r.reason.retryAfter === 90));
  await assert.rejects(f.gate.request('mock', {}), e => e.retryAfter === 90);
  f.advance(90000);
  assert.equal((await f.gate.request('mock', {})).status,200);
  assert.equal(f.count(),2);
});

test('repeated 429s without Retry-After increase cooldown; explicit long cooldown is honored', async () => {
  const f = fixture([new Response(null,{status:429}), new Response(null,{status:429}), new Response(null,{status:429,headers:{'Retry-After':'7200'}})]);
  for (const seconds of [60,120,7200]) {
    await assert.rejects(f.gate.request('mock', {}), e => e.status === 429 && e.retryAfter === seconds);
    f.advance(seconds*1000);
  }
  assert.equal(f.count(),3);
});

test('HTTP-date Retry-After is honored and failures do not poison the queue', async () => {
  const f = fixture([new Response(null,{status:429,headers:{'Retry-After':new Date(220000).toUTCString()}})]);
  await assert.rejects(f.gate.request('mock', {}), e => e.retryAfter === 120);
  f.advance(120000);
  assert.equal((await f.gate.request('mock', {})).status,200);
});
