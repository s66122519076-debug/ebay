import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiUsage } from '../api-usage.mjs';

test('usage isolates concurrent requests, counts real dispatches separately from cache hits', async()=>{
 const usage=createApiUsage(()=>0);
 let resume;
 const wait=new Promise(resolve=>{resume=resolve;});
 const first=usage.run('/api/research',async()=>{
   usage.record('browse');
   await wait;
   usage.record('browse');usage.record('cacheHits');
   assert.equal(usage.browseCalls(),2);
 });
 await usage.run('/api/card-market',async()=>{
   usage.record('browse');usage.record('metadata');usage.record('oauth');usage.record('trading');
   assert.equal(usage.browseCalls(),1);
 });
 resume();await first;
 await usage.run('/api/research',async()=>{usage.record('cacheHits');assert.equal(usage.browseCalls(),0);});
 usage.run('/untracked-secret',()=>usage.record('browse'));
 const summary=usage.summary();
 assert.equal(summary.scope,'current-server-process');assert.equal(summary.startedAt,'1970-01-01T00:00:00.000Z');
 assert.deepEqual(summary.routes,[{route:'/api/research',requests:2,browse:2,metadata:0,trading:0,oauth:0,analytics:0,cacheHits:2},{route:'/api/card-market',requests:1,browse:1,metadata:1,trading:1,oauth:1,analytics:0,cacheHits:0}]);
 assert.equal(usage.browseCalls(),0);
});
