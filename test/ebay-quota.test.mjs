import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBrowseQuota, createEbayQuota } from '../ebay-quota.mjs';
import { createBrowseThrottle } from '../browse-throttle.mjs';

let now = Date.parse('2026-12-18T05:40:00Z');
const reset = Date.parse('2026-12-18T08:00:00Z');
function payload(count=5021, remaining=0, resetAt=reset) {
  return {rateLimits:[{apiName:'Browse',apiContext:'buy',resources:[
    {name:'buy.browse.item.bulk',rates:[{count:0,limit:5000,remaining:5000,timeWindow:86400,reset:new Date(resetAt).toISOString()}]},
    {name:'buy.browse',rates:[{count,limit:5000,remaining,timeWindow:86400,reset:new Date(resetAt).toISOString()}]}
  ]}]};
}
const makeError = (status,message,retryAfter)=>Object.assign(new Error(message),{status,retryAfter});
test('reads only ordinary Browse quota, not separate bulk quota',()=>{
  const q=parseBrowseQuota(payload(),now);
  assert.equal(q.count,5021);assert.equal(q.remaining,0);assert.equal(q.limit,5000);
  assert.equal(q.resetAt,'2026-12-18T08:00:00.000Z');
  assert.equal(parseBrowseQuota(payload(),reset),null);
  assert.equal(parseBrowseQuota({rateLimits:[]},now),null);
});
test('exhausted quota blocks before Browse dispatch and uses the eBay reset',async()=>{
  let t=now, analytics=0, requests=0, consumed=0;
  const q=createEbayQuota({read:async()=>{analytics++;return t<reset?payload():payload(0,5000,reset+86400000);},makeError,now:()=>t});
  const gate=createBrowseThrottle({consume:()=>consumed++,makeError,now:()=>t,sleep:async ms=>{t+=ms;},
    checkKnown:q.checkKnown,beforeRequest:q.beforeRequest,noteRequest:q.noteRequest,on429:q.on429,
    fetchImpl:async()=>{requests++;return new Response('{}');}});
  const calls=await Promise.allSettled(Array.from({length:8},()=>gate.request('mock',{})));
  assert.ok(calls.every(x=>x.status==='rejected' && x.reason.code==='EBAY_DAILY_QUOTA' && x.reason.resetAt==='2026-12-18T08:00:00.000Z'));
  assert.equal(analytics,1);assert.equal(requests,0);assert.equal(consumed,0);
  t=reset;
  await gate.request('mock',{});
  assert.equal(analytics,2);assert.equal(requests,1);assert.equal(consumed,1);
});
test('concurrent monitor refresh is coalesced and local successful sends update estimate',async()=>{
  let reads=0;
  const q=createEbayQuota({read:async()=>{reads++;return payload(4998,2);},now:()=>now,makeError});
  await Promise.all(Array.from({length:10},()=>q.status()));
  assert.equal(reads,1);
  q.noteRequest();q.noteRequest();
  assert.equal((await q.status()).remaining,0);
  assert.equal((await q.status()).estimated,true);
  await assert.rejects(q.beforeRequest(),e=>e.code==='EBAY_DAILY_QUOTA');
});
test('429 refreshes official quota and does not pretend failed Analytics means exhausted',async()=>{
  let reads=0;
  const q=createEbayQuota({read:async()=>++reads===1?payload(1,4999):payload(),now:()=>now,makeError});
  await q.beforeRequest();
  assert.equal((await q.on429()).code,'EBAY_DAILY_QUOTA');
  const fail=createEbayQuota({read:async()=>{throw Error('network');},now:()=>now,makeError});
  assert.equal((await fail.status()).source,'unavailable');
  await fail.beforeRequest();
  assert.equal(await fail.on429(),null);
});
