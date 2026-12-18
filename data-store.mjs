// Browser-local, bounded database. Never upload search history or images.
export const SNAPSHOT_MAX_AGE = 2 * 60 * 60 * 1000;
export const HISTORY_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const MAX_SEARCHES = 30, MAX_HISTORY = 36, MAX_SNAPSHOT_BYTES = 500000;
export function searchKey(params) {
  const copy = new URLSearchParams(params);
  copy.sort();
  return copy.toString();
}
function validTime(time, now, age) {
  return Number.isFinite(time) && time <= now && now - time <= age;
}
export function pruneRecord(record, now) {
  if (!record) return null;
  const snapshot = validTime(record.snapshot?.time, now, SNAPSHOT_MAX_AGE) ? record.snapshot : null;
  const history = (record.history || []).filter(row => validTime(row.time, now, HISTORY_MAX_AGE)).slice(0,MAX_HISTORY);
  return snapshot || history.length ? {...record,snapshot,history} : null;
}
export function historicalPoints(data, time, tcg) {
  if (!Number.isFinite(time) || !data || data.cachedAt || data.detailFailures || !data.items?.length) return [];
  const groups = tcg ? (data.marketStats?.groups || []) : [{identityLabel:'Keyword sample (mixed products)',median:data.marketMedian}];
  return groups.flatMap(group => {
    const median=group.median;
    const n=Number(median?.sampleSize), value=Number(median?.value ?? median?.indicativeValue);
    const currency=median?.currency;
    if (!Number.isSafeInteger(n)||n<1||!Number.isFinite(value)||value<=0||!/^([A-Z]{3})$/.test(currency||'')) return [];
    // Exact card group identity, currency and search context are never pooled.
    const label=String(group.identityLabel||'').slice(0,350);
    if (!label) return [];
    return [{time,label,identityKey:String(group.identityKey||label),currency,value,n,indicative:median.value==null,source:'active-listings'}];
  }).slice(0,MAX_HISTORY);
}
export function updateRecord(previous,key,data,now,observedAt,recordHistory) {
  const old=pruneRecord(previous,now);
  if (!key || !data || data.cachedAt || data.detailFailures || !Array.isArray(data.items) ||
      !validTime(observedAt,now,SNAPSHOT_MAX_AGE)) return old;
  const snapshot=data.items.length && JSON.stringify(data).length<=MAX_SNAPSHOT_BYTES
    ? {time:observedAt,data} : null;
  // A delayed response from another tab must not replace a newer observation.
  const newest=old?.snapshot && old.snapshot.time>observedAt ? old.snapshot : snapshot;
  const points=recordHistory ? historicalPoints(data,observedAt,new URLSearchParams(key).get('researchMode')==='tcg') : [];
  const history=[...points,...(old?.history||[])].sort((a,b)=>b.time-a.time);
  const seen=new Set();
  return pruneRecord({key,updatedAt:Math.max(old?.updatedAt||0,observedAt),snapshot:newest,history:history.filter(p=>{
    const id=JSON.stringify([p.time,p.identityKey,p.currency,p.source]);
    if(seen.has(id))return false;seen.add(id);return true;
  }).slice(0,MAX_HISTORY)},now);
}
export function restoredSnapshot(record,now) {
  const entry=pruneRecord(record,now)?.snapshot;
  if (!entry?.data?.items?.length) return null;
  return {...entry.data,cachedAt:entry.time,cacheSource:'browser-database',nextOffset:null,total:null};
}

export function openBrowserStore(indexedDB, now=Date.now) {
  if (!indexedDB) return Promise.reject(Error('Browser database unavailable'));
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('product-finder-data-v1',1);
    request.onblocked=()=>reject(Error('Database upgrade blocked'));
    request.onerror=()=>reject(request.error);
    request.onupgradeneeded=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains('searches'))db.createObjectStore('searches',{keyPath:'key'});
    };
    request.onsuccess=()=>{
      const db=request.result;
      db.onversionchange=()=>db.close();
      function transact(mode, work) {
        return new Promise((res,rej)=>{
          let result;
          try{
            const tx=db.transaction('searches',mode), store=tx.objectStore('searches');
            tx.oncomplete=()=>res(result);tx.onabort=()=>rej(tx.error||Error('Database transaction aborted'));
            tx.onerror=()=>rej(tx.error||Error('Database transaction failed'));
            work(store,value=>{result=value;});
          }catch(error){rej(error);}
        });
      }
      resolve({
        get:key=>transact('readonly',(store,done)=>{const req=store.get(key);req.onsuccess=()=>done(pruneRecord(req.result,now()));}),
        put:(key,data,{observedAt=now(),recordHistory=false}={})=>transact('readwrite',(store,done)=>{
          const req=store.getAll();
          req.onsuccess=()=>{
            const time=now(), records=req.result;
            const previous=records.find(r=>r.key===key);
            const next=updateRecord(previous,key,data,time,observedAt,recordHistory);
            const keep=records.filter(r=>r.key!==key).map(r=>pruneRecord(r,time)).filter(Boolean);
            if(next)keep.push(next);
            keep.sort((a,b)=>b.updatedAt-a.updatedAt);
            const retained=keep.slice(0,MAX_SEARCHES);
            const keys=new Set(retained.map(r=>r.key));
            for(const old of records)if(!keys.has(old.key))store.delete(old.key);
            for(const row of retained){
              const old=records.find(r=>r.key===row.key);
              if(row.key===key || !old || old.snapshot?.time!==row.snapshot?.time || old.history?.length!==row.history.length)store.put(row);
            }
            done(next);
          };
        }),
        clear:()=>transact('readwrite',store=>store.clear()),
      });
    };
  });
}
