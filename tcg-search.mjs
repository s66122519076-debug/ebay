import { ambiguousGrade, gameQuery, gameEvidence, removeGameTerms, listingKind, languages, known } from './tcg-identity.mjs';
// Match only constraints explicitly requested; never infer set/grade from the first hit.
const GRADER = /\b(PSA|BGS|CGC|SGC|ACE|TAG|BVG|CSG|GMA|HGA|KSA|PCG|AGS)(?:\s*[:#-]?\s*(?:(?:GEM\s*(?:MINT|MT)|MINT|PRISTINE|BLACK LABEL|NM-MT)\s*)?(10(?:\.0)?|[1-9](?:\.[05])?))?(?![\w.])/i;
const FRACTION = /(?<![\p{L}\p{N}])([a-z]*\d{1,5})\s*\/\s*([a-z]*\d{1,5})(?![\p{L}\p{N}])/giu;
const generic = new Set(['pokemon','tcg','trading','card','cards','the','and','for','with','of','in','on','to','from','by','gem','mt','mint']);
const nameModifiers = new Set(['radiant','shining','shiny','ex','gx','v','vmax','vstar','tag','team','union','holo','rare']);
const normalize = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
const words = value => normalize(value).match(/[\p{L}\p{N}]+/gu) || [];
const part = value => normalize(value).replace(/^(\D*)0+(?=\d)/,'$1');
const fractions = value => [...normalize(value).matchAll(FRACTION)].map(m => part(m[1])+'/'+part(m[2]));
const grading = value => {
  const m = String(value || '').match(GRADER);
  return m ? { grader:m[1].toUpperCase(), grade:m[2] ? String(Number(m[2])) : '' } : null;
};
export const normalizeTcgQuery = value => String(value || '').replace(/^share\s+(?=pok[eé]mon\b)/i,'').trim().replace(/โปเกม่อน|โปเกมอน|โปเกมอน|ポケモン|pok[eé]mon/gi,'Pokemon').replace(/บิกาจู|ปิกาจู|พิคาชู|ปิกาชู|ピカチュウ|pikacu|pikatchu/gi,'Pikachu').replace(/ลูเกีย|ลูเกีย|ルギア/gi,'Lugia').replace(/มิวทู|มิวทู|ミュウツー/gi,'Mewtwo').replace(/ชาริซาร์ด|ลิซาร์ดอน|リザードン/gi,'Charizard').replace(/ภาษาอังกฤษ/gi,'English').replace(/ภาษาญี่ปุ่น/gi,'Japanese');
export function parseTcgQuery(value) {
  const query = normalizeTcgQuery(value);
  const game=gameQuery(query), grade=grading(query), language=languages(query), raw=/\b(?:raw|ungraded)\b/i.test(query), designation=query.match(/\b(?:black label|pristine|gem mint|perfect)\b/i)?.[0]||'';
  const without = removeGameTerms(query.replace(FRACTION,' ').replace(GRADER,' ')).replace(/\b(?:raw|ungraded|black label|pristine|gem mint|perfect)\b/gi,' ');
  const tokens=words(without).filter(w=>!generic.has(w));
  const url=/^(?:https?:\/\/|www\.)/i.test(query), number=fractions(query), kinds=[game&&'game',tokens.length&&'name-or-set',number.length&&'card-number',grade&&'grader',grade?.grade&&'specific-grade',language.length&&'language',raw&&'raw',designation&&'designation'].filter(Boolean);
  return { query, game, fractions:number, grading:grade, language, raw, designation, tokens, intent:url?'listing-url':kinds.length>1?'combination':kinds[0]||'broad',constraints:kinds };
}
export function upstreamTcgQuery(value) {
  const q = parseTcgQuery(value);
  // Keep number evidence local: titles sometimes omit the denominator or use zero padding.
  const tokens = q.tokens.filter(w=>!['holo','holographic','rare'].includes(w)&&!/^(?:19|20)\d{2}$/.test(w));
  const terms = [...new Set([...(q.game?[q.game]:[]),...tokens, ...(!tokens.length && q.fractions.length ? q.fractions.map(n=>n.split('/')[0]) : []), ...(q.grading ? [q.grading.grader, q.grading.grade].filter(Boolean) : [])])];
  return terms.join(' ').slice(0,120) || q.query;
}
const bundle = /\b(?:lot|bundle|assorted|booster pack|booster box|sealed|bulk|you pick|choose your card|master set|complete set|set of|multiple cards|replica|proxy|reprint custom|digital card)\b/i;
function matchesWords(tokens, source) {
  const set = new Set(words(source));
  return tokens.every(w=>/^\d+$/.test(w) ? [...set].some(s=>/^\d+$/.test(s)&&Number(s)===Number(w)) : set.has(w));
}
function matchesNumber(q, title, number, partial) {
  const titleNumbers = fractions(title);
  const known = normalize(number).trim();
  const structured = fractions(known);
  const target = q.fractions;
  if (target.length > 1 && new Set(target).size > 1) return false;
  if (structured.length && titleNumbers.some(n=>n!==structured[0])) return false;
  if (new Set(titleNumbers).size > 1) return false;
  if (target.length) {
    if (structured.length && structured[0]!==target[0]) return false;
    if (known && !structured.length && /^[a-z]*\d+$/.test(known) && part(known)!==target[0].split('/')[0]) return false;
    if (titleNumbers.length && titleNumbers[0]!==target[0]) return false;
    if (!structured.length && !titleNumbers.length && !partial) return false;
  }
  return true;
}
export function matchesTcgCandidate(item, parsed) {
  const title = item?.title || '';
  if (!item?.id || bundle.test(title) || listingKind(item)!=='Single card') return false;
  if (!matchesNumber(parsed,title,'',true)) return false;
  // Avoid detail calls for clearly unrelated titles, but allow metadata to supply omitted terms.
  const clues = parsed.tokens.filter(w=>!nameModifiers.has(w)&&!/[0-9]/.test(w)&&!parsed.language?.some(l=>l.toLowerCase()===w));
  const summary = [title,...(item.localizedAspects || []).map(a=>a.value)].join(' ');
  return !clues.length || clues.some(word=>words(summary).includes(word));
}
export function matchesTcgListing(item, identity, parsed) {
  const title = item?.title || '';
  if (!matchesTcgCandidate(item, parsed) || !matchesNumber(parsed,title,identity?.number,false)) return false;
  if (identity?.conflicts?.length) return false;
  if (parsed.game && (identity?.game ? identity.game!==parsed.game : !gameEvidence(title).includes(parsed.game))) return false;
  if (parsed.raw && identity?.gradingStatus!=='Ungraded') return false;
  if (parsed.language?.length && (!known(identity?.language)||!parsed.language.includes(identity.language))) return false;
  if (parsed.designation && !String(identity?.gradeDesignation||'').toLowerCase().includes(parsed.designation.toLowerCase())) return false;
  const fields = [title,identity?.cardName,identity?.set,identity?.setCode,identity?.number,identity?.language,identity?.variant,identity?.finish,identity?.edition,identity?.printing,identity?.rarity,identity?.specialAttributes,identity?.cardCondition].filter(Boolean).join(' ');
  // A standalone collector number must match known structured number if available.
  const setNumbers = new Set(words(identity?.set).filter(w=>/^\d{1,4}$/.test(w)).map(w=>String(Number(w))));
  const bare = parsed.tokens.filter((w,i)=>/^\d{1,4}$/.test(w)&&!/^(?:19|20)\d{2}$/.test(w)&&parsed.tokens[i+1]!=='hp'&&!setNumbers.has(String(Number(w))));
  const knownNumber = normalize(identity?.number).match(/^[a-z]*(\d{1,5})(?:\s*\/|$)/)?.[1];
  if (bare.length && knownNumber && bare.some(w=>Number(w)!==Number(knownNumber))) return false;
  if (!matchesWords(parsed.tokens,fields)) return false;
  const nameWords = words(identity?.cardName);
  const metadata = new Set(words([identity?.set,identity?.setCode,identity?.number,identity?.language,identity?.variant,identity?.finish,identity?.edition,identity?.printing,identity?.rarity,identity?.specialAttributes,identity?.cardCondition].filter(Boolean).join(' ')));
  const nameQuery = parsed.tokens.filter(w=>!metadata.has(w)&&!nameModifiers.has(w)&&!/\d/.test(w));
  // A broad character query may match multiple prints, but every explicit
  // non-modifier name term must be represented by the card identity or title.
  if (nameQuery.length && !matchesWords(nameQuery, [identity?.cardName, title].filter(Boolean).join(' '))) return false;
  // Print/form modifiers (EX, GX, VMAX, Radiant, etc.) are meaningful when
  // explicitly requested. Reject a conflicting structured card name/variant.
  const requestedModifiers = parsed.tokens.filter(w=>nameModifiers.has(w));
  if (requestedModifiers.length) {
    const identityPrint = words([identity?.cardName, identity?.variant].filter(Boolean).join(' '));
    const titlePrint = words(title);
    for (const modifier of requestedModifiers) {
      if (identityPrint.length && !identityPrint.includes(modifier) && !words([identity?.finish,identity?.specialAttributes,identity?.rarity].join(' ')).includes(modifier)) return false;
      if (!identityPrint.length && !titlePrint.includes(modifier)) return false;
    }
  }
  // Reject a conflicting structured card name, but allow broad names (Charizard -> Radiant Charizard).
  if (nameWords.length && nameQuery.length && !nameWords.some(w=>nameQuery.includes(w))) return false;
  // When eBay supplies a complete structured identity, every meaningful search
  // term must also be supported by that identity. Do not let a conflicting
  // title override structured Set, Language, or Variant metadata.
  const hasCompleteIdentity = ['cardName','set','number','language','variant']
    .every(key => String(identity?.[key] || '').trim());
  if (hasCompleteIdentity) {
    const identityWords = new Set(words([
      identity.cardName, identity.set, identity.setCode, identity.number, identity.language,
      identity.variant, identity.finish, identity.edition, identity.printing, identity.rarity, identity.specialAttributes, identity.cardCondition,
    ].filter(Boolean).join(' ')));
    const unsupported = parsed.tokens.filter(word =>
      !nameModifiers.has(word) && !/^\d+$/.test(word) && word !== 'hp' && !identityWords.has(word)
    );
    if (unsupported.length) return false;
  }
  if (parsed.grading) {
    if (ambiguousGrade(title) || identity?.speculativeGrade || (identity?.gradingStatus && identity.gradingStatus!=='Graded')) return false;
    if (identity?.gradingStatus === 'Ungraded' || /\b(?:not\s+(?:graded|psa|bgs|cgc|sgc)|ungraded|raw card)\b/i.test(title)) return false;
    const declared = identity?.gradingStatus === 'Graded' && identity?.grader
      ? {grader:String(identity.grader).toUpperCase(),grade:identity.grade ? String(Number(identity.grade)) : ''}
      : grading(title);
    const titleGrade=grading(title);
    if (!declared || declared.grader!==parsed.grading.grader || (parsed.grading.grade && declared.grade!==parsed.grading.grade)) return false;
    if (titleGrade && (titleGrade.grader!==declared.grader || (titleGrade.grade&&declared.grade&&titleGrade.grade!==declared.grade))) return false;
  }
  return true;
}
export function listingKey(item) { return String(item?.browseId || item?.id || ''); }
