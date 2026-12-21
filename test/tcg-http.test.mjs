import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';

test('HTTP integration: production server, real routes, fake upstream only', {timeout:30000},async t=>{
 const listener=createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(r=>listener.close(r));
 const child=spawn(process.execPath,['--import','./test-support/mock-ebay.mjs','server.mjs'],{env:{...process.env,PORT:String(port),HOST:'127.0.0.1',EBAY_CLIENT_ID:'fixture',EBAY_CLIENT_SECRET:'fixture',EBAY_ENV:'sandbox',EBAY_USER_ACCESS_TOKEN:'',PRODUCT_FINDER_DB_PATH:''},stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',x=>log+=x);child.stderr.on('data',x=>log+=x);t.after(()=>child.kill());const root=`http://127.0.0.1:${port}`;
 for(let i=0;i<60&&!log.includes('Listening on');i++){if(child.exitCode!==null)assert.fail(log);await new Promise(r=>setTimeout(r,50));}assert.match(log,/Listening on/);
 const get=async(path,params)=>{const r=await fetch(root+path+(params?'?'+new URLSearchParams(params):''));const data=await r.json();assert.equal(r.status,200,JSON.stringify(data));return {data,headers:r.headers};};
 const common={researchMode:'tcg',market:'EBAY_US',categoryId:'183454',limit:'6',take:'6',q:'โปเกม่อน'};
 const first=(await get('/api/research',{...common,offset:0})).data;assert.equal(first.marketStats.sold.available,false);assert.equal(first.marketStats.active.median,null);assert.equal(first.marketStats.groups.length,5);assert.equal(first.marketStats.groups.find(x=>x.sampleSize===2).median.observedMedian,'100.00');assert.equal(first.nextOffset,6);
 const second=(await get('/api/research',{...common,offset:6})).data;assert.equal(second.marketStats.active.median,null);assert.ok(second.marketStats.groups.some(x=>x.sampleSize===3&&x.median.observedMedian==='105.00'));assert.equal(second.marketStats.coverage.screened,12);assert.ok(second.marketStats.audit.some(x=>/proxy/i.test(x.title)));assert.ok(second.marketStats.audit.some(x=>/Candidate/i.test(x.title)));assert.ok(second.items.every(i=>i.tcgIdentity.game==='Pokémon'));
 const specific=(await get('/api/research',{...common,q:'Pikachu 173/165 PSA 10 English',offset:0})).data;assert.equal(specific.marketStats.groups.length,2);assert.equal(specific.marketStats.active.median,null);assert.ok(specific.items.every(x=>x.tcgIdentity.grade==='10'&&x.tcgIdentity.language==='English'));
 // Exercise the real legacy-ID 401 refresh path with a mock OAuth token.
 const listing=(await get('/api/listing',{input:'https://www.ebay.com/itm/example/100000000001',market:'EBAY_US',categoryId:'183454'})).data;assert.equal(listing.tcgIdentity.cardName,'Pikachu');assert.equal(listing.tcgIdentity.grade,'10');assert.equal(listing.categoryId,'183454');assert.equal(listing.tcgIdentity.categoryId,'183454');assert.ok(listing.tcgMarketKey);
 const identity=listing.tcgIdentity;const exact=(await get('/api/card-market',{...identity,categoryId:'183454',market:'EBAY_US',gradeGroup:'graded',currency:'USD',excludeId:listing.browseId,targetMarketKey:listing.tcgMarketKey})).data;assert.equal(exact.sold.available,false);assert.equal(exact.groups.length,1);assert.equal(exact.active.median.sampleSize,2);assert.equal(exact.active.median.observedMedian,'107.50');
 assert.ok(exact.active.items.every(x=>!x.title.includes('1st Edition')&&!x.title.includes('Japanese')));
 const health=(await get('/api/health')).data;assert.equal(health.status,'ok');
 const page=await fetch(root+'/');assert.equal(page.status,200);assert.match(await page.text(),/Product Finder/);
});
