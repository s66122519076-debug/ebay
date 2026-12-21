// Test-only upstream simulator. No requests to real eBay are possible in this process.
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const make=(id,price,edits={},suffix='')=>{
 const fields={Game:'Pokémon','Card Name':'Pikachu',Set:'151','Card Number':'173/165',Language:'English',Variant:'Illustration Rare',Finish:'Holo',Edition:'Unlimited','Professional Grader':'PSA',Grade:'10',...edits};
 return {itemId:`v1|${id}|0`,legacyItemId:String(id),title:[fields.Game,fields['Card Name'],fields.Set,fields['Card Number'],fields.Language,fields.Variant,fields.Finish,fields.Edition,fields['Professional Grader'],fields.Grade,suffix].filter(Boolean).join(' '),price:{value:String(price),currency:'USD'},buyingOptions:['FIXED_PRICE'],condition:fields['Professional Grader']?'Graded':'Ungraded',conditionId:fields['Professional Grader']?'2750':'4000',categories:[{categoryId:'183454',categoryName:'CCG Individual Cards'}],leafCategoryIds:['183454'],categoryPath:'Collectible Card Games|CCG Individual Cards',localizedAspects:Object.entries(fields).filter(([,v])=>v).map(([name,value])=>({name,value})),itemWebUrl:`https://www.ebay.com/itm/${id}`};
};
const id=100000000000;const fixtures=[make(id+1,90),make(id+2,110),make(id+3,30,{Grade:'9'}),make(id+4,250,{Language:'Japanese'}),make(id+5,500,{Edition:'1st Edition'}),make(id+6,10,{'Professional Grader':'',Grade:'','Card Condition':'Near Mint'},'Raw'),make(id+7,1,{},'proxy'),make(id+8,999,{},'PSA 10 Candidate'),make(id+9,200,{'Professional Grader':'BGS'},'Black Label'),make(id+10,40,{Set:'Other set','Card Number':'1/100'}),make(id+11,105),make(id+12,20,{Game:'One Piece','Card Name':'Monkey D. Luffy',Set:'Romance Dawn','Card Number':'OP01-001',Variant:'Alternate Art',Finish:'Foil'})];
let unauthorized=true;
globalThis.fetch=async (input,opts)=>{
 const u=new URL(typeof input==='string'||input instanceof URL?input:input.url);if(!/^api(?:\.sandbox)?\.ebay\.com$/.test(u.hostname))throw Error('Non-fixture upstream blocked: '+u.hostname);
 if(u.pathname.includes('/identity/v1/oauth2/token'))return response({access_token:'mock-only',expires_in:7200});
 if(u.pathname.includes('/developer/analytics/'))return response({rateLimits:[{apiName:'Browse',apiContext:'Buy',resources:[{name:'buy.browse',rates:[{timeWindow:86400,count:0,limit:5000,remaining:5000,reset:new Date(Date.now()+86400000).toISOString()}]}]}]});
 if(u.pathname.includes('/item_summary/search')){const offset=Number(u.searchParams.get('offset')||0),limit=Number(u.searchParams.get('limit')||12);return response({total:fixtures.length,itemSummaries:fixtures.slice(offset,offset+limit)});}
 if(u.pathname.endsWith('get_item_by_legacy_id')){if(unauthorized){unauthorized=false;return response({},401);}const found=fixtures.find(f=>f.legacyItemId===u.searchParams.get('legacy_item_id'));if(!found)return response({},404);const {leafCategoryIds,categories,categoryPath,...detailOnly}=found;return response(detailOnly);}
 if(u.pathname.includes('/item/')){const key=decodeURIComponent(u.pathname.split('/').at(-1)),found=fixtures.find(f=>f.itemId===key);return found?response(found):response({},404);}
 throw Error('Unexpected mock eBay path '+u.pathname);
};
