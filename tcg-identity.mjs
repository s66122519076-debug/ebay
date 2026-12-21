// Identity evidence is seller-declared, not independent authentication.
export const UNKNOWN='Unknown';
export const known=value=>Boolean(String(value??'').trim())&&!/^(?:unknown|unspecified|not specified|not applicable|n\/?a|none|other|-)$/i.test(String(value).trim());
export const fold=value=>String(value??'').normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');
export const GRADING_COMPANIES=['PSA','BGS','CGC','SGC','ACE','TAG','BVG','CSG','GMA','HGA','KSA','PCG','AGS'];
export const gradeNumber=value=>{const m=String(value??'').match(/(?:^|[^\d.])(10(?:\.0)?|[1-9](?:\.[05])?)(?![\d.])/);return m?String(Number(m[1])):'';};
const companies=GRADING_COMPANIES.join('|');
const graderPattern=new RegExp('\\b('+companies+'|Beckett|Professional Sports Authenticator|Certified Guaranty Company|Sportscard Guaranty)(?=\\b|\\d)','i');
const gradePattern=new RegExp('\\b('+companies+'|Beckett)(?=\\b|\\d)[\\s:#-]*(?:(?:black label|pristine|gem\\s*(?:mint|mt)|mint|near mint|nm-mt)\\s*)?(10(?:\\.0)?|[1-9](?:\\.[05])?)(?![\\d.])','gi');
export const normalizeCompany=value=>{const m=String(value??'').match(graderPattern)?.[1];return m?({beckett:'BGS','professional sports authenticator':'PSA','certified guaranty company':'CGC','sportscard guaranty':'SGC'}[fold(m)]||m.toUpperCase()):'';};
export const ambiguousGrade=value=>/\b(?:candidate|potential|possible|grade worthy|grading candidate|grade ready|psa ready|not\s+(?:graded|psa|bgs|cgc|sgc)|grade it|could be|looks like|probably|expected grade|estimated grade)\b|\b(?:PSA|BGS|CGC|SGC|ACE|TAG)\s*\d+(?:\.\d+)?\s*\?/i.test(String(value??''));
const GAMES=[['Pokémon',/pok[eé]mon|ポケモン|โป(?:เก|เกม|เกม)ม่?อน|โปเกมอน|โปเกม่อน/i],['Yu-Gi-Oh!',/yu[\s-]*gi[\s-]*oh|yugioh|\bYGO\b|遊戯王/i],['Magic: The Gathering',/magic\s*:?\s*the gathering|\bMTG\b/i],['One Piece',/\bone piece\b|\bOPTCG\b|ワンピース/i],['Digimon',/\bdigimon\b|デジモン/i],['Dragon Ball',/\bdragon ball\b|ドラゴンボール/i],['Lorcana',/\blorcana\b/i],['Flesh and Blood',/\bflesh and blood\b/i],['Weiss Schwarz',/\bweiss schwarz\b/i],['Star Wars Unlimited',/\bstar wars unlimited\b/i]];
export function gameEvidence(value){return GAMES.filter(([,re])=>re.test(String(value??''))).map(([game])=>game);}
export function removeGameTerms(value){let text=String(value??'');for(const [,re] of GAMES)text=text.replace(new RegExp(re.source,'gi'),' ');return text;}
export const gameQuery=value=>gameEvidence(value).length===1?gameEvidence(value)[0]:'';
const LANGS=[['English',/\benglish\b|\beng\b|ภาษาอังกฤษ/i],['Japanese',/\bjapanese\b|\bjpn\b|日本語|ภาษาญี่ปุ่น/i],['Korean',/\bkorean\b|한국어/i],['Chinese',/\bchinese\b|中文|简体|繁體/i],['German',/\bgerman\b|deutsch/i],['French',/\bfrench\b|français/i],['Spanish',/\bspanish\b|español/i],['Italian',/\bitalian\b/i],['Portuguese',/\bportuguese\b/i],['Thai',/\bthai\b|ภาษาไทย/i],['Dutch',/\bdutch\b/i],['Russian',/\brussian\b/i]];
export const languages=value=>LANGS.filter(([,r])=>r.test(String(value??''))).map(([l])=>l);
const sole=(arr)=>[...new Set(arr.filter(Boolean))].length===1?[...new Set(arr.filter(Boolean))][0]:'';
function inferPokemonCardName(title,setName) {
 const fraction=/(?<![\\p{L}\\p{N}])\\d{1,4}\\s*\\/\\s*\\d{1,4}(?![\\p{L}\\p{N}])/u.exec(String(title||''));
 if(!fraction)return '';
 let prefix=String(title||'').slice(0,fraction.index);
 prefix=prefix.replace(/the\\s+pok[eé]mon\\s+company/ig,' ')
  .replace(/\\b(?:pok[eé]mon|tcg|trading card game|trading card|cards?)\\b/ig,' ');
 if(setName)prefix=prefix.replace(new RegExp(setName.replace(/[.*+?^${}()|[\\]\\\\]/g,'\\\\const sole=(arr)=>[...new Set(arr.filter(Boolean))].length===1?[...new Set(arr.filter(Boolean))][0]:'';
'),'ig'),' ');
 prefix=prefix.replace(/\\b(?:19|20)\\d{2}\\b|\\b\\d{1,4}\\b/g,' ')
  .replace(/\\b(?:basic|stage\\s*[123]|english|eng|japanese|jpn|korean|chinese|german|french|spanish|italian|portuguese|thai|dutch|russian|promo|promotional|ungraded|graded|raw|near mint|mint|holo|holographic|reverse|foil|rare|common|uncommon|ultra|secret|illustration)\\b/ig,' ')
  .replace(/\\b(?:psa|bgs|cgc|sgc|ace|tag)\\s*\\d{1,2}(?:\\.5)?\\b/ig,' ');
 return prefix.replace(/[^\\p{L}\\p{N}' -]+/gu,' ').replace(/\\s+/g,' ').trim();
}
const numberKey=v=>fold(v).replace(/^#\s*/,'').replace(/\s*\/\s*/g,'/').split('/').map(s=>s.replace(/^(\p{L}*)0+(?=\d)/u,'$1')).join('/');
export const fractionNumbers=value=>[...String(value??'').matchAll(/(?<![\p{L}\p{N}])([a-z]*\d{1,5})\s*\/\s*([a-z]*\d{1,5})(?![\p{L}\p{N}])/giu)].map(m=>numberKey(m[1]+'/'+m[2]));
const rawCondition=value=>{const s=fold(value);if(/\bdamaged\b|\bpoor\b/.test(s))return 'Damaged';if(/heavily played|\bhp\b/.test(s))return 'Heavily Played';if(/moderately played|\bmp\b/.test(s))return 'Moderately Played';if(/lightly played|\blp\b/.test(s))return 'Lightly Played';if(/near mint or better|\bnm or better\b/.test(s))return 'Near Mint or Better';if(/near mint|\bnm\b/.test(s))return 'Near Mint';if(/^(?:mint|m)$/.test(s))return 'Mint';if(/excellent/.test(s))return 'Excellent';return '';};
const designation=value=>{const t=fold(value);const result=[];for(const [label,re] of [['Black Label',/black[ -]?label/],['Pristine',/\bpristine\b/],['Gem Mint',/\bgem\s*(?:mint|mt)\b/],['Perfect',/\bperfect\b/],['OC',/\b(?:off.center|oc)\b/],['MK',/\b(?:marked|mk)\b/],['ST',/\b(?:stained|st)\b/],['PD',/\b(?:print defect|pd)\b/],['MC',/\b(?:miscut|mc)\b/],['Authentic',/\bauthentic\s+(?:altered|only)\b/]])if(re.test(t))result.push(label);return result.join(', ');};
const signals=(value,patterns)=>patterns.filter(([,r])=>r.test(String(value??''))).map(([label])=>label);
const PRINT=[['Reverse Holo',/\breverse\s*(?:holo|foil)/i],['Holo',/\b(?:holofoil|holographic|holo)\b/i],['Non Holo',/\b(?:non[ -]?holo|non[ -]?foil|regular finish)\b/i],['Foil',/\bfoil\b/i],['Etched Foil',/\betched\s+foil\b/i],['Textured',/\btextured\b/i],['Full Art',/\bfull[ -]?art\b/i],['Alternate Art',/\b(?:alt|alternate)[ -]?art\b/i],['Illustration Rare',/\billustration rare\b/i],['Special Illustration Rare',/\bspecial illustration rare\b/i],['Secret Rare',/\bsecret rare\b/i],['Radiant',/\bradiant\b/i],['Shadowless',/\bshadowless\b/i],['Stamped',/\bstamped?\b/i],['Staff',/\bstaff\b/i],['Autographed',/\b(?:autograph(?:ed)?|signed)\b/i],['Prerelease',/\bpre[ -]?release\b/i],['Error / Misprint',/\b(?:misprint|error card)\b/i],['Serialized',/\bseriali[sz]ed\b/i],['Promo',/\bpromo(?:tional)?\b/i],['Asia Gym',/\bAsia(?:n)? gym\b/i],['Altered',/\b(?:altered|trimmed|recolored|recoloured|restored)\b/i],['Special stamp',/\b(?:pokemon center|league stamp|event stamp|tournament stamp|prize card|winner stamp)\b/i]];
function printSignals(text){const s=signals(text,PRINT);if(s.includes('Reverse Holo')||s.includes('Non Holo'))return s.filter(x=>x!=='Holo');if(s.includes('Etched Foil'))return s.filter(x=>x!=='Foil');return s;}
function editionSignal(text){return sole(signals(text,[['1st Edition',/\b(?:1st|first)\s+edition\b/i],['Unlimited',/\bunlimited\b/i],['Limited Edition',/\blimited edition\b/i]]));}
export function listingKind(item){const t=String(item?.title??'');const description=String(item?.description||item?.shortDescription||'');const source=[t,item?.categoryPath].filter(Boolean).join(' ');if(/\b(?:fake|counterfeit|proxy|replica|reproduction|custom card|fan[ -]?made|unofficial)\b/i.test(t)||/\b(?:this is (?:a |an )?(?:proxy|replica|reproduction|custom card)|not (?:an? )?(?:official|authentic|genuine) card)\b/i.test(description))return 'Non-genuine / custom';if(/\bdigital\s+(?:card|code)|\bcode card\b/i.test(t))return 'Digital / code';if(/\b(?:empty (?:grading )?slab|grading service|reholder service|card sleeves?|card binder|deck box|display stand|card accessories|toploaders?)\b/i.test(source))return 'Service / accessory';if(/\b(?:lot|bundle|assorted|sealed|mystery pack|pack of|box of|booster box|booster pack|bulk|master set|complete set|set of|multiple cards)\b/i.test(t))return 'Lot / sealed';const variation=String(item?.browseId||item?.itemId||'').split('|')[2];if(/\b(?:you pick|choose your|pick your|select your|choose from|your choice|multiple options)\b/i.test(t)||((item?.itemGroupType||item?.itemGroupHref)&&(!variation||variation==='0')))return 'Unresolved variation';return 'Single card';}
export function extractGrading(item, aspects=item?.localizedAspects||item?.cardAspects||[]){
 const t=String(item?.title??''), conflicts=[];const values=patterns=>aspects.filter(a=>patterns.test(String(a?.name||''))).flatMap(a=>Array.isArray(a.value)?a.value:[a.value]).filter(known).map(String);
 const ds=(item?.conditionDescriptors||[]).flatMap(d=>(d.values||d.conditionDescriptorValues||[]).map(v=>({name:d.name||d.conditionDescriptorName,value:v.content||v.name||v.conditionDescriptorValueName})));const all=[...aspects,...ds];
 const read=re=>all.filter(a=>re.test(String(a.name||''))).flatMap(a=>Array.isArray(a.value)?a.value:[a.value]).filter(known).map(String);
 const companyValues=read(/^(?:professional grader|grading company|grader|grading service|professional grading company)$/i).map(normalizeCompany).filter(Boolean);
 const gradeValues=read(/^(?:grade|card grade|professional grade|grading grade)$/i);const nums=gradeValues.map(gradeNumber).filter(Boolean);const pairs=[...t.matchAll(gradePattern)].map(m=>[normalizeCompany(m[1]),String(Number(m[2]))]);
 const combinedCompanies=[...companyValues,...pairs.map(p=>p[0])];const combinedGrades=[...nums,...pairs.map(p=>p[1])];const company=sole(combinedCompanies),grade=sole(combinedGrades);
 if(new Set(combinedCompanies).size>1)conflicts.push('Grading company contradicts listing');if(new Set(combinedGrades).size>1)conflicts.push('Grade contradicts listing');
 const conditionText=String(item?.condition??'');const raw=/\b(?:ungraded|raw(?: card)?|not graded)\b/i.test([t,conditionText,...read(/^graded$/i)].join(' '))||String(item?.conditionId)==='4000'||read(/^graded$/i).some(x=>/^(?:no|false)$/i.test(x));
 const graded=/\bgraded\b/i.test(conditionText)&&!/ungraded|not graded/i.test(conditionText)||String(item?.conditionId)==='2750'||read(/^graded$/i).some(x=>/^(?:yes|true)$/i.test(x));
 if(raw&&(graded||company||grade)&&!ambiguousGrade(t))conflicts.push('Raw / graded status contradicts listing');
 const speculative=ambiguousGrade([t,...gradeValues].join(' '));if(speculative&&(companyValues.length||graded))conflicts.push('Speculative grade conflicts with graded evidence');
 const conditionValues=read(/^(?:card condition|condition of card)$/i).map(rawCondition).filter(Boolean);const titleCond=raw?rawCondition(t.replace(/\b\d{2,3}\s*HP\b/gi,'')):'';const conditionCandidates=[...conditionValues,...(titleCond?[titleCond]:[])];if(new Set(conditionCandidates).size>1)conflicts.push('Card condition contradicts listing');
 const design=designation([t,...gradeValues,...read(/^(?:grade designation|qualifier|grading designation|label type)$/i)].join(' '));
 let status='Not specified';if(!conflicts.length){if(speculative)status=raw?'Ungraded':'Not specified';else if(company&&grade)status='Graded';else if(raw&&!graded)status='Ungraded';}
 return {company:status==='Graded'?company:'',grade:status==='Graded'?grade:'',designation:status==='Graded'?design:'',status,cardCondition:sole(conditionCandidates),conflicts,speculative,certificate:values(/certification|cert(?:ificate)?\s*(?:number|no\.?|#)/i)[0]||'',evidence:companyValues.length&&nums.length?'structured':status==='Graded'?'title-declared':'unknown'};
}
export const IDENTITY_FIELDS=['game','cardName','set','setCode','number','rarity','variant','finish','edition','printing','language','promotionalStatus','specialAttributes'];
// Small explicit Pokémon expansion registry. Never strip an arbitrary numeric
// prefix or treat unknown set codes as equivalent to a known expansion.
const POKEMON_EXPANSIONS=[
 ['SWSH12','Silver Tempest','SIT'],['SWSH11','Lost Origin','LOR'],
 ['SWSH10','Astral Radiance','ASR'],['SWSH9','Brilliant Stars','BRS'],
 ['SWSH8','Fusion Strike','FST'],['SWSH7','Evolving Skies','EVS'],
 ['SWSH6','Chilling Reign','CRE'],['SWSH5','Battle Styles','BST'],
 ['SWSH4','Vivid Voltage','VIV'],['SWSH3','Darkness Ablaze','DAA'],
 ['SWSH2','Rebel Clash','RCL'],['SWSH12.5','Crown Zenith','CRZ'],
 ['SWSH10.5','Pokémon GO','PGO'],['SWSH7.5','Celebrations','CEL'],['SWSH4.5','Shining Fates','SHF'],
 ['SWSH3.5',"Champion's Path",'CPA']
];
const plainSet=v=>fold(v).normalize('NFKD').replace(/\p{M}/gu,'').replace(/^pokemon\s+(?!go$)/,'').replace(/\s*[:–—-]\s*/g,' ').replace(/\s+/g,' ').trim();
export function pokemonExpansion(value){
 const s=plainSet(value);
 for(const [code,name,short] of POKEMON_EXPANSIONS){
   const c=fold(code),n=plainSet(name),a=fold(short);
   const variants=[n,c,a,c+' '+n,c+' sword & shield '+n,c+' sword and shield '+n,'swsh '+n,'sword & shield '+n,'sword and shield '+n,'sword & shield '+c+' '+n];
   // Pokémon GO must retain the complete expansion name, not just "GO".
   if(variants.includes(s))return {code,name,short};
 }
 return null;
}
// Exact printed-card reference, not fuzzy matching or authenticity verification.
// Silver Tempest 186/195 is the English alternate full-art Lugia V (2022).
// Infer only the reference's ordinary printing when all core evidence agrees;
// explicit exceptional attributes, other grades, languages, or editions survive.
export function normalizeReferenceIdentity(identity){
 if(identity.game!=='Pokémon')return identity;
 const expansion=pokemonExpansion(identity.set);
 if(!expansion)return identity;
 const out={...identity,evidence:{...identity.evidence},conflicts:[...(identity.conflicts||[])]};
 const explicitCode=known(identity.setCode)?pokemonExpansion(identity.setCode):null;
 if(known(identity.setCode)&&(!explicitCode||explicitCode.code!==expansion.code)){
   if(explicitCode){out.conflicts.push('Set code conflicts with expansion');out.classificationConfidence='Insufficient Data';}
   return out;
 }
 out.set=expansion.name;out.setCode=expansion.code;
 if(!known(identity.setCode))out.evidence.setCode='expansion registry: '+expansion.code;
 if(out.conflicts.length)return out;
 if(expansion.code!=='SWSH12'||fold(out.cardName)!=='lugia v'||numberKey(out.number)!=='186/195'||fold(out.language)!=='english')return out;
 const ordinaryVariant=v=>!known(v)||v.split(',').every(x=>/^(?:full[ -]?art|alternate[ -]?art|alt[ -]?art|holo|holofoil|holographic|foil|ultra rare|special art)$/i.test(x.trim()));
 const ordinaryFinish=v=>!known(v)||/^(?:holo|holofoil|holographic|foil)$/i.test(v.trim());
 const ordinaryRarity=v=>!known(v)||/^(?:ultra rare|rare ultra|secret ultra rare|full art|alternate art)$/i.test(v.trim());
 if(!ordinaryVariant(out.variant)||!ordinaryFinish(out.finish)||!ordinaryVariant(out.specialAttributes)||!ordinaryRarity(out.rarity)||
    known(out.promotionalStatus)||known(out.edition)||known(out.printing)&&fold(out.printing)!=='2022')return out;
 // Do not silently erase a claimed atypical variant or production attribute.
 const derived={variant:'Alternate Art, Full Art',finish:'Holo',rarity:'Ultra Rare',printing:'2022',specialAttributes:'Alternate Art'};
 for(const [k,v] of Object.entries(derived)){if(out[k]!==v){out[k]=v;out.evidence[k]='reference: SWSH12/186 (English)';}}
 // PSA's ordinary numeric grade 10 denotes Gem Mint. Other companies and
 // explicit qualifiers are not equivalent to it.
 if(out.grader==='PSA'&&out.grade==='10'&&!known(out.gradeDesignation)){out.gradeDesignation='Gem Mint';out.evidence.gradeDesignation='PSA standard grade 10';}
 return out;
}
export function extractTcgIdentity(item,fallbackCategoryId=''){
 const aspects=item?.cardAspects?.length?item.cardAspects:item?.localizedAspects||[];const t=String(item?.title??'');const conflicts=[],evidence={};
 function field(key,re,normal=fold){const values=aspects.filter(a=>re.test(String(a.name||''))).flatMap(a=>Array.isArray(a.value)?a.value:[a.value]).filter(known).map(v=>String(v).trim());const unique=new Map(values.map(v=>[normal(v),v]));if(unique.size>1){conflicts.push('Conflicting '+key);return '';}const v=unique.values().next().value||'';if(v)evidence[key]='item-specific';return v;}
 const explicitGame=field('game',/^(?:game|tcg game|trading card game)$/i,v=>gameQuery(v)||fold(v));const detected=gameEvidence([t,item?.categoryPath].join(' '));const recognized=gameQuery(explicitGame);if(recognized&&detected.some(g=>g!==recognized))conflicts.push('Conflicting game');if(!explicitGame&&detected.length>1)conflicts.push('Multiple games');let game=recognized||explicitGame||sole(detected);if(game&&!evidence.game)evidence.game='title/category';
 const titleSetNames=['Crown Zenith','Pokemon GO','Paldea Evolved','Obsidian Flames','Paldean Fates','Paradox Rift','Twilight Masquerade','Surging Sparks','Prismatic Evolutions','Temporal Forces','Lost Origin','Silver Tempest','Astral Radiance','Brilliant Stars','Evolving Skies','Fusion Strike','Chilling Reign','Battle Styles','Shining Fates','Hidden Fates','Celebrations','151'];const titleSetName=game==='Pokémon'?titleSetNames.find(name=>fold(t).includes(fold(name)))||'':'';const explicitName=field('cardName',/^card name$/i);const characterName=field('cardName',/^character$/i);let cardName=explicitName||characterName||inferPokemonCardName(t,titleSetName);if(!explicitName&&!characterName&&cardName)evidence.cardName='title before collector number';let set=field('set',/^(?:set|set name|expansion)$/i,v=>game==='Pokémon'?(pokemonExpansion(v)?.code||fold(v)):fold(v))||titleSetName;if(set&&!evidence.set&&titleSetName)evidence.set='title expansion';const setCode=field('setCode',/^(?:set code|expansion code|set id)$/i,v=>game==='Pokémon'?(pokemonExpansion(v)?.code||fold(v)):fold(v));if(!game&&/^(?:(?:SWSH|Sword & Shield|Sword and Shield)[: -]+)?Crown Zenith$|^(?:Pok[eé]mon GO|Paldea Evolved|Obsidian Flames|Celebrations|151)$/i.test(set)){game='Pokémon';evidence.game='known expansion';}
 if(game==='Pokémon'&&!explicitName&&cardName){const esc=cardName.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');const eligible=new RegExp('(?:^|[^a-z0-9])((?:Radiant|Shining|Shiny)\\s+'+esc+'|'+esc+'\\s+(?:EX|GX|VMAX|VSTAR|V-UNION|V))(?:[^a-z0-9]|$)','i');const m=t.match(eligible);if(m){cardName=m[1];evidence.cardName='single character + explicit title form';}}
 if(game==='Pokémon'&&set){const names=['Crown Zenith','Pokemon GO','Paldea Evolved','Obsidian Flames','Paldean Fates','Paradox Rift','Twilight Masquerade','Surging Sparks','Prismatic Evolutions','Temporal Forces','Lost Origin','Silver Tempest','Astral Radiance','Brilliant Stars','Evolving Skies','Fusion Strike','Chilling Reign','Battle Styles','Shining Fates','Hidden Fates','Celebrations'];const flat=x=>fold(x).normalize('NFKD').replace(/\p{M}/gu,'');const titleSet=names.filter(n=>flat(t).includes(flat(n)));const knownSet=names.filter(n=>flat(pokemonExpansion(set)?.name||set).includes(flat(n)));if(knownSet.length&&titleSet.some(n=>!knownSet.includes(n)))conflicts.push('Set conflicts with title');}
 let number=field('number',/^(?:card number|collector number|card no\.?|card code)$/i,numberKey);const numbers=[...new Set(fractionNumbers(t))];if(numbers.length>1)conflicts.push('Multiple card numbers');if(number&&numbers.length){const n=numberKey(number);if(n.includes('/')?n!==numbers[0]:n!==numbers[0].split('/')[0])conflicts.push('Card number conflicts with title');else if(!n.includes('/'))number=numbers[0];}else if(!number&&numbers.length===1){number=numbers[0];evidence.number='title';}
 let language=field('language',/^(?:language|card language)$/i,v=>sole(languages(v))||fold(v));const titleLanguages=languages(t);if(language){language=sole(languages(language))||language;if(titleLanguages.some(l=>fold(l)!==fold(language)))conflicts.push('Language conflicts with title');}else if(titleLanguages.length===1){language=titleLanguages[0];evidence.language='title';}else if(titleLanguages.length>1)conflicts.push('Multiple languages');
 const variant=field('variant',/^(?:variant|parallel|variety)$/i);const finish=field('finish',/^(?:finish|foil|foil type)$/i);const rarity=field('rarity',/^rarity$/i);const edition=field('edition',/^(?:edition|card edition)$/i);const printing=field('printing',/^(?:printing|print|release|print run|release year|year manufactured)$/i)||sole([...new Set((t.match(/\b(?:19|20)\d{2}\b/g)||[]))]);const promotionalStatus=field('promotionalStatus',/^(?:promotional status|promo|promotional)$/i);const specialAttributes=field('specialAttributes',/^(?:features|special attributes|attribute variant)$/i);
 const titlePrint=printSignals(t),fieldPrint=printSignals([variant,finish,specialAttributes].join(' '));const finishTypes=['Holo','Reverse Holo','Non Holo','Foil','Etched Foil'];const tf=titlePrint.filter(x=>finishTypes.includes(x)),sf=fieldPrint.filter(x=>finishTypes.includes(x));if(sf.length&&tf.length&&sf.some(x=>!tf.includes(x)))conflicts.push('Finish conflicts with title');if(sf.length>1||tf.length>1)conflicts.push('Ambiguous finish');const allPrint=[...new Set([...fieldPrint,...titlePrint])];const variantValue=variant||allPrint.join(', ')||finish;const titleEdition=editionSignal(t);if(/\b(?:1st|first)\s+edition\b/i.test(t)&&/\bunlimited\b/i.test(t))conflicts.push('Multiple editions');if(edition&&titleEdition&&fold(edition)!==fold(titleEdition)&&!(fold(edition).includes('first')&&titleEdition==='1st Edition'))conflicts.push('Edition conflicts with title');
 // Name/form contradictions: don't let a title override an explicit name.
 const forms=['radiant','shining','shiny','ex','gx','vmax','vstar','v-union','v'];
 if(cardName){const nameTokens=fold(cardName).match(/[\p{L}\p{N}]+/gu)||[];const titleTokens=new Set(fold(t).match(/[\p{L}\p{N}]+/gu)||[]);if(t&&!nameTokens.every(x=>titleTokens.has(x)))conflicts.push('Card name not corroborated by listing title');for(const f of forms){const re=new RegExp('(?:^|[^a-z0-9])'+f+'(?:[^a-z0-9]|$)','i');if(re.test(t)&&!re.test(cardName)&&!re.test(variant||'')&&(fold(t).includes(fold(cardName))))conflicts.push('Card name/form conflicts with title: '+f);}}
 const g=extractGrading(item,aspects);conflicts.push(...g.conflicts);
 const titleSpecial=allPrint.filter(x=>!finishTypes.includes(x));const serial=field('specialAttributes',/^(?:serial number|serial numbering|serialised number|serialized number)$/i);const extraSpecial=[...new Set([specialAttributes,serial&&'Serial '+serial,...titleSpecial].filter(Boolean))].sort().join(', ');
 const identity={game,cardName,set,setCode,number,rarity,variant:variantValue,finish:finish||sole([...sf,...tf]),edition:edition||titleEdition,printing,language,promotionalStatus:promotionalStatus||(titleSpecial.includes('Promo')?'Promo':''),specialAttributes:extraSpecial,categoryId:String(item?.categoryId||fallbackCategoryId||''),gradingStatus:g.status,grader:g.company,grade:g.grade,gradeDesignation:g.designation,cardCondition:g.cardCondition,condition:item?.condition||'',listingType:listingKind(item),classificationConfidence:conflicts.length?'Insufficient Data':g.evidence==='structured'&&Object.keys(evidence).length>=5?'High':'Medium',evidence,conflicts,gradeEvidence:g.evidence,speculativeGrade:g.speculative};
 return normalizeReferenceIdentity(identity);
}
export function identityMissing(identity){const fields=['game','cardName','set','number','language','variant','categoryId'];const missing=fields.filter(k=>!known(identity?.[k]));if(identity?.conflicts?.length)missing.push(...identity.conflicts);if(identity?.listingType&&identity.listingType!=='Single card')missing.push(identity.listingType);if(identity?.gradingStatus==='Graded'&&['BGS','BVG','CGC'].includes(identity.grader)&&identity.grade==='10'&&!known(identity.gradeDesignation))missing.push('Grade designation (10)');return missing;}
