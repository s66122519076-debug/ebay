import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {extractTcgIdentity,extractGrading,identityMissing,listingKind,IDENTITY_FIELDS,GRADING_COMPANIES,known} from '../tcg-identity.mjs';
import {parseTcgQuery,upstreamTcgQuery,matchesTcgCandidate,matchesTcgListing,listingKey} from '../tcg-search.mjs';
import {marketIdentityKey,canonicalCardIdentityKey,medianSummary,groupPriceStats,validMarketPrice,identityField,MIN_MARKET_SAMPLE} from '../market-intelligence.mjs';
const create=(id,price,overrides={},titleExtra='',extra={})=>{
 const fields={Game:'Pokémon','Card Name':'Pikachu','Set':'151','Card Number':'173/165',Language:'English',Variant:'Illustration Rare',Finish:'Holo','Professional Grader':'PSA',Grade:'10',Edition:'Unlimited',...overrides};
 const title=[fields.Game,fields['Card Name'],fields.Set,fields['Card Number'],fields.Language,fields.Variant,fields.Finish,fields.Edition,fields['Professional Grader'],fields.Grade,titleExtra].filter(Boolean).join(' ');
 return {id:String(id),browseId:`v1|${id}|0`,title,categoryId:'183454',price:{value:String(price),currency:'USD'},buyingOptions:['FIXED_PRICE'],conditionId:fields['Professional Grader']?'2750':'4000',localizedAspects:Object.entries(fields).filter(([,v])=>v).map(([name,value])=>({name,value})),...extra};
};
const identity=item=>extractTcgIdentity(item,'183454');
const key=item=>marketIdentityKey(identity(item),'USD');
test('search intent: Thai Pokémon, multilingual aliases, exact number, game and grade',()=>{
 assert.equal(parseTcgQuery('โปเกม่อน').game,'Pokémon');assert.equal(upstreamTcgQuery('โปเกม่อน'),'Pokémon');
 assert.equal(parseTcgQuery('บิกาจู PSA10').tokens[0],'pikachu');
 assert.equal(parseTcgQuery('Pikachu BGS 9.5').grading.grade,'9.5');
 assert.deepEqual(parseTcgQuery('Pikachu 173/165 PSA 10 English').fractions,['173/165']);
 assert.equal(parseTcgQuery('https://www.ebay.com/itm/123456789012').intent,'listing-url');
 for(const game of ['Yu-Gi-Oh!','Magic: The Gathering','One Piece','Digimon','Dragon Ball','Lorcana'])assert.equal(parseTcgQuery(game).game,game);
});
test('canonical key separates game, set, set code, number, rarity, edition, printing, language, finish, and promotion',()=>{
 const a=create(1,100);const base=identity(a);assert.deepEqual(identityMissing(base),[]);
 for(const [field,value] of Object.entries({game:'One Piece',set:'Other set',setCode:'OP01',number:'174/165',rarity:'Rare',variant:'Alternate Art',finish:'Reverse Holo',edition:'1st Edition',printing:'2023',language:'Japanese',promotionalStatus:'Promo',specialAttributes:'Staff'}))assert.notEqual(canonicalCardIdentityKey(base),canonicalCardIdentityKey({...base,[field]:value}),field);
 assert.notEqual(key(a),key(create(2,10,{Grade:'9'})));
 assert.notEqual(key(a),key(create(2,10,{'Professional Grader':'TAG'})));
 assert.notEqual(key(a),key(create(2,10,{Edition:''})));
});
test('grading rejects speculative, inconsistent or mixed evidence',()=>{
 for(const title of ['Pikachu PSA 10?','Pikachu PSA 10 Candidate','Potential PSA 10 Pikachu','Pikachu PSA Ready']){
  const g=extractGrading({title});assert.notEqual(g.status,'Graded',title);assert.equal(g.grade,'');
 }
 const bad=create(2,100,{Grade:'9'},'',{title:'Pokémon Pikachu 151 173/165 English Illustration Rare Holo Unlimited PSA 10'});
 assert.ok(identity(bad).conflicts.length);assert.equal(matchesTcgListing(bad,identity(bad),parseTcgQuery('Pikachu PSA 10')),false);
 const raw=create(3,5,{'Professional Grader':'',Grade:'','Card Condition':'Near Mint'},'Raw');assert.equal(identity(raw).gradingStatus,'Ungraded');assert.equal(identity(raw).cardCondition,'Near Mint');
 assert.equal(extractGrading({title:'Pikachu raw PSA 10 candidate'}).status,'Ungraded');
});
test('BGS and CGC special designations do not share a price group',()=>{
 const black=create(1,500,{'Professional Grader':'BGS'},'Black Label');const pristine=create(2,100,{'Professional Grader':'BGS'},'Pristine');const unknown=create(3,90,{'Professional Grader':'BGS'});
 assert.equal(identity(black).gradeDesignation,'Black Label');assert.equal(identity(pristine).gradeDesignation,'Pristine');assert.notEqual(key(black),key(pristine));assert.ok(identityMissing(identity(unknown)).includes('Grade designation (10)'));
});
test('candidate validation excludes fake, digital, lots, packs, empty slabs, and unresolved variations',()=>{
 for(const suffix of ['proxy','replica','custom card','counterfeit','digital card','card lot','mystery pack','booster box','sealed','empty slab','grading service','card sleeves','you pick']){
  const item=create(1,3,{},suffix);assert.notEqual(listingKind(item),'Single card',suffix);assert.ok(identityMissing(identity(item)).length,suffix);
 }
 assert.equal(listingKind(create(1,3,{},'',{itemGroupType:'SELLER_DEFINED_VARIATIONS'})),'Unresolved variation');
 assert.equal(listingKind(create(1,3,{},'',{itemGroupType:'SELLER_DEFINED_VARIATIONS',browseId:'v1|1|123'})),'Single card');
});
test('different language, set, name, and print conflicts cannot join calculation',()=>{
 const a=create(1,100,{},'',{title:'Pokémon Pikachu 151 173/165 Japanese Illustration Rare Holo PSA 10'});assert.ok(identity(a).conflicts.some(c=>c.includes('Language')));
 const b=create(2,100,{},'',{title:'Pokémon Pikachu 151 173/165 English Illustration Rare Reverse Holo PSA 10'});assert.ok(identity(b).conflicts.some(c=>c.includes('Finish')));
 const c=create(3,100,{},'',{title:'Pokémon Charizard 151 173/165 English Illustration Rare Holo PSA 10'});assert.ok(identity(c).conflicts.some(c=>c.includes('name')));
 const d=create(4,100,{},'',{title:'Pokémon Pikachu 151 174/165 English Illustration Rare Holo PSA 10'});assert.ok(identity(d).conflicts.some(c=>c.includes('number')));
});
test('a single observed active price is visible, sold not invented; IQR flags without removing a price',()=>{
 const x=medianSummary([create(1,42)],'USD');assert.equal(x.observedMedian,'42.00');assert.equal(x.indicativeValue,'42.00');assert.equal(x.value,null);assert.equal(x.priceConfidence,'Low');
 const items=[10,11,12,13,1000].map((p,i)=>create(i+1,p));const m=medianSummary(items,'USD');assert.equal(m.value,'12.00');assert.equal(m.q1,'11.00');assert.equal(m.q3,'13.00');assert.equal(m.outliers.before,5);assert.equal(m.outliers.after,5);assert.equal(m.outliers.flagged.length,1);assert.equal(m.shippingIncluded.sampleSize,0);assert.equal(m.priceTrend,null);
 const withShip=medianSummary([create(1,10,{},'',{shipping:{currency:'USD',value:'5'}}),create(2,20,{},'',{shipping:{currency:'EUR',value:'2'}})],'USD');assert.equal(withShip.shippingIncluded.median,'15.00');assert.equal(withShip.shippingIncluded.sampleSize,1);
});
// Integration: execute the real production accumulator with the real parser,
// identity and statistics modules. Only transport is stubbed, never live API.
function pipeline(){const source=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');const code=source.slice(source.indexOf('async function exactActiveMedianForTcg('),source.indexOf('async function enrichListingMetrics('));const cache=new Map();const run=vm.runInNewContext(code+'\nexactActiveMedianForTcg',{parseTcgQuery,matchesTcgCandidate,matchesTcgListing,listingKey,URLSearchParams,GRADING_COMPANIES,listingKind,strictCardIdentity:identity,strictIdentityMissing:identityMissing,parseTcgTargetIdentity:()=>null,listing:async()=>{throw Error('Unexpected detail call')},exactNormalize:x=>String(x||'').toLowerCase().replace(/\W/g,''),tcgMarketCache:cache,MIN_MARKET_SAMPLE,groupPriceStats,marketIdentityKey,validMarketPrice});return run;}
test('production pipeline never pools exact groups even for a broad keyword or one-grade search',async()=>{
 const raw=create(6,15,{'Professional Grader':'',Grade:'','Card Condition':'Near Mint'},'Raw');
 const items=[create(1,90),create(2,110),create(3,30,{Grade:'9'}),create(4,500,{Language:'Japanese'}),create(5,40,{Set:'Other set','Card Number':'1/100'}),raw,create(7,1000,{},'PSA 10 Candidate'),create(8,1,{},'proxy'),create(9,600,{Edition:'1st Edition'}),create(10,400,{'Professional Grader':'BGS',Grade:'9.5'})].map(i=>({...i,detailVerified:true}));
 for(const q of ['Pokémon','Pikachu','Pikachu PSA 10','Pikachu PSA 9','Pikachu 173/165','Pikachu 173/165 PSA 10 English','Pikachu BGS 9.5']){
  const run=pipeline();const result=await run(items,'EBAY_US','183454',q);assert.equal(result.active.median,null,q);assert.equal(result.sold.available,false,q);assert.ok(!result.comparisonItemIds.includes(items[6].browseId),q);assert.ok(!result.comparisonItemIds.includes(items[7].browseId),q);
  for(const group of result.groups){assert.equal(new Set(group.itemIds.map(id=>key(items.find(i=>i.browseId===id)))).size,1,q);assert.ok(group.samples.length>0);}
  if(q==='Pikachu PSA 10'){assert.equal(result.groups.length,4);assert.equal(result.byItem[items[0].browseId].median.observedMedian,'100.00');}
  if(q==='Pikachu PSA 9')assert.equal(result.groups.length,1);
  if(q==='Pikachu 173/165 PSA 10 English')assert.equal(result.groups.length,2);
 }
});
test('pagination accumulates only matching-group evidence and preserves distinct medians',async()=>{
 const run=pipeline();const a=create(1,10,{},'',{detailVerified:true}),b=create(2,20,{},'',{detailVerified:true}),c=create(3,100,{Grade:'9'},'',{detailVerified:true});
 await run([a],'EBAY_US','183454','Pikachu', '', 'q=Pikachu&sort=BEST_MATCH&offset=0');
 const res=await run([b,c],'EBAY_US','183454','Pikachu','','q=Pikachu&sort=BEST_MATCH&offset=12');assert.equal(res.groups.length,2);assert.equal(res.byItem[a.browseId].median.observedMedian,'15.00');assert.equal(res.byItem[c.browseId].median.observedMedian,'100.00');assert.equal(res.coverage.screened,3);assert.equal(res.coverage.complete,false);
});
test('Mewtwo EX 151 and Radiant Charizard numbered queries isolate target prints',()=>{
 const mew=create(1,100,{'Card Name':'Mewtwo EX','Card Number':'151/165',Set:'151'});assert.ok(matchesTcgListing(mew,identity(mew),parseTcgQuery('Mewtwo EX 151 PSA 10')));
 const rad=create(2,100,{'Card Name':'Radiant Charizard','Card Number':'020/159',Set:'Crown Zenith',Variant:'Radiant Holo'});assert.ok(matchesTcgListing(rad,identity(rad),parseTcgQuery('Radiant Charizard 020/159')));
 const other=create(3,100,{'Card Name':'Radiant Charizard','Card Number':'011/078',Set:'Pokemon GO',Variant:'Radiant Holo'});assert.equal(matchesTcgListing(other,identity(other),parseTcgQuery('Radiant Charizard 020/159')),false);
});

test('Silver Tempest verified set aliases and exact English Lugia V 186/195 print join one market group',async()=>{
 const common={Game:'Pokémon','Card Name':'Lugia V','Card Number':'186/195',Language:'English',Edition:'',Variant:'Full Art',Finish:'','Professional Grader':'PSA',Grade:'10'};
 const a=create(101,996.55,{...common,Set:'Pokemon Sword & Shield Silver Tempest'},'Gem Mint');
 const b=create(102,1000,{...common,Set:'Silver Tempest'},'Gem Mint');
 const c=create(103,974,{...common,Set:'SWSH12: Sword & Shield - Silver Tempest',Variant:'Holo, Full Art',Finish:'Holo','Year Manufactured':'2022','Set Code':'SIT'},'Gem Mint');
 const cards=[a,b,c].map(x=>({...x,detailVerified:true}));
 for(const item of cards){assert.equal(identity(item).set,'Silver Tempest');assert.equal(identity(item).setCode,'SWSH12');assert.equal(identity(item).variant,'Alternate Art, Full Art');assert.ok(matchesTcgListing(item,identity(item),parseTcgQuery('Lugia V 186/195 Full Art PSA 10')));assert.deepEqual(identityMissing(identity(item)),[]);}
 assert.equal(key(a),key(b));assert.equal(key(b),key(c));
 const result=await pipeline()(cards,'EBAY_US','183454','Lugia PSA 10');assert.equal(result.groups.length,1);assert.equal(result.groups[0].median.sampleSize,3);assert.equal(result.groups[0].median.observedMedian,'996.55');assert.equal(result.groups[0].median.status,'insufficient-sample');
 for(const patch of [{Language:'Japanese'},{'Card Number':'185/195'},{Grade:'9'},{'Professional Grader':'BGS'},{Edition:'1st Edition'},{Variant:'Reverse Holo'},{Variant:'Full Art, Stamped'},{'Year Manufactured':'2023'},{'Set Code':'SWSH11'},{'Rarity':'Rare Holo'},{'Special Attributes':'Staff'}]){
   assert.notEqual(key(a),key(create(104,10,{...common,Set:'Silver Tempest',...patch})),JSON.stringify(patch));
 }
 assert.notEqual(key(a),key(create(104,10,{...common,Set:'Silver Tempest'},'Signed')));
 assert.notEqual(key(a),key(create(104,10,{...common,Set:'Silver Tempest'},'PSA 10 OC')));
 assert.notEqual(key(a),key(create(104,10,{...common,Set:'Silver Tempest'},'Misprint')));
 assert.notEqual(key(a),key(create(104,10,{...common,Set:'Silver Tempest'},'Pokemon Center stamped')));
});
