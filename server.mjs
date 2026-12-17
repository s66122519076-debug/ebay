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

async function listing({ id, market, variation, browseId }) {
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
  const compatibleVehicles = await getCompatibleVehicles(id, market);
  return {
    id, browseId: item.itemId || '', market, title: item.title, image: item.image?.imageUrl,
    price: item.currentBidPrice ?? item.price, condition: item.condition,
    grading: extractSellerDeclaredGrading(item.title, item.localizedAspects, item.condition),
    seller: item.seller?.username, feedback: item.seller?.feedbackPercentage,
    shipping: item.shippingOptions?.[0]?.shippingCost, link: item.itemWebUrl,
    description: item.shortDescription, location: item.itemLocation?.country,
    categoryId: item.leafCategoryIds?.[0], categoryPath: item.categoryPath,
    soldQuantity, vehicleFitment, compatibleVehicles,
    cardAspects: (item.localizedAspects || []).filter(a => /^(character|card name|set|set name|card number|language|parallel|variety|features|rarity|professional grader|grading company|grader|grade|card grade|professional grade|grading grade|certification number|certification|cert number|cert no|serial number|serial no)$/i.test(a.name || ''))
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

function marketMedian(items) {
  const first = items.find(item => item.price?.value != null && Number.isFinite(Number(item.price.value)) && item.price?.currency);
  if (!first) return { value: null, currency: null, sampleSize: 0 };
  const prices = items.filter(item => item.price?.value != null && item.price.currency === first.price.currency)
    .map(item => Number(item.price.value)).filter(Number.isFinite).sort((a, b) => a - b);
  if (!prices.length) return { value: null, currency: null, sampleSize: 0 };
  const middle = Math.floor(prices.length / 2);
  const median = prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2;
  return { value: median.toFixed(2), min: prices[0].toFixed(2), max: prices[prices.length - 1].toFixed(2),
    currency: first.price.currency, sampleSize: prices.length, checkedAt: new Date().toISOString() };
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
      if (url.pathname === '/api/research') {
        return json(res, 200, await research.search(url), url.pathname + url.search, 60000);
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
          const similar = await searchItems({ query: exact.title, market: target.market, categoryId, condition, minPrice, maxPrice, sort });
          const comparable = similar.items.filter(item => item.id !== exact.id);
          const items = [exact, ...comparable].slice(0, 12);
          return json(res, 200, { items, total: similar.total, marketMedian: marketMedian(items), matchedInput: 'listing', listingTitle: exact.title }, url.pathname + url.search, 300_000);
        }
        if (query.length > 120) throw new ApiError(400, 'คำค้นต้องไม่เกิน 120 ตัวอักษร');
        const result = await searchItems({ query, market, categoryId, condition, minPrice, maxPrice, sort });
        return json(res, 200, { ...result, marketMedian: marketMedian(result.items), matchedInput: 'keywords' }, url.pathname + url.search, 60_000);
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
        return json(res, 200, { items, marketMedian: marketMedian(items) }, url.pathname + url.search, 60_000);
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
