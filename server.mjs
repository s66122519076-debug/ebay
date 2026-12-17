import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createResearch } from './research.mjs';

const { EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, EBAY_USER_ACCESS_TOKEN, EBAY_ENV = 'production', PORT = '3000', HOST = '127.0.0.1' } = process.env;
if (!['production', 'sandbox'].includes(EBAY_ENV)) throw Error('Set EBAY_ENV to production or sandbox');
const sandbox = EBAY_ENV === 'sandbox';
const base = sandbox ? 'https://api.sandbox.ebay.com' : 'https://api.ebay.com';
const markets = new Map(Object.entries({
  'ebay.com': 'EBAY_US', 'ebay.co.uk': 'EBAY_GB', 'ebay.de': 'EBAY_DE',
  'ebay.com.au': 'EBAY_AU', 'ebay.ca': 'EBAY_CA', 'ebay.fr': 'EBAY_FR',
  'ebay.it': 'EBAY_IT', 'ebay.es': 'EBAY_ES',
}));
const marketIds = new Set(markets.values());
const tradingSiteIds = new Map([['EBAY_US', '0'], ['EBAY_GB', '3'], ['EBAY_DE', '77'], ['EBAY_AU', '15'], ['EBAY_CA', '2'], ['EBAY_FR', '71'], ['EBAY_IT', '101'], ['EBAY_ES', '186']]);
const dailyRequestLimit = Number.parseInt(process.env.EBAY_DAILY_REQUEST_LIMIT ?? '1000', 10);
if (!Number.isSafeInteger(dailyRequestLimit) || dailyRequestLimit < 1) throw Error('EBAY_DAILY_REQUEST_LIMIT must be a positive integer');
const responseCache = new Map();
const browseItemCache = new Map();
const tcgMarketCache = new Map();
const rateWindows = new Map();
let budgetDay = new Date().toISOString().slice(0, 10);
let apiCallsToday = 0;
const page = (await readFile(new URL('./index.html', import.meta.url), 'utf8')).replace('</head>', '<link rel="stylesheet" href="/dashboard.css"></head>');
const client = await readFile(new URL('./client.js', import.meta.url));
const searchPage = await readFile(new URL('./search.html', import.meta.url));
const searchClient = await readFile(new URL('./search.js', import.meta.url));
const searchStyles = await readFile(new URL('./search.css', import.meta.url));
const dashboardStyles = await readFile(new URL('./dashboard.css', import.meta.url));
const heroCar = Buffer.from((await readFile(new URL('./hero-car.webp.base64', import.meta.url), 'utf8')).trim(), 'base64');
let cached;
let pending;

function consumeEbayRequest() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== budgetDay) {
    budgetDay = today;
    apiCallsToday = 0;
  }
  if (apiCallsToday >= dailyRequestLimit) {
    throw new ApiError(503, 'ถึงงบเรียก eBay API ประจำวันแล้ว ระบบจะเปิดให้ค้นหาอีกครั้งในวันถัดไป');
  }
  apiCallsToday += 1;
}

// Separate user searches from auxiliary requests. Cached responses do not
// consume either budget. The independent daily eBay call budget still applies.
function checkRequestRate(req, res, path) {
  const forwarded = req.headers['x-forwarded-for'];
  const clientIp = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  const bucket = ['/api/similar', '/api/tcg-policy'].includes(path) ? 'auxiliary' : 'search';
  const limit = bucket === 'auxiliary' ? 60 : 30;
  const key = clientIp + ':' + bucket;
  const now = Date.now();
  let window = rateWindows.get(key);
  if (!window || now - window.start >= 60_000) {
    if (rateWindows.size >= 5000) {
      for (const [id, entry] of rateWindows) if (now - entry.start >= 60_000) rateWindows.delete(id);
      if (rateWindows.size >= 5000) rateWindows.delete(rateWindows.keys().next().value);
    }
    window = { start: now, count: 0 };
    rateWindows.set(key, window);
  }
  if (window.count >= limit) {
    const seconds = Math.max(1, Math.ceil((60_000 - (now - window.start)) / 1000));
    res.setHeader('Retry-After', String(seconds));
    return false;
  }
  window.count++;
  return true;
}

function cachedResponse(url) {
  const key = url.pathname + url.search;
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (entry.expires <= Date.now()) {
    responseCache.delete(key);
    return null;
  }
  responseCache.delete(key);
  responseCache.set(key, entry);
  return { key, body: entry.body };
}

function storeResponse(key, body, ttlMs) {
  if (!key || !ttlMs) return;
  responseCache.delete(key);
  responseCache.set(key, { body, expires: Date.now() + ttlMs });
  while (responseCache.size > 300) responseCache.delete(responseCache.keys().next().value);
}

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parseListing(value, idMarket = 'EBAY_US') {
  if (/^\d{9,15}$/.test(value)) {
    if (!marketIds.has(idMarket)) throw new ApiError(400, 'เลือก Marketplace ที่รองรับ');
    return { id: value, market: idMarket };
  }
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
    const host = url.hostname.replace(/^www\./, '');
    const market = sandbox && host === 'sandbox.ebay.com' ? 'EBAY_US' : markets.get(host);
    const id = url.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d{9,15})\/?$/)?.[1];
    const variation = url.searchParams.get('var');
    if (market && id && (!variation || /^\d{1,20}$/.test(variation))) return { id, market, variation };
  } catch {}
  throw new ApiError(400, 'กรอกลิงก์หน้าสินค้า eBay ที่มี /itm/ หรือหมายเลขสินค้า');
}

async function mintToken() {
  const credentials = Buffer.from(EBAY_CLIENT_ID + ':' + EBAY_CLIENT_SECRET).toString('base64');
  consumeEbayRequest();
  const response = await fetch(base + '/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + credentials, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'https://api.ebay.com/oauth/api_scope' }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new ApiError(502, 'ขอ Access Token ไม่สำเร็จ (eBay HTTP ' + response.status + ') ตรวจ App ID, Cert ID และ environment');
  const { access_token, expires_in } = await response.json();
  if (!access_token || !(expires_in > 0)) throw new ApiError(502, 'eBay ส่งข้อมูล Token ไม่ครบ');
  cached = { token: access_token, expires: Date.now() + expires_in * 1000 };
  return cached.token;
}

async function token() {
  if (!EBAY_CLIENT_ID || !EBAY_CLIENT_SECRET) throw new ApiError(503, 'ตั้งค่า App ID และ Cert ID ในไฟล์ .env แล้วเริ่มเซิร์ฟเวอร์ใหม่');
  if (cached && cached.expires - Date.now() > 60000) return cached.token;
  pending ??= mintToken().finally(() => { pending = undefined; });
  return pending;
}

function normalizeGradingCompany(value) {
  const text = String(value || '').trim();
  if (/\bPSA\b|professional sports authenticator/i.test(text)) return 'PSA';
  if (/\bBGS\b|\bBeckett\b/i.test(text)) return 'BGS';
  if (/\bCGC\b|certified guaranty company/i.test(text)) return 'CGC';
  if (/\bSGC\b|sportscard guaranty/i.test(text)) return 'SGC';
  return text;
}

function extractSellerDeclaredGrading(title, aspects, condition) {
  const fields = Array.isArray(aspects) ? aspects : [];
  const aspectValue = pattern => {
    const field = fields.find(entry => pattern.test(String(entry?.name || '')) &&
      String(entry?.value ?? '').trim());
    return field ? String(field.value).trim() : '';
  };
  const graderAspect = aspectValue(/professional\s*grader|grading\s*company|grader|grading\s*service/i);
  const gradeAspectRaw = aspectValue(/^(?:grade|card\s*grade|professional\s*grade|grading\s*grade)$/i);
  const certificationNumber = aspectValue(/certification|cert(?:ificate)?\s*(?:number|no\.?|#)|serial\s*(?:number|no\.?|#)/i);
  const companyPattern = /\b(?:PSA|BGS|CGC|SGC|Beckett|Professional Sports Authenticator|Certified Guaranty Company|Sportscard Guaranty)\b/i;
  const titleText = String(title || '');
  const titleCompany = titleText.match(companyPattern)?.[0] || '';
  const gradeCompany = gradeAspectRaw.match(companyPattern)?.[0] || '';
  const company = normalizeGradingCompany(graderAspect || titleCompany || gradeCompany);
  const gradeAspect = gradeAspectRaw.replace(companyPattern, '').replace(/^[\s:#-]+/, '').trim();
  const gradeFromTitle = titleText.match(/\b(?:PSA|BGS|CGC|SGC|Beckett|Professional Sports Authenticator|Certified Guaranty Company|Sportscard Guaranty)\b[\s:#-]*(?:(?:GEM\s*MINT|GEM\s*MT|MINT|PRISTINE|NEAR\s*MINT|NM-MT)\s*)?(10(?:\.0)?|[1-9](?:\.5)?)\b/i)?.[1] || '';
  const grade = gradeAspect || gradeFromTitle;
  const evidenceText = [condition, titleText, ...fields.map(entry => entry?.value)].filter(Boolean).join(' ');
  const explicitlyUngraded = /\bungraded\b|\braw(?:\s+card)?\b|\bnot\s+graded\b/i.test(evidenceText);
  const status = company || grade ? 'Graded' : explicitlyUngraded ? 'Ungraded' : 'Not specified';
  return { company, grade, certificationNumber, status };
}

async function listing({ id, market, variation, browseId, includeVehicles = true }) {
  if (browseId && (!/^v1\|\d{9,15}\|\d{1,20}$/.test(browseId) || browseId.split('|')[1] !== id)) {
    throw new ApiError(400, 'Invalid eBay item identifier');
  }
  const url = new URL(base + (browseId ? '/buy/browse/v1/item/' + encodeURIComponent(browseId) : '/buy/browse/v1/item/get_item_by_legacy_id'));
  if (!browseId) {
    url.searchParams.set('legacy_item_id', id);
    if (variation) url.searchParams.set('legacy_variation_id', variation);
  }
  const call = bearer => {
    consumeEbayRequest();
    return fetch(url, {
      headers: { Authorization: 'Bearer ' + bearer, 'X-EBAY-C-MARKETPLACE-ID': market },
      signal: AbortSignal.timeout(10000),
    });
  };
  const bearer = await token();
  let response = await call(bearer);
  if (response.status === 401) {
    await response.body?.cancel();
    if (cached?.token === bearer) cached = undefined;
    response = await call(await token());
  }
  // Legacy IDs alone can fail for multi-variation listings. Resolve the exact
  // listing through Browse search, which returns a full REST item identifier.
  if (!browseId && (response.status === 400 || response.status === 404)) {
    if (variation) {
      await response.body?.cancel();
      return listing({ id, market, browseId: 'v1|' + id + '|' + variation });
    }
    const candidates = await searchItems({ query: id, market, limit: 12 });
    const match = candidates.items.find(item => String(item.id) === id &&
      /^v1\|\d{9,15}\|\d{1,20}$/.test(item.browseId || '') &&
      item.browseId.split('|')[1] === id);
    if (match) {
      await response.body?.cancel();
      const resolved = await listing({ id, market, browseId: match.browseId });
      return { ...resolved, resolvedVariation: match.browseId.split('|')[2] !== '0' };
    }
  }
  const messages = {
    400: 'eBay ไม่รับหมายเลขสินค้าหรือตัวเลือกสินค้านี้',
    403: 'eBay ปฏิเสธสิทธิ์ Browse API ตรวจสิทธิ์ของคีย์และ environment',
    404: 'ไม่พบสินค้าหรือสินค้านี้อาจสิ้นสุดการขายแล้ว ตรวจเลขสินค้าและ marketplace',
    429: 'ถึงขีดจำกัดการเรียก eBay API ลองใหม่ภายหลัง',
  };
  if (!response.ok) throw new ApiError(messages[response.status] ? response.status : 502,
    messages[response.status] ?? 'ดึงข้อมูลจาก eBay ไม่สำเร็จ (HTTP ' + response.status + ')');
  const item = await response.json();
  const soldQuantity = (item.estimatedAvailabilities || []).reduce((max, entry) =>
    entry.estimatedSoldQuantity != null && Number.isFinite(Number(entry.estimatedSoldQuantity)) ? Math.max(max ?? 0, Number(entry.estimatedSoldQuantity)) : max, null);
  const fitmentFields = [...(item.compatibilityProperties || []), ...(item.localizedAspects || [])];
  const vehicleFitment = fitmentFields.filter(field => /compatible\s*(vehicle|make|model|year)|vehicle\s*(fitment|application)|fitment/i.test(field.name || ''))
    .map(field => ({ name: field.name, value: field.value })).filter(field => field.value);
  const compatibleVehicles = includeVehicles ? await getCompatibleVehicles(id, market) : [];
  return {
    id, browseId: item.itemId || '', market, title: item.title, image: item.image?.imageUrl,
    price: item.currentBidPrice ?? item.price, condition: item.condition,
    grading: extractSellerDeclaredGrading(item.title, item.localizedAspects, item.condition),
    conditionDescriptors: item.conditionDescriptors || [],
    seller: item.seller?.username, feedback: item.seller?.feedbackPercentage,
    shipping: item.shippingOptions?.[0]?.shippingCost, link: item.itemWebUrl,
    description: item.shortDescription, location: item.itemLocation?.country,
    categoryId: item.leafCategoryIds?.[0], categoryPath: item.categoryPath,
    soldQuantity, vehicleFitment, compatibleVehicles,
    cardAspects: (item.localizedAspects || []).filter(a => /^(character|card name|set|set name|expansion|card number|language|parallel|variety|variant|print|features|rarity|professional grader|grading company|grader|grade|card grade|professional grade|grading grade|certification number|certification|cert number|cert no|serial number|serial no)$/i.test(a.name || ''))
      .map(a => ({ name: a.name, value: a.value })).filter(a => a.value),
  };
}

function decodeXml(value) {
  return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function xmlText(source, name) {
  const match = source.match(new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${name}\\s*>`, 'i'));
  return match ? decodeXml(match[1].replace(/<[^>]+>/g, '').trim()) : '';
}

async function getCompatibleVehicles(id, market) {
  if (!EBAY_USER_ACCESS_TOKEN || !tradingSiteIds.has(market)) return [];
  try {
    consumeEbayRequest();
    const response = await fetch('https://api.ebay.com/ws/api.dll', {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml',
        'X-EBAY-API-CALL-NAME': 'GetItem',
        'X-EBAY-API-SITEID': tradingSiteIds.get(market),
        'X-EBAY-API-COMPATIBILITY-LEVEL': '1477',
        'X-EBAY-API-IAF-TOKEN': EBAY_USER_ACCESS_TOKEN,
      },
      body: `<?xml version="1.0" encoding="utf-8"?><GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents"><ItemID>${id}</ItemID><IncludeItemCompatibilityList>true</IncludeItemCompatibilityList><DetailLevel>ReturnAll</DetailLevel></GetItemRequest>`,
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return [];
    const xml = await response.text();
    const entries = [...xml.matchAll(/<(?:[\w-]+:)?Compatibility\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?Compatibility\s*>/gi)];
    return entries.map(([, entry]) => {
      const fields = [...entry.matchAll(/<(?:[\w-]+:)?NameValueList\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?NameValueList\s*>/gi)]
        .map(([, pair]) => ({ name: xmlText(pair, 'Name'), value: xmlText(pair, 'Value') }))
        .filter(field => field.name && field.value);
      return fields.map(field => `${field.name} ${field.value}`).join(' · ');
    }).filter(Boolean);
  } catch {
    return [];
  }
}

async function browseGet(path, market, body) {
  const itemKey = !body && /^\/buy\/browse\/v1\/item\/v1%7C/i.test(path) ? market + ':' + path : null;
  if (itemKey) {
    const entry = browseItemCache.get(itemKey);
    if (entry && entry.expires > Date.now()) return entry.promise;
    browseItemCache.delete(itemKey);
    if (browseItemCache.size >= 500) browseItemCache.delete(browseItemCache.keys().next().value);
    const promise = browseGetUncached(path, market, body);
    browseItemCache.set(itemKey, { promise, expires: Date.now() + 180000 });
    try { return await promise; }
    catch (error) { browseItemCache.delete(itemKey); throw error; }
  }
  return browseGetUncached(path, market, body);
}

async function browseGetUncached(path, market, body) {
  const call = bearer => {
    consumeEbayRequest();
    return fetch(base + path, {
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      headers: { Authorization: 'Bearer ' + bearer, 'X-EBAY-C-MARKETPLACE-ID': market, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      signal: AbortSignal.timeout(12000),
    });
  };
  const bearer = await token();
  let response = await call(bearer);
  if (response.status === 401) {
    await response.body?.cancel();
    if (cached?.token === bearer) cached = undefined;
    response = await call(await token());
  }
  if (!response.ok) {
    const messages = {
      400: 'เงื่อนไขค้นหาไม่ถูกต้อง ตรวจคำค้น หมวดหมู่ หรือช่วงราคา',
      403: 'eBay ปฏิเสธสิทธิ์ Browse API ตรวจสิทธิ์ของคีย์และ environment',
      429: 'ถึงขีดจำกัดการเรียก eBay API ลองใหม่ภายหลัง',
    };
    throw new ApiError(messages[response.status] ? response.status : 502,
      messages[response.status] ?? 'ค้นหาบน eBay ไม่สำเร็จ (HTTP ' + response.status + ')');
  }
  return response.json();
}

function shapeSummary(item, market) {
  const soldQuantity = (item.estimatedAvailabilities || []).reduce((max, entry) =>
    entry.estimatedSoldQuantity != null && Number.isFinite(Number(entry.estimatedSoldQuantity)) ? Math.max(max ?? 0, Number(entry.estimatedSoldQuantity)) : max, null);
  return {
    id: item.legacyItemId || item.itemId?.split('|')[1] || '',
    browseId: item.itemId || '',
    market, title: item.title, image: item.image?.imageUrl,
    price: item.price, condition: item.condition, seller: item.seller?.username,
    link: item.itemWebUrl, shipping: item.shippingOptions?.[0]?.shippingCost,
    location: item.itemLocation?.country,
    categoryPath: item.categoryPath || (item.categories || []).map(category => category.categoryName).filter(Boolean).join('|'),
    soldQuantity,
    compatibleVehicles: [],
    vehicleFitment: [...(item.compatibilityProperties || []), ...(item.localizedAspects || [])]
      .filter(field => /compatible\s*(vehicle|make|model|year)|vehicle\s*(fitment|application)|fitment/i.test(field.name || ''))
      .map(field => ({ name: field.name, value: field.value })).filter(field => field.value),
  };
}

function marketMedian(items, minimum = 5) {
  const first = (items || []).find(item => item.price?.value != null &&
    Number.isFinite(Number(item.price.value)) && item.price?.currency);
  if (!first) return { value: null, min: null, max: null, currency: null, sampleSize: 0,
    minimumSampleSize: minimum, status: 'no-data', checkedAt: new Date().toISOString() };
  const prices = items.filter(item => item.price?.value != null && item.price.currency === first.price.currency)
    .map(item => Number(item.price.value)).filter(value => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  const enough = prices.length >= minimum;
  const middle = Math.floor(prices.length / 2);
  const median = enough ? (prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2) : null;
  return { value: median == null ? null : median.toFixed(2),
    min: prices.length ? prices[0].toFixed(2) : null,
    max: prices.length ? prices[prices.length - 1].toFixed(2) : null,
    currency: first.price.currency, sampleSize: prices.length, minimumSampleSize: minimum,
    status: enough ? 'ready' : 'insufficient-sample', checkedAt: new Date().toISOString() };
}

async function searchItems({ query, market, categoryId, condition, minPrice, maxPrice, sort = 'BEST_MATCH', limit = 12 }) {
  const params = new URLSearchParams({ q: query, limit: String(limit), sort });
  if (categoryId) params.set('category_ids', categoryId);
  const filters = [];
  if (condition) filters.push('conditions:{' + condition + '}');
  if (minPrice || maxPrice) filters.push('price:[' + (minPrice || '*') + '..' + (maxPrice || '*') + ']');
  if (filters.length) params.set('filter', filters.join(','));
  const payload = await browseGet('/buy/browse/v1/item_summary/search?' + params, market);
  return { items: (payload.itemSummaries || []).map(item => shapeSummary(item, market)), total: payload.total ?? null };
}


function exactNormalize(value) {
  return String(value ?? '').normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}

function aspectExact(aspects, names) {
  for (const name of names) {
    const values = [...new Set((aspects || []).filter(a => name.test(String(a?.name || '')))
      .flatMap(a => (Array.isArray(a.value) ? a.value : [a.value]))
      .map(v => String(v ?? '').trim()).filter(Boolean))];
    if (values.length === 1) return values[0];
    if (values.length > 1) return '';
  }
  return '';
}

function cardConditionExact(descriptors) {
  const values = (descriptors || []).filter(d => /card\s*condition/i.test(String(d?.name || d?.conditionDescriptorName || '')))
    .flatMap(d => (d.values || d?.conditionDescriptorValues || []).map(v => String(v?.content ?? v?.name ?? v?.conditionDescriptorValueName ?? '').trim()))
    .filter(Boolean);
  const unique = [...new Set(values)];
  return unique.length === 1 ? unique[0] : '';
}

function escapeTitlePhrase(value) {
  return String(value || '').replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
}

function variantFromListingTitle(item, identity) {
  let title = String(item?.title || '');
  if (!title) return '';
  const phrases = [
    identity.cardName, identity.set, identity.number, identity.language,
    identity.grader && identity.grade ? identity.grader + ' ' + identity.grade : '',
    identity.grader && identity.grade ? identity.grader + identity.grade : '',
    identity.condition, identity.cardCondition,
  ].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const phrase of phrases) {
    const escaped = escapeTitlePhrase(phrase.trim());
    if (!escaped) continue;
    title = title.replace(new RegExp('(^|[^a-z0-9])' + escaped + '(?=$|[^a-z0-9])', 'ig'), ' ');
  }
  title = title
    .replace(/\b(?:psa|bgs|cgc|sgc)\s*\d{1,2}(?:\.5)?\b/gi, ' ')
    .replace(/\b(?:pokemon|pok[eé]mon|tcg|trading|card|cards|graded|grading|gem|mint|near|nm|upc|slab|certified|authentic|excellent|good|poor|lightly|played|moderately|heavily|damaged)\b/gi, ' ')
    .replace(/\b(?:ex|gx|vmax|vstar|v)\b/gi, ' ')
    .replace(/[^a-z0-9]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/\b(?:promo|black star|gold star|holo|holographic|reverse|full art|alt art|illustration rare|special illustration|secret rare|ultra rare|shiny|radiant|stamped|first edition|1st edition|shadowless|delta species|shining|prerelease|pre release)\b/i.test(title)) return '';
  return title;
}

function resolveTcgCardNumber(identity, title) {
  const current = String(identity?.number || '').trim().match(/^(\d{1,4})(?:\s*\/\s*(\d{1,4}))?$/);
  if (!current || current[2]) return identity;
  const matches = [...String(title || '').matchAll(/\b(\d{1,4})\s*\/\s*(\d{1,4})\b/g)]
    .filter(match => Number(match[1]) === Number(current[1]));
  const unique = [...new Set(matches.map(match => Number(match[1]) + '/' + Number(match[2])))];
  if (unique.length === 1) identity.number = unique[0];
  else if (unique.length > 1) identity.number = '';
  return identity;
}

function strictCardIdentity(item, fallbackCategoryId = '') {
  const aspects = item?.cardAspects || [];
  const identity = {
    cardName: aspectExact(aspects, [/^card name$/i, /^character$/i]),
    set: aspectExact(aspects, [/^set$/i, /^set name$/i, /^expansion$/i]),
    number: aspectExact(aspects, [/^card number$/i]),
    language: aspectExact(aspects, [/^language$/i]),
    variant: aspectExact(aspects, [/^variant$/i, /^parallel$/i, /^variety$/i, /^features$/i, /^print$/i]),
    categoryId: String(item?.categoryId || fallbackCategoryId || ''),
    gradingStatus: item?.grading?.status || 'Not specified',
    grader: item?.grading?.company || '',
    grade: item?.grading?.grade || '',
    condition: item?.condition || '',
    cardCondition: cardConditionExact(item?.conditionDescriptors),
  };
  if (!identity.variant) identity.variant = variantFromListingTitle(item, identity);
  return resolveTcgCardNumber(identity, item?.title);
}

function strictIdentityMissing(identity) {
  return [
    ['cardName', 'Card name'], ['set', 'Set / expansion'], ['number', 'Card number'],
    ['language', 'Language'], ['variant', 'Variant / print'], ['categoryId', 'Card category'],
  ].filter(([key]) => !String(identity[key] || '').trim()).map(([, label]) => label);
}

function strictIdentityMatches(target, candidate) {
  for (const key of ['cardName', 'set', 'number', 'language', 'variant', 'categoryId']) {
    if (!target[key] || !candidate[key] || exactNormalize(target[key]) !== exactNormalize(candidate[key])) return false;
  }
  return true;
}

function titleHasWords(title, value) {
  const source = ' ' + String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  const words = String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every(word => source.includes(' ' + word + ' '));
}

function titleHasCardNumber(title, value) {
  const raw = String(value || '').match(/\d{1,4}/)?.[0];
  if (!raw) return false;
  const number = String(Number(raw));
  return new RegExp('(?:^|\\D)0*' + number + '(?:\\D|$)', 'i').test(String(title || ''));
}

function titleHasExactCardNumber(title, value) {
  const match = String(value || '').trim().match(/^(\d{1,4})(?:\s*\/\s*(\d{1,4}))?$/);
  if (!match) return false;
  if (!match[2]) return titleHasCardNumber(title, match[1]);
  const pattern = new RegExp('(?:^|\\D)0*' + Number(match[1]) + '\\s*\\/\\s*0*' + Number(match[2]) + '(?:\\D|$)', 'i');
  return pattern.test(String(title || ''));
}

function titleSupportsGradedCard(identity, candidateIdentity, title, grader, grade) {
  const text = String(title || '');
  if (!titleHasWords(text, identity.cardName)) return false;
  const setWords = String(identity.set || '').toLowerCase()
    .replace(/\bswsh\b|\bsword\b|\bshield\b|\bpokemon\b|\btcg\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
  if (!titleHasWords(text, setWords) || !titleHasExactCardNumber(text, identity.number)) return false;
  if (!titleHasWords(text, identity.variant)) return false;
  if (candidateIdentity?.categoryId &&
      exactNormalize(candidateIdentity.categoryId) !== exactNormalize(identity.categoryId)) return false;
  if (candidateIdentity?.number &&
      exactNormalize(candidateIdentity.number) !== exactNormalize(identity.number)) return false;
  const language = exactNormalize(identity.language);
  const titleWords = new Set(text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(/\s+/).filter(Boolean));
  const foreignLanguages = ['japanese','korean','chinese','german','french','spanish','italian','portuguese','thai','dutch','russian'];
  if (language === 'english') {
    if (foreignLanguages.some(word => titleWords.has(word))) return false;
  } else if (!titleWords.has(String(identity.language || '').toLowerCase())) {
    return false;
  }
  if (candidateIdentity?.language &&
      exactNormalize(candidateIdentity.language) !== language) return false;
  const declared = extractSellerDeclaredGrading(text, [], candidateIdentity?.condition || '');
  return declared.status === 'Graded' &&
    declared.company.toUpperCase() === grader.toUpperCase() &&
    exactNormalize(declared.grade) === exactNormalize(grade);
}

function exactPhraseInTitle(title, value) {
  const source = String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const phrase = String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!phrase) return false;
  return (' ' + source + ' ').includes(' ' + phrase + ' ');
}

function medianSummary(items, currency, minimum = 1) {
  const valid = (items || []).filter(item => item?.price?.currency === currency &&
    item?.price?.value != null && Number.isFinite(Number(item.price.value)));
  const prices = valid.map(item => Number(item.price.value)).sort((a, b) => a - b);
  const middle = Math.floor(prices.length / 2);
  const enough = prices.length >= minimum;
  return {
    value: enough ? (prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2).toFixed(2) : null,
    min: prices.length ? prices[0].toFixed(2) : null,
    max: prices.length ? prices[prices.length - 1].toFixed(2) : null,
    currency, sampleSize: prices.length, minimumSampleSize: minimum,
    status: enough ? 'ready' : 'insufficient-sample',
    checkedAt: new Date().toISOString(),
  };
}

async function exactCardMarketSearch(params, options = {}) {
  const market = params.get('market') || 'EBAY_US';
  if (!marketIds.has(market)) throw new ApiError(400, 'Unsupported marketplace.');
  const categoryId = params.get('categoryId') || '';
  if (!/^\d{1,12}$/.test(categoryId)) return { ready: false, missing: ['Card category'], reason: 'The source listing does not provide a verified card category.' };
  const identity = {
    cardName: (params.get('cardName') || '').trim(),
    set: (params.get('set') || '').trim(),
    number: (params.get('number') || '').trim(),
    language: (params.get('language') || '').trim(),
    variant: (params.get('variant') || '').trim(),
    categoryId,
  };
  const missing = strictIdentityMissing(identity);
  if (missing.length) return { ready: false, missing, reason: 'Complete all card identity fields before calculating a market median.' };
  const group = params.get('gradeGroup') || 'raw';
  if (!['raw','graded'].includes(group)) throw new ApiError(400, 'Invalid grade group.');
  const grader = group === 'graded' ? (params.get('grader') || 'PSA').trim().toUpperCase() : '';
  const grade = group === 'graded' ? (params.get('grade') || '').trim() : '';
  const rawCondition = group === 'raw' ? (params.get('rawCondition') || '').trim() : '';
  if (group === 'graded' && (!['PSA','BGS','CGC','SGC'].includes(grader) || !/^(?:10|9|8|7|6|5|4|3|2|1)(?:\.5)?$/.test(grade))) {
    return { ready: false, missing: ['Grading company and grade'], reason: 'The source listing does not provide a verified grading company and grade.' };
  }
  if (group === 'raw' && !rawCondition) {
    return { ready: false, missing: ['Raw card condition'], reason: 'Choose the exact raw-card condition before calculating its market median.' };
  }
  const currency = (params.get('currency') || 'USD').toUpperCase();
  const query = [identity.cardName, identity.set, identity.number, identity.language, identity.variant,
    group === 'graded' ? grader + ' ' + grade : rawCondition].join(' ').slice(0, 120);
  const candidateLimit = Number(options.candidateLimit || 8);
  if (!Number.isInteger(candidateLimit) || candidateLimit < 5 || candidateLimit > 8) throw new ApiError(400, 'Invalid exact-match candidate limit.');
  const queryVariants = group === 'graded' ? [
    query,
    [identity.cardName, identity.set, identity.number, grader, grade].join(' ').slice(0, 120),
    [identity.cardName, identity.set, grader, grade].join(' ').slice(0, 120),
    [identity.cardName, identity.number, grader, grade].join(' ').slice(0, 120),
  ] : [query];
  const seenQueries = new Set();
  const seen = new Set();
  const excludedIds = new Set([
    params.get('excludeId'),
    ...(params.get('excludeIds') || '').split(','),
  ].filter(Boolean).map(String));
  const bundlePattern = /\b(?:lot|bundle|collection|assorted|various|booster|sealed|pack|box|tin|bulk|you pick|choose your card|master set|complete set|set of|multiple cards)\b/i;
  const activeMatches = [];
  let structuredMatches = 0, titleMatches = 0;
  for (const searchQuery of queryVariants) {
    // Stop after the first query variant that finds verified matches.
    if (activeMatches.length) break;
    const normalizedQuery = searchQuery.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!normalizedQuery || seenQueries.has(normalizedQuery) || activeMatches.length >= 50) continue;
    seenQueries.add(normalizedQuery);
    const candidates = await searchItems({ query: searchQuery, market, categoryId, limit: candidateLimit });
    let next = 0;
    const workers = Array.from({ length: Math.min(6, candidates.items.length) }, async () => {
      while (next < candidates.items.length && activeMatches.length < 50) {
        const index = next++;
        const candidate = candidates.items[index];
        if (bundlePattern.test(candidate.title || '')) continue;
        if (!candidate.id || excludedIds.has(String(candidate.id)) || seen.has(candidate.id)) continue;
        seen.add(candidate.id);
        if (group === 'graded' &&
            !titleSupportsGradedCard(identity, null, candidate.title, grader, grade)) continue;
        try {
          const detail = await listing({ id: candidate.id, market, browseId: candidate.browseId, includeVehicles: false });
          const candidateIdentity = strictCardIdentity(detail, categoryId);
          let matchType = '';
          if (group === 'graded') {
            if (candidateIdentity.gradingStatus !== 'Graded' || candidateIdentity.grader.toUpperCase() !== grader ||
                exactNormalize(candidateIdentity.grade) !== exactNormalize(grade)) continue;
            if (strictIdentityMatches(identity, candidateIdentity)) matchType = 'structured';
            else if (titleSupportsGradedCard(identity, candidateIdentity, detail.title, grader, grade)) matchType = 'title';
            else continue;
          } else {
            if (!strictIdentityMatches(identity, candidateIdentity) ||
                candidateIdentity.gradingStatus !== 'Ungraded' ||
                exactNormalize(candidateIdentity.cardCondition) !== exactNormalize(rawCondition)) continue;
            matchType = 'structured';
          }
          if (detail.price?.currency !== currency || !Number.isFinite(Number(detail.price?.value))) continue;
          if (activeMatches.length >= 50) continue;
          if (matchType === 'structured') structuredMatches++;
          else if (matchType === 'title') titleMatches++;
          activeMatches.push(detail);
        } catch {
          // A candidate that cannot be verified is excluded, never treated as a match.
        }
      }
    });
    await Promise.all(workers);
  }
  const active = medianSummary(activeMatches, currency, 1);
  return {
    ready: true,
    matchingMethod: titleMatches ? 'structured-and-title-verified' : 'structured-exact-match',
    marketSource: 'active-listings',
    minimumSampleSize: 1,
    identity, gradeGroup: group, grader, grade, rawCondition,
    active: { available: true, items: activeMatches, median: active,
      structuredMatches, titleMatches },
  };
}

// For a TCG keyword search, choose the first verifiable single-card result as
// the anchor, then calculate an Active-only median from listings that match
// every structured card identity and condition field.
function requestedTcgGrading(query) {
  const match = String(query || '').match(/\b(PSA|BGS|CGC|SGC)\s*(10|9(?:\.5)?|8(?:\.5)?|7(?:\.5)?|6(?:\.5)?|5(?:\.5)?|4(?:\.5)?|3(?:\.5)?|2(?:\.5)?|1(?:\.5)?)?\b/i);
  return match ? { grader: match[1].toUpperCase(), grade: match[2] || '' } : null;
}

function tcgGradingMatchesQuery(title, identity, query) {
  const requested = requestedTcgGrading(query);
  if (!requested) return true;
  const declared = identity?.gradingStatus === 'Graded'
    ? { status: 'Graded', company: identity.grader || '', grade: identity.grade || '' }
    : extractSellerDeclaredGrading(title, [], identity?.condition || '');
  if (declared.status !== 'Graded' ||
      String(declared.company || '').toUpperCase() !== requested.grader) return false;
  return !requested.grade || exactNormalize(declared.grade) === exactNormalize(requested.grade);
}

function titleMatchesTcgQuery(title, query, requireGrade = true) {
  const rawQuery = String(query || '').trim();
  if (!rawQuery) return true;
  const normalizeWords = value => String(value || '').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) || [];
  const titleWords = new Set(normalizeWords(title));
  const fractions = [...rawQuery.matchAll(/\b(\d{1,4})\s*\/\s*(\d{1,4})\b/g)];
  for (const match of fractions) {
    const pattern = new RegExp('(?:^|\\D)0*' + Number(match[1]) + '\\s*\\/\\s*0*' + Number(match[2]) + '(?:\\D|$)', 'i');
    if (!pattern.test(String(title || ''))) return false;
  }
  const withoutFractions = rawQuery.replace(/\b\d{1,4}\s*\/\s*\d{1,4}\b/g, ' ');
  const tokens = normalizeWords(withoutFractions);
  const generic = new Set(['tcg', 'trading', 'card', 'cards', 'the', 'and', 'for', 'with', 'of', 'in', 'on', 'to', 'from', 'by']);
  const graders = new Set(['psa', 'bgs', 'cgc', 'sgc']);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (generic.has(token)) continue;
    const combinedGrade = token.match(/^(psa|bgs|cgc|sgc)\d{1,2}(?:5)?$/);
    if (combinedGrade || graders.has(token)) continue;
    if (/^\d+$/.test(token)) {
      if (i > 0 && graders.has(tokens[i - 1])) continue;
      if (!titleHasCardNumber(title, token)) return false;
      continue;
    }
    if (!titleWords.has(token)) return false;
  }
  return !requireGrade || tcgGradingMatchesQuery(title, null, rawQuery);
}

function titleCardNumberConsistent(title, number) {
  const target = String(number || '').match(/^(\d{1,4})\s*\/\s*(\d{1,4})$/);
  if (!target) return true;
  const titleNumbers = [...String(title || '').matchAll(/\b(\d{1,4})\s*\/\s*(\d{1,4})\b/g)];
  if (!titleNumbers.length) return true;
  const uniqueNumbers = [...new Set(titleNumbers.map(match =>
    Number(match[1]) + '/' + Number(match[2])))];
  return uniqueNumbers.length === 1 &&
    uniqueNumbers[0] === Number(target[1]) + '/' + Number(target[2]);
}

function listingMatchesTcgQuery(candidate, identity, query) {
  if (!titleCardNumberConsistent(candidate?.title, identity?.number)) return false;
  const cardName = String(identity?.cardName || '').trim();
  const requestedNameWords = (cardName.toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter(word => titleHasWords(query, word));
  if (requestedNameWords.length &&
      !requestedNameWords.every(word => titleHasWords(candidate?.title, word))) return false;
  const searchable = [
    candidate?.title, identity?.cardName, identity?.set, identity?.number,
    identity?.language, identity?.variant, identity?.grader, identity?.grade,
    identity?.cardCondition,
  ].filter(Boolean).join(' ');
  if (!titleMatchesTcgQuery(searchable, query, false)) return false;
  return tcgGradingMatchesQuery(candidate?.title, identity, query);
}

function sameTcgMarketIdentity(target, candidate) {
  if (!target || !candidate || !strictIdentityMatches(target, candidate)) return false;
  if (exactNormalize(target.gradingStatus) !== exactNormalize(candidate.gradingStatus)) return false;
  if (target.gradingStatus === 'Graded') {
    return exactNormalize(target.grader) === exactNormalize(candidate.grader) &&
      exactNormalize(target.grade) === exactNormalize(candidate.grade);
  }
  if (target.gradingStatus === 'Ungraded') {
    return exactNormalize(target.cardCondition) === exactNormalize(candidate.cardCondition);
  }
  return false;
}

function parseTcgTargetIdentity(value) {
  if (!value) return null;
  try {
    const identity = JSON.parse(value);
    if (!identity || typeof identity !== 'object' || Array.isArray(identity)) return null;
    if (strictIdentityMissing(identity).length) return null;
    if (identity.gradingStatus === 'Graded') {
      if (!['PSA', 'BGS', 'CGC', 'SGC'].includes(String(identity.grader || '').toUpperCase()) ||
          !/^(?:10|9|8|7|6|5|4|3|2|1)(?:\.5)?$/.test(String(identity.grade || ''))) return null;
    } else if (identity.gradingStatus === 'Ungraded') {
      if (!identity.cardCondition) return null;
    } else return null;
    return identity;
  } catch {
    return null;
  }
}

// TCG search is anchored to one verified card identity. Every displayed listing
// must match that same card, language, print, grading company and grade.
async function exactActiveMedianForTcg(items, market, selectedCategoryId, query = '', suppliedIdentity = '') {
  const bundlePattern = /\b(?:lot|bundle|collection|assorted|various|booster|sealed|pack|box|tin|bulk|you pick|choose your card|master set|complete set|set of|multiple cards)\b/i;
  // Filter by the visible query before requesting individual listing details.
  // This avoids spending Browse API calls on unrelated Pokémon or wrong card names.
  const candidates = (items || []).filter(candidate =>
    candidate?.id && !bundlePattern.test(candidate.title || '') &&
    titleMatchesTcgQuery(candidate.title, query, false)
  ).slice(0, 12);
  const displayItemIds = new Set(candidates
    .filter(candidate => titleMatchesTcgQuery(candidate.title, query, true))
    .map(candidate => String(candidate.id)));
  const verified = [];
  let detailNext = 0;
  const suppliedTarget = parseTcgTargetIdentity(suppliedIdentity);

  const detailWorkers = Array.from({ length: Math.min(6, candidates.length) }, async () => {
    while (detailNext < candidates.length) {
      const index = detailNext++;
      const candidate = candidates[index];
      const itemId = String(candidate.id || '');
      let detail;
      try {
        detail = await listing({
          id: itemId, market, browseId: candidate.browseId, includeVehicles: false,
        });
      } catch {
        continue;
      }
      const identity = strictCardIdentity(detail, selectedCategoryId);
      if (!/^\\d{1,12}$/.test(identity.categoryId)) continue;
      if (!listingMatchesTcgQuery(candidate, identity, query)) continue;
      if (suppliedTarget && !sameTcgMarketIdentity(suppliedTarget, identity)) continue;

      // Incomplete identity may still be displayed when its title matches,
      // but it must never enter a market-price sample.
      displayItemIds.add(itemId);
      if (strictIdentityMissing(identity).length) continue;
      if (identity.gradingStatus === 'Graded') {
        if (!['PSA', 'BGS', 'CGC', 'SGC'].includes(String(identity.grader || '').toUpperCase()) ||
            !/^(?:10|9|8|7|6|5|4|3|2|1)(?:\\.5)?$/.test(String(identity.grade || ''))) continue;
      } else if (identity.gradingStatus === 'Ungraded') {
        if (!identity.cardCondition) continue;
      } else continue;
      const currency = String(detail.price?.currency || '').toUpperCase();
      if (!currency || !Number.isFinite(Number(detail.price?.value)) || Number(detail.price.value) <= 0) continue;
      verified.push({ candidate, detail, identity, currency });
    }
  });
  await Promise.all(detailWorkers);

  // A keyword such as "Pikachu PSA 10" can contain many different Pikachu
  // prints. Group by the complete identity so card numbers, sets, languages,
  // variants, grading companies and grades are never pooled together.
  const groupMap = new Map();
  for (const record of verified) {
    const identity = record.identity;
    const key = JSON.stringify([
      exactNormalize(identity.cardName), exactNormalize(identity.set),
      exactNormalize(identity.number), exactNormalize(identity.language),
      exactNormalize(identity.variant), exactNormalize(identity.categoryId),
      exactNormalize(identity.gradingStatus), exactNormalize(identity.grader),
      exactNormalize(identity.grade), exactNormalize(identity.cardCondition),
      record.currency,
    ]);
    if (!groupMap.has(key)) groupMap.set(key, {
      identity, currency: record.currency, records: [],
    });
    groupMap.get(key).records.push(record);
  }

  const byItem = Object.create(null);
  const groups = [];
  const comparisonItemIds = [];
  for (const group of groupMap.values()) {
    const activeItems = group.records.map(record => record.detail);
    const median = medianSummary(activeItems, group.currency, 1);
    if (!median.value) continue;
    const identity = group.identity;
    const gradeLabel = identity.gradingStatus === 'Graded'
      ? String(identity.grader).toUpperCase() + ' ' + identity.grade
      : String(identity.cardCondition || 'Ungraded');
    const identityLabel = [
      identity.cardName, identity.set, '#' + identity.number,
      identity.language, identity.variant, gradeLabel,
    ].filter(Boolean).join(' · ');
    const comparison = {
      status: 'ready', primarySource: 'active', median,
      active: {
        available: true, median, sampleSize: median.sampleSize,
        minimumSampleSize: 1, min: median.min, max: median.max,
        currency: group.currency,
      },
      sampleSize: median.sampleSize, minimumSampleSize: 1,
      min: median.min, max: median.max, currency: group.currency,
      identityLabel,
    };
    const itemIds = [];
    for (const record of group.records) {
      const id = String(record.detail.id || record.candidate.id);
      if (!id) continue;
      itemIds.push(id);
      comparisonItemIds.push(id);
      byItem[id] = comparison;
      displayItemIds.add(id);
    }
    groups.push({
      identityLabel, median, sampleSize: median.sampleSize,
      currency: group.currency, itemIds,
    });
  }
  groups.sort((a, b) => b.sampleSize - a.sampleSize || a.identityLabel.localeCompare(b.identityLabel));
  const uniqueDisplayIds = [...displayItemIds];
  const uniqueComparisonIds = [...new Set(comparisonItemIds)];
  const singleGroup = groups.length === 1 ? groups[0] : null;
  const totalSample = groups.reduce((sum, group) => sum + group.sampleSize, 0);
  const reason = groups.length
    ? null
    : uniqueDisplayIds.length
      ? 'พบรายการที่ตรงชื่อและเกรด แต่ข้อมูลชุด หมายเลข ภาษา หรือลายพิมพ์ยังไม่ครบ จึงไม่รวมราคาเพื่อป้องกันราคากลางผิดรุ่น'
      : 'ไม่พบรายการที่ตรงกับชื่อการ์ดและเกรดที่ค้นหา';

  return {
    ready: groups.length > 0,
    matchingMethod: 'exact-query-and-card-identity-groups',
    marketSource: 'active-listings',
    minimumSampleSize: 1,
    identity: suppliedTarget && singleGroup ? suppliedTarget : null,
    identityLabel: singleGroup?.identityLabel || null,
    gradeGroup: singleGroup ? (singleGroup.median ? 'verified' : '') : 'multiple',
    active: {
      available: true,
      median: singleGroup?.median || null,
      sampleSize: totalSample,
      minimumSampleSize: 1,
      groups,
    },
    groups,
    comparisonMedian: singleGroup?.median || null,
    comparisonSource: singleGroup ? 'active' : 'separate-by-card-identity',
    comparisonItemIds: uniqueComparisonIds,
    matchingItemIds: uniqueComparisonIds,
    displayItemIds: uniqueDisplayIds,
    anchorItemId: uniqueComparisonIds[0] || '',
    byItem,
    reason,
  };
}

async function enrichListingMetrics(items, market, concurrency = 4) {
  const enriched = [...items];
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      const item = items[index];
      if (!item.id || (item.soldQuantity != null && item.vehicleFitment?.length && (!EBAY_USER_ACCESS_TOKEN || item.compatibleVehicles?.length))) continue;
      try {
        const details = await listing({ id: item.id, market });
        enriched[index] = {
          ...item,
          soldQuantity: item.soldQuantity ?? details.soldQuantity,
          vehicleFitment: item.vehicleFitment?.length ? item.vehicleFitment : details.vehicleFitment,
          compatibleVehicles: details.compatibleVehicles?.length ? details.compatibleVehicles : item.compatibleVehicles || [],
        };
      } catch {
        // Search summaries are still useful if an individual listing can't be enriched.
      }
    }
  });
  await Promise.all(workers);
  return enriched;
}

function json(res, status, data, cacheKey = null, cacheTtl = 0) {
  const body = JSON.stringify(data);
  if (status === 200) storeResponse(cacheKey, body, cacheTtl);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

const research = createResearch({ browseGet, shapeSummary, enrichListingMetrics, marketMedian, ApiError, marketIds });

if (process.argv.includes('--check-token')) {
  try {
    await token();
    console.log('OAuth สำเร็จ (' + EBAY_ENV + ') อายุคงเหลือ ' + Math.floor((cached.expires - Date.now()) / 1000) + ' วินาที');
  } catch (error) {
    console.error(error instanceof ApiError ? error.message : 'เชื่อมต่อ OAuth ไม่สำเร็จ');
    process.exitCode = 1;
  }
} else {
  createServer(async (req, res) => {
    const researchUrl = new URL(req.url, 'http://localhost');
    if (researchUrl.pathname === '/api/research' && req.method === 'POST') {
      try {
        if (!checkRequestRate(req, res, researchUrl.pathname)) throw new ApiError(429, 'ค้นหาถี่เกินไป กรุณารอสักครู่แล้วลองใหม่');
        const image = await research.readImage(req);
        return json(res, 200, await research.search(researchUrl, image));
      } catch (error) {
        return json(res, error.status ?? 502, { error: error instanceof ApiError ? error.message : 'Image search failed. Please try again.', ...(res.getHeader('Retry-After') ? { retryAfter: Number(res.getHeader('Retry-After')) } : {}) });
      }
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/search') {
      res.writeHead(302, { Location: '/?mode=keyword#search-panel', 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (url.pathname === '/' || url.pathname === '/client.js' || url.pathname === '/search' || url.pathname === '/search.js' || url.pathname === '/search.css' || url.pathname === '/dashboard.css' || url.pathname === '/hero-car.webp') {
      const assets = {
        '/': [page, 'text/html; charset=utf-8'],
        '/client.js': [client, 'text/javascript; charset=utf-8'],
        '/search': [searchPage, 'text/html; charset=utf-8'],
        '/search.js': [searchClient, 'text/javascript; charset=utf-8'],
        '/search.css': [searchStyles, 'text/css; charset=utf-8'],
        '/dashboard.css': [dashboardStyles, 'text/css; charset=utf-8'],
        '/hero-car.webp': [heroCar, 'image/webp'],
      };
      res.writeHead(200, { 'Content-Type': assets[url.pathname][1] });
      return res.end(assets[url.pathname][0]);
    }
    try {
      if (url.pathname.startsWith('/api/')) {
        const hit = cachedResponse(url);
        if (hit) {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Response-Cache': 'HIT' });
          return res.end(hit.body);
        }
        if (!checkRequestRate(req, res, url.pathname)) {
          return json(res, 429, { error: 'ค้นหาถี่เกินไป กรุณารอสักครู่แล้วลองใหม่', retryAfter: Number(res.getHeader('Retry-After')) });
        }
      }
      if (url.pathname === '/api/tcg-policy') {
        return json(res, 200, await research.policy(url.searchParams.get('market') || 'EBAY_US', url.searchParams.get('categoryId')), url.pathname + url.search, 3600000);
      }
      if (url.pathname === '/api/card-market') {
        if (!checkRequestRate(req, res, url.pathname)) {
          return json(res, 429, { error: 'ค้นหาถี่เกินไป กรุณารอสักครู่แล้วลองใหม่', retryAfter: Number(res.getHeader('Retry-After')) });
        }
        return json(res, 200, await exactCardMarketSearch(url.searchParams), url.pathname + url.search, 60000);
      }
      import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createResearch } from './research.mjs';

const { EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, EBAY_USER_ACCESS_TOKEN, EBAY_ENV = 'production', PORT = '3000', HOST = '127.0.0.1' } = process.env;
if (!['production', 'sandbox'].includes(EBAY_ENV)) throw Error('Set EBAY_ENV to production or sandbox');
const sandbox = EBAY_ENV === 'sandbox';
const base = sandbox ? 'https://api.sandbox.ebay.com' : 'https://api.ebay.com';
const markets = new Map(Object.entries({
  'ebay.com': 'EBAY_US', 'ebay.co.uk': 'EBAY_GB', 'ebay.de': 'EBAY_DE',
  'ebay.com.au': 'EBAY_AU', 'ebay.ca': 'EBAY_CA', 'ebay.fr': 'EBAY_FR',
  'ebay.it': 'EBAY_IT', 'ebay.es': 'EBAY_ES',
}));
const marketIds = new Set(markets.values());
const tradingSiteIds = new Map([['EBAY_US', '0'], ['EBAY_GB', '3'], ['EBAY_DE', '77'], ['EBAY_AU', '15'], ['EBAY_CA', '2'], ['EBAY_FR', '71'], ['EBAY_IT', '101'], ['EBAY_ES', '186']]);
const dailyRequestLimit = Number.parseInt(process.env.EBAY_DAILY_REQUEST_LIMIT ?? '1000', 10);
if (!Number.isSafeInteger(dailyRequestLimit) || dailyRequestLimit < 1) throw Error('EBAY_DAILY_REQUEST_LIMIT must be a positive integer');
const responseCache = new Map();
const browseItemCache = new Map();
const tcgMarketCache = new Map();
const rateWindows = new Map();
let budgetDay = new Date().toISOString().slice(0, 10);
let apiCallsToday = 0;
const page = (await readFile(new URL('./index.html', import.meta.url), 'utf8')).replace('</head>', '<link rel="stylesheet" href="/dashboard.css"></head>');
const client = await readFile(new URL('./client.js', import.meta.url));
const searchPage = await readFile(new URL('./search.html', import.meta.url));
const searchClient = await readFile(new URL('./search.js', import.meta.url));
const searchStyles = await readFile(new URL('./search.css', import.meta.url));
const dashboardStyles = await readFile(new URL('./dashboard.css', import.meta.url));
const heroCar = Buffer.from((await readFile(new URL('./hero-car.webp.base64', import.meta.url), 'utf8')).trim(), 'base64');
let cached;
let pending;

function consumeEbayRequest() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== budgetDay) {
    budgetDay = today;
    apiCallsToday = 0;
  }
  if (apiCallsToday >= dailyRequestLimit) {
    throw new ApiError(503, 'ถึงงบเรียก eBay API ประจำวันแล้ว ระบบจะเปิดให้ค้นหาอีกครั้งในวันถัดไป');
  }
  apiCallsToday += 1;
}

// Separate user searches from auxiliary requests. Cached responses do not
// consume either budget. The independent daily eBay call budget still applies.
function checkRequestRate(req, res, path) {
  const forwarded = req.headers['x-forwarded-for'];
  const clientIp = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  const bucket = ['/api/similar', '/api/tcg-policy'].includes(path) ? 'auxiliary' : 'search';
  const limit = bucket === 'auxiliary' ? 60 : 30;
  const key = clientIp + ':' + bucket;
  const now = Date.now();
  let window = rateWindows.get(key);
  if (!window || now - window.start >= 60_000) {
    if (rateWindows.size >= 5000) {
      for (const [id, entry] of rateWindows) if (now - entry.start >= 60_000) rateWindows.delete(id);
      if (rateWindows.size >= 5000) rateWindows.delete(rateWindows.keys().next().value);
    }
    window = { start: now, count: 0 };
    rateWindows.set(key, window);
  }
  if (window.count >= limit) {
    const seconds = Math.max(1, Math.ceil((60_000 - (now - window.start)) / 1000));
    res.setHeader('Retry-After', String(seconds));
    return false;
  }
  window.count++;
  return true;
}

function cachedResponse(url) {
  const key = url.pathname + url.search;
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (entry.expires <= Date.now()) {
    responseCache.delete(key);
    return null;
  }
  responseCache.delete(key);
  responseCache.set(key, entry);
  return { key, body: entry.body };
}

function storeResponse(key, body, ttlMs) {
  if (!key || !ttlMs) return;
  responseCache.delete(key);
  responseCache.set(key, { body, expires: Date.now() + ttlMs });
  while (responseCache.size > 300) responseCache.delete(responseCache.keys().next().value);
}

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parseListing(value, idMarket = 'EBAY_US') {
  if (/^\d{9,15}$/.test(value)) {
    if (!marketIds.has(idMarket)) throw new ApiError(400, 'เลือก Marketplace ที่รองรับ');
    return { id: value, market: idMarket };
  }
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
    const host = url.hostname.replace(/^www\./, '');
    const market = sandbox && host === 'sandbox.ebay.com' ? 'EBAY_US' : markets.get(host);
    const id = url.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d{9,15})\/?$/)?.[1];
    const variation = url.searchParams.get('var');
    if (market && id && (!variation || /^\d{1,20}$/.test(variation))) return { id, market, variation };
  } catch {}
  throw new ApiError(400, 'กรอกลิงก์หน้าสินค้า eBay ที่มี /itm/ หรือหมายเลขสินค้า');
}

async function mintToken() {
  const credentials = Buffer.from(EBAY_CLIENT_ID + ':' + EBAY_CLIENT_SECRET).toString('base64');
  consumeEbayRequest();
  const response = await fetch(base + '/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + credentials, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'https://api.ebay.com/oauth/api_scope' }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new ApiError(502, 'ขอ Access Token ไม่สำเร็จ (eBay HTTP ' + response.status + ') ตรวจ App ID, Cert ID และ environment');
  const { access_token, expires_in } = await response.json();
  if (!access_token || !(expires_in > 0)) throw new ApiError(502, 'eBay ส่งข้อมูล Token ไม่ครบ');
  cached = { token: access_token, expires: Date.now() + expires_in * 1000 };
  return cached.token;
}

async function token() {
  if (!EBAY_CLIENT_ID || !EBAY_CLIENT_SECRET) throw new ApiError(503, 'ตั้งค่า App ID และ Cert ID ในไฟล์ .env แล้วเริ่มเซิร์ฟเวอร์ใหม่');
  if (cached && cached.expires - Date.now() > 60000) return cached.token;
  pending ??= mintToken().finally(() => { pending = undefined; });
  return pending;
}

function normalizeGradingCompany(value) {
  const text = String(value || '').trim();
  if (/\bPSA\b|professional sports authenticator/i.test(text)) return 'PSA';
  if (/\bBGS\b|\bBeckett\b/i.test(text)) return 'BGS';
  if (/\bCGC\b|certified guaranty company/i.test(text)) return 'CGC';
  if (/\bSGC\b|sportscard guaranty/i.test(text)) return 'SGC';
  return text;
}

function extractSellerDeclaredGrading(title, aspects, condition) {
  const fields = Array.isArray(aspects) ? aspects : [];
  const aspectValue = pattern => {
    const field = fields.find(entry => pattern.test(String(entry?.name || '')) &&
      String(entry?.value ?? '').trim());
    return field ? String(field.value).trim() : '';
  };
  const graderAspect = aspectValue(/professional\s*grader|grading\s*company|grader|grading\s*service/i);
  const gradeAspectRaw = aspectValue(/^(?:grade|card\s*grade|professional\s*grade|grading\s*grade)$/i);
  const certificationNumber = aspectValue(/certification|cert(?:ificate)?\s*(?:number|no\.?|#)|serial\s*(?:number|no\.?|#)/i);
  const companyPattern = /\b(?:PSA|BGS|CGC|SGC|Beckett|Professional Sports Authenticator|Certified Guaranty Company|Sportscard Guaranty)\b/i;
  const titleText = String(title || '');
  const titleCompany = titleText.match(companyPattern)?.[0] || '';
  const gradeCompany = gradeAspectRaw.match(companyPattern)?.[0] || '';
  const company = normalizeGradingCompany(graderAspect || titleCompany || gradeCompany);
  const gradeAspect = gradeAspectRaw.replace(companyPattern, '').replace(/^[\s:#-]+/, '').trim();
  const gradeFromTitle = titleText.match(/\b(?:PSA|BGS|CGC|SGC|Beckett|Professional Sports Authenticator|Certified Guaranty Company|Sportscard Guaranty)\b[\s:#-]*(?:(?:GEM\s*MINT|GEM\s*MT|MINT|PRISTINE|NEAR\s*MINT|NM-MT)\s*)?(10(?:\.0)?|[1-9](?:\.5)?)\b/i)?.[1] || '';
  const grade = gradeAspect || gradeFromTitle;
  const evidenceText = [condition, titleText, ...fields.map(entry => entry?.value)].filter(Boolean).join(' ');
  const explicitlyUngraded = /\bungraded\b|\braw(?:\s+card)?\b|\bnot\s+graded\b/i.test(evidenceText);
  const status = company || grade ? 'Graded' : explicitlyUngraded ? 'Ungraded' : 'Not specified';
  return { company, grade, certificationNumber, status };
}

async function listing({ id, market, variation, browseId, includeVehicles = true }) {
  if (browseId && (!/^v1\|\d{9,15}\|\d{1,20}$/.test(browseId) || browseId.split('|')[1] !== id)) {
    throw new ApiError(400, 'Invalid eBay item identifier');
  }
  const url = new URL(base + (browseId ? '/buy/browse/v1/item/' + encodeURIComponent(browseId) : '/buy/browse/v1/item/get_item_by_legacy_id'));
  if (!browseId) {
    url.searchParams.set('legacy_item_id', id);
    if (variation) url.searchParams.set('legacy_variation_id', variation);
  }
  const call = bearer => {
    consumeEbayRequest();
    return fetch(url, {
      headers: { Authorization: 'Bearer ' + bearer, 'X-EBAY-C-MARKETPLACE-ID': market },
      signal: AbortSignal.timeout(10000),
    });
  };
  const bearer = await token();
  let response = await call(bearer);
  if (response.status === 401) {
    await response.body?.cancel();
    if (cached?.token === bearer) cached = undefined;
    response = await call(await token());
  }
  // Legacy IDs alone can fail for multi-variation listings. Resolve the exact
  // listing through Browse search, which returns a full REST item identifier.
  if (!browseId && (response.status === 400 || response.status === 404)) {
    if (variation) {
      await response.body?.cancel();
      return listing({ id, market, browseId: 'v1|' + id + '|' + variation });
    }
    const candidates = await searchItems({ query: id, market, limit: 12 });
    const match = candidates.items.find(item => String(item.id) === id &&
      /^v1\|\d{9,15}\|\d{1,20}$/.test(item.browseId || '') &&
      item.browseId.split('|')[1] === id);
    if (match) {
      await response.body?.cancel();
      const resolved = await listing({ id, market, browseId: match.browseId });
      return { ...resolved, resolvedVariation: match.browseId.split('|')[2] !== '0' };
    }
  }
  const messages = {
    400: 'eBay ไม่รับหมายเลขสินค้าหรือตัวเลือกสินค้านี้',
    403: 'eBay ปฏิเสธสิทธิ์ Browse API ตรวจสิทธิ์ของคีย์และ environment',
    404: 'ไม่พบสินค้าหรือสินค้านี้อาจสิ้นสุดการขายแล้ว ตรวจเลขสินค้าและ marketplace',
    429: 'ถึงขีดจำกัดการเรียก eBay API ลองใหม่ภายหลัง',
  };
  if (!response.ok) throw new ApiError(messages[response.status] ? response.status : 502,
    messages[response.status] ?? 'ดึงข้อมูลจาก eBay ไม่สำเร็จ (HTTP ' + response.status + ')');
  const item = await response.json();
  const soldQuantity = (item.estimatedAvailabilities || []).reduce((max, entry) =>
    entry.estimatedSoldQuantity != null && Number.isFinite(Number(entry.estimatedSoldQuantity)) ? Math.max(max ?? 0, Number(entry.estimatedSoldQuantity)) : max, null);
  const fitmentFields = [...(item.compatibilityProperties || []), ...(item.localizedAspects || [])];
  const vehicleFitment = fitmentFields.filter(field => /compatible\s*(vehicle|make|model|year)|vehicle\s*(fitment|application)|fitment/i.test(field.name || ''))
    .map(field => ({ name: field.name, value: field.value })).filter(field => field.value);
  const compatibleVehicles = includeVehicles ? await getCompatibleVehicles(id, market) : [];
  return {
    id, browseId: item.itemId || '', market, title: item.title, image: item.image?.imageUrl,
    price: item.currentBidPrice ?? item.price, condition: item.condition,
    grading: extractSellerDeclaredGrading(item.title, item.localizedAspects, item.condition),
    conditionDescriptors: item.conditionDescriptors || [],
    seller: item.seller?.username, feedback: item.seller?.feedbackPercentage,
    shipping: item.shippingOptions?.[0]?.shippingCost, link: item.itemWebUrl,
    description: item.shortDescription, location: item.itemLocation?.country,
    categoryId: item.leafCategoryIds?.[0], categoryPath: item.categoryPath,
    soldQuantity, vehicleFitment, compatibleVehicles,
    cardAspects: (item.localizedAspects || []).filter(a => /^(character|card name|set|set name|expansion|card number|language|parallel|variety|variant|print|features|rarity|professional grader|grading company|grader|grade|card grade|professional grade|grading grade|certification number|certification|cert number|cert no|serial number|serial no)$/i.test(a.name || ''))
      .map(a => ({ name: a.name, value: a.value })).filter(a => a.value),
  };
}

function decodeXml(value) {
  return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function xmlText(source, name) {
  const match = source.match(new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${name}\\s*>`, 'i'));
  return match ? decodeXml(match[1].replace(/<[^>]+>/g, '').trim()) : '';
}

async function getCompatibleVehicles(id, market) {
  if (!EBAY_USER_ACCESS_TOKEN || !tradingSiteIds.has(market)) return [];
  try {
    consumeEbayRequest();
    const response = await fetch('https://api.ebay.com/ws/api.dll', {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml',
        'X-EBAY-API-CALL-NAME': 'GetItem',
        'X-EBAY-API-SITEID': tradingSiteIds.get(market),
        'X-EBAY-API-COMPATIBILITY-LEVEL': '1477',
        'X-EBAY-API-IAF-TOKEN': EBAY_USER_ACCESS_TOKEN,
      },
      body: `<?xml version="1.0" encoding="utf-8"?><GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents"><ItemID>${id}</ItemID><IncludeItemCompatibilityList>true</IncludeItemCompatibilityList><DetailLevel>ReturnAll</DetailLevel></GetItemRequest>`,
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return [];
    const xml = await response.text();
    const entries = [...xml.matchAll(/<(?:[\w-]+:)?Compatibility\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?Compatibility\s*>/gi)];
    return entries.map(([, entry]) => {
      const fields = [...entry.matchAll(/<(?:[\w-]+:)?NameValueList\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?NameValueList\s*>/gi)]
        .map(([, pair]) => ({ name: xmlText(pair, 'Name'), value: xmlText(pair, 'Value') }))
        .filter(field => field.name && field.value);
      return fields.map(field => `${field.name} ${field.value}`).join(' · ');
    }).filter(Boolean);
  } catch {
    return [];
  }
}

async function browseGet(path, market, body) {
  const itemKey = !body && /^\/buy\/browse\/v1\/item\/v1%7C/i.test(path) ? market + ':' + path : null;
  if (itemKey) {
    const entry = browseItemCache.get(itemKey);
    if (entry && entry.expires > Date.now()) return entry.promise;
    browseItemCache.delete(itemKey);
    if (browseItemCache.size >= 500) browseItemCache.delete(browseItemCache.keys().next().value);
    const promise = browseGetUncached(path, market, body);
    browseItemCache.set(itemKey, { promise, expires: Date.now() + 180000 });
    try { return await promise; }
    catch (error) { browseItemCache.delete(itemKey); throw error; }
  }
  return browseGetUncached(path, market, body);
}

async function browseGetUncached(path, market, body) {
  const call = bearer => {
    consumeEbayRequest();
    return fetch(base + path, {
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      headers: { Authorization: 'Bearer ' + bearer, 'X-EBAY-C-MARKETPLACE-ID': market, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      signal: AbortSignal.timeout(12000),
    });
  };
  const bearer = await token();
  let response = await call(bearer);
  if (response.status === 401) {
    await response.body?.cancel();
    if (cached?.token === bearer) cached = undefined;
    response = await call(await token());
  }
  if (!response.ok) {
    const messages = {
      400: 'เงื่อนไขค้นหาไม่ถูกต้อง ตรวจคำค้น หมวดหมู่ หรือช่วงราคา',
      403: 'eBay ปฏิเสธสิทธิ์ Browse API ตรวจสิทธิ์ของคีย์และ environment',
      429: 'ถึงขีดจำกัดการเรียก eBay API ลองใหม่ภายหลัง',
    };
    throw new ApiError(messages[response.status] ? response.status : 502,
      messages[response.status] ?? 'ค้นหาบน eBay ไม่สำเร็จ (HTTP ' + response.status + ')');
  }
  return response.json();
}

function shapeSummary(item, market) {
  const soldQuantity = (item.estimatedAvailabilities || []).reduce((max, entry) =>
    entry.estimatedSoldQuantity != null && Number.isFinite(Number(entry.estimatedSoldQuantity)) ? Math.max(max ?? 0, Number(entry.estimatedSoldQuantity)) : max, null);
  return {
    id: item.legacyItemId || item.itemId?.split('|')[1] || '',
    browseId: item.itemId || '',
    market, title: item.title, image: item.image?.imageUrl,
    price: item.price, condition: item.condition, seller: item.seller?.username,
    link: item.itemWebUrl, shipping: item.shippingOptions?.[0]?.shippingCost,
    location: item.itemLocation?.country,
    categoryPath: item.categoryPath || (item.categories || []).map(category => category.categoryName).filter(Boolean).join('|'),
    soldQuantity,
    compatibleVehicles: [],
    vehicleFitment: [...(item.compatibilityProperties || []), ...(item.localizedAspects || [])]
      .filter(field => /compatible\s*(vehicle|make|model|year)|vehicle\s*(fitment|application)|fitment/i.test(field.name || ''))
      .map(field => ({ name: field.name, value: field.value })).filter(field => field.value),
  };
}

function marketMedian(items, minimum = 5) {
  const first = (items || []).find(item => item.price?.value != null &&
    Number.isFinite(Number(item.price.value)) && item.price?.currency);
  if (!first) return { value: null, min: null, max: null, currency: null, sampleSize: 0,
    minimumSampleSize: minimum, status: 'no-data', checkedAt: new Date().toISOString() };
  const prices = items.filter(item => item.price?.value != null && item.price.currency === first.price.currency)
    .map(item => Number(item.price.value)).filter(value => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  const enough = prices.length >= minimum;
  const middle = Math.floor(prices.length / 2);
  const median = enough ? (prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2) : null;
  return { value: median == null ? null : median.toFixed(2),
    min: prices.length ? prices[0].toFixed(2) : null,
    max: prices.length ? prices[prices.length - 1].toFixed(2) : null,
    currency: first.price.currency, sampleSize: prices.length, minimumSampleSize: minimum,
    status: enough ? 'ready' : 'insufficient-sample', checkedAt: new Date().toISOString() };
}

async function searchItems({ query, market, categoryId, condition, minPrice, maxPrice, sort = 'BEST_MATCH', limit = 12 }) {
  const params = new URLSearchParams({ q: query, limit: String(limit), sort });
  if (categoryId) params.set('category_ids', categoryId);
  const filters = [];
  if (condition) filters.push('conditions:{' + condition + '}');
  if (minPrice || maxPrice) filters.push('price:[' + (minPrice || '*') + '..' + (maxPrice || '*') + ']');
  if (filters.length) params.set('filter', filters.join(','));
  const payload = await browseGet('/buy/browse/v1/item_summary/search?' + params, market);
  return { items: (payload.itemSummaries || []).map(item => shapeSummary(item, market)), total: payload.total ?? null };
}


function exactNormalize(value) {
  return String(value ?? '').normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}

function aspectExact(aspects, names) {
  for (const name of names) {
    const values = [...new Set((aspects || []).filter(a => name.test(String(a?.name || '')))
      .flatMap(a => (Array.isArray(a.value) ? a.value : [a.value]))
      .map(v => String(v ?? '').trim()).filter(Boolean))];
    if (values.length === 1) return values[0];
    if (values.length > 1) return '';
  }
  return '';
}

function cardConditionExact(descriptors) {
  const values = (descriptors || []).filter(d => /card\s*condition/i.test(String(d?.name || d?.conditionDescriptorName || '')))
    .flatMap(d => (d.values || d?.conditionDescriptorValues || []).map(v => String(v?.content ?? v?.name ?? v?.conditionDescriptorValueName ?? '').trim()))
    .filter(Boolean);
  const unique = [...new Set(values)];
  return unique.length === 1 ? unique[0] : '';
}

function escapeTitlePhrase(value) {
  return String(value || '').replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
}

function variantFromListingTitle(item, identity) {
  let title = String(item?.title || '');
  if (!title) return '';
  const phrases = [
    identity.cardName, identity.set, identity.number, identity.language,
    identity.grader && identity.grade ? identity.grader + ' ' + identity.grade : '',
    identity.grader && identity.grade ? identity.grader + identity.grade : '',
    identity.condition, identity.cardCondition,
  ].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const phrase of phrases) {
    const escaped = escapeTitlePhrase(phrase.trim());
    if (!escaped) continue;
    title = title.replace(new RegExp('(^|[^a-z0-9])' + escaped + '(?=$|[^a-z0-9])', 'ig'), ' ');
  }
  title = title
    .replace(/\b(?:psa|bgs|cgc|sgc)\s*\d{1,2}(?:\.5)?\b/gi, ' ')
    .replace(/\b(?:pokemon|pok[eé]mon|tcg|trading|card|cards|graded|grading|gem|mint|near|nm|upc|slab|certified|authentic|excellent|good|poor|lightly|played|moderately|heavily|damaged)\b/gi, ' ')
    .replace(/\b(?:ex|gx|vmax|vstar|v)\b/gi, ' ')
    .replace(/[^a-z0-9]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/\b(?:promo|black star|gold star|holo|holographic|reverse|full art|alt art|illustration rare|special illustration|secret rare|ultra rare|shiny|radiant|stamped|first edition|1st edition|shadowless|delta species|shining|prerelease|pre release)\b/i.test(title)) return '';
  return title;
}

function resolveTcgCardNumber(identity, title) {
  const current = String(identity?.number || '').trim().match(/^(\d{1,4})(?:\s*\/\s*(\d{1,4}))?$/);
  if (!current || current[2]) return identity;
  const matches = [...String(title || '').matchAll(/\b(\d{1,4})\s*\/\s*(\d{1,4})\b/g)]
    .filter(match => Number(match[1]) === Number(current[1]));
  const unique = [...new Set(matches.map(match => Number(match[1]) + '/' + Number(match[2])))];
  if (unique.length === 1) identity.number = unique[0];
  else if (unique.length > 1) identity.number = '';
  return identity;
}

function strictCardIdentity(item, fallbackCategoryId = '') {
  const aspects = item?.cardAspects || [];
  const identity = {
    cardName: aspectExact(aspects, [/^card name$/i, /^character$/i]),
    set: aspectExact(aspects, [/^set$/i, /^set name$/i, /^expansion$/i]),
    number: aspectExact(aspects, [/^card number$/i]),
    language: aspectExact(aspects, [/^language$/i]),
    variant: aspectExact(aspects, [/^variant$/i, /^parallel$/i, /^variety$/i, /^features$/i, /^print$/i]),
    categoryId: String(item?.categoryId || fallbackCategoryId || ''),
    gradingStatus: item?.grading?.status || 'Not specified',
    grader: item?.grading?.company || '',
    grade: item?.grading?.grade || '',
    condition: item?.condition || '',
    cardCondition: cardConditionExact(item?.conditionDescriptors),
  };
  if (!identity.variant) identity.variant = variantFromListingTitle(item, identity);
  return resolveTcgCardNumber(identity, item?.title);
}

function strictIdentityMissing(identity) {
  return [
    ['cardName', 'Card name'], ['set', 'Set / expansion'], ['number', 'Card number'],
    ['language', 'Language'], ['variant', 'Variant / print'], ['categoryId', 'Card category'],
  ].filter(([key]) => !String(identity[key] || '').trim()).map(([, label]) => label);
}

function strictIdentityMatches(target, candidate) {
  for (const key of ['cardName', 'set', 'number', 'language', 'variant', 'categoryId']) {
    if (!target[key] || !candidate[key] || exactNormalize(target[key]) !== exactNormalize(candidate[key])) return false;
  }
  return true;
}

function titleHasWords(title, value) {
  const source = ' ' + String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  const words = String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every(word => source.includes(' ' + word + ' '));
}

function titleHasCardNumber(title, value) {
  const raw = String(value || '').match(/\d{1,4}/)?.[0];
  if (!raw) return false;
  const number = String(Number(raw));
  return new RegExp('(?:^|\\D)0*' + number + '(?:\\D|$)', 'i').test(String(title || ''));
}

function titleHasExactCardNumber(title, value) {
  const match = String(value || '').trim().match(/^(\d{1,4})(?:\s*\/\s*(\d{1,4}))?$/);
  if (!match) return false;
  if (!match[2]) return titleHasCardNumber(title, match[1]);
  const pattern = new RegExp('(?:^|\\D)0*' + Number(match[1]) + '\\s*\\/\\s*0*' + Number(match[2]) + '(?:\\D|$)', 'i');
  return pattern.test(String(title || ''));
}

function titleSupportsGradedCard(identity, candidateIdentity, title, grader, grade) {
  const text = String(title || '');
  if (!titleHasWords(text, identity.cardName)) return false;
  const setWords = String(identity.set || '').toLowerCase()
    .replace(/\bswsh\b|\bsword\b|\bshield\b|\bpokemon\b|\btcg\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
  if (!titleHasWords(text, setWords) || !titleHasExactCardNumber(text, identity.number)) return false;
  if (!titleHasWords(text, identity.variant)) return false;
  if (candidateIdentity?.categoryId &&
      exactNormalize(candidateIdentity.categoryId) !== exactNormalize(identity.categoryId)) return false;
  if (candidateIdentity?.number &&
      exactNormalize(candidateIdentity.number) !== exactNormalize(identity.number)) return false;
  const language = exactNormalize(identity.language);
  const titleWords = new Set(text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(/\s+/).filter(Boolean));
  const foreignLanguages = ['japanese','korean','chinese','german','french','spanish','italian','portuguese','thai','dutch','russian'];
  if (language === 'english') {
    if (foreignLanguages.some(word => titleWords.has(word))) return false;
  } else if (!titleWords.has(String(identity.language || '').toLowerCase())) {
    return false;
  }
  if (candidateIdentity?.language &&
      exactNormalize(candidateIdentity.language) !== language) return false;
  const declared = extractSellerDeclaredGrading(text, [], candidateIdentity?.condition || '');
  return declared.status === 'Graded' &&
    declared.company.toUpperCase() === grader.toUpperCase() &&
    exactNormalize(declared.grade) === exactNormalize(grade);
}

function exactPhraseInTitle(title, value) {
  const source = String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const phrase = String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!phrase) return false;
  return (' ' + source + ' ').includes(' ' + phrase + ' ');
}

function medianSummary(items, currency, minimum = 1) {
  const valid = (items || []).filter(item => item?.price?.currency === currency &&
    item?.price?.value != null && Number.isFinite(Number(item.price.value)));
  const prices = valid.map(item => Number(item.price.value)).sort((a, b) => a - b);
  const middle = Math.floor(prices.length / 2);
  const enough = prices.length >= minimum;
  return {
    value: enough ? (prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2).toFixed(2) : null,
    min: prices.length ? prices[0].toFixed(2) : null,
    max: prices.length ? prices[prices.length - 1].toFixed(2) : null,
    currency, sampleSize: prices.length, minimumSampleSize: minimum,
    status: enough ? 'ready' : 'insufficient-sample',
    checkedAt: new Date().toISOString(),
  };
}

async function exactCardMarketSearch(params, options = {}) {
  const market = params.get('market') || 'EBAY_US';
  if (!marketIds.has(market)) throw new ApiError(400, 'Unsupported marketplace.');
  const categoryId = params.get('categoryId') || '';
  if (!/^\d{1,12}$/.test(categoryId)) return { ready: false, missing: ['Card category'], reason: 'The source listing does not provide a verified card category.' };
  const identity = {
    cardName: (params.get('cardName') || '').trim(),
    set: (params.get('set') || '').trim(),
    number: (params.get('number') || '').trim(),
    language: (params.get('language') || '').trim(),
    variant: (params.get('variant') || '').trim(),
    categoryId,
  };
  const missing = strictIdentityMissing(identity);
  if (missing.length) return { ready: false, missing, reason: 'Complete all card identity fields before calculating a market median.' };
  const group = params.get('gradeGroup') || 'raw';
  if (!['raw','graded'].includes(group)) throw new ApiError(400, 'Invalid grade group.');
  const grader = group === 'graded' ? (params.get('grader') || 'PSA').trim().toUpperCase() : '';
  const grade = group === 'graded' ? (params.get('grade') || '').trim() : '';
  const rawCondition = group === 'raw' ? (params.get('rawCondition') || '').trim() : '';
  if (group === 'graded' && (!['PSA','BGS','CGC','SGC'].includes(grader) || !/^(?:10|9|8|7|6|5|4|3|2|1)(?:\.5)?$/.test(grade))) {
    return { ready: false, missing: ['Grading company and grade'], reason: 'The source listing does not provide a verified grading company and grade.' };
  }
  if (group === 'raw' && !rawCondition) {
    return { ready: false, missing: ['Raw card condition'], reason: 'Choose the exact raw-card condition before calculating its market median.' };
  }
  const currency = (params.get('currency') || 'USD').toUpperCase();
  const query = [identity.cardName, identity.set, identity.number, identity.language, identity.variant,
    group === 'graded' ? grader + ' ' + grade : rawCondition].join(' ').slice(0, 120);
  const candidateLimit = Number(options.candidateLimit || 8);
  if (!Number.isInteger(candidateLimit) || candidateLimit < 5 || candidateLimit > 8) throw new ApiError(400, 'Invalid exact-match candidate limit.');
  const queryVariants = group === 'graded' ? [
    query,
    [identity.cardName, identity.set, identity.number, grader, grade].join(' ').slice(0, 120),
    [identity.cardName, identity.set, grader, grade].join(' ').slice(0, 120),
    [identity.cardName, identity.number, grader, grade].join(' ').slice(0, 120),
  ] : [query];
  const seenQueries = new Set();
  const seen = new Set();
  const excludedIds = new Set([
    params.get('excludeId'),
    ...(params.get('excludeIds') || '').split(','),
  ].filter(Boolean).map(String));
  const bundlePattern = /\b(?:lot|bundle|collection|assorted|various|booster|sealed|pack|box|tin|bulk|you pick|choose your card|master set|complete set|set of|multiple cards)\b/i;
  const activeMatches = [];
  let structuredMatches = 0, titleMatches = 0;
  for (const searchQuery of queryVariants) {
    // Stop after the first query variant that finds verified matches.
    if (activeMatches.length) break;
    const normalizedQuery = searchQuery.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!normalizedQuery || seenQueries.has(normalizedQuery) || activeMatches.length >= 50) continue;
    seenQueries.add(normalizedQuery);
    const candidates = await searchItems({ query: searchQuery, market, categoryId, limit: candidateLimit });
    let next = 0;
    const workers = Array.from({ length: Math.min(6, candidates.items.length) }, async () => {
      while (next < candidates.items.length && activeMatches.length < 50) {
        const index = next++;
        const candidate = candidates.items[index];
        if (bundlePattern.test(candidate.title || '')) continue;
        if (!candidate.id || excludedIds.has(String(candidate.id)) || seen.has(candidate.id)) continue;
        seen.add(candidate.id);
        if (group === 'graded' &&
            !titleSupportsGradedCard(identity, null, candidate.title, grader, grade)) continue;
        try {
          const detail = await listing({ id: candidate.id, market, browseId: candidate.browseId, includeVehicles: false });
          const candidateIdentity = strictCardIdentity(detail, categoryId);
          let matchType = '';
          if (group === 'graded') {
            if (candidateIdentity.gradingStatus !== 'Graded' || candidateIdentity.grader.toUpperCase() !== grader ||
                exactNormalize(candidateIdentity.grade) !== exactNormalize(grade)) continue;
            if (strictIdentityMatches(identity, candidateIdentity)) matchType = 'structured';
            else if (titleSupportsGradedCard(identity, candidateIdentity, detail.title, grader, grade)) matchType = 'title';
            else continue;
          } else {
            if (!strictIdentityMatches(identity, candidateIdentity) ||
                candidateIdentity.gradingStatus !== 'Ungraded' ||
                exactNormalize(candidateIdentity.cardCondition) !== exactNormalize(rawCondition)) continue;
            matchType = 'structured';
          }
          if (detail.price?.currency !== currency || !Number.isFinite(Number(detail.price?.value))) continue;
          if (activeMatches.length >= 50) continue;
          if (matchType === 'structured') structuredMatches++;
          else if (matchType === 'title') titleMatches++;
          activeMatches.push(detail);
        } catch {
          // A candidate that cannot be verified is excluded, never treated as a match.
        }
      }
    });
    await Promise.all(workers);
  }
  const active = medianSummary(activeMatches, currency, 1);
  return {
    ready: true,
    matchingMethod: titleMatches ? 'structured-and-title-verified' : 'structured-exact-match',
    marketSource: 'active-listings',
    minimumSampleSize: 1,
    identity, gradeGroup: group, grader, grade, rawCondition,
    active: { available: true, items: activeMatches, median: active,
      structuredMatches, titleMatches },
  };
}

// For a TCG keyword search, choose the first verifiable single-card result as
// the anchor, then calculate an Active-only median from listings that match
// every structured card identity and condition field.
function requestedTcgGrading(query) {
  const match = String(query || '').match(/\b(PSA|BGS|CGC|SGC)\s*(10|9(?:\.5)?|8(?:\.5)?|7(?:\.5)?|6(?:\.5)?|5(?:\.5)?|4(?:\.5)?|3(?:\.5)?|2(?:\.5)?|1(?:\.5)?)?\b/i);
  return match ? { grader: match[1].toUpperCase(), grade: match[2] || '' } : null;
}

function tcgGradingMatchesQuery(title, identity, query) {
  const requested = requestedTcgGrading(query);
  if (!requested) return true;
  const declared = identity?.gradingStatus === 'Graded'
    ? { status: 'Graded', company: identity.grader || '', grade: identity.grade || '' }
    : extractSellerDeclaredGrading(title, [], identity?.condition || '');
  if (declared.status !== 'Graded' ||
      String(declared.company || '').toUpperCase() !== requested.grader) return false;
  return !requested.grade || exactNormalize(declared.grade) === exactNormalize(requested.grade);
}

function titleMatchesTcgQuery(title, query, requireGrade = true) {
  const rawQuery = String(query || '').trim();
  if (!rawQuery) return true;
  const normalizeWords = value => String(value || '').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) || [];
  const titleWords = new Set(normalizeWords(title));
  const fractions = [...rawQuery.matchAll(/\b(\d{1,4})\s*\/\s*(\d{1,4})\b/g)];
  for (const match of fractions) {
    const pattern = new RegExp('(?:^|\\D)0*' + Number(match[1]) + '\\s*\\/\\s*0*' + Number(match[2]) + '(?:\\D|$)', 'i');
    if (!pattern.test(String(title || ''))) return false;
  }
  const withoutFractions = rawQuery.replace(/\b\d{1,4}\s*\/\s*\d{1,4}\b/g, ' ');
  const tokens = normalizeWords(withoutFractions);
  const generic = new Set(['tcg', 'trading', 'card', 'cards', 'the', 'and', 'for', 'with', 'of', 'in', 'on', 'to', 'from', 'by']);
  const graders = new Set(['psa', 'bgs', 'cgc', 'sgc']);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (generic.has(token)) continue;
    const combinedGrade = token.match(/^(psa|bgs|cgc|sgc)\d{1,2}(?:5)?$/);
    if (combinedGrade || graders.has(token)) continue;
    if (/^\d+$/.test(token)) {
      if (i > 0 && graders.has(tokens[i - 1])) continue;
      if (!titleHasCardNumber(title, token)) return false;
      continue;
    }
    if (!titleWords.has(token)) return false;
  }
  return !requireGrade || tcgGradingMatchesQuery(title, null, rawQuery);
}

function titleCardNumberConsistent(title, number) {
  const target = String(number || '').match(/^(\d{1,4})\s*\/\s*(\d{1,4})$/);
  if (!target) return true;
  const titleNumbers = [...String(title || '').matchAll(/\b(\d{1,4})\s*\/\s*(\d{1,4})\b/g)];
  if (!titleNumbers.length) return true;
  const uniqueNumbers = [...new Set(titleNumbers.map(match =>
    Number(match[1]) + '/' + Number(match[2])))];
  return uniqueNumbers.length === 1 &&
    uniqueNumbers[0] === Number(target[1]) + '/' + Number(target[2]);
}

function listingMatchesTcgQuery(candidate, identity, query) {
  if (!titleCardNumberConsistent(candidate?.title, identity?.number)) return false;
  const cardName = String(identity?.cardName || '').trim();
  const requestedNameWords = (cardName.toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter(word => titleHasWords(query, word));
  if (requestedNameWords.length &&
      !requestedNameWords.every(word => titleHasWords(candidate?.title, word))) return false;
  const searchable = [
    candidate?.title, identity?.cardName, identity?.set, identity?.number,
    identity?.language, identity?.variant, identity?.grader, identity?.grade,
    identity?.cardCondition,
  ].filter(Boolean).join(' ');
  if (!titleMatchesTcgQuery(searchable, query, false)) return false;
  return tcgGradingMatchesQuery(candidate?.title, identity, query);
}

function sameTcgMarketIdentity(target, candidate) {
  if (!target || !candidate || !strictIdentityMatches(target, candidate)) return false;
  if (exactNormalize(target.gradingStatus) !== exactNormalize(candidate.gradingStatus)) return false;
  if (target.gradingStatus === 'Graded') {
    return exactNormalize(target.grader) === exactNormalize(candidate.grader) &&
      exactNormalize(target.grade) === exactNormalize(candidate.grade);
  }
  if (target.gradingStatus === 'Ungraded') {
    return exactNormalize(target.cardCondition) === exactNormalize(candidate.cardCondition);
  }
  return false;
}

function parseTcgTargetIdentity(value) {
  if (!value) return null;
  try {
    const identity = JSON.parse(value);
    if (!identity || typeof identity !== 'object' || Array.isArray(identity)) return null;
    if (strictIdentityMissing(identity).length) return null;
    if (identity.gradingStatus === 'Graded') {
      if (!['PSA', 'BGS', 'CGC', 'SGC'].includes(String(identity.grader || '').toUpperCase()) ||
          !/^(?:10|9|8|7|6|5|4|3|2|1)(?:\.5)?$/.test(String(identity.grade || ''))) return null;
    } else if (identity.gradingStatus === 'Ungraded') {
      if (!identity.cardCondition) return null;
    } else return null;
    return identity;
  } catch {
    return null;
  }
}

// TCG search is anchored to one verified card identity. Every displayed listing
// must match that same card, language, print, grading company and grade.
async function exactActiveMedianForTcg(items, market, selectedCategoryId, query = '', suppliedIdentity = '') {
  const bundlePattern = /\b(?:lot|bundle|collection|assorted|various|booster|sealed|pack|box|tin|bulk|you pick|choose your card|master set|complete set|set of|multiple cards)\b/i;
  // Filter by the visible query before requesting individual listing details.
  // This avoids spending Browse API calls on unrelated Pokémon or wrong card names.
  const candidates = (items || []).filter(candidate =>
    candidate?.id && !bundlePattern.test(candidate.title || '') &&
    titleMatchesTcgQuery(candidate.title, query, false)
  ).slice(0, 12);
  const displayItemIds = new Set(candidates
    .filter(candidate => titleMatchesTcgQuery(candidate.title, query, true))
    .map(candidate => String(candidate.id)));
  const verified = [];
  let detailNext = 0;
  const suppliedTarget = parseTcgTargetIdentity(suppliedIdentity);

  const detailWorkers = Array.from({ length: Math.min(6, candidates.length) }, async () => {
    while (detailNext < candidates.length) {
      const index = detailNext++;
      const candidate = candidates[index];
      const itemId = String(candidate.id || '');
      let detail;
      try {
        detail = await listing({
          id: itemId, market, browseId: candidate.browseId, includeVehicles: false,
        });
      } catch {
        continue;
      }
      const identity = strictCardIdentity(detail, selectedCategoryId);
      if (!/^\\d{1,12}$/.test(identity.categoryId)) continue;
      if (!listingMatchesTcgQuery(candidate, identity, query)) continue;
      if (suppliedTarget && !sameTcgMarketIdentity(suppliedTarget, identity)) continue;

      // Incomplete identity may still be displayed when its title matches,
      // but it must never enter a market-price sample.
      displayItemIds.add(itemId);
      if (strictIdentityMissing(identity).length) continue;
      if (identity.gradingStatus === 'Graded') {
        if (!['PSA', 'BGS', 'CGC', 'SGC'].includes(String(identity.grader || '').toUpperCase()) ||
            !/^(?:10|9|8|7|6|5|4|3|2|1)(?:\\.5)?$/.test(String(identity.grade || ''))) continue;
      } else if (identity.gradingStatus === 'Ungraded') {
        if (!identity.cardCondition) continue;
      } else continue;
      const currency = String(detail.price?.currency || '').toUpperCase();
      if (!currency || !Number.isFinite(Number(detail.price?.value)) || Number(detail.price.value) <= 0) continue;
      verified.push({ candidate, detail, identity, currency });
    }
  });
  await Promise.all(detailWorkers);

  // A keyword such as "Pikachu PSA 10" can contain many different Pikachu
  // prints. Group by the complete identity so card numbers, sets, languages,
  // variants, grading companies and grades are never pooled together.
  const groupMap = new Map();
  for (const record of verified) {
    const identity = record.identity;
    const key = JSON.stringify([
      exactNormalize(identity.cardName), exactNormalize(identity.set),
      exactNormalize(identity.number), exactNormalize(identity.language),
      exactNormalize(identity.variant), exactNormalize(identity.categoryId),
      exactNormalize(identity.gradingStatus), exactNormalize(identity.grader),
      exactNormalize(identity.grade), exactNormalize(identity.cardCondition),
      record.currency,
    ]);
    if (!groupMap.has(key)) groupMap.set(key, {
      identity, currency: record.currency, records: [],
    });
    groupMap.get(key).records.push(record);
  }

  const byItem = Object.create(null);
  const groups = [];
  const comparisonItemIds = [];
  for (const group of groupMap.values()) {
    const activeItems = group.records.map(record => record.detail);
    const median = medianSummary(activeItems, group.currency, 1);
    if (!median.value) continue;
    const identity = group.identity;
    const gradeLabel = identity.gradingStatus === 'Graded'
      ? String(identity.grader).toUpperCase() + ' ' + identity.grade
      : String(identity.cardCondition || 'Ungraded');
    const identityLabel = [
      identity.cardName, identity.set, '#' + identity.number,
      identity.language, identity.variant, gradeLabel,
    ].filter(Boolean).join(' · ');
    const comparison = {
      status: 'ready', primarySource: 'active', median,
      active: {
        available: true, median, sampleSize: median.sampleSize,
        minimumSampleSize: 1, min: median.min, max: median.max,
        currency: group.currency,
      },
      sampleSize: median.sampleSize, minimumSampleSize: 1,
      min: median.min, max: median.max, currency: group.currency,
      identityLabel,
    };
    const itemIds = [];
    for (const record of group.records) {
      const id = String(record.detail.id || record.candidate.id);
      if (!id) continue;
      itemIds.push(id);
      comparisonItemIds.push(id);
      byItem[id] = comparison;
      displayItemIds.add(id);
    }
    groups.push({
      identityLabel, median, sampleSize: median.sampleSize,
      currency: group.currency, itemIds,
    });
  }
  groups.sort((a, b) => b.sampleSize - a.sampleSize || a.identityLabel.localeCompare(b.identityLabel));
  const uniqueDisplayIds = [...displayItemIds];
  const uniqueComparisonIds = [...new Set(comparisonItemIds)];
  const singleGroup = groups.length === 1 ? groups[0] : null;
  const totalSample = groups.reduce((sum, group) => sum + group.sampleSize, 0);
  const reason = groups.length
    ? null
    : uniqueDisplayIds.length
      ? 'พบรายการที่ตรงชื่อและเกรด แต่ข้อมูลชุด หมายเลข ภาษา หรือลายพิมพ์ยังไม่ครบ จึงไม่รวมราคาเพื่อป้องกันราคากลางผิดรุ่น'
      : 'ไม่พบรายการที่ตรงกับชื่อการ์ดและเกรดที่ค้นหา';

  return {
    ready: groups.length > 0,
    matchingMethod: 'exact-query-and-card-identity-groups',
    marketSource: 'active-listings',
    minimumSampleSize: 1,
    identity: suppliedTarget && singleGroup ? suppliedTarget : null,
    identityLabel: singleGroup?.identityLabel || null,
    gradeGroup: singleGroup ? (singleGroup.median ? 'verified' : '') : 'multiple',
    active: {
      available: true,
      median: singleGroup?.median || null,
      sampleSize: totalSample,
      minimumSampleSize: 1,
      groups,
    },
    groups,
    comparisonMedian: singleGroup?.median || null,
    comparisonSource: singleGroup ? 'active' : 'separate-by-card-identity',
    comparisonItemIds: uniqueComparisonIds,
    matchingItemIds: uniqueComparisonIds,
    displayItemIds: uniqueDisplayIds,
    anchorItemId: uniqueComparisonIds[0] || '',
    byItem,
    reason,
  };
}

async function enrichListingMetrics(items, market, concurrency = 4) {
  const enriched = [...items];
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      const item = items[index];
      if (!item.id || (item.soldQuantity != null && item.vehicleFitment?.length && (!EBAY_USER_ACCESS_TOKEN || item.compatibleVehicles?.length))) continue;
      try {
        const details = await listing({ id: item.id, market });
        enriched[index] = {
          ...item,
          soldQuantity: item.soldQuantity ?? details.soldQuantity,
          vehicleFitment: item.vehicleFitment?.length ? item.vehicleFitment : details.vehicleFitment,
          compatibleVehicles: details.compatibleVehicles?.length ? details.compatibleVehicles : item.compatibleVehicles || [],
        };
      } catch {
        // Search summaries are still useful if an individual listing can't be enriched.
      }
    }
  });
  await Promise.all(workers);
  return enriched;
}

function json(res, status, data, cacheKey = null, cacheTtl = 0) {
  const body = JSON.stringify(data);
  if (status === 200) storeResponse(cacheKey, body, cacheTtl);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

const research = createResearch({ browseGet, shapeSummary, enrichListingMetrics, marketMedian, ApiError, marketIds });

if (process.argv.includes('--check-token')) {
  try {
    await token();
    console.log('OAuth สำเร็จ (' + EBAY_ENV + ') อายุคงเหลือ ' + Math.floor((cached.expires - Date.now()) / 1000) + ' วินาที');
  } catch (error) {
    console.error(error instanceof ApiError ? error.message : 'เชื่อมต่อ OAuth ไม่สำเร็จ');
    process.exitCode = 1;
  }
} else {
  createServer(async (req, res) => {
    const researchUrl = new URL(req.url, 'http://localhost');
    if (researchUrl.pathname === '/api/research' && req.method === 'POST') {
      try {
        if (!checkRequestRate(req, res, researchUrl.pathname)) throw new ApiError(429, 'ค้นหาถี่เกินไป กรุณารอสักครู่แล้วลองใหม่');
        const image = await research.readImage(req);
        return json(res, 200, await research.search(researchUrl, image));
      } catch (error) {
        return json(res, error.status ?? 502, { error: error instanceof ApiError ? error.message : 'Image search failed. Please try again.', ...(res.getHeader('Retry-After') ? { retryAfter: Number(res.getHeader('Retry-After')) } : {}) });
      }
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/search') {
      res.writeHead(302, { Location: '/?mode=keyword#search-panel', 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (url.pathname === '/' || url.pathname === '/client.js' || url.pathname === '/search' || url.pathname === '/search.js' || url.pathname === '/search.css' || url.pathname === '/dashboard.css' || url.pathname === '/hero-car.webp') {
      const assets = {
        '/': [page, 'text/html; charset=utf-8'],
        '/client.js': [client, 'text/javascript; charset=utf-8'],
        '/search': [searchPage, 'text/html; charset=utf-8'],
        '/search.js': [searchClient, 'text/javascript; charset=utf-8'],
        '/search.css': [searchStyles, 'text/css; charset=utf-8'],
        '/dashboard.css': [dashboardStyles, 'text/css; charset=utf-8'],
        '/hero-car.webp': [heroCar, 'image/webp'],
      };
      res.writeHead(200, { 'Content-Type': assets[url.pathname][1] });
      return res.end(assets[url.pathname][0]);
    }
    try {
      if (url.pathname.startsWith('/api/')) {
        const hit = cachedResponse(url);
        if (hit) {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Response-Cache': 'HIT' });
          return res.end(hit.body);
        }
        if (!checkRequestRate(req, res, url.pathname)) {
          return json(res, 429, { error: 'ค้นหาถี่เกินไป กรุณารอสักครู่แล้วลองใหม่', retryAfter: Number(res.getHeader('Retry-After')) });
        }
      }
      if (url.pathname === '/api/tcg-policy') {
        return json(res, 200, await research.policy(url.searchParams.get('market') || 'EBAY_US', url.searchParams.get('categoryId')), url.pathname + url.search, 3600000);
      }
      if (url.pathname === '/api/card-market') {
        if (!checkRequestRate(req, res, url.pathname)) {
          return json(res, 429, { error: 'ค้นหาถี่เกินไป กรุณารอสักครู่แล้วลองใหม่', retryAfter: Number(res.getHeader('Retry-After')) });
        }
        return json(res, 200, await exactCardMarketSearch(url.searchParams), url.pathname + url.search, 60000);
      }
              if (params.get('researchMode') === 'tcg' &&
            /^\d{1,12}$/.test(params.get('categoryId') || '')) {
          const suppliedIdentity = params.get('tcgIdentity') || '';
          const exactQuery = params.get('tcgExactQuery') || params.get('q') || '';
          const candidateItems = data.items || [];
          const cardMarkets = await exactActiveMedianForTcg(
            candidateItems, market, params.get('categoryId'), exactQuery, suppliedIdentity
          );
          const displayIds = new Set((cardMarkets.displayItemIds || []).map(String));
          data.items = candidateItems.filter(item => displayIds.has(String(item.id))).map(item => ({
            ...item,
            marketComparison: cardMarkets.byItem?.[String(item.id)] ||
              { status: 'identity-incomplete' },
          }));
          // The broad eBay total is not the exact-card result count.
          data.total = null;
          {
            const {
              byItem, matchingItemIds, displayItemIds, ...primaryMarketStats
            } = cardMarkets;
            data.marketStats = primaryMarketStats;
            data.marketMedian = null;
            data.matchedInput = 'tcg-keyword';
            data.medianUnavailableReason = cardMarkets.reason ||
              'ราคากลางคำนวณแยกตามชุด หมายเลข ภาษา และลายพิมพ์ของการ์ดแต่ละรุ่น';
          }
        } else if (params.get('researchMode') !== 'tcg' && firstPage &&
                   !req.headers['content-type']?.startsWith('application/json') &&
                   (params.get('q') || '').trim().length >= 2) {
          // General product keyword search: calculate a market-wide median from
          // up to 50 active eBay listings using the same query and user filters.
          const sample = await searchItems({
            query: params.get('q').trim(), market,
            categoryId: params.get('categoryId') || '',
            condition: params.get('condition') || '',
            minPrice: params.get('minPrice') || '',
            maxPrice: params.get('maxPrice') || '',
            sort: params.get('sort') || 'BEST_MATCH',
            limit: 50,
          });
          data.marketMedian = marketMedian(sample.items, 5);
          data.marketStats = {
            ready: Boolean(data.marketMedian.value),
            type: 'keyword-active-listings',
            matchingMethod: 'keyword-search',
            active: { available: true, median: data.marketMedian },
          };
          data.matchedInput = 'keywords';
          data.medianUnavailableReason = data.marketMedian.value ? null
            : 'Only ' + data.marketMedian.sampleSize + ' priced active listings were found. At least 5 are required to calculate a median.';
        }
        return json(res, 200, data, url.pathname + url.search, 60000);
      }
      if (url.pathname === '/api/search') {
        const query = url.searchParams.get('q')?.trim() ?? '';
        if (query.length < 2 || query.length > 2048) throw new ApiError(400, 'คำค้นหาหรือลิงก์ต้องมีความยาวไม่เกิน 2,048 ตัวอักษร');
        const market = url.searchParams.get('market') ?? 'EBAY_US';
        if (!marketIds.has(market)) throw new ApiError(400, 'เลือก Marketplace ที่รองรับ');
        const categoryId = url.searchParams.get('categoryId')?.trim() ?? '';
        if (categoryId && !/^\d{1,12}$/.test(categoryId)) throw new ApiError(400, 'Category ID ต้องเป็นตัวเลข');
        const condition = url.searchParams.get('condition') ?? '';
        if (condition && !['NEW', 'USED', 'LIKE_NEW', 'VERY_GOOD', 'GOOD', 'ACCEPTABLE'].includes(condition)) throw new ApiError(400, 'เลือกสภาพสินค้าไม่ถูกต้อง');
        const minPrice = url.searchParams.get('minPrice')?.trim() ?? '';
        const maxPrice = url.searchParams.get('maxPrice')?.trim() ?? '';
        for (const value of [minPrice, maxPrice]) if (value && (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) <= 0)) throw new ApiError(400, 'ช่วงราคาต้องเป็นตัวเลขมากกว่า 0');
        if (minPrice && maxPrice && Number(minPrice) > Number(maxPrice)) throw new ApiError(400, 'ราคาต่ำสุดต้องไม่มากกว่าราคาสูงสุด');
        const sort = url.searchParams.get('sort') ?? 'BEST_MATCH';
        if (!['BEST_MATCH', 'price', '-price'].includes(sort)) throw new ApiError(400, 'เลือกการเรียงลำดับไม่ถูกต้อง');
        const listingInput = /^\d{9,15}$/.test(query) || /^(?:https?:\/\/|www\.|(?:[a-z0-9-]+\.)?ebay\.)/i.test(query);
        if (listingInput) {
          const target = parseListing(query, market);
          const exact = await listing(target);
          if (!exact.title) throw new ApiError(404, 'ไม่พบชื่อสินค้าจากลิงก์นี้ ลองตรวจลิงก์หรือหมายเลขสินค้า');
          if (exact.title.length > 120) throw new ApiError(400, 'ชื่อสินค้ายาวเกินไปสำหรับใช้ค้นหารายการใกล้เคียง');
          const identity = strictCardIdentity(exact, url.searchParams.get('categoryId') || '');
          const marketParams = new URLSearchParams({
            market: target.market,
            categoryId: String(exact.categoryId || ''),
            cardName: identity.cardName,
            set: identity.set,
            number: identity.number,
            language: identity.language,
            variant: identity.variant,
            gradeGroup: identity.gradingStatus === 'Graded' ? 'graded' : 'raw',
            currency: exact.price?.currency || 'USD',
            excludeId: exact.id,
          });
          if (identity.gradingStatus === 'Graded') {
            marketParams.set('grader', identity.grader);
            marketParams.set('grade', identity.grade);
          } else {
            marketParams.set('rawCondition', identity.cardCondition);
          }
          const marketStats = identity.gradingStatus === 'Not specified'
            ? { ready: false, missing: ['Grading status'], reason: 'The source listing does not clearly identify whether this card is raw or graded. No market median was calculated.' }
            : await exactCardMarketSearch(marketParams);
          const comparable = marketStats.active?.items || [];
          const items = [exact, ...comparable].slice(0, 12);
          return json(res, 200, {
            items, total: comparable.length + 1,
            marketMedian: marketStats.active?.median || null,
            marketStats, matchingMethod: 'exact-match-only',
            matchedInput: 'listing', listingTitle: exact.title,
          }, url.pathname + url.search, 300_000);
        }
        if (query.length > 120) throw new ApiError(400, 'คำค้นต้องไม่เกิน 120 ตัวอักษร');
        const result = await searchItems({ query, market, categoryId, condition, minPrice, maxPrice, sort });
        return json(res, 200, {
          ...result, marketMedian: null, marketStats: null,
          medianUnavailableReason: 'Broad keyword results are not a verified single-card identity. Search by an exact eBay Item ID to calculate a market median.',
          matchedInput: 'keywords',
        }, url.pathname + url.search, 60_000);
      }
      if (url.pathname === '/api/similar') {
        const query = url.searchParams.get('q')?.trim() ?? '';
        const market = url.searchParams.get('market') ?? 'EBAY_US';
        const excludeId = url.searchParams.get('exclude') ?? '';
        const categoryId = url.searchParams.get('categoryId')?.trim() ?? '';
        if (query.length < 2 || query.length > 120) throw new ApiError(400, 'ไม่พบชื่อสินค้าสำหรับค้นหารายการใกล้เคียง');
        if (!marketIds.has(market)) throw new ApiError(400, 'เลือก Marketplace ที่รองรับ');
        if (categoryId && !/^\d{1,12}$/.test(categoryId)) throw new ApiError(400, 'Category ID ต้องเป็นตัวเลข');
        const result = await searchItems({ query, market, categoryId, limit: 8 });
        const items = result.items.filter(item => item.id !== excludeId).slice(0, 6);
        return json(res, 200, { items, marketMedian: null, medianUnavailableReason: 'Related listings are for discovery only and are not used in exact-match market calculations.' }, url.pathname + url.search, 60_000);
      }
      if (url.pathname !== '/api/listing') return json(res, 404, { error: 'ไม่พบหน้านี้' });
      const input = url.searchParams.get('input')?.trim() ?? '';
      if (input.length > 2048) throw new ApiError(400, 'ลิงก์ยาวเกินไป');
      const market = url.searchParams.get('market') ?? 'EBAY_US';
      const target = parseListing(input, market);
      const browseId = url.searchParams.get('browseId');
      json(res, 200, await listing({ ...target, browseId }), url.pathname + url.search, 300_000);
    } catch (error) {
      json(res, error.status ?? 502, { error: error instanceof ApiError ? error.message : 'เชื่อมต่อ eBay ไม่สำเร็จ ลองใหม่อีกครั้ง' });
    }
  }).listen(Number(PORT), HOST, () => console.log('Listening on ' + HOST + ':' + PORT));
}
