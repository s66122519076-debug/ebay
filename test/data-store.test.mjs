import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { searchKey, updateRecord, restoredSnapshot, historicalPoints, pruneRecord, SNAPSHOT_MAX_AGE, HISTORY_MAX_AGE } from '../data-store.mjs';
import { openSnapshotDb } from '../snapshot-db.mjs';
const time=1700000000000;
const key=searchKey('market=EBAY_US&q=Radiant+Charizard+020%2F159&researchMode=tcg&grade=10');
const sample=(price='100.00')=>({items:[{id:'1'}],marketStats:{groups:[
 {identityKey:'crown-psa10',identityLabel:'Radiant Charizard · Crown Zenith · 020/159 · PSA 10',median:{value:price,currency:'USD',sampleSize:6}},
 {identityKey:'crown-psa9',identityLabel:'Radiant Charizard · Crown Zenith · 020/159 · PSA 9',median:{value:null,indicativeValue:'32.00',currency:'USD',sampleSize:2}}
]}});
test('search database keys preserve exact card numbers, markets, grades and all filters',()=>{
 assert.equal(key,searchKey('grade=10&researchMode=tcg&q=Radiant+Charizard+020%2F159&market=EBAY_US'));
 for(const changed of ['grade=9','market=EBAY_GB','q=Radiant+Charizard+011%2F078']){
  const p=new URLSearchParams(key);const [k,v]=changed.split('=');p.set(k,decodeURIComponent(v));assert.notEqual(searchKey(p),key);
 }
});
test('restored snapshot is timestamped, read-only and expires after two hours',()=>{
 const record=updateRecord(null,key,sample(),time,time,true);
 const restored=restoredSnapshot(record,time+5000);
 assert.equal(restored.cachedAt,time);assert.equal(restored.nextOffset,null);assert.equal(restored.total,null);
 assert.equal(restored.cacheSource,'browser-database');
 assert.equal(restoredSnapshot(record,time+SNAPSHOT_MAX_AGE+1),null);
 assert.equal(pruneRecord(record,time+SNAPSHOT_MAX_AGE+1).history.length,2);
 assert.equal(pruneRecord(record,time+HISTORY_MAX_AGE+1),null);
});
test('price history is active-only, preserves identity and indicative confidence, never mixes grades',()=>{
 const row=updateRecord(null,key,sample(),time,time,true);
 assert.equal(row.history.length,2);assert.equal(row.history[0].source,'active-listings');
 assert.equal(row.history[0].value,100);assert.equal(row.history[0].n,6);
 assert.equal(row.history[1].value,32);assert.equal(row.history[1].indicative,true);
 assert.notEqual(row.history[0].identityKey,row.history[1].identityKey);
 const next=updateRecord(row,key,sample('120'),time+1000,time+1000,true);
 assert.equal(next.history.length,4);assert.equal(next.history[0].value,120);
 const cacheReplay=updateRecord(next,key,sample('120'),time+2000,time+1000,false);
 assert.equal(cacheReplay.history.length,4);assert.equal(cacheReplay.snapshot.time,time+1000);
 const duplicate=updateRecord(next,key,sample('120'),time+2000,time+1000,true);
 assert.equal(duplicate.history.length,4);
});
test('offline and failed snapshots never overwrite verified data; empty live results invalidate stale listings',()=>{
 const record=updateRecord(null,key,sample(),time,time,true);
 assert.deepEqual(updateRecord(record,key,{...sample(),cachedAt:time},time+1000,time+1000,true),record);
 assert.deepEqual(updateRecord(record,key,{...sample(),detailFailures:1},time+1000,time+1000,true),record);
 assert.equal(restoredSnapshot(updateRecord(record,key,{items:[]},time+1000,time+1000,true),time+1000),null);
});
test('late older responses do not replace a newer saved snapshot',()=>{
 const first=updateRecord(null,key,sample('120'),time+1000,time+1000,true);
 const second=updateRecord(first,key,sample('100'),time+2000,time,true);
 assert.equal(second.snapshot.data.marketStats.groups[0].median.value,'120');
});
test('keyword price history is clearly a mixed-product sample, never sold data',()=>{
 const data={items:[{id:'1'}],marketMedian:{value:'12.50',currency:'USD',sampleSize:9}};
 const [row]=historicalPoints(data,time,false);assert.match(row.label,/Keyword sample/);assert.equal(row.source,'active-listings');
});
test('optional SQLite server cache survives restart, expires and never falls back to unrelated keys',async()=>{
 assert.equal(await openSnapshotDb(''),null);
 const dir=await mkdtemp(join(tmpdir(),'pf-cache-'));let now=time,db;
 try{
   const path=join(dir,'cache.sqlite');db=await openSnapshotDb(path,{now:()=>now});db.put(key,'{"items":[{"id":"1"}]}',60000);db.close();db=null;
   now+=3000;db=await openSnapshotDb(path,{now:()=>now});const saved=db.get(key);
   assert.equal(saved.fetchedAt,time);assert.equal(JSON.parse(saved.body).items[0].id,'1');assert.equal(db.get(key+'x'),null);
   now=time+60001;assert.equal(db.get(key),null);
 }finally{db?.close();await rm(dir,{recursive:true,force:true});}
});
