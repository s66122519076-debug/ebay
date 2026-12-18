import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequestLifecycle, sharedRequest, waitForSignal } from '../request-lifecycle.mjs';
import { createBrowseThrottle } from '../browse-throttle.mjs';

test('shared request survives cancellation of one consumer, aborts only when all leave',async()=>{
 let resolve,upstreamSignal;
 const shared=sharedRequest(signal=>{upstreamSignal=signal;return new Promise(r=>resolve=r);});
 const a=new AbortController(),b=new AbortController();
 const first=shared.join(a.signal),second=shared.join(b.signal);
 await Promise.resolve();a.abort();
 await assert.rejects(first,{name:'AbortError'});assert.equal(upstreamSignal.aborted,false);
 resolve('verified');assert.equal(await second,'verified');
 const shared2=sharedRequest(signal=>waitForSignal(new Promise(()=>{}),signal));
 const c=new AbortController();const pending=shared2.join(c.signal);c.abort();
 await assert.rejects(pending,{name:'AbortError'});assert.equal(shared2.abandoned,true);
});
test('cancelled queued request consumes no eBay budget',async()=>{
 let release,used=0;
 const gate=createBrowseThrottle({intervalMs:0,consume:()=>used++,makeError:(status,message)=>Object.assign(Error(message),{status}),fetchImpl:()=>new Promise(r=>release=r)});
 const first=gate.request('mock',{});
 const ctrl=new AbortController();const queued=gate.request('mock',{signal:ctrl.signal});
 ctrl.abort();
 await assert.rejects(queued,{name:'AbortError'});
 while(!release)await Promise.resolve();
 release(new Response('{}'));await first;await new Promise(r=>setImmediate(r));
 assert.equal(used,1);assert.equal(gate.pending(),0);
});
test('queue is bounded and recovers after an upstream request finishes',async()=>{
 let release,used=0;
 const gate=createBrowseThrottle({maxPending:1,intervalMs:0,consume:()=>used++,makeError:(status,message)=>Object.assign(Error(message),{status}),fetchImpl:()=>new Promise(r=>release=r)});
 const first=gate.request('mock',{});
 await assert.rejects(gate.request('mock',{}),{code:'SERVER_BUSY',status:503});
 while(!release)await Promise.resolve();
 release(new Response('{}'));await first;assert.equal(used,1);assert.equal(gate.pending(),0);
});
test('HTTP request deadline responds 504 and aborts outstanding work; later request still works',async()=>{
 const lifecycle=createRequestLifecycle({timeoutMs:40});
 let aborted=false;
 const server=createServer((req,res)=>lifecycle.run(req,res,async()=>{
   if(req.url==='/slow'){
     const signal=lifecycle.signal();
     try{await waitForSignal(new Promise(()=>{}),signal);}catch{aborted=signal.aborted;}
   }else res.end('ok');
 }));
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
 const url='http://127.0.0.1:'+server.address().port;
 const response=await fetch(url+'/slow');
 assert.equal(response.status,504);assert.equal((await response.json()).code,'REQUEST_TIMEOUT');assert.equal(aborted,true);
 assert.equal(await (await fetch(url+'/health')).text(),'ok');
 assert.equal(lifecycle.summary().timeouts,1);assert.equal(lifecycle.summary().active,0);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
