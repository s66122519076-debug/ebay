import { AsyncLocalStorage } from 'node:async_hooks';

export function requestError(code, status, message) {
  return Object.assign(new Error(message), {code,status});
}
export const cancelled = () => requestError('REQUEST_CANCELLED',499,'Search cancelled.');
export const timedOut = () => requestError('REQUEST_TIMEOUT',504,'Search took too long. Please try again or use a narrower search.');
export function waitForSignal(promise, signal) {
  if (!signal) return Promise.resolve(promise);
  if (signal.aborted) {
    // A producer may already have started. Observe its settlement even if
    // this consumer has left, so it cannot cause an unhandled rejection.
    Promise.resolve(promise).catch(()=>{});
    return Promise.reject(signal.reason || cancelled());
  }
  return new Promise((resolve,reject)=>{
    const stop=()=>{signal.removeEventListener('abort',stop);reject(signal.reason||cancelled());};
    signal.addEventListener('abort',stop,{once:true});
    Promise.resolve(promise).then(value=>{
      signal.removeEventListener('abort',stop);resolve(value);
    },error=>{
      signal.removeEventListener('abort',stop);reject(error);
    });
  });
}
// A shared upstream call is cancelled only after every waiting consumer leaves.
export function sharedRequest(produce) {
  const controller=new AbortController();
  let consumers=0,settled=false;
  const promise=Promise.resolve().then(()=>{controller.signal.throwIfAborted();return produce(controller.signal);});
  promise.then(()=>{settled=true;},()=>{settled=true;});
  return {
    promise,
    get abandoned(){return controller.signal.aborted;},
    async join(signal){
      consumers++;
      try{return await waitForSignal(promise,signal);}
      finally{
        consumers--;
        if(!consumers&&!settled)controller.abort(cancelled());
      }
    }
  };
}
export function createRequestLifecycle({timeoutMs=40000, now=Date.now}={}) {
  const context=new AsyncLocalStorage(),startedAt=now();
  const counters={active:0,completed:0,errors:0,timeouts:0,cancelled:0};
  function send(res,error){
    if(res.destroyed||res.writableEnded)return;
    if(res.headersSent){res.destroy();return;}
    res.writeHead(error.status||500,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify({error:error.message,code:error.code}));
  }
  function run(req,res,handler){
    const controller=new AbortController();
    counters.active++;
    let finished=false;
    const end=()=>{
      if(finished)return;
      finished=true;clearTimeout(timer);
      // A handler may respond before sibling work settles. Stop its remaining
      // waiters without aborting a shared call with other live consumers.
      if(!controller.signal.aborted)controller.abort(cancelled());
      counters.active--;counters.completed++;
      if(res.statusCode>=500)counters.errors++;
      req.removeListener('aborted',abandon);
      res.removeListener('close',onClose);
    };
    const abandon=()=>{
      if(!controller.signal.aborted){counters.cancelled++;controller.abort(cancelled());}
      end();
    };
    const onClose=()=>{if(!res.writableEnded)abandon();else end();};
    const timer=setTimeout(()=>{
      if(finished)return;
      counters.timeouts++;
      const error=timedOut();controller.abort(error);send(res,error);
    },timeoutMs);
    timer.unref?.();
    req.once('aborted',abandon);
    res.once('close',onClose);
    res.once('finish',end);
    return context.run(controller.signal,async()=>{
      try{await handler();}
      catch {
        if(!controller.signal.aborted)send(res,requestError('INTERNAL_ERROR',500,'Unexpected server error. Please try again.'));
      }
    });
  }
  return {run,signal:()=>context.getStore(),check:()=>context.getStore()?.throwIfAborted(),summary:()=>({uptimeSeconds:Math.floor((now()-startedAt)/1000),...counters})};
}
