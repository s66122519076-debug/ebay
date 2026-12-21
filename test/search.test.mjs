import { IDENTITY_FIELDS, GRADING_COMPANIES, known, listingKind, extractTcgIdentity } from '../tcg-identity.mjs';
import { MIN_MARKET_SAMPLE, groupPriceStats, marketIdentityKey, validMarketPrice, medianSummary, identityField } from '../market-intelligence.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseTcgQuery, matchesTcgListing, matchesTcgCandidate, upstreamTcgQuery, listingKey } from '../tcg-search.mjs';
import { createResearch } from '../research.mjs';
const card=(id,title,number,extra={})=>({item:{id:String(id),title},identity:{cardName:'Radiant Charizard',set:'Crown Zenith',number,language:'English',variant:'Radiant Holo',...extra}});
const a=card(1,'Radiant Charizard 020/159 Crown Zenith','020/159');
const b=card(2,'Radiant Charizard 011/078 Pokemon GO','011/078',{set:'Pokemon GO'});
const c=card(3,'Radiant Blastoise 018/078','018/078',{cardName:'Radiant Blastoise'});
const d=card(4,'Radiant Charizard 20/159 PSA10','020/159',{gradingStatus:'Graded',grader:'PSA',grade:'10'});
const e=card(5,'Radiant Charizard 020/159 PSA 9','020/159',{gradingStatus:'Graded',grader:'PSA',grade:'9'});
const f=card(6,'Radiant Charizard 020/159 CGC 10','020/159',{gradingStatus:'Graded',grader:'CGC',grade:'10'});
const cases=[a,b,c,d,e,f];
const find=q=>cases.filter(x=>matchesTcgListing(x.item,x.identity,parseTcgQuery(q))).map(x=>x.item.id);
test('infers Pokémon card name and expansion from a complete listing title when aspects omit them',()=>{
 const item={title:'The Pokémon Company Lugia 022/025 Celebrations Holo Rare Basic Eng HP130 2021',categoryId:'183454',condition:'Ungraded',conditionId:'4000',localizedAspects:[{name:'Language',value:'English'},{name:'Finish',value:'Holo'},{name:'Card Condition',value:'Near Mint'}]};
 const identity=extractTcgIdentity(item,'183454');
 assert.equal(identity.game,'Pokémon');
 assert.equal(identity.cardName,'Lugia');
 assert.equal(identity.set,'Celebrations');
 assert.equal(identity.setCode,'SWSH7.5');
 assert.equal(identity.number,'022/025');
 assert.equal(identity.language,'English');
 assert.ok(!identity.conflicts.length,identity.conflicts.join('; '));
});
test('broad card name matches all prints, not other characters',()=>assert.deepEqual(find('Radiant Charizard'),['1','2','4','5','6']));
test('exact fraction matches zero padding and all grades',()=>assert.deepEqual(find('Radiant Charizard 020/159'),['1','4','5','6']));
test('partial name permits multiple prints',()=>assert.deepEqual(find('Charizard'),['1','2','4','5','6']));
test('grader only and grade-specific constraints',()=>{
 assert.deepEqual(find('Radiant Charizard 020/159 PSA'),['4','5']);
 assert.deepEqual(find('Radiant Charizard PSA10'),['4']);
 assert.deepEqual(find('Radiant Charizard 020/159 PSA 10'),['4']);
});
test('set and structured card number can be supplied by details',()=>{
 assert.deepEqual(find('Radiant Charizard Crown Zenith'),['1','4','5','6']);
 assert.ok(matchesTcgListing({id:'7',title:'Radiant Charizard'},a.identity,parseTcgQuery('Radiant Charizard 020/159')));
});
test('reject conflicting details, lots, wrong denominator and incomplete exact numbers',()=>{
 const q=parseTcgQuery('Radiant Charizard 020/159');
 assert.equal(matchesTcgListing(a.item,{...a.identity,number:'011/078'},q),false);
 assert.equal(matchesTcgListing(a.item,{...a.identity,cardName:'Radiant Blastoise'},q),false);
 assert.equal(matchesTcgListing({id:'8',title:'Radiant Charizard 020/165'},a.identity,q),false);
 assert.equal(matchesTcgListing({id:'9',title:'Radiant Charizard card lot 020/159'},a.identity,q),false);
 assert.equal(matchesTcgListing({id:'10',title:'Radiant Charizard 020'}, {...a.identity,number:'020'},q),false);
 assert.equal(matchesTcgCandidate(c.item,q),false);
});
test('standalone card number and explicit grade conflict',()=>{
 assert.deepEqual(find('Radiant Charizard 020'),['1','4','5','6']);
 assert.equal(matchesTcgListing(d.item,{...d.identity,grade:'9'},parseTcgQuery('Radiant Charizard PSA 10')),false);
});
test('generic TCG queries preserve explicit print forms without cross-matching',()=>{
 const fixtures=[
  {id:'m1',title:'Mewtwo EX 151 205/165',identity:{cardName:'Mewtwo EX',set:'151',number:'205/165',language:'English',variant:'Double Rare'}},
  {id:'m2',title:'Mewtwo VSTAR Crown Zenith 086/159',identity:{cardName:'Mewtwo VSTAR',set:'Crown Zenith',number:'086/159',language:'English',variant:'VSTAR'}},
  {id:'p1',title:'Pikachu EX 151  Pikachu 063/165',identity:{cardName:'Pikachu EX',set:'151',number:'063/165',language:'English',variant:'Double Rare'}},
 ];
 const matches=q=>fixtures.filter(x=>matchesTcgListing(x,x.identity,parseTcgQuery(q))).map(x=>x.id);
 assert.deepEqual(matches('Mewtwo'),['m1','m2']);
 assert.deepEqual(matches('Mewtwo EX'),['m1']);
 assert.deepEqual(matches('Mewtwo VSTAR'),['m2']);
 assert.deepEqual(matches('Mewtwo EX 151'),['m1']);
 assert.deepEqual(matches('Mewtwo EX 151 PSA 10'),[]);
});
test('broad card identity market keys keep every grading group separate',()=>{
 const base={cardName:'Mewtwo EX',set:'151',number:'205/165',language:'English',variant:'Double Rare',categoryId:'183454'};
 const keys=[
  marketIdentityKey({...base,gradingStatus:'Ungraded',cardCondition:'Near mint'},'USD'),
  marketIdentityKey({...base,gradingStatus:'Graded',grader:'PSA',grade:'10'},'USD'),
  marketIdentityKey({...base,gradingStatus:'Graded',grader:'PSA',grade:'9'},'USD'),
  marketIdentityKey({...base,gradingStatus:'Graded',grader:'CGC',grade:'10'},'USD'),
 ];
 assert.equal(new Set(keys).size,4);
});
test('same card number does not deduplicate separate listings',()=>{
 assert.notEqual(listingKey({id:'1'}),listingKey({id:'2'}));
 assert.notEqual(listingKey({id:'1',browseId:'v1|1|1'}),listingKey({id:'1',browseId:'v1|1|2'}));
});
test('upstream normalization preserves original URL and separates raw scan cap',async()=>{
 const api=createResearch({browseGet:async path=>{const p=new URL(path,'https://api.ebay.com').searchParams; assert.equal(p.get('q'),'radiant charizard'); return {total:100, itemSummaries:Array.from({length:Number(p.get('limit'))},(_,i)=>({id:String(Number(p.get('offset'))+i)}))};},shapeSummary:x=>x,ApiError:Error,marketIds:new Set(['EBAY_US'])});
 const url=new URL('http://localhost/api/research?q=Radiant+Charizard+020%2F159&researchMode=tcg&market=EBAY_US&limit=24&cap=24&offset=24');
 const before=url.href;const data=await api.search(url);
 assert.equal(url.href,before);assert.equal(data.items.length,24);assert.equal(data.nextOffset,48);assert.equal(data.total,null);
});
test('ordinary products pagination remains unchanged',async()=>{
 const api=createResearch({browseGet:async path=>{const p=new URL(path,'https://api.ebay.com').searchParams;assert.equal(p.get('q'),'brake pads');return {total:100,itemSummaries:Array.from({length:12},(_,i)=>({id:String(i)}))};},shapeSummary:x=>x,ApiError:Error,marketIds:new Set(['EBAY_US'])});
 const data=await api.search(new URL('http://localhost/api/research?q=brake+pads&limit=12&cap=12'));
 assert.equal(data.items.length,12);assert.equal(data.total,100);assert.equal(data.nextOffset,null);
});
// Execute the actual browser pagination function using a mocked backend (no live quota).
const client=readFileSync(new URL('../client.js',import.meta.url),'utf8');
const code=client.slice(client.indexOf('  async function getPage(state, pageIndex)'),client.indexOf('  async function load(state, pageIndex'));
function harness(batches,limit=12,cap=48,cached=null) {
 let calls=0;
 const fetch=async url=>{const p=new URL(url,'https://test.invalid').searchParams;const batch=batches[calls++];assert.ok(batch,'unexpected API call');assert.equal(Number(p.get('offset')),batch.offset);if(batch.throw)throw new Error('network unavailable');return {ok:(batch.status??200)>=200&&(batch.status??200)<300,status:batch.status??200,headers:{get:name=>name==='X-Browse-Calls'?String(batch.calls||0):null},json:async()=>({items:batch.invalid?undefined:(batch.ids||[]).map(id=>({id:String(id)})),nextOffset:batch.next??null,total:null,error:batch.error,code:batch.code})};};
 const getPage=vm.runInNewContext(code+'\ngetPage',{fetchTimed:fetch,AbortSignal,URLSearchParams,setTimeout:fn=>{fn();return 0;},readPersistentResearchSnapshot:async()=>cached,savePersistentResearchSnapshot:async()=>{},apiErrorMessage:(data,response)=>data?.error||('HTTP '+response.status)});
 return {getPage,state:{params:new URLSearchParams({researchMode:'tcg'}),pages:new Map(),pendingPages:new Map(),offsets:[0],limit,cap},calls:()=>calls};
}
test('fills sparse page, skips empty batch and deduplicates listing IDs',async()=>{
 const h=harness([{offset:0,ids:[1,2],next:12},{offset:12,ids:[],next:24},{offset:24,ids:[2,3,4,5,6,7,8,9,10,11,12],next:36},{offset:36,ids:[13,14],next:null}]);
 const first=await h.getPage(h.state,0);assert.equal(first.items.length,12);assert.equal(h.calls(),3);
 const second=await h.getPage(h.state,1);assert.equal(second.items.length,2);assert.equal(second.nextOffset,null);
});
test('empty bounded scan keeps continuation and can resume',async()=>{
 const batches=Array.from({length:6},(_,i)=>({offset:i*12,ids:[],next:(i+1)*12,calls:6}));
 batches.push({offset:72,ids:[1,2],next:null});
 const h=harness(batches,12,12);const first=await h.getPage(h.state,0);assert.equal(first.items.length,0);assert.equal(h.state.offsets[1],72);
 const second=await h.getPage(h.state,1);assert.equal(second.items.length,2);
});
test('24-item page does not silently truncate to 12',async()=>{
 const h=harness([{offset:0,ids:Array.from({length:24},(_,i)=>i+1),next:null}],24);
 const result=await h.getPage(h.state,0);assert.equal(result.items.length,24);
});
test('server filters before display, checks all 24 and separates price groups',async()=>{
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 const uncommented=server.slice(server.indexOf('async function exactActiveMedianForTcg('),server.indexOf('async function enrichListingMetrics('));
 const normalize=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const cache=new Map();
 const entries=Array.from({length:24},(_,i)=>({...a.item,id:String(i+1),browseId:'v1|'+(i+1)+'|0',price:{value:i+1,currency:'USD'},identity:{...a.identity,categoryId:'183454',gradingStatus:'Ungraded',cardCondition:'Near mint'}}));
 entries[3].identity={...entries[3].identity,number:'011/078'};
 entries[4].identity={...entries[4].identity,language:''};
 entries[5].identity={...entries[5].identity,gradingStatus:'Graded',grader:'PSA',grade:'10'};
 const api=vm.runInNewContext(uncommented+'\nexactActiveMedianForTcg',{
  parseTcgQuery,matchesTcgCandidate,matchesTcgListing,listingKey,URLSearchParams,GRADING_COMPANIES,listingKind,
  strictCardIdentity:item=>item.identity,strictIdentityMissing:id=>['cardName','set','number','language','variant','categoryId'].filter(k=>!id[k]),
  parseTcgTargetIdentity:()=>null,listing:async({id})=>entries.find(x=>x.id===id),exactNormalize:normalize,tcgMarketCache:cache,
  MIN_MARKET_SAMPLE,groupPriceStats,marketIdentityKey,validMarketPrice
 });
 const result=await api(entries,'EBAY_US','183454','Radiant Charizard 020/159');
 assert.equal(result.displayItemIds.length,23);assert.equal(result.groups.length,2,JSON.stringify({groups:result.groups.map(g=>[g.identity?.gradingStatus,g.sampleSize]),entry:result.byItem[entries[5].browseId]}));
 assert.ok(result.groups.some(g=>g.sampleSize===1&&g.median.value===null));
 assert.ok(result.byItem[entries[5].browseId].peerMedian===null);
 assert.ok(!result.displayItemIds.includes(entries[3].browseId));
 assert.ok(result.displayItemIds.includes(entries[4].browseId));
 assert.ok(!result.comparisonItemIds.includes(entries[4].browseId));
 assert.ok(result.displayItemIds.includes(entries[23].browseId));
});
test('when only one result is needed TCG still scans a full upstream batch',async()=>{
 const api=createResearch({browseGet:async path=>{const p=new URL(path,'https://api.ebay.com').searchParams;return {total:100,itemSummaries:Array.from({length:12},(_,i)=>({id:String(Number(p.get('offset'))+i)}))};},shapeSummary:x=>x,ApiError:Error,marketIds:new Set(['EBAY_US'])});
 const data=await api.search(new URL('http://localhost/api/research?q=Radiant+Charizard&researchMode=tcg&limit=12&take=1&offset=24'));
 assert.equal(data.items.length,12);assert.equal(data.items[1]._researchOffset,25);assert.equal(data.nextOffset,36);
});

test('complete structured identity rejects a conflicting set even when the title repeats the query set',()=>{
 const q=parseTcgQuery('Radiant Charizard Crown Zenith 020/159');
 const item={id:'set-conflict',title:'Radiant Charizard Crown Zenith 020/159'};
 const identity={...a.identity,set:'Pokemon GO'};
 assert.equal(matchesTcgListing(item,identity,q),false);
});

test('complete structured identity rejects a conflicting language even when the title repeats the query language',()=>{
 const q=parseTcgQuery('Radiant Charizard English 020/159');
 const item={id:'language-conflict',title:'Radiant Charizard English 020/159'};
 const identity={...a.identity,language:'Japanese'};
 assert.equal(matchesTcgListing(item,identity,q),false);
});

test('complete structured identity rejects a conflicting print variant even when the title repeats the query variant',()=>{
 const q=parseTcgQuery('Radiant Charizard Reverse Holo 020/159');
 const item={id:'variant-conflict',title:'Radiant Charizard Reverse Holo 020/159'};
 const identity={...a.identity,variant:'Holo'};
 assert.equal(matchesTcgListing(item,identity,q),false);
});

test('equivalent Pokemon TCG set era prefixes share one market identity',()=>{
 const base={cardName:'Radiant Charizard',number:'020/159',language:'English',variant:'Radiant Holo',categoryId:'183454',gradingStatus:'Graded',grader:'PSA',grade:'10'};
 const abbreviated={...base,set:'SWSH: Crown Zenith'};
 const expanded={...base,set:'Sword & Shield Crown Zenith'};
 const withPokemonPrefix={...base,set:'Pokemon Sword and Shield Crown Zenith'};
 assert.equal(marketIdentityKey(abbreviated,'USD'),marketIdentityKey(expanded,'USD'));
 assert.equal(marketIdentityKey(expanded,'USD'),marketIdentityKey(withPokemonPrefix,'USD'));
});

test('different Pokemon TCG expansions remain separate market identities',()=>{
 const base={cardName:'Radiant Charizard',number:'020/159',language:'English',variant:'Radiant Holo',categoryId:'183454',gradingStatus:'Graded',grader:'PSA',grade:'10'};
 assert.notEqual(
  marketIdentityKey({...base,set:'Crown Zenith'},'USD'),
  marketIdentityKey({...base,set:'Pokemon GO'},'USD')
 );
});

test('retries transient TCG gateway 503 and succeeds without restarting offset',async()=>{
 const h=harness([{offset:0,status:503},{offset:0,status:503},{offset:0,ids:[1,2],next:null}],12,12);
 const result=await h.getPage(h.state,0);
 assert.equal(h.calls(),3);
 assert.deepEqual(Array.from(result.items,x=>x.id),['1','2']);
 assert.equal(result.nextOffset,null);
});

test('does not automatically retry TCG 429 quota responses',async()=>{
 const h=harness([{offset:0,status:429,error:'rate limited'}],12,12);
 await assert.rejects(()=>h.getPage(h.state,0),/rate limited|Request failed/);
 assert.equal(h.calls(),1);
});

test('vehicle and auto-parts searches keep their original query and filters outside TCG normalization',async()=>{
 let captured;
 const api=createResearch({
  browseGet:async path=>{captured=new URL(path,'https://api.ebay.com');return {total:1,itemSummaries:[{id:'vehicle-1'}]};},
  shapeSummary:x=>x,ApiError:Error,marketIds:new Set(['EBAY_US'])
 });
 const url=new URL('http://localhost/api/research?q=Kawasaki+Z125+Pro+2017+brake+lever&market=EBAY_US&categoryId=33559&limit=12&cap=100&offset=0&sort=price&minPrice=10&maxPrice=80&condition=NEW');
 const data=await api.search(url);
 assert.equal(captured.searchParams.get('q'),'Kawasaki Z125 Pro 2017 brake lever');
 assert.equal(captured.searchParams.get('category_ids'),'33559');
 assert.equal(captured.searchParams.get('sort'),'price');
 assert.deepEqual(new Set(captured.searchParams.get('filter').split(',')),new Set(['conditions:{NEW}','price:[10..80]']));
 assert.equal(captured.searchParams.has('tcg'),false);
 assert.equal(data.items.length,1);
 assert.equal(data.total,1);
});

test('exact card market searches all bounded query variants and includes more than ten exact samples',async()=>{
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 const source=server.slice(server.indexOf('async function exactCardMarketSearch('),server.indexOf('function sameTcgMarketIdentity('));
 const target={cardName:'Radiant Charizard',set:'Crown Zenith',number:'020/159',language:'English',variant:'Radiant Holo',categoryId:'183454'};
 const calls=[];let detailCalls=0;
 const api=vm.runInNewContext(source+'\nexactCardMarketSearch',{
  ApiError:Error,MIN_MARKET_SAMPLE,medianSummary,validMarketPrice,marketIdentityKey,listingKind,listingKey,IDENTITY_FIELDS,GRADING_COMPANIES,known,identityField,marketIds:new Set(['EBAY_US']),
  strictIdentityMissing:x=>['cardName','set','number','language','variant','categoryId'].filter(k=>!x[k]),
  strictCardIdentity:x=>x.identity,
  strictIdentityMatches:(a,b)=>['cardName','set','number','language','variant','categoryId'].every(k=>String(a[k]).toLowerCase()===String(b[k]).toLowerCase()),
  exactNormalize:x=>String(x??'').toLowerCase().replace(/[^a-z0-9]/g,''),
  searchItems:async({query,limit})=>{
   calls.push({query,limit});
   const base=(calls.length-1)*20;
   return {items:Array.from({length:20},(_,i)=>({id:String(base+i+1),title:'Radiant Charizard 020/159 Crown Zenith PSA 10',identity:{...target,gradingStatus:'Graded',grader:'PSA',grade:'10'},localizedAspects:[{name:'Card name',value:['Radiant Charizard']},{name:'Set',value:['Crown Zenith']},{name:'Card number',value:['020/159']},{name:'Language',value:['English']},{name:'Variant',value:['Radiant Holo']}],price:{value:String(base+i+1),currency:'USD'},buyingOptions:['FIXED_PRICE']}))};
  },
  listing:async({id})=>{detailCalls++;return {id,title:'Radiant Charizard 020/159 Crown Zenith PSA 10',identity:{...target,gradingStatus:'Graded',grader:'PSA',grade:'10'},price:{value:String(Number(id)),currency:'USD'},buyingOptions:['FIXED_PRICE']};}
 });
 const params=new URLSearchParams({...target,gradeGroup:'graded',grader:'PSA',grade:'10',currency:'USD'});
 const result=await api(params);
 assert.equal(calls.length,2);
 assert.ok(calls.every(call=>call.limit===20));
 assert.equal(result.active.searchedCandidates,40);
 assert.equal(result.active.queryCount,2);
 assert.equal(result.active.items.length,40);
 assert.equal(result.active.median.sampleSize,40);
 assert.equal(result.active.median.value,'20.50');
 assert.equal(detailCalls,0);
});

test('browser snapshot persists across reload, matches full filters, expires and excludes images',()=>{
 const storage=new Map();
 let time=1000000;
 const cacheCode=client.slice(client.indexOf('const RESEARCH_CACHE_KEY'),client.indexOf('function apiErrorMessage'));
 const cache=()=>vm.runInNewContext(cacheCode+'\n({read:readResearchSnapshot,save:saveResearchSnapshot})',{
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}, URLSearchParams,
  Date:{now:()=>time}
 });
 const state={params:new URLSearchParams('q=Radiant+Charizard&grade=10&market=EBAY_US')};
 cache().save(state,{items:[{id:'1'}],nextOffset:24,total:44});
 const restored=cache().read(state);
 assert.equal(restored.items[0].id,'1');assert.equal(restored.cachedAt,time);assert.equal(restored.nextOffset,null);
 assert.equal(cache().read({params:new URLSearchParams('q=Radiant+Charizard&grade=9&market=EBAY_US')}),null);
 assert.equal(cache().read({...state,image:'image'}),null);
 time+=2*60*60*1000+1;
 assert.equal(cache().read(state),null);
 cache().save(state,{items:[{id:'1'}]});
 cache().save(state,{items:[]});
 assert.equal(cache().read(state),null);
});

test('mixed Radiant Charizard mock data: separate exact groups, report exclusions and indicative peer prices',async()=>{
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 const code=server.slice(server.indexOf('async function exactActiveMedianForTcg('),server.indexOf('async function enrichListingMetrics('));
 const base={cardName:'Radiant Charizard',set:'Crown Zenith',number:'020/159',language:'English',variant:'Radiant Holo',categoryId:'183454',gradingStatus:'Graded',grader:'PSA',grade:'10'};
 const create=(id,price,patch={},extra={})=>({id:String(id),browseId:'v1|'+id+'|0',title:'Radiant Charizard 020/159',price:{value:price,currency:'USD'},identity:{...base,...patch},detailVerified:true,...extra});
 const entries=[
   create(1,100),create(2,120),create(3,140),
   create(4,60,{grade:'9'}),create(5,80,{grade:'9'}),
   create(6,30,{gradingStatus:'Ungraded',cardCondition:'Near mint'}),
   create(7,9,{gradingStatus:'Ungraded',cardCondition:'Lightly played'}),
   create(8,200,{language:'Japanese'}),create(9,500,{set:'Pokemon GO',number:'011/078'}),
   create(10,1000,{language:''}),create(11,1,{}, {buyingOptions:['AUCTION']}),
   create(12,0),create(13,50,{variant:'Reverse Holo'})
 ];
 const cache=new Map();
 const run=vm.runInNewContext(code+'\nexactActiveMedianForTcg',{
  parseTcgQuery,matchesTcgCandidate,matchesTcgListing,listingKey,URLSearchParams,GRADING_COMPANIES,listingKind,
  strictCardIdentity:item=>item.identity,strictIdentityMissing:x=>['cardName','set','number','language','variant','categoryId'].filter(k=>!x[k]),
  parseTcgTargetIdentity:()=>null,listing:async({id})=>entries.find(x=>x.id===id),
  exactNormalize:x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,''),tcgMarketCache:cache,
  MIN_MARKET_SAMPLE,groupPriceStats,marketIdentityKey,validMarketPrice
 });
 const result=await run(entries,'EBAY_US','183454','Radiant Charizard 020/159');
 assert.equal(result.byItem['v1|1|0'].median.indicativeValue,'120.00');
 assert.equal(result.byItem['v1|1|0'].indicativePeerMedian,'130.00');
 assert.equal(result.byItem['v1|4|0'].median.indicativeValue,'70.00');
 assert.equal(result.byItem['v1|6|0'].median.indicativeValue,'30.00');
 assert.equal(result.byItem['v1|7|0'].median.indicativeValue,'9.00');
 assert.equal(result.byItem['v1|8|0'].median.indicativeValue,'200.00');
 assert.equal(result.byItem['v1|13|0'].median.indicativeValue,'50.00');
 assert.ok(!result.displayItemIds.includes('v1|9|0'));
 assert.equal(result.byItem['v1|10|0'].status,'identity-incomplete');
 assert.ok(result.byItem['v1|10|0'].missing.includes('language'));
 assert.equal(result.byItem['v1|11|0'].reason,'Auction excluded');
 assert.equal(result.byItem['v1|12|0'].reason,'Invalid price or currency');
 assert.equal(result.active.sampleSize,9);
 assert.equal(result.sold.available,false);
 assert.equal(result.ready,false);
});


test('TCG market groups accumulate matching listings across pagination requests',async()=>{
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 const source=server.slice(server.indexOf('async function exactActiveMedianForTcg('),server.indexOf('async function enrichListingMetrics('));
 const identity={cardName:'Pikachu',set:'30th Celebration',number:'023/128',language:'English',variant:'Holo',categoryId:'183454',gradingStatus:'Ungraded',cardCondition:'Near mint'};
 const entries=[1,2,3,4].map((id)=>({
  id:String(id),browseId:'v1|'+id+'|0',title:'Pikachu 023/128 30th Celebration Holo',
  price:{value:String(id),currency:'USD'},identity,detailVerified:true,
 }));
 const cache=new Map();
 const run=vm.runInNewContext(source+'\nexactActiveMedianForTcg',{
  URLSearchParams,parseTcgQuery,matchesTcgCandidate,matchesTcgListing,listingKey,URLSearchParams,GRADING_COMPANIES,listingKind,
  strictCardIdentity:item=>item.identity,strictIdentityMissing:x=>[],
  parseTcgTargetIdentity:()=>null,listing:async({id})=>entries.find(x=>x.id===id),
  exactNormalize:x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,''),
  tcgMarketCache:cache,MIN_MARKET_SAMPLE,groupPriceStats,marketIdentityKey,validMarketPrice
 });
 const first=await run(entries.slice(0,2),'EBAY_US','183454','Pikachu 30th Celebration 023/128','',
  'researchMode=tcg&market=EBAY_US&offset=0&take=12');
 assert.equal(first.groups.length,1);
 assert.equal(first.groups[0].sampleSize,2);
 const second=await run(entries.slice(2),'EBAY_US','183454','Pikachu 30th Celebration 023/128','',
  'researchMode=tcg&market=EBAY_US&offset=24&take=12');
 assert.equal(second.groups.length,1);
 assert.equal(second.groups[0].sampleSize,4);
 assert.deepEqual([...second.groups[0].itemIds].sort(),entries.map(x=>x.browseId).sort());
});
test('actual Browse-call budget pauses sparse scans and preserves continuation',async()=>{
 const h=harness([{offset:0,ids:[1],next:24,calls:25},{offset:24,ids:[2],next:48,calls:25},{offset:48,ids:[3],next:null,calls:5}]);
 const first=await h.getPage(h.state,0);
 assert.equal(h.calls(),2);assert.equal(first.browseCalls,50);assert.equal(first.scanBudgetReached,true);
 assert.equal(h.state.offsets[1],48);
 const second=await h.getPage(h.state,1);assert.equal(second.items.length,1);assert.equal(second.items[0].id,'3');
});
test('local daily budget response is not automatically retried',async()=>{
 const h=harness([{offset:0,status:503,code:'LOCAL_DAILY_BUDGET',error:'Daily budget reached'}]);
 await assert.rejects(()=>h.getPage(h.state,0),/Daily budget reached/);assert.equal(h.calls(),1);
});
test('typing suggestions stays local and shows relevant search history',()=>{
 const code=client.slice(client.indexOf('  function renderSuggestions()'),client.indexOf("  input.addEventListener('input',renderSuggestions)"));
 let shown;const input={value:'Radiant'};
 const render=vm.runInNewContext(code+'\nrenderSuggestions',{input,normalize:v=>v.toLowerCase(),close:()=>{},wrap:{classList:{contains:()=>false}},valid:()=>true,recent:[{value:'Radiant Charizard 020/159'},{value:'Pikachu'}],show:items=>{shown=items;},fetch:()=>{throw Error('Unexpected API request');}});
 render();assert.equal(shown.length,2);assert.equal(shown[0].value,'Radiant Charizard 020/159');assert.equal(shown[1].value,'Radiant');
 input.value='';render();assert.equal(shown.length,2);
});
test('exact card market caps incomplete-summary detail checks without mixing unverified identities',async()=>{
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 const source=server.slice(server.indexOf('async function exactCardMarketSearch('),server.indexOf('function sameTcgMarketIdentity('));
 const target={cardName:'Radiant Charizard',set:'Crown Zenith',number:'020/159',language:'English',variant:'Radiant Holo',categoryId:'183454'};
 const confirmed={...target,gradingStatus:'Graded',grader:'PSA',grade:'10'};
 let searches=0,details=0;
 const api=vm.runInNewContext(source+'\nexactCardMarketSearch',{
 ApiError:Error,MIN_MARKET_SAMPLE,medianSummary,validMarketPrice,marketIdentityKey,listingKind,listingKey,IDENTITY_FIELDS,GRADING_COMPANIES,known,identityField,marketIds:new Set(['EBAY_US']),
 strictIdentityMissing:x=>Object.keys(target).filter(k=>!x[k]),strictCardIdentity:x=>x.identity,
 strictIdentityMatches:(a,b)=>Object.keys(target).every(k=>a[k]===b[k]),exactNormalize:x=>String(x??'').toLowerCase().replace(/[^a-z0-9]/g,''),
 searchItems:async()=>{const base=searches++*20;return {items:Array.from({length:20},(_,i)=>({id:String(base+i+1),title:'Radiant Charizard 020/159 PSA 10',identity:{},price:{value:'10',currency:'USD'}}))};},
 listing:async({id})=>{details++;return {id,identity:confirmed,price:{value:'10',currency:'USD'},buyingOptions:['FIXED_PRICE']};}
 });
 const result=await api(new URLSearchParams({...target,gradeGroup:'graded',grader:'PSA',grade:'10',currency:'USD'}));
 assert.equal(searches,2);assert.equal(details,8);assert.equal(result.active.searchedCandidates,40);
 assert.equal(result.active.uncheckedByBudget,32);assert.equal(result.active.detailChecks,8);assert.equal(result.active.median.sampleSize,8);
});


test('quota exhaustion returns only a timestamped matching browser snapshot, never retries',async()=>{
 const cached={items:[{id:'old'}],cachedAt:12345,nextOffset:null,total:null};
 const h=harness([{offset:0,status:429,error:'quota exhausted'}],12,48,cached);
 const result=await h.getPage(h.state,0);assert.equal(result.cachedAt,12345);assert.equal(result.items[0].id,'old');assert.equal(h.calls(),1);
});
test('network failure after bounded retries can recover matching local snapshot',async()=>{
 const cached={items:[{id:'old'}],cachedAt:12345,nextOffset:null,total:null};
 const h=harness(Array.from({length:4},()=>({offset:0,throw:true})),12,48,cached);
 const result=await h.getPage(h.state,0);assert.equal(result.cachedAt,12345);assert.equal(h.calls(),4);
});


test('server deadline and full queue are not retried automatically',async()=>{
 for(const status of [504,503]){
  const h=harness([{offset:0,status,code:status===504?'REQUEST_TIMEOUT':'SERVER_BUSY',error:'Try again'}]);
  await assert.rejects(()=>h.getPage(h.state,0),/Try again/);assert.equal(h.calls(),1);
 }
});
test('deadline after a completed batch preserves its results and continuation',async()=>{
 const h=harness([{offset:0,ids:[1,2],next:24},{offset:24,status:504,code:'REQUEST_TIMEOUT',error:'Try again'}]);
 const result=await h.getPage(h.state,0);assert.equal(result.items.length,2);assert.equal(result.nextOffset,24);
 assert.equal(result.detailFailures,1);assert.equal(h.calls(),2);assert.equal(h.state.offsets[1],24);
});
test('cancelled page does not start new requests or show old snapshots',async()=>{
 const h=harness([],12,48,{items:[{id:'old'}],cachedAt:12345});
 const controller=new AbortController();h.state.signal=controller.signal;controller.abort();
 await assert.rejects(()=>h.getPage(h.state,0),{name:'AbortError'});assert.equal(h.calls(),0);
});
test('invalid success payload never displays false empty results',async()=>{
 const h=harness(Array.from({length:4},()=>({offset:0,invalid:true})));
 await assert.rejects(()=>h.getPage(h.state,0),/Invalid search response/);assert.equal(h.state.pages.size,0);
});
