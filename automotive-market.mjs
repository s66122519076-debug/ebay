import { medianSummary, validMarketPrice } from './market-intelligence.mjs';

const norm = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const aspectValues = item => (item?.localizedAspects || item?.cardAspects || []).flatMap(field =>
  (Array.isArray(field.value) ? field.value : [field.value]).filter(Boolean).map(value => ({ name: String(field.name || ''), value: String(value).trim() })));
const readAspect = (fields, pattern) => {
  const values = [...new Set(fields.filter(field => pattern.test(field.name)).map(field => field.value).filter(Boolean))];
  return values.length === 1 ? values[0] : '';
};
const yearRange = value => {
  const text=String(value||'');
  const range=text.match(/\b((?:19|20)\d{2})\s*(?:-|–|—|to)\s*((?:19|20)\d{2})\b/i);
  if(range) {
    const first=Number(range[1]),last=Number(range[2]);
    if(last>=first&&last-first<=15)return Array.from({length:last-first+1},(_,index)=>first+index);
  }
  return [...new Set([...text.matchAll(/\b(?:19|20)\d{2}\b/g)].map(match=>Number(match[0])))].sort((a,b)=>a-b);
};
const PART_TYPES = [
  ['Tail Lights', /\b(?:tail lights?|tail lamps?|taillights?|rear lamps?|rear lights?)\b/i],
  ['Headlights', /\b(?:headlights?|head lamps?|front lamps?)\b/i],
  ['Brake Pads', /\bbrake pads?\b/i],
  ['Brake Rotors', /\b(?:brake rotors?|disc rotors?)\b/i],
  ['Bumper', /\b(?:front|rear)?\s*bumper\b/i],
  ['Side Mirrors', /\b(?:side mirrors?|door mirrors?)\b/i],
  ['Grille', /\bgrilles?\b/i],
  ['Fender', /\bfenders?\b/i],
  ['Alternator', /\balternators?\b/i],
  ['Starter Motor', /\bstarter motors?\b/i],
  ['Radiator', /\bradiators?\b/i],
  ['Air Filter', /\bair filters?\b/i],
  ['Oil Filter', /\boil filters?\b/i],
  ['Suspension', /\b(?:shocks?|struts?|control arms?|suspension)\b/i],
  ['Window Regulator', /\bwindow regulators?\b/i],
  ['Wheel Bearing', /\bwheel bearings?\b/i],
  ['Door Handle', /\bdoor handles?\b/i],
];
const partType = value => PART_TYPES.filter(([,pattern])=>pattern.test(String(value||''))).map(([label])=>label);
const makeModelFromTitle = title => {
  const text = String(title || '');
  const knownMakes = ['Nissan','Toyota','Honda','Mazda','Mitsubishi','Subaru','Suzuki','Hyundai','Kia','Ford','Chevrolet','Volkswagen','BMW','Mercedes-Benz','Audi','Lexus','Isuzu','Jeep','Dodge','Tesla','Kawasaki','Yamaha','Harley-Davidson'];
  const normalizedTitle=' '+norm(text)+' ';
  const make = knownMakes.find(value => normalizedTitle.includes(' '+norm(value)+' ')) || '';
  let model = '';
  if (make) {
    const after = text.slice(text.toLowerCase().indexOf(make.toLowerCase()) + make.length);
    const match = after.match(/^\s+([A-Z0-9][A-Z0-9-]{1,20})\b/i);
    if (match && !/^(?:for|fits|fit|replacement|genuine|oem|new|front|rear|left|right|led|black|white|chrome)$/i.test(match[1])) model = match[1];
  }
  return {make,model};
};
export function extractAutomotiveIdentity(item) {
  const fields=aspectValues(item), source=String(item?.title||'');
  const titleVehicle=makeModelFromTitle(source);
  const make=readAspect(fields,/^(?:make|vehicle make|compatible make)$/i)||titleVehicle.make;
  const model=readAspect(fields,/^(?:model|vehicle model|compatible model)$/i)||titleVehicle.model;
  const years=yearRange([source,...fields.filter(field=>/year|fitment|compatible vehicle/i.test(field.name)).map(field=>field.value)].join(' '));
  const oem=readAspect(fields,/^(?:oe\/oem part number|oem part number|manufacturer part number|mpn|interchange part number)$/i)||
    (source.match(/\b(?:OEM|MPN|OE)\s*[:#-]?\s*([A-Z0-9-]{5,})\b/i)?.[1]||'');
  const parts=partType([source,...fields.filter(field=>/type|sub type|part|product/i.test(field.name)).map(field=>field.value)].join(' '));
  const type=parts.length===1?parts[0]:'';
  const placement=readAspect(fields,/^(?:placement on vehicle|position|location on vehicle)$/i);
  const side=readAspect(fields,/^(?:placement on vehicle|side|position)$/i);
  return {make,model,years,oem,type,placement,side,currency:String(item?.price?.currency||'').toUpperCase(),
    categoryId:String(item?.categoryId||''),complete:Boolean(make&&model&&type),evidence:{make:make?'title/item specifics':'missing',model:model?'title/item specifics':'missing',type:type?'title/item specifics':'missing',years:years.length?'title/item specifics':'not stated',oem:oem?'item specifics/title':'not stated'}};
}
const intersects=(a,b)=>!a.length||(b.length>0&&a.some(year=>b.includes(year)));
export function matchesAutomotiveIdentity(candidate,target) {
  const found=extractAutomotiveIdentity(candidate);
  if(!target?.complete||!found.complete)return false;
  if(norm(found.make)!==norm(target.make)||norm(found.model)!==norm(target.model)||norm(found.type)!==norm(target.type))return false;
  if(!intersects(target.years,found.years))return false;
  if(target.oem&&norm(target.oem)!==norm(found.oem))return false;
  if(target.placement&&found.placement&&norm(target.placement)!==norm(found.placement))return false;
  if(target.side&&found.side&&norm(target.side)!==norm(found.side))return false;
  return validMarketPrice(candidate,target.currency);
}
export function automotiveMarketSummary(source, candidates) {
  const identity=extractAutomotiveIdentity(source);
  // Related listings are a discovery feed: keep every eBay result except the
  // source listing. Exact matching is a separate, stricter dataset for pricing.
  const related=(candidates||[]).filter(candidate=>String(candidate.id)!==String(source.id));
  if(!identity.complete)return {ready:false,identity,groups:[],related:{items:related},active:{available:false,median:null,items:[]},reason:'Insufficient vehicle identity: make, model and part type must be verified before calculating a market median.'};
  const items=related.filter(candidate=>matchesAutomotiveIdentity(candidate,{...identity,currency:identity.currency}));
  const median=medianSummary(items,identity.currency);
  return {ready:median.status==='ready',identity,matchingMethod:'vehicle-model-year-part-type-oem',marketSource:'active-listings',
    sold:{available:false,reason:'Verified sold transaction data is not available from eBay Browse API.'},
    minimumSampleSize:5,related:{items:related},active:{available:true,median,items},groups:[{identity,median,sampleSize:median.sampleSize}],
    reason:items.length?'Only exact vehicle/part matches are included in the price calculation. Related listings remain visible for discovery.':'No listings passed the exact vehicle and part checks; related listings remain visible, but no substitute median was calculated.'};
}
