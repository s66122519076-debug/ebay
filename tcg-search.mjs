// Match only constraints explicitly requested; never infer set/grade from the first hit.
const GRADER = /\b(PSA|BGS|CGC|SGC)(?:\s*[:#-]?\s*(?:(?:GEM\s*(?:MINT|MT)|MINT|PRISTINE|NM-MT)\s*)?(10(?:\.0)?|[1-9](?:\.5)?))?(?![\w.])/i;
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
export const normalizeTcgQuery = value => String(value || '').replace(/^share\s+(?=pok[eé]mon\b)/i,'').trim().replace(/บิกาจู|ปิกาจู|พิคาชู|ปิกาชู/gi,'Pikachu');
export function parseTcgQuery(value) {
  const query = normalizeTcgQuery(value);
  const without = query.replace(FRACTION,' ').replace(GRADER,' ');
  return { query, fractions:fractions(query), grading:grading(query), tokens:words(without).filter(w=>!generic.has(w)) };
}
export function upstreamTcgQuery(value) {
  const q = parseTcgQuery(value);
  // Keep number evidence local: titles sometimes omit the denominator or use zero padding.
  const tokens = q.tokens.filter(w=>!['holo','holographic','rare'].includes(w)&&!/^(?:19|20)\d{2}$/.test(w));
  const terms = [...new Set([...tokens, ...(!tokens.length && q.fractions.length ? q.fractions.map(n=>n.split('/')[0]) : []), ...(q.grading ? [q.grading.grader, q.grading.grade].filter(Boolean) : [])])];
  return terms.join(' ').slice(0,120) || q.query;
}
const bundle = /\b(?:lot|bundle|collection|assorted|various|booster|sealed|pack|box|tin|bulk|you pick|choose your card|master set|complete set|set of|multiple cards|replica|proxy|reprint custom|digital card)\b/i;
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
  if (!item?.id || bundle.test(title)) return false;
  if (!matchesNumber(parsed,title,'',true)) return false;
  // Avoid detail calls for clearly unrelated titles, but allow metadata to supply omitted terms.
  const clues = parsed.tokens.filter(w=>!nameModifiers.has(w)&&!/[0-9]/.test(w));
  const summary = [title,...(item.localizedAspects || []).map(a=>a.value)].join(' ');
  return !clues.length || clues.some(word=>words(summary).includes(word));
}
function languageCue(value) {
  const text = normalize(value);
  if (/\b(?:jpn|japanese)\b/.test(text)) return 'japanese';
  if (/\b(?:eng|english)\b/.test(text)) return 'english';
  return '';
}
function hasConflictingLabeledCardNumber(title, parsed) {
  if (!parsed.fractions.length) return false;
  const target = parsed.fractions[0].split('/')[0];
  const labeled = [...String(title || '').matchAll(/(?:#|\bno\.?\s*)([a-z]*\d{1,5})(?![\w/])/gi)];
  return labeled.some(match => part(match[1]) !== target);
}
export function matchesTcgListing(item, identity, parsed) {
  const title = item?.title || '';
  if (!matchesTcgCandidate(item, parsed) || !matchesNumber(parsed,title,identity?.number,false)) return false;
  // Explicit language in a query must not be overridden by conflicting title
  // or structured metadata (e.g. JPN listing returned for an English search).
  const requestedLanguage = parsed.tokens.includes('english') || parsed.tokens.includes('eng')
    ? 'english'
    : parsed.tokens.includes('japanese') || parsed.tokens.includes('jpn') ? 'japanese' : '';
  const declaredLanguage = languageCue(identity?.language);
  const titleLanguage = languageCue(title);
  if (requestedLanguage && (
    (declaredLanguage && declaredLanguage !== requestedLanguage) ||
    (titleLanguage && titleLanguage !== requestedLanguage)
  )) return false;
  // If a title explicitly labels a different collector number (#143), do not
  // let an incomplete or conflicting structured aspect make it pass 020/159.
  if (hasConflictingLabeledCardNumber(title, parsed)) return false;
  const fields = [title,identity?.cardName,identity?.set,identity?.number,identity?.language,identity?.variant,identity?.cardCondition].filter(Boolean).join(' ');
  // A standalone collector number must match known structured number if available.
  const bare = parsed.tokens.filter((w,i)=>/^\d{1,4}$/.test(w)&&!/^(?:19|20)\d{2}$/.test(w)&&parsed.tokens[i+1]!=='hp');
  const knownNumber = normalize(identity?.number).match(/^[a-z]*(\d{1,5})(?:\s*\/|$)/)?.[1];
  if (bare.length && knownNumber && bare.some(w=>Number(w)!==Number(knownNumber))) return false;
  if (!matchesWords(parsed.tokens,fields)) return false;
  const nameWords = words(identity?.cardName).filter(w=>!nameModifiers.has(w));
  const metadata = new Set(words([identity?.set,identity?.number,identity?.language,identity?.variant,identity?.cardCondition].filter(Boolean).join(' ')));
  const nameQuery = parsed.tokens.filter(w=>!metadata.has(w)&&!nameModifiers.has(w)&&!/\d/.test(w));
  // Reject a conflicting structured card name, but allow broad names (Charizard -> Radiant Charizard).
  if (nameWords.length && nameQuery.length && !nameWords.some(w=>nameQuery.includes(w))) return false;
  // When eBay supplies a complete structured identity, every meaningful search
  // term must also be supported by that identity. Do not let a conflicting
  // title override structured Set, Language, or Variant metadata.
  const hasCompleteIdentity = ['cardName','set','number','language','variant']
    .every(key => String(identity?.[key] || '').trim());
  if (hasCompleteIdentity) {
    const identityWords = new Set(words([
      identity.cardName, identity.set, identity.number, identity.language,
      identity.variant, identity.cardCondition,
    ].filter(Boolean).join(' ')));
    const unsupported = parsed.tokens.filter(word =>
      !nameModifiers.has(word) && !/^\d+$/.test(word) && word !== 'hp' && !identityWords.has(word)
    );
    if (unsupported.length) return false;
  }
  if (parsed.grading) {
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
