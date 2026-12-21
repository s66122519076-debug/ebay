import test from 'node:test';
import assert from 'node:assert/strict';
import {extractAutomotiveIdentity,matchesAutomotiveIdentity,automotiveMarketSummary} from '../automotive-market.mjs';

const source={
 id:'235319197795',
 title:'LED Black Tail Lights For Nissan Sentra 2020-2024 Animation Rear Lamps',
 categoryId:'33559',price:{value:'285.99',currency:'USD'},
 localizedAspects:[{name:'Brand',value:'Unbranded'},{name:'Placement on Vehicle',value:'Rear'}]
};
const peer=(id,title,price,aspects=[])=>({id,title,price:{value:String(price),currency:'USD'},localizedAspects:aspects});
test('extracts make, model, model-year range and part type from a listing title',()=>{
 const identity=extractAutomotiveIdentity(source);
 assert.equal(identity.make,'Nissan');
 assert.equal(identity.model,'Sentra');
 assert.deepEqual(identity.years,[2020,2021,2022,2023,2024]);
 assert.equal(identity.type,'Tail Lights');
 assert.equal(identity.complete,true);
});
test('matches only same make, model, compatible year and part type',()=>{
 const target=extractAutomotiveIdentity(source);
 assert.equal(matchesAutomotiveIdentity(peer('1','LED Tail Lights for Nissan Sentra 2021-2022 Rear Lamps',180),target),true);
 assert.equal(matchesAutomotiveIdentity(peer('2','LED Tail Lights for Nissan Altima 2021-2022',180),target),false);
 assert.equal(matchesAutomotiveIdentity(peer('3','LED Tail Lights for Toyota Sentra 2021-2022',180),target),false);
 assert.equal(matchesAutomotiveIdentity(peer('4','LED Headlights for Nissan Sentra 2021-2022',180),target),false);
 assert.equal(matchesAutomotiveIdentity(peer('5','LED Tail Lights for Nissan Sentra 2015-2019',180),target),false);
});
test('does not calculate a median from unrelated products or include the source listing',()=>{
 const candidates=[
  peer('235319197795','LED Black Tail Lights For Nissan Sentra 2020-2024',285.99),
  peer('1','LED Tail Lights for Nissan Sentra 2021-2022',100),
  peer('2','LED Tail Lights for Nissan Sentra 2020-2024',120),
  peer('3','LED Tail Lights for Nissan Sentra 2020-2024',140),
  peer('4','LED Tail Lights for Nissan Sentra 2020-2024',160),
  peer('5','LED Tail Lights for Nissan Sentra 2020-2024',180),
  peer('6','LED Headlights for Nissan Sentra 2020-2024',50),
 ];
 const result=automotiveMarketSummary(source,candidates);
 assert.equal(result.active.items.length,5);
 assert.equal(result.active.median.observedMedian,'140.00');
 assert.equal(result.active.median.status,'ready');
 assert.equal(result.sold.available,false);
});
test('refuses a market median when vehicle or part identity is incomplete',()=>{
 const incomplete={id:'x',title:'LED Tail Lights 2020-2024',price:{value:'100',currency:'USD'}};
 const result=automotiveMarketSummary(incomplete,[peer('1','LED Tail Lights 2020-2024',80)]);
 assert.equal(result.ready,false);
 assert.equal(result.active.median,null);
 assert.match(result.reason,/make, model and part type/);
});
test('keeps different currencies out of the same sample',()=>{
 const target=extractAutomotiveIdentity(source);
 const candidate=peer('1','LED Tail Lights for Nissan Sentra 2021-2022',100);
 candidate.price.currency='GBP';
 assert.equal(matchesAutomotiveIdentity(candidate,target),false);
});
test('recognizes one-word Taillights titles and extracts Nissan Sentra fitment years',()=>{
 const listing={id:'source',title:'High Quality: Taillights For Nissan Sentra 2020-2022, Premium LEDs',price:{value:'200',currency:'USD'}};
 const identity=extractAutomotiveIdentity(listing);
 assert.equal(identity.make,'Nissan');
 assert.equal(identity.model,'Sentra');
 assert.deepEqual(identity.years,[2020,2021,2022]);
 assert.equal(identity.type,'Tail Lights');
 assert.equal(identity.complete,true);
});

test('related listings stay visible while exact matches alone feed the market median',()=>{
 const exact=peer('exact','LED Tail Lights for Nissan Sentra 2021-2022 Rear Lamps',180);
 const similar=peer('similar','LED Tail Lights for Nissan Altima 2021-2022',160);
 const other=peer('other','LED Headlights for Nissan Sentra 2021-2022',140);
 const result=automotiveMarketSummary(source,[source,exact,similar,other]);
 assert.deepEqual(result.related.items.map(x=>x.id),['exact','similar','other']);
 assert.deepEqual(result.active.items.map(x=>x.id),['exact']);
 assert.equal(result.active.median.sampleSize,1);
});

test('does not use OEM-like title text as a required market matching key',()=>{
 const listing={id:'source-oem',title:'LED Tail Lights For Nissan Sentra 2020-2024 OEM WD-0167A-S',price:{value:'200',currency:'USD'}};
 const identity=extractAutomotiveIdentity(listing);
 const candidate=peer('peer-no-oem','LED Tail Lights for Nissan Sentra 2021-2022 Rear Lamps',180);
 assert.equal(identity.complete,true);
 assert.equal(matchesAutomotiveIdentity(candidate,identity),true);
 assert.equal(Object.hasOwn(identity,'oem'),false);
});
