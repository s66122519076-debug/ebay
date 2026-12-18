// Active asking-price samples, not sold prices or statistical confidence intervals.
export const MIN_MARKET_SAMPLE = 5;
export function sampleConfidence(n) {
  return n < MIN_MARKET_SAMPLE ? 'insufficient' : n < 10 ? 'low' : n < 30 ? 'medium' : 'higher';
}
export function marketIdentityPart(value) {
  return String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
}
export function identityField(field,value) {
  let text=marketIdentityPart(value);
  if(field==='set') {
    // eBay sellers use both era abbreviations and full block names.
    // Canonicalize only known equivalent prefixes; preserve the expansion name.
    text=text.replace(/^pok[eé]mon\s+/,'');
    // A base set named only by its era is itself a real set. Never strip
    // bare names to an empty key, or prefixes inside unrelated set words.
    const eras = [
      [/^(?:sword\s*(?:&|and)\s*shield|swsh)(?=$|[\s:\-])/, 'sword & shield'],
      [/^(?:scarlet\s*(?:&|and)\s*violet|sv)(?=$|[\s:\-])/, 'scarlet & violet'],
      [/^(?:sun\s*(?:&|and)\s*moon|sm)(?=$|[\s:\-])/, 'sun & moon'],
      [/^(?:x\s*(?:&|and)\s*y|xy)(?=$|[\s:\-])/, 'xy'],
      [/^(?:black\s*(?:&|and)\s*white|bw)(?=$|[\s:\-])/, 'black & white'],
      [/^(?:heartgold\s*(?:&|and)\s*soulsilver|hgss)(?=$|[\s:\-])/, 'heartgold & soulsilver'],
      [/^(?:diamond\s*(?:&|and)\s*pearl|dp)(?=$|[\s:\-])/, 'diamond & pearl'],
    ];
    for (const [prefix, base] of eras) {
      const match = text.match(prefix);
      if (!match) continue;
      const suffix = text.slice(match[0].length).replace(/^[\s:\-]+/,'').trim();
      // Generic names recur across eras: retain the era for base sets and promos.
      text = !suffix || /^(?:base(?: set)?)$/.test(suffix) ? base :
        /^(?:black star )?promos?$/.test(suffix) ? base+' '+suffix : suffix;
      break;
    }
    text=text.replace(/^ex\s*[:\-]\s*(?=\S)/i,'');
    return text.replace(/\s+/g,' ').trim();
  }
  if(field==='number') return text.replace(/^#\s*/,'').replace(/\s*\/\s*/g,'/').split('/').map(s=>s.replace(/^(\p{L}*)0+(?=\d)/u,'$1')).join('/');
  if(field==='grade' && /^\d+(?:\.\d+)?$/.test(text)) return String(Number(text));
  if(field==='variant') return [...new Set(text.split(',').map(s=>s.trim()).filter(Boolean))].sort().join(', ');
  return text;
}
// Normalize only well-known equivalent finish labels. Preserve any special
// print text rather than merging a promo, stamp, reverse foil, etc.
export function cardVariantKey(identity) {
  const variant=identityField('variant',identity.variant).replace(/\bholofoil\b|\bholographic\b/g,'holo');
  const radiant=/^radiant\s/i.test(String(identity.cardName||'').trim());
  const simple=variant.replace(/\b(?:160|\d{2,3})\s*hp\b/g,' ').replace(/\b(?:19|20)\d{2}\b/g,' ').replace(/[,\s]+/g,' ').trim();
  if(radiant && simple && /^(?:holo|radiant|rare)(?: (?:holo|radiant|rare))*$/.test(simple)) return 'radiant holo';
  return variant;
}
export function marketIdentityKey(identity,currency) {
  const fields=['cardName','set','number','language','variant','categoryId','gradingStatus'];
  fields.push(...(identity.gradingStatus==='Graded'?['grader','grade']:['cardCondition']));
  return JSON.stringify([...fields.map(f=>f==='variant'?cardVariantKey(identity):identityField(f,identity[f])),String(currency).toUpperCase()]);
}
export function marketSampleKey(item) { return String(item?.browseId || item?.id || ''); }
export function validMarketPrice(item,currency) {
  const price=item?.price;
  if(!price || !/^[A-Z]{3}$/.test(currency||'') || price.currency!==currency ||
      !['string','number'].includes(typeof price.value) || !/^\d+(?:\.\d+)?$/.test(String(price.value).trim()) ||
      !Number.isFinite(Number(price.value)) || Number(price.value)<=0) return false;
  // A current bid is not a fixed asking price; don't mix auctions into the sample.
  if((item.buyingOptions||[]).includes('AUCTION')) return false;
  return true;
}
export function marketSamples(items,currency) {
  const map=new Map();
  for(const item of items||[]) if(validMarketPrice(item,currency)) {
    const key=marketSampleKey(item);
    if(key) map.set(key,{key,price:Number(item.price.value)});
  }
  return [...map.values()].sort((a,b)=>a.price-b.price||a.key.localeCompare(b.key));
}
function summary(samples,currency,minimum=MIN_MARKET_SAMPLE) {
  const n=samples.length,middle=Math.floor(n/2);
  const observed=n ? (n%2?samples[middle].price:(samples[middle-1].price/2+samples[middle].price/2)).toFixed(2):null;
  const value=n>=minimum?observed:null;
  return {value,indicativeValue:n>0 && n<minimum?observed:null,min:n?samples[0].price.toFixed(2):null,max:n?samples[n-1].price.toFixed(2):null,currency,sampleSize:n,minimumSampleSize:minimum,status:n>=minimum?'ready':n?'insufficient-sample':'no-data',confidence:sampleConfidence(n),checkedAt:new Date().toISOString(),source:'active-listings',basis:'item-price-excluding-shipping'};
}
export function medianSummary(items,currency,minimum=MIN_MARKET_SAMPLE) {
  return summary(marketSamples(items,currency),currency,minimum);
}
export function groupPriceStats(items,currency) {
  const samples=marketSamples(items,currency);
  const median=summary(samples,currency);
  const peerCount=Math.max(0,samples.length-1);
  // Leave each listing's own asking price out of its comparison. O(n log n).
  const peerMedians=Object.create(null);
  const indicativePeerMedians=Object.create(null);
  if(peerCount>0) for(let i=0;i<samples.length;i++){
    const at=j=>samples[j+(j>=i?1:0)].price;
    const m=Math.floor(peerCount/2);
    const destination=peerCount>=MIN_MARKET_SAMPLE?peerMedians:indicativePeerMedians;
    destination[samples[i].key]=(peerCount%2?at(m):(at(m-1)/2+at(m)/2)).toFixed(2);
  }
  return {median,peerMedians,indicativePeerMedians,peerCount,peerConfidence:sampleConfidence(peerCount),sampleIds:samples.map(x=>x.key)};
}
