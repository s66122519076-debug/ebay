import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const client = readFileSync(new URL('../client.js',import.meta.url),'utf8');
test('market group display keeps actual and indicative prices distinct and never invents a median',()=>{
 const source=client.slice(client.indexOf('function marketConfidenceLabel('),client.indexOf('function renderMarketGroup('));
 const display=vm.runInNewContext(source+'\nmarketGroupText');
 const a=display({identityLabel:'Radiant Charizard 020/159 PSA 10',sampleSize:7,median:{value:'100.00',currency:'USD',confidence:'low'}});
 assert.equal(a.price,'100.00 USD');assert.match(a.meta,/n=7/);assert.equal(a.indicative,false);
 const b=display({identityLabel:'Radiant Charizard 011/078 PSA 9',median:{sampleSize:2,indicativeValue:'22.00',currency:'GBP'}});
 assert.equal(b.price,'22.00 GBP');assert.equal(b.indicative,true);assert.match(b.meta,/Indicative.*n=2/);assert.notEqual(a.name,b.name);
 const c=display({identityLabel:'Incomplete card',median:{value:null}});
 assert.equal(c.price,'—');assert.match(c.meta,/No valid price/);
});
test('shareable search filters explicitly preserve All products and TCG modes',()=>{
 const source=client.slice(client.indexOf('  function navigationFilters()'),client.indexOf('  async function restoreNavigationFilters'));
 const field=value=>({value});
 const globals={URLSearchParams,researchMode:'all',categoryIdInput:field(''),conditionFilter:field(''),sortOrder:field('BEST_MATCH'),minPriceInput:field(''),maxPriceInput:field(''),perPage:{select:field('12')},maxResults:{select:field('120')},cardCategory:{select:field('183454')},custom:field(''),cardType:{select:field('2750')},descriptorSelects:{grade:field('10')}};
 const context=vm.createContext(globals);
 const run=vm.runInContext(source+'\nnavigationFilters',context);
 assert.equal(new URLSearchParams(run()).get('mode'),'all');
 context.researchMode='tcg';
 const filters=new URLSearchParams(run());assert.equal(filters.get('mode'),'tcg');assert.equal(filters.get('d_grade'),'10');
});
test('price display exposes additional exact groups instead of cutting them off',()=>{
 assert.match(client,/for\(const group of matching\.slice\(4\)\)rest\.append\(renderMarketGroup\(group\)\)/);
 assert.match(client,/ไม่มีข้อมูลราคาขายสำเร็จที่ตรวจสอบได้/);
});

test('compact market card displays one clear price and moves statistical details into expandable audit',()=>{
 const source=client.slice(client.indexOf('function marketConfidenceLabel('),client.indexOf('function renderDiscoveryCards('));
 const element=(tag,text='',className='')=>({tag,text,className,children:[],dataset:{},append(...nodes){this.children.push(...nodes);}});
 const run=vm.runInNewContext(source+'\nrenderMarketGroup',{element,secureUrl:()=>'',formatTime:x=>x,money:p=>p.value});
 const row=run({identity:{cardName:'Lugia V',number:'186/195',set:'Silver Tempest',language:'English',gradingStatus:'Graded',grader:'PSA',grade:'10'},median:{sampleSize:1,indicativeValue:'996.55',currency:'USD',priceConfidence:'Low',q1:'996.55',q3:'996.55'}});
 const audit=row.children.find(x=>x.tag==='details');
 assert.ok(audit);assert.ok(row.children.some(x=>x.text.includes('ราคาตั้งขายที่พบ (1 รายการ)')));
 assert.ok(!row.children.some(x=>x.tag!=='details'&&x.text.includes('Q1/Q3')));
 assert.ok(audit.children.some(x=>x.text.includes('Q1/Q3')));
 assert.ok(audit.children.some(x=>x.text.includes('Sold Data Unavailable')));
 assert.ok(!row.children.some(x=>x.tag!=='details'&&x.text.includes('Sold Data Unavailable')));
});
