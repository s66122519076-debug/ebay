import test from 'node:test';
import assert from 'node:assert/strict';
import { medianSummary, sampleConfidence, marketIdentityKey, identityField, cardVariantKey, groupPriceStats } from '../market-intelligence.mjs';
const item=(id,value,currency='USD',extra={})=>({id:String(id),price:{value,currency},...extra});
const sample=values=>values.map((v,i)=>item(i+1,v));
test('minimum 5 listings; 1-4 cannot produce a market median',()=>{
 for(let n=0;n<5;n++){const s=medianSummary(sample([10,20,30,40].slice(0,n)),'USD');assert.equal(s.value,null);assert.equal(s.sampleSize,n);assert.equal(s.confidence,'insufficient');}
 assert.equal(medianSummary(sample([10,20,30,40,50]),'USD').value,'30.00');
});
test('odd and even medians are correct independent of input order',()=>{
 assert.equal(medianSummary(sample([70,10,30,50,20,40]),'USD').value,'35.00');
 assert.equal(medianSummary(sample([1000,20,15,10,25]),'USD').value,'20.00');
});
test('confidence thresholds describe sample size only',()=>{
 for(const [n,expected] of [[0,'insufficient'],[4,'insufficient'],[5,'low'],[9,'low'],[10,'medium'],[29,'medium'],[30,'higher']])assert.equal(sampleConfidence(n),expected);
});
test('price filters exclude mixed currencies, auction bids, invalid prices and duplicate listing IDs',()=>{
 const prices=[...sample([10,20,30,40,50]),item(1,10),item(7,100,'EUR'),item(8,0),item(9,-2),item(10,'NaN'),item(11,999,'USD',{buyingOptions:['AUCTION']}),item(12,'')];
 const result=medianSummary(prices,'USD');assert.equal(result.sampleSize,5);assert.equal(result.value,'30.00');assert.equal(result.min,'10.00');assert.equal(result.max,'50.00');
});
test('peer comparison excludes the listing itself and needs 5 other listings',()=>{
 const five=groupPriceStats(sample([10,20,30,40,50]),'USD');assert.equal(five.median.value,'30.00');assert.equal(five.peerCount,4);assert.equal(Object.keys(five.peerMedians).length,0);
 const six=groupPriceStats(sample([10,20,30,40,50,1000]),'USD');assert.equal(six.median.value,'35.00');assert.equal(six.peerCount,5);assert.equal(six.peerMedians['6'],'30.00');assert.equal(six.peerMedians['1'],'40.00');
});
test('normalized card numbers join padded copies but not different denominators or languages',()=>{
 const base={cardName:'Radiant Charizard',set:'Crown Zenith',number:'020/159',language:'English',variant:'Holo, Full Art',categoryId:'183454',gradingStatus:'Graded',grader:'PSA',grade:'10'};
 const key=marketIdentityKey(base,'USD');
 assert.equal(key,marketIdentityKey({...base,number:'20/159',variant:'Full Art, Holo',grade:'10.0'},'USD'));
 for(const patch of [{number:'020/165'},{number:'201/59'},{language:'Japanese'},{grader:'CGC'},{grade:'9'},{variant:'Reverse Holo'},{set:'Pokemon GO'},{cardName:'Pikachu'}]) assert.notEqual(key,marketIdentityKey({...base,...patch},'USD'));
 assert.notEqual(key,marketIdentityKey(base,'EUR'));
 assert.notEqual(marketIdentityKey({...base,gradingStatus:'Ungraded',cardCondition:'Near mint'},'USD'),marketIdentityKey({...base,gradingStatus:'Ungraded',cardCondition:'Lightly played'},'USD'));
 assert.equal(identityField('number','TG01/TG30'),'tg1/tg30');
});
test('non-Latin names remain distinct in group identity',()=>{
 assert.notEqual(marketIdentityKey({cardName:'ピカチュウ'},'USD'),marketIdentityKey({cardName:'リザードン'},'USD'));
});

test('radiant finish synonyms merge only without special print modifiers',()=>{
 const base={cardName:'Radiant Charizard',variant:'Holo'};
 assert.equal(cardVariantKey(base),cardVariantKey({...base,variant:'Radiant Rare Holo 160 HP'}));
 assert.notEqual(cardVariantKey(base),cardVariantKey({...base,variant:'Holo, Asia Gym'}));
 assert.notEqual(cardVariantKey(base),cardVariantKey({...base,variant:'Reverse Holo'}));
});

test('set series prefixes do not split an identical expansion',()=>{
 const base={cardName:'Radiant Charizard',set:'SWSH: Crown Zenith',number:'020/159',language:'English',variant:'Holo',categoryId:'183454',gradingStatus:'Ungraded',cardCondition:'Near mint'};
 const alias={...base,set:'Crown Zenith',variant:'Radiant Holo'};
 assert.equal(marketIdentityKey(base,'USD'),marketIdentityKey(alias,'USD'));
 assert.notEqual(marketIdentityKey(base,'USD'),marketIdentityKey({...alias,set:'Pokemon GO'},'USD'));
 assert.notEqual(marketIdentityKey(base,'USD'),marketIdentityKey({...alias,variant:'Holo, Asia Gym'},'USD'));
});

test('one through four exact listings have an indicative median, never reliable readiness',()=>{
 for(const [values,expected] of [[[120],'120.00'],[[100,140],'120.00'],[[90,120,200],'120.00'],[[80,100,140,200],'120.00']]){
  const m=medianSummary(sample(values),'USD');
  assert.equal(m.value,null);assert.equal(m.indicativeValue,expected);
  assert.equal(m.sampleSize,values.length);assert.equal(m.status,'insufficient-sample');
 }
 assert.equal(medianSummary([],'USD').indicativeValue,null);
 assert.equal(medianSummary(sample([80,100,120,140,200]),'USD').indicativeValue,null);
});
test('indicative peers exclude the item itself and are unavailable when alone',()=>{
 const one=groupPriceStats(sample([120]),'USD');
 assert.equal(one.peerCount,0);assert.equal(Object.keys(one.indicativePeerMedians).length,0);
 const three=groupPriceStats(sample([100,120,200]),'USD');
 assert.equal(three.peerCount,2);
 assert.deepEqual({...three.indicativePeerMedians},{1:'160.00',2:'150.00',3:'110.00'});
 assert.equal(Object.keys(three.peerMedians).length,0);
});
test('base sets and generic promos do not collide across different series',()=>{
 assert.equal(identityField('set','SWSH'),identityField('set','Sword & Shield Base Set'));
 assert.equal(identityField('set','SM: Base Set'),identityField('set','Sun & Moon'));
 assert.notEqual(identityField('set','SM Base Set'),identityField('set','SWSH Base Set'));
 assert.notEqual(identityField('set','SM Promos'),identityField('set','XY Promos'));
 assert.equal(identityField('set','XY: Evolutions'),'evolutions');
 assert.equal(identityField('set','SMash'),'smash');
});
test('price data must be decimal amounts with matching currency',()=>{
 const entries=[item(1,'120.00'),item(2,true),item(3,'0x20'),item(4,'1e3'),item(5,[]),item(6,0),item(7,'120.00','EUR')];
 const result=medianSummary(entries,'USD');
 assert.equal(result.sampleSize,1);assert.equal(result.indicativeValue,'120.00');
});

test('explicit known numbered set codes match their expansion and do not erase unrelated numbers',()=>{
 for(const x of ['SWSH12: Sword & Shield - Silver Tempest','Pokemon Sword & Shield Silver Tempest','Silver Tempest','SIT'])assert.equal(identityField('set',x),'silver tempest');
 assert.notEqual(identityField('set','SWSH11 Silver Tempest'),'silver tempest');
 assert.notEqual(identityField('set','SWSH12.5 Crown Zenith'),'silver tempest');
});
