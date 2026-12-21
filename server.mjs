import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createResearch } from './research.mjs';
import { createBrowseThrottle } from './browse-throttle.mjs';
import { createEbayQuota } from './ebay-quota.mjs';
import { createApiUsage } from './api-usage.mjs';
import { openSnapshotDb } from './snapshot-db.mjs';
import { createRequestLifecycle, sharedRequest, waitForSignal } from './request-lifecycle.mjs';
import { MIN_MARKET_SAMPLE, medianSummary, marketIdentityKey, identityField, cardVariantKey, groupPriceStats, validMarketPrice } from './market-intelligence.mjs';
import { extractTcgIdentity, extractGrading, identityMissing, IDENTITY_FIELDS, known, GRADING_COMPANIES, listingKind, gameQuery } from './tcg-identity.mjs';
import { parseTcgQuery, matchesTcgCandidate, matchesTcgListing, listingKey } from './tcg-search.mjs';
import { automotiveMarketSummary } from './automotive-market.mjs';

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
const dailyRequestLimit = Number.parseInt(process.env.EBAY_DAILY_REQUEST_LIMIT ?? '4500', 10);
if (!Number.isSafeInteger(dailyRequestLimit) || dailyRequestLimit < 1) throw Error('EBAY_DAILY_REQUEST_LIMIT must be a positive integer');
const responseCache = new Map();
let snapshotDb;
if (process.env.PRODUCT_FINDER_DB_PATH) {
  try { snapshotDb = await openSnapshotDb(process.env.PRODUCT_FINDER_DB_PATH); }
  catch { console.warn('Persistent search cache unavailable; using memory cache.'); }
}
const diskCacheKey = key => typeof key==='string' && /^\/api\/(research|card-market)\?/.test(key);
const marketSchemaKey=key=>/^\/api\/(research|card-market|listing)\?/.test(key||'')?key+'&marketSchema=4':key;
const browseItemCache = new Map();
const tcgMarketCache = new Map();
const rateWindows = new Map();
let budgetDay = new Date().toISOString().slice(0, 10);
let apiCallsToday = 0;
const apiUsage = createApiUsage();
const lifecycle = createRequestLifecycle();
const isBrowseUrl = url => new URL(url).pathname.startsWith('/buy/browse/');
const ebayQuota = createEbayQuota({
  read: async () => {
    const url = new URL(base + '/developer/analytics/v1_beta/rate_limit/');
    url.searchParams.set('api_name', 'Browse');
    url.searchParams.set('api_context', 'Buy');
    const bearer = await token();
    apiUsage.record('analytics');
    const response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + bearer },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw Error('eBay Analytics unavailable');
    return response.json();
  },
  makeError: (status, message, retryAfter) => new ApiError(status, message, retryAfter),
});
// All Browse paths (search, image and legacy/item detail) share one throttle.
const browseThrottle = createBrowseThrottle({
  consume: consumeEbayRequest,
  checkKnown: url => { if (isBrowseUrl(url)) ebayQuota.checkKnown(); },
  beforeRequest: url => isBrowseUrl(url) ? ebayQuota.beforeRequest() : undefined,
  noteRequest: url => { if (isBrowseUrl(url)) { ebayQuota.noteRequest(); apiUsage.record('browse'); } else apiUsage.record('metadata'); },
  on429: url => isBrowseUrl(url) ? ebayQuota.on429() : null,
  makeError: (status, message, retryAfter) => new ApiError(status, message, retryAfter),
});
const page = (await readFile(new URL('./index.html', import.meta.url), 'utf8')).replace('</head>', '<link rel="stylesheet" href="/dashboard.css"></head>');
const client = await readFile(new URL('./client.js', import.meta.url));
const browserDataStore = await readFile(new URL('./data-store.mjs', import.meta.url));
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
    const error = new ApiError(503, 'The daily eBay API budget has been reached.');
    error.code = 'LOCAL_DAILY_BUDGET';
    throw error;
  }
  apiCallsToday += 1;
}

// Separate user searches from auxiliary requests. Cached responses do not
// consume either budget. The independent daily eBay call budget still applies.
function checkRequestRate(req, res, path) {
  const forwarded = req.headers['x-forwarded-for'];
  const clientIp = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  const bucket = ['/api/similar', '/api/tcg-policy', '/api/quota'].includes(path) ? 'auxiliary' : 'search';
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
  const key = marketSchemaKey(url.pathname + url.search);
  let entry = responseCache.get(key);
  if ((!entry || entry.expires <= Date.now()) && snapshotDb && diskCacheKey(key)) {
    try { entry = snapshotDb.get(key) || entry; } catch { /* Optional disk must not block searching. */ }
  }
  if (!entry) return null;
  if (entry.expires <= Date.now()) {
    responseCache.delete(key);
    return null;
  }
  responseCache.delete(key);
  responseCache.set(key, entry);
  apiUsage.record('cacheHits');
  return { key, body: entry.body, fetchedAt:entry.fetchedAt };
}

function storeResponse(key, body, ttlMs) {
  if (!key || !ttlMs) return;
  key=marketSchemaKey(key);
  responseCache.delete(key);
  const fetchedAt=Date.now();
  responseCache.set(key, { body, fetchedAt, expires: fetchedAt + ttlMs });
  if(snapshotDb && diskCacheKey(key)){
    try { snapshotDb.put(key,body,ttlMs); } catch { /* Keep the live memory cache. */ }
  }
  while (responseCache.size > 300) responseCache.delete(responseCache.keys().next().value);
}

class ApiError extends Error {
  constructor(status, message, retryAfter = null) {
    super(message);
    this.status = status;
    if (retryAfter != null) this.retryAfter = retryAfter;
  }
}

function parseListing(value, idMarket = 'EBAY_US') {
  if (/^\d{9,15}$/.test(value)) {
    if (!marketIds.has(idMarket)) throw new ApiError(400, 'Select a supported marketplace.');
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
  throw new ApiError(400, 'Enter an eBay listing URL containing /itm/ or an item ID.');
}

async function mintToken() {
  const credentials = Buffer.from(EBAY_CLIENT_ID + ':' + EBAY_CLIENT_SECRET).toString('base64');
  consumeEbayRequest();
  apiUsage.record('oauth');
  const response = await fetch(base + '/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + credentials, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'https://api.ebay.com/oauth/api_scope' }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new ApiError(502, 'Failed to obtain an access token (eBay HTTP ' + response.status + '). Check the App ID, Cert ID and environment.');
  const { access_token, expires_in } = await response.json();
  if (!access_token || !(expires_in > 0)) throw new ApiError(502, 'eBay returned incomplete token data.');
  cached = { token: access_token, expires: Date.now() + expires_in * 1000 };
  return cached.token;
}

async function token() {
  if (!EBAY_CLIENT_ID || !EBAY_CLIENT_SECRET) throw new ApiError(503, 'Configure the App ID and Cert ID in .env, then restart the server.');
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
  const g=extractGrading({title,condition,localizedAspects:aspects});
  return {company:g.company,grade:g.grade,designation:g.designation,certificationNumber:g.certificate,status:g.status};
}

async function listing({ id, market, variation, browseId, categoryHint = '', includeVehicles = true }) {
  const signal=lifecycle.signal();
  signal?.throwIfAborted();
  if (browseId && (!/^v1\|\d{9,15}\|\d{1,20}$/.test(browseId) || browseId.split('|')[1] !== id)) {
    throw new ApiError(400, 'Invalid eBay item identifier');
  }
  const url = new URL(base + (browseId ? '/buy/browse/v1/item/' + encodeURIComponent(browseId) : '/buy/browse/v1/item/get_item_by_legacy_id'));
  if (!browseId) {
    url.searchParams.set('legacy_item_id', id);
    if (variation) url.searchParams.set('legacy_variation_id', variation);
  }
  let item;
  if (browseId) {
    // Share raw item details with research filters instead of fetching them twice.
    item = await browseGet(url.pathname + url.search, market);
  } else {
    const call = bearer => browseThrottle.request(url, {
      signal, headers: { Authorization: 'Bearer ' + bearer, 'X-EBAY-C-MARKETPLACE-ID': market },
    }, 10000);
    ebayQuota.checkKnown();
    const bearer = await waitForSignal(token(),signal);
    let response = await call(bearer);
    if (response.status === 401) {
      await response.body?.cancel();
      if (cached?.token === bearer) cached = undefined;
      response = await call(await waitForSignal(token(),signal));
    }
    if (response.status === 400 || response.status === 404) {
      if (variation) {
        await response.body?.cancel();
        return listing({ id, market, browseId: 'v1|' + id + '|' + variation, categoryHint, includeVehicles });
      }
      const candidates = await searchItems({ query: id, market, limit: 12 });
      const match = candidates.items.find(item => String(item.id) === id &&
        /^v1\|\d{9,15}\|\d{1,20}$/.test(item.browseId || '') &&
        item.browseId.split('|')[1] === id);
      if (match) {
        await response.body?.cancel();
        const resolved = await listing({ id, market, browseId: match.browseId, categoryHint, includeVehicles });
        return { ...resolved, resolvedVariation: match.browseId.split('|')[2] !== '0' };
      }
    }
    const messages = {
      400: 'eBay rejected this item ID or variation.',
      403: 'eBay denied Browse API access. Check the credentials, permissions and environment.',
      404: 'Listing not found or ended. Check the item ID and marketplace.',
    };
    if (!response.ok) throw new ApiError(messages[response.status] ? response.status : 502,
      messages[response.status] ?? 'Failed to retrieve eBay data (HTTP ' + response.status + ')');
    item = await response.json();
  }
  const soldQuantity = (item.estimatedAvailabilities || []).reduce((max, entry) =>
    entry.estimatedSoldQuantity != null && Number.isFinite(Number(entry.estimatedSoldQuantity)) ? Math.max(max ?? 0, Number(entry.estimatedSoldQuantity)) : max, null);
  const fitmentFields = [...(item.compatibilityProperties || []), ...(item.localizedAspects || [])];
  const vehicleFitment = fitmentFields.filter(field => /compatible\s*(vehicle|make|model|year)|vehicle\s*(fitment|application)|fitment/i.test(field.name || ''))
    .map(field => ({ name: field.name, value: field.value })).filter(field => field.value);
  // Item-detail responses can omit category IDs even when categoryPath is present.
  // Prefer eBay's explicit IDs, then map only recognizable trading-card paths.
  const categoryPath = String(item.categoryPath || (item.categories || []).map(x=>x.categoryName).filter(Boolean).join('|'));
  const categoryPathLower = categoryPath.toLowerCase();
  const categoryId = String(item.leafCategoryIds?.[0] || item.categories?.[0]?.categoryId ||
    (/(?:collectible card games|ccg individual cards)/i.test(categoryPath) ? '183454' :
     /sports trading card singles/i.test(categoryPath) ? '261328' :
     /non[- ]sport trading card singles/i.test(categoryPath) ? '183050' :
     ['183454','261328','183050'].includes(String(categoryHint)) ? String(categoryHint) : ''));
  const isCard = ['183454','261328','183050'].includes(categoryId);
  const compatibleVehicles = includeVehicles && !isCard && /vehicle|automotive|car parts|motorcycle|ebay motors/i.test(item.categoryPath||'') ? await getCompatibleVehicles(id, market) : [];
  const result = {
    id, browseId: item.itemId || '', market, title: item.title, image: item.image?.imageUrl,
    price: item.currentBidPrice ?? item.price, buyingOptions: item.buyingOptions || [], condition: item.condition, conditionId:item.conditionId, itemGroupType:item.itemGroupType, itemGroupHref:item.itemGroupHref, localizedAspects:item.localizedAspects||[],
    grading: extractSellerDeclaredGrading(item.title, item.localizedAspects, item.condition),
    conditionDescriptors: item.conditionDescriptors || [],
    seller: item.seller?.username, feedback: item.seller?.feedbackPercentage,
    shipping: item.shippingOptions?.[0]?.shippingCost, link: item.itemWebUrl,
    description: item.shortDescription, location: item.itemLocation?.country,
    categoryId, categoryPath,
    soldQuantity, vehicleFitment, compatibleVehicles,
    cardAspects: (item.localizedAspects || []).map(a=>({name:a.name,value:a.value})).filter(a=>a.value),
  };
  if(isCard || result.cardAspects.some(x=>/^(game|card name|card number)$/i.test(x.name))){result.tcgIdentity=strictCardIdentity(result,result.categoryId);result.tcgIdentityMissing=strictIdentityMissing(result.tcgIdentity);result.tcgMarketKey=marketIdentityKey(result.tcgIdentity,result.price?.currency||'USD');result.grading={...result.grading,company:result.tcgIdentity.grader,grade:result.tcgIdentity.grade,designation:result.tcgIdentity.gradeDesignation,status:result.tcgIdentity.gradingStatus};}
  return result;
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
    lifecycle.check();
    consumeEbayRequest();
    apiUsage.record('trading');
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
      signal: lifecycle.signal()?AbortSignal.any([lifecycle.signal(),AbortSignal.timeout(12000)]):AbortSignal.timeout(12000),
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
  const signal=lifecycle.signal();
  signal?.throwIfAborted();
  const isDetail = /^\/buy\/browse\/v1\/item\/v1%7C/i.test(path);
  const isSearch = /^\/buy\/browse\/v1\/item_summary\/search\?/i.test(path);
  const itemKey = !body && (isDetail || isSearch) ? market + ':' + path : null;
  if (itemKey) {
    const entry = browseItemCache.get(itemKey);
    if (entry && entry.expires > Date.now() && !entry.shared.abandoned) {
      apiUsage.record('cacheHits');
      return entry.shared.join(signal);
    }
    browseItemCache.delete(itemKey);
    if (browseItemCache.size >= 500) browseItemCache.delete(browseItemCache.keys().next().value);
    const shared=sharedRequest(upstreamSignal=>browseGetUncached(path,market,body,upstreamSignal));
    browseItemCache.set(itemKey,{shared,expires:Date.now()+(isDetail?180000:60000)});
    shared.promise.catch(()=>{if(browseItemCache.get(itemKey)?.shared===shared)browseItemCache.delete(itemKey);});
    return shared.join(signal);
  }
  return browseGetUncached(path,market,body,signal);
}

async function browseGetUncached(path, market, body, signal) {
  signal?.throwIfAborted();
  if (isBrowseUrl(base + path)) ebayQuota.checkKnown();
  const call = bearer => browseThrottle.request(base + path, {
      signal,
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      headers: { Authorization: 'Bearer ' + bearer, 'X-EBAY-C-MARKETPLACE-ID': market, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    });
  const bearer = await waitForSignal(token(),signal);
  signal?.throwIfAborted();
  let response = await call(bearer);
  if (response.status === 401) {
    await response.body?.cancel();
    if (cached?.token === bearer) cached = undefined;
    response = await call(await waitForSignal(token(),signal));
  }
  if (!response.ok) {
    await response.body?.cancel().catch(()=>{});
    const messages = {
      400: 'Invalid search filters. Check the keyword, category or price range.',
      403: 'eBay denied Browse API access. Check the credentials, permissions and environment.',
      404: 'Listing not found or ended.',
    };
    throw new ApiError(messages[response.status] ? response.status : 502,
      messages[response.status] ?? 'eBay search failed (HTTP ' + response.status + ')');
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
    price: item.price, buyingOptions: item.buyingOptions || [], condition: item.condition, conditionId:item.conditionId, itemGroupType:item.itemGroupType, itemGroupHref:item.itemGroupHref, categoryId:item.leafCategoryIds?.[0]||item.categories?.[0]?.categoryId, seller: item.seller?.username,
    link: item.itemWebUrl, shipping: item.shippingOptions?.[0]?.shippingCost,
    location: item.itemLocation?.country,
    categoryPath: item.categoryPath || (item.categories || []).map(category => category.categoryName).filter(Boolean).join('|'),
    localizedAspects: item.localizedAspects || [],
    conditionDescriptors: item.conditionDescriptors || [],
    soldQuantity,
    compatibleVehicles: [],
    vehicleFitment: [...(item.compatibilityProperties || []), ...(item.localizedAspects || [])]
      .filter(field => /compatible\s*(vehicle|make|model|year)|vehicle\s*(fitment|application)|fitment/i.test(field.name || ''))
      .map(field => ({ name: field.name, value: field.value })).filter(field => field.value),
  };
}

function marketMedian(items, minimum = MIN_MARKET_SAMPLE) {
  const currency = (items || []).find(item => validMarketPrice(item,item.price?.currency))?.price?.currency || null;
  return medianSummary(items,currency,minimum);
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
  const titleNumbers = [...String(title || '').matchAll(/\b(\d{1,4})\s*\/\s*(\d{1,4})\b/g)];
  if (!current) {
    if (String(identity?.number || '').trim()) return identity;
    const unique = [...new Set(titleNumbers.map(match => Number(match[1]) + '/' + Number(match[2])))];
    if (unique.length === 1) identity.number = unique[0];
    return identity;
  }
  if (current[2]) return identity;
  const matches = titleNumbers.filter(match => Number(match[1]) === Number(current[1]));
  const unique = [...new Set(matches.map(match => Number(match[1]) + '/' + Number(match[2])))];
  if (unique.length === 1) identity.number = unique[0];
  else if (unique.length > 1) identity.number = '';
  return identity;
}

function strictCardIdentity(item, fallbackCategoryId = '') {return extractTcgIdentity(item,fallbackCategoryId);}
function strictIdentityMissing(identity) {return identityMissing(identity);}
function strictIdentityMatches(target, candidate) {
  if (!target || !candidate || strictIdentityMissing(candidate).length) return false;
  for (const key of [...IDENTITY_FIELDS,'categoryId']) {
    if(!known(target[key])) continue;
    if(!known(candidate[key]))return false;
    if(key==='variant'?cardVariantKey(target)!==cardVariantKey(candidate):(key==='set'&&target.game&&!/^pok[eé]mon$/i.test(target.game)?String(target[key]).toLowerCase().trim()!==String(candidate[key]).toLowerCase().trim():identityField(key,target[key])!==identityField(key,candidate[key])))return false;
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
  for(const field of IDENTITY_FIELDS)if(params.has(field))identity[field]=(params.get(field)||'').trim();
  const missing = ['cardName','set','number','language','variant','categoryId'].filter(k=>!known(identity[k]));
  if (missing.length) return { ready: false, missing, reason: 'Complete all card identity fields before calculating a market median.' };
  const group = params.get('gradeGroup') || 'raw';
  if (!['raw','graded'].includes(group)) throw new ApiError(400, 'Invalid grade group.');
  const grader = group === 'graded' ? (params.get('grader') || 'PSA').trim().toUpperCase() : '';
  const grade = group === 'graded' ? (params.get('grade') || '').trim() : '';
  const rawCondition = group === 'raw' ? (params.get('rawCondition') || '').trim() : '';
  if (group === 'graded' && (!GRADING_COMPANIES.includes(grader) || !/^(?:10|[1-9](?:\.5)?)$/.test(grade))) {
    return { ready: false, missing: ['Grading company and grade'], reason: 'The source listing does not provide a verified grading company and grade.' };
  }
  if (group === 'raw' && !rawCondition) {
    return { ready: false, missing: ['Raw card condition'], reason: 'Choose the exact raw-card condition before calculating its market median.' };
  }
  const currency = (params.get('currency') || 'USD').toUpperCase();
  const query = [identity.cardName, identity.set, identity.number, identity.language, identity.variant,
    group === 'graded' ? grader + ' ' + grade : rawCondition].join(' ').slice(0, 120);
  // Use two complementary queries: a precise identity query and a broader
  // fallback query. Exact structured identity checks below remain mandatory.
  // This halves market-search requests without merging different card identities.
  const candidateLimit = Number(options.candidateLimit || 20);
  if (!Number.isInteger(candidateLimit) || candidateLimit < 5 || candidateLimit > 20) throw new ApiError(400, 'Invalid exact-match candidate limit.');
  const queryVariants = group === 'graded' ? [
    query,
    [identity.cardName, identity.number, grader, grade].join(' ').slice(0, 120),
  ] : [
    query,
    [identity.cardName, identity.number].join(' ').slice(0, 120),
  ];
  const seenQueries = new Set();
  const seen = new Set();
  const excludedIds = new Set([
    params.get('excludeId'),
    ...(params.get('excludeIds') || '').split(','),
  ].filter(Boolean).map(String));
  const bundlePattern = /\b(?:card lot|lot of|bundle|assorted|booster pack|booster box|sealed|bulk|you pick|choose your card|master set|complete set|set of|multiple cards)\b/i;
  const activeMatches = [];
  const groupsByKey=new Map();
  const gradeDesignation=(params.get('gradeDesignation')||'').trim();
  const targetMarketKey=params.get('targetMarketKey')||'';
  let detailFailures=0;
  let structuredMatches = 0, titleMatches = 0, searchedCandidates = 0;
  // Scan all query summaries; bound only additional detail lookups. Unchecked
  // identities are disclosed, never assumed to match or included in prices.
  // Search summaries often contain enough structured identity. For incomplete
  // summaries, cap detail lookups so a single market calculation cannot fan out
  // into dozens of Browse calls. Unverified candidates remain excluded.
  const maxDetailChecks = 8;
  let detailChecks = 0, uncheckedByBudget = 0;
  for (const searchQuery of queryVariants) {
    const normalizedQuery = searchQuery.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!normalizedQuery || seenQueries.has(normalizedQuery)) continue;
    seenQueries.add(normalizedQuery);
    const candidates = await searchItems({ query: searchQuery, market, categoryId, limit: candidateLimit });
    let next = 0;
    const workers = Array.from({ length: Math.min(6, candidates.items.length) }, async () => {
      while (next < candidates.items.length) {
        const index = next++;
        const candidate = candidates.items[index];
        if (bundlePattern.test(candidate.title || '') || listingKind(candidate)!=='Single card') continue;
        const candidateKey=listingKey(candidate);
        if (!candidate.id || excludedIds.has(String(candidate.id)) || excludedIds.has(candidateKey) || seen.has(candidateKey)) continue;
        seen.add(candidateKey);
        searchedCandidates++;

        try {
          // Prefer verified Browse search-summary aspects over an additional
          // item-detail request. Fall back to details only when identity or
          // raw-condition evidence is incomplete.
          const summaryIdentity = strictCardIdentity(candidate, categoryId);
          const summaryConditionVerified = summaryIdentity.gradingStatus === 'Graded' ||
            (summaryIdentity.gradingStatus === 'Ungraded' && Boolean(summaryIdentity.cardCondition));
          const summaryHasUsableIdentity = Array.isArray(candidate.localizedAspects) &&
            candidate.localizedAspects.length > 0 &&
            strictIdentityMissing(summaryIdentity).length === 0 &&
            summaryConditionVerified;
          let detail = candidate;
          if (!summaryHasUsableIdentity) {
            if (detailChecks >= maxDetailChecks) { uncheckedByBudget++; continue; }
            detailChecks++;
            detail = await listing({ id: candidate.id, market, browseId: candidate.browseId, includeVehicles: false });
          }
          const candidateIdentity = strictCardIdentity(detail, categoryId);
          if(strictIdentityMissing(candidateIdentity).length)continue;
          if(targetMarketKey && marketIdentityKey(candidateIdentity,currency)!==targetMarketKey)continue;
          if(gradeDesignation && identityField('gradeDesignation',candidateIdentity.gradeDesignation)!==identityField('gradeDesignation',gradeDesignation))continue;
          let matchType = '';
          if (group === 'graded') {
            if (candidateIdentity.gradingStatus !== 'Graded' || candidateIdentity.grader.toUpperCase() !== grader ||
                exactNormalize(candidateIdentity.grade) !== exactNormalize(grade)) continue;
            if (strictIdentityMatches(identity, candidateIdentity)) matchType = 'structured';
            else continue;
          } else {
            if (!strictIdentityMatches(identity, candidateIdentity) ||
                candidateIdentity.gradingStatus !== 'Ungraded' ||
                exactNormalize(candidateIdentity.cardCondition) !== exactNormalize(rawCondition)) continue;
            matchType = 'structured';
          }
          if (!validMarketPrice(detail,currency)) continue;
          if (matchType === 'structured') structuredMatches++;
          else if (matchType === 'title') titleMatches++;
          activeMatches.push(detail);
          const key=marketIdentityKey(candidateIdentity,currency);
          if(!groupsByKey.has(key))groupsByKey.set(key,{identity:candidateIdentity,items:[]});
          groupsByKey.get(key).items.push({...detail,browseId:candidateKey});
        } catch (error) {
          if (error.status === 429 || error.status === 503 || ['REQUEST_TIMEOUT','REQUEST_CANCELLED'].includes(error.code)) throw error;
          // A candidate that cannot be verified is excluded, never treated as a match.
          detailFailures++;
        }
      }
    });
    await Promise.all(workers);
  }
  const groups=[...groupsByKey].map(([identityKey,g])=>({identityKey,identity:g.identity,items:g.items,median:medianSummary(g.items,currency)}));
  const active = groups.length===1?groups[0].median:medianSummary([], currency);
  return {
    ready: active.status === 'ready',
    matchingMethod: 'structured-exact-match',
    marketSource: 'active-listings',
    sold: {available:false, reason:'Verified sold transaction data unavailable from Browse API'},
    minimumSampleSize: MIN_MARKET_SAMPLE,
    identity, gradeGroup: group, grader, grade, rawCondition,
    detailFailures, groups, reason:groups.length>1?'Multiple distinct prints or grade designations found. Prices are separated; no pooled median.':undefined,
    active: { available: true, items: groups.length===1?activeMatches:[], median: groups.length>1?null:active, groups,
      structuredMatches, titleMatches, searchedCandidates, candidateLimit, detailChecks, maxDetailChecks, uncheckedByBudget,
      queryCount: seenQueries.size },
  };
}

function sameTcgMarketIdentity(target, candidate) {
  if (!target || !candidate || !strictIdentityMatches(target, candidate)) return false;
  if (marketIdentityKey(target,'USD')!==marketIdentityKey(candidate,'USD'))return false;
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
      if (!GRADING_COMPANIES.includes(String(identity.grader || '').toUpperCase()) ||
          !/^(?:10|9|8|7|6|5|4|3|2|1)(?:\.5)?$/.test(String(identity.grade || ''))) return null;
    } else if (identity.gradingStatus === 'Ungraded') {
      if (!identity.cardCondition) return null;
    } else return null;
    return identity;
  } catch {
    return null;
  }
}

// Display all listings matching the requested constraints; group comparisons separately.
async function exactActiveMedianForTcg(items, market, selectedCategoryId, query = '', suppliedIdentity = '', marketCacheKey = '') {
  const parsed = parseTcgQuery(query);
  const candidates = (items || []).filter(candidate => matchesTcgCandidate(candidate, parsed));
  const audit = Object.create(null);
  for(const candidate of items||[])if(!matchesTcgCandidate(candidate,parsed))audit[listingKey(candidate)]={status:'excluded',reason:listingKind(candidate)!=='Single card'?listingKind(candidate):'Explicit query constraints not matched'};
  const displayItemIds = new Set();
  const identities=Object.create(null), resolvedPrices=Object.create(null);
  const exclusions = Object.create(null);
  let detailFailures = 0;
  const verified = [];
  let detailNext = 0;
  const suppliedTarget = parseTcgTargetIdentity(suppliedIdentity);
  if(suppliedIdentity&&!suppliedTarget)throw new ApiError(400,'Invalid or incomplete exact card identity. No broader search was performed.');

  const detailWorkers = Array.from({ length: Math.min(6, candidates.length) }, async () => {
    while (detailNext < candidates.length) {
      const index = detailNext++;
      const candidate = candidates[index];
      const itemId = String(candidate.id || '');
      let detail;
      try {
        const summaryIdentity = strictCardIdentity(candidate, selectedCategoryId);
        const missingSummaryCore = strictIdentityMissing(summaryIdentity);
        const summaryConditionVerified = summaryIdentity.gradingStatus === 'Graded' ||
          (summaryIdentity.gradingStatus === 'Ungraded' && Boolean(summaryIdentity.cardCondition));
        const summaryHasUsableIdentity = Array.isArray(candidate.localizedAspects) &&
          candidate.localizedAspects.length > 0 && missingSummaryCore.length === 0 &&
          summaryConditionVerified && matchesTcgListing(candidate, summaryIdentity, parsed);
        detail = candidate.detailVerified || summaryHasUsableIdentity
          ? candidate
          : await listing({
              id: itemId, market, browseId: candidate.browseId, includeVehicles: false,
            });
      } catch (error) {
        if (error.status === 429 || error.status === 503 || ['REQUEST_TIMEOUT','REQUEST_CANCELLED'].includes(error.code)) throw error;
        detailFailures++; audit[listingKey(candidate)]={status:'excluded',reason:'Detail unavailable'};
        continue;
      }
      const identity = strictCardIdentity(detail, selectedCategoryId);
      if (!/^\d{1,12}$/.test(identity.categoryId)) continue;
      if (!matchesTcgListing({ ...candidate, title: detail.title || candidate.title }, identity, parsed)) {audit[listingKey(candidate)]={status:'excluded',reason:identity.conflicts?.join('; ')||'Identity does not match explicit query'};continue;}
      if (suppliedTarget && !sameTcgMarketIdentity(suppliedTarget, identity)) {audit[listingKey(candidate)]={status:'excluded',reason:'Different exact market group'};continue;}

      // Incomplete identity may still be displayed when its title matches,
      // but it must never enter a market-price sample.
      displayItemIds.add(listingKey(candidate));
      const missingCoreIdentity = strictIdentityMissing(identity);
      const displayKey = listingKey(candidate);
      identities[displayKey]=identity;
      resolvedPrices[displayKey]={price:detail.price,shipping:detail.shipping,buyingOptions:detail.buyingOptions||[]};
      if (missingCoreIdentity.length) { exclusions[displayKey] = {status:'identity-incomplete',missing:missingCoreIdentity}; continue; }
      if (identity.gradingStatus === 'Graded') {
        if (!GRADING_COMPANIES.includes(String(identity.grader || '').toUpperCase()) ||
            !/^(?:10|[1-9](?:\.5)?)$/.test(String(identity.grade || ''))) { exclusions[displayKey] = {status:'identity-incomplete',missing:['Verified grading company / grade']}; continue; }
      } else if (identity.gradingStatus === 'Ungraded') {
        if (!identity.cardCondition) { exclusions[displayKey] = {status:'identity-incomplete',missing:['Raw card condition']}; continue; }
      } else { exclusions[displayKey] = {status:'identity-incomplete',missing:['Grading status']}; continue; }
      const currency = String(detail.price?.currency || '').toUpperCase();
      if (!currency || !validMarketPrice(detail,currency)) {
        exclusions[displayKey] = {status:'excluded',reason:(detail.buyingOptions||[]).includes('AUCTION')?'Auction excluded':'Invalid price or currency'};
        continue;
      }
      verified.push({ candidate, detail, identity, currency });
    }
  });
  await Promise.all(detailWorkers);

  // A keyword such as "Pikachu PSA 10" can contain many different Pikachu
  // prints. Group by the complete identity so card numbers, sets, languages,
  // variants, grading companies and grades are never pooled together.
  // Pagination requests must share one market accumulator. Preserve real
  // search filters, but remove page/batch controls and sort parameters so
  // equivalent page requests always resolve to the same cache entry.
  const stableParams = new URLSearchParams(marketCacheKey || '');
  for (const key of ['offset', 'take', 'limit', 'cap', 'page']) stableParams.delete(key);
  const stableEntries = [...stableParams.entries()].sort(([ak,av],[bk,bv]) =>
    ak.localeCompare(bk) || av.localeCompare(bv));
  const canonicalFilters = new URLSearchParams();
  for (const [key, value] of stableEntries) canonicalFilters.append(key, value);
  const cacheId = JSON.stringify([
    String(market || '').toUpperCase(),
    String(selectedCategoryId || ''),
    exactNormalize(query),
    String(suppliedIdentity || ''),
    canonicalFilters.toString(),
  ]);
  let cacheEntry = tcgMarketCache.get(cacheId);
  if (!cacheEntry || cacheEntry.expires <= Date.now()) {
    cacheEntry = { groups: new Map(), audit:new Map(), expires: Date.now() + 300000 };
  }
  const checkedCandidateIds = new Set((items||[]).map(listingKey));
  cacheEntry.audit ||= new Map();
  const accepted=new Set(verified.map(r=>listingKey(r.candidate)));
  for(const item of items||[]){const key=listingKey(item);cacheEntry.audit.set(key,{id:key,title:item.title,reason:audit[key]?.reason||exclusions[key]?.reason||exclusions[key]?.missing?.join(', ')||(!accepted.has(key)?'Not eligible for market sample':null),included:accepted.has(key),checkedAt:Date.now()});}
  for(const [id,record] of cacheEntry.audit)if(Date.now()-record.checkedAt>300000)cacheEntry.audit.delete(id);
  while(cacheEntry.audit.size>1000)cacheEntry.audit.delete(cacheEntry.audit.keys().next().value);
  for (const oldGroup of cacheEntry.groups.values()) for(const id of checkedCandidateIds) oldGroup.records.delete(id);
  for (const record of verified) {
    const identity = record.identity;
    const key = marketIdentityKey(identity,record.currency);
    let group = cacheEntry.groups.get(key);
    if (!group) {
      group = { identity, currency: record.currency, records: new Map() };
      cacheEntry.groups.set(key, group);
    }
    group.records.set(listingKey(record.candidate), {...record, checkedAt:Date.now()});
  }
  cacheEntry.expires = Date.now() + 300000;
  if (!tcgMarketCache.has(cacheId) && tcgMarketCache.size >= 100) {
    tcgMarketCache.delete(tcgMarketCache.keys().next().value);
  }
  tcgMarketCache.set(cacheId, cacheEntry);

  const byItem = Object.assign(Object.create(null), exclusions);
  const groups = [];
  const comparisonItemIds = [];
  for (const [groupKey,cachedGroup] of cacheEntry.groups) {
    for (const [id,record] of cachedGroup.records) if(Date.now() - record.checkedAt > 300000) cachedGroup.records.delete(id);
    if (!cachedGroup.records.size) { cacheEntry.groups.delete(groupKey); continue; }
    const group = {
      ...cachedGroup,
      records: [...cachedGroup.records.values()],
    };
    const activeItems = group.records.map(record => ({...record.detail, browseId:listingKey(record.candidate)}));
    const priceStats = groupPriceStats(activeItems, group.currency);
    const median = priceStats.median;
    const identity = group.identity;
    const gradeLabel = identity.gradingStatus === 'Graded'
      ? String(identity.grader).toUpperCase() + ' ' + identity.grade
      : String(identity.cardCondition || 'Ungraded');
    const identityLabel = [
      identity.cardName, identity.set, '#' + identity.number,
      identity.game || 'Game unknown', identity.language || 'Language unspecified',
      identity.variant || 'Variant unspecified', identity.finish, identity.edition, identity.printing, identity.specialAttributes, gradeLabel, identity.gradeDesignation,
    ].filter(Boolean).join(' · ');
    const comparison = {
      status: median.status, primarySource: 'active', median,
      active: {
        available: true, median, sampleSize: median.sampleSize,
        minimumSampleSize: MIN_MARKET_SAMPLE, min: median.min, max: median.max,
        currency: group.currency,
      },
      sampleSize: median.sampleSize, minimumSampleSize: MIN_MARKET_SAMPLE,
      min: median.min, max: median.max, currency: group.currency,
      identityLabel,
    };
    const itemIds = [];
    for (const record of group.records) {
      const id = listingKey(record.candidate);
      if (!id) continue;
      itemIds.push(id);
      comparisonItemIds.push(id);
      byItem[id] = {...comparison, peerMedian:priceStats.peerMedians[id] || null, indicativePeerMedian:priceStats.indicativePeerMedians[id] || null, peerCount:priceStats.peerCount, peerConfidence:priceStats.peerConfidence};

    }
    groups.push({
      identityKey:groupKey, identityLabel, identity, classificationConfidence:identity.classificationConfidence||'Unknown', image:group.records[0]?.detail?.image||group.records[0]?.candidate?.image, samples:activeItems.map(x=>({id:listingKey(x),title:x.title,price:x.price,shipping:x.shipping,link:x.link})), sold:{available:false,reason:'Sold Data Unavailable'}, median, sampleSize: median.sampleSize, peerMedians:priceStats.peerMedians, indicativePeerMedians:priceStats.indicativePeerMedians, peerCount:priceStats.peerCount, peerConfidence:priceStats.peerConfidence,
      currency: group.currency, itemIds,
    });
  }
  groups.sort((a, b) => b.sampleSize - a.sampleSize || a.identityLabel.localeCompare(b.identityLabel));
  const uniqueDisplayIds = [...displayItemIds];
  const uniqueComparisonIds = [...new Set(comparisonItemIds)];

  // Never aggregate prices across Card Identity / Market Group keys. Broad
  // searches may show multiple sections, each containing separate exact groups.
  const singleGroup = suppliedTarget && groups.length===1 ? groups[0] : null;
  const totalSample = groups.reduce((sum, group) => sum + group.sampleSize, 0);
  const reason = groups.length
    ? (groups.some(group=>group.median.status==='ready') ? null : 'Observed prices are available, but each group has fewer than 5 matching listings and very low sample confidence.')
    : uniqueDisplayIds.length
      ? 'Matching listings were found, but identity, condition, grade or price could not be validated for an exact market median.'
      : 'No listings matched the requested card name and grade.';

  return {
    checkedAt: Date.now(),
    ready: groups.some(group=>group.median.status==='ready'),
    matchingMethod: 'exact-query-and-card-identity-groups',
    marketSource: 'active-listings',
    sold: {available:false, reason:'Verified sold transaction data unavailable from Browse API'},
    minimumSampleSize: MIN_MARKET_SAMPLE,
    identity: suppliedTarget && singleGroup ? suppliedTarget : null,
    identityLabel: singleGroup?.identityLabel || null,
    gradeGroup: singleGroup ? (singleGroup.median ? 'verified' : '') : 'multiple',
    summaryMode: 'identity-groups-only',
    active: {
      available: true,
      median: singleGroup?.median || null,
      sampleSize: totalSample,
      minimumSampleSize: MIN_MARKET_SAMPLE,
      groups,
    },
    groups,
    comparisonMedian: suppliedTarget ? singleGroup?.median || null : null,
    comparisonSource: singleGroup ? 'active' : 'separate-by-card-identity',
    comparisonItemIds: uniqueComparisonIds,
    matchingItemIds: uniqueComparisonIds,
    displayItemIds: uniqueDisplayIds,
    identities, resolvedPrices, intent:parsed.intent, coverage:{scope:'verified candidates scanned within current search/filter window (not all eBay listings)',screened:cacheEntry.audit.size,eligible:totalSample,excluded:[...cacheEntry.audit.values()].filter(r=>!r.included).length,complete:false}, audit:[...cacheEntry.audit.values()].filter(r=>!r.included).slice(0,200),
    detailFailures,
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
      } catch (error) {
        if (error.status === 429 || error.status === 503 || ['REQUEST_TIMEOUT','REQUEST_CANCELLED'].includes(error.code)) return;
        // Search summaries are still useful if an individual listing can't be enriched.
      }
    }
  });
  await Promise.all(workers);
  return enriched;
}

function json(res, status, data, cacheKey = null, cacheTtl = 0) {
  if (res.destroyed || res.writableEnded || lifecycle.signal()?.aborted) return;
  const body = JSON.stringify(data);
  if (status === 200) {
    if (!data.detailFailures) storeResponse(cacheKey, body, cacheTtl);
    res.setHeader('X-Data-Fetched-At',String(Date.now()));
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Browse-Calls': String(apiUsage.browseCalls()) });
  res.end(body);
}

const research = createResearch({ browseGet, shapeSummary, enrichListingMetrics, marketMedian, ApiError, marketIds });

if (process.argv.includes('--check-token')) {
  try {
    await token();
    console.log('OAuth succeeded (' + EBAY_ENV + ') expires in ' + Math.floor((cached.expires - Date.now()) / 1000) + ' seconds');
  } catch (error) {
    console.error(error instanceof ApiError ? error.message : 'OAuth connection failed.');
    process.exitCode = 1;
  }
} else {
  const server=createServer((req,res) => lifecycle.run(req,res,()=>apiUsage.run(new URL(req.url,'http://localhost').pathname, async () => {
    const researchUrl = new URL(req.url, 'http://localhost');
    if (researchUrl.pathname === '/api/research' && req.method === 'POST') {
      try {
        if (!checkRequestRate(req, res, researchUrl.pathname)) throw new ApiError(429, 'Too many requests. Please wait and try again.');
        const image = await research.readImage(req);
        const found=await research.search(researchUrl,image);
        if(researchUrl.searchParams.get('researchMode')==='tcg') {found.marketMedian=null;found.medianUnavailableReason='Image similarity does not verify a card identity. Use exact card details or listing URL for market pricing. Sold Data Unavailable.'; found.items=found.items.map(x=>({...x,marketComparison:{status:'identity-incomplete',reason:'Image similarity only; not a verified market group'}}));}
        return json(res, 200, found);
      } catch (error) {
        if (error.retryAfter && !res.headersSent && !res.destroyed) res.setHeader('Retry-After', String(error.retryAfter));
        return json(res, error.status ?? 502, { error: (error instanceof ApiError || ['SERVER_BUSY','UPSTREAM_TIMEOUT','REQUEST_CANCELLED','REQUEST_TIMEOUT'].includes(error.code)) ? error.message : 'Image search failed. Please try again.', ...(res.getHeader('Retry-After') ? { retryAfter: Number(res.getHeader('Retry-After')) } : {}), ...(typeof error.code==='string' ? {code:error.code,...(error.resetAt ? {resetAt:error.resetAt}: {})} : {}) });
      }
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/health') return json(res,200,{status:'ok',service:'Product Finder',scope:'process-only',...lifecycle.summary(),browseQueue:browseThrottle.pending()});
    if (url.pathname === '/search') {
      res.writeHead(302, { Location: '/?mode=keyword#search-panel', 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (url.pathname === '/' || url.pathname === '/client.js' || url.pathname === '/data-store.mjs' || url.pathname === '/search' || url.pathname === '/search.js' || url.pathname === '/search.css' || url.pathname === '/dashboard.css' || url.pathname === '/hero-car.webp') {
      const assets = {
        '/': [page, 'text/html; charset=utf-8'],
        '/client.js': [client, 'text/javascript; charset=utf-8'],
        '/data-store.mjs': [browserDataStore, 'text/javascript; charset=utf-8'],
        '/search': [searchPage, 'text/html; charset=utf-8'],
        '/search.js': [searchClient, 'text/javascript; charset=utf-8'],
        '/search.css': [searchStyles, 'text/css; charset=utf-8'],
        '/dashboard.css': [dashboardStyles, 'text/css; charset=utf-8'],
        '/hero-car.webp': [heroCar, 'image/webp'],
      };
      res.writeHead(200, { 'Content-Type': assets[url.pathname][1], 'Cache-Control':url.pathname === '/hero-car.webp'?'public, max-age=3600':'no-cache' });
      return res.end(assets[url.pathname][0]);
    }
    try {
      if (url.pathname.startsWith('/api/')) {
        const hit = cachedResponse(url);
        if (hit) {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Response-Cache': 'HIT', 'X-Browse-Calls': '0', 'X-Data-Fetched-At':String(hit.fetchedAt || Date.now()) });
          return res.end(hit.body);
        }
        if (!checkRequestRate(req, res, url.pathname)) {
          return json(res, 429, { error: 'Too many requests. Please wait and try again.', retryAfter: Number(res.getHeader('Retry-After')) });
        }
      }
      if (url.pathname === '/api/quota') return json(res, 200, { ...await ebayQuota.status(), usage:apiUsage.summary() });
      if (url.pathname === '/api/tcg-policy') {
        return json(res, 200, await research.policy(url.searchParams.get('market') || 'EBAY_US', url.searchParams.get('categoryId')), url.pathname + url.search, 3600000);
      }
      if (url.pathname === '/api/auto-market') {
        const input = url.searchParams.get('input')?.trim() || '';
        const market = url.searchParams.get('market') || 'EBAY_US';
        if (!/^\\d{9,15}$/.test(input)) throw new ApiError(400, 'A valid eBay Item ID is required for automotive market analysis.');
        if (!marketIds.has(market)) throw new ApiError(400, 'Select a supported marketplace.');
        const source = await listing({id:input,market,includeVehicles:false});
        const identity = automotiveMarketSummary(source,[]).identity;
        if (!identity.complete) return json(res,200,{ready:false,identity,groups:[],active:{available:false,median:null,items:[]},sold:{available:false,reason:'Verified sold transaction data is not available from eBay Browse API.'},reason:'Insufficient vehicle identity: make, model and part type must be verified before calculating a market median.'},url.pathname+url.search,300000);
        const query = [identity.make,identity.model,identity.years.join(' '),identity.type,identity.oem].filter(Boolean).join(' ').slice(0,120);
        const candidates = await searchItems({query,market,categoryId:source.categoryId||'',limit:20});
        const stats = automotiveMarketSummary(source,candidates.items);
        return json(res,200,{...stats,sourceListing:{id:source.id,title:source.title,price:source.price}},url.pathname+url.search,300000);
      }
      if (url.pathname === '/api/card-market') {
        return json(res, 200, await exactCardMarketSearch(url.searchParams), url.pathname + url.search, 60000);
      }
      if (url.pathname === '/api/research') {
        const data = await research.search(url);
        const params = url.searchParams;
        const firstPage = Number(params.get('offset') || 0) === 0;
        const market = params.get('market') || 'EBAY_US';
        if (params.get('researchMode') === 'tcg' &&
            /^\d{1,12}$/.test(params.get('categoryId') || '')) {
          const suppliedIdentity = params.get('tcgIdentity') || '';
          const exactQuery = params.get('q') || '';
          const candidateItems = data.items || [];
          const marketCacheParams = new URLSearchParams(params);
          for (const key of ['offset', 'take', 'limit', 'cap']) marketCacheParams.delete(key);
          const cardMarkets = await exactActiveMedianForTcg(
            candidateItems, market, params.get('categoryId'), exactQuery,
            suppliedIdentity, marketCacheParams.toString()
          );
          const displayIds = new Set((cardMarkets.displayItemIds || []).map(String));
          data.items = candidateItems.filter(item => displayIds.has(listingKey(item))).map(item => ({
            ...item, ...(cardMarkets.resolvedPrices?.[listingKey(item)]||{}), tcgIdentity:cardMarkets.identities?.[listingKey(item)],
            marketComparison: cardMarkets.byItem?.[listingKey(item)] ||
              { status: (item.buyingOptions||[]).includes('AUCTION') ? 'excluded' : 'identity-incomplete' },
          }));
          // Scan full candidate batches even when the visible page needs only one more hit.
          // Resume at the first matching item not returned, so no listing is skipped.
          const take = Number(params.get('take') || params.get('limit') || 12);
          if (data.items.length > take) {
            data.nextOffset = data.items[take]._researchOffset;
            data.items = data.items.slice(0, take);
          }
          data.items = data.items.map(({ _researchOffset, ...item }) => item);
          data.total = null;
          data.detailFailures = (data.detailFailures || 0) + cardMarkets.detailFailures;
          const {
            byItem, identities, resolvedPrices, matchingItemIds, displayItemIds, ...primaryMarketStats
          } = cardMarkets;
          data.marketStats = primaryMarketStats;
          data.marketMedian = null;
          data.matchedInput = 'tcg-keyword';
          data.medianUnavailableReason = cardMarkets.reason ||
            'Market medians are calculated separately by set, card number, language and printing.';
        } else if (params.get('researchMode') !== 'tcg' && firstPage &&
                   !req.headers['content-type']?.startsWith('application/json') &&
                   (params.get('q') || '').trim().length >= 2) {
          const sample = await searchItems({
            query: params.get('q').trim(), market,
            categoryId: params.get('categoryId') || '',
            condition: params.get('condition') || '',
            minPrice: params.get('minPrice') || '',
            maxPrice: params.get('maxPrice') || '',
            sort: params.get('sort') || 'BEST_MATCH',
            limit: 50,
          });
          data.marketMedian = {...marketMedian(sample.items, 5), scope:'keyword-sample'};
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
        if (query.length < 2 || query.length > 2048) throw new ApiError(400, 'Enter a keyword or URL between 2 and 2,048 characters.');
        const market = url.searchParams.get('market') ?? 'EBAY_US';
        if (!marketIds.has(market)) throw new ApiError(400, 'Select a supported marketplace.');
        const categoryId = url.searchParams.get('categoryId')?.trim() ?? '';
        if (categoryId && !/^\d{1,12}$/.test(categoryId)) throw new ApiError(400, 'Category ID must be numeric.');
        const condition = url.searchParams.get('condition') ?? '';
        if (condition && !['NEW', 'USED', 'LIKE_NEW', 'VERY_GOOD', 'GOOD', 'ACCEPTABLE'].includes(condition)) throw new ApiError(400, 'Invalid item condition.');
        const minPrice = url.searchParams.get('minPrice')?.trim() ?? '';
        const maxPrice = url.searchParams.get('maxPrice')?.trim() ?? '';
        for (const value of [minPrice, maxPrice]) if (value && (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) <= 0)) throw new ApiError(400, 'Price filters must be positive numbers.');
        if (minPrice && maxPrice && Number(minPrice) > Number(maxPrice)) throw new ApiError(400, 'Minimum price must not exceed maximum price.');
        const sort = url.searchParams.get('sort') ?? 'BEST_MATCH';
        if (!['BEST_MATCH', 'price', '-price'].includes(sort)) throw new ApiError(400, 'Invalid sort order.');
        const listingInput = /^\d{9,15}$/.test(query) || /^(?:https?:\/\/|www\.|(?:[a-z0-9-]+\.)?ebay\.)/i.test(query);
        if (listingInput) {
          const target = parseListing(query, market);
          const exact = await listing(target);
          if (!exact.title) throw new ApiError(404, 'No listing title found. Check the URL or item ID.');
          if (exact.title.length > 120) throw new ApiError(400, 'The listing title is too long to search for similar items.');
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
            excludeId: exact.browseId || exact.id,
          });
          for(const field of IDENTITY_FIELDS)if(known(identity[field]))marketParams.set(field,identity[field]);
          if(known(identity.gradeDesignation))marketParams.set('gradeDesignation',identity.gradeDesignation);
          marketParams.set('targetMarketKey',marketIdentityKey(identity,exact.price?.currency||'USD'));
          if (identity.gradingStatus === 'Graded') {
            marketParams.set('grader', identity.grader);
            marketParams.set('grade', identity.grade);
          } else {
            marketParams.set('rawCondition', identity.cardCondition);
          }
          const marketStats = exact.resolvedVariation || identity.gradingStatus === 'Not specified' || strictIdentityMissing(identity).length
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
        if (query.length > 120) throw new ApiError(400, 'Search keywords must not exceed 120 characters.');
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
        if (query.length < 2 || query.length > 120) throw new ApiError(400, 'Enter a product title between 2 and 120 characters to search for similar listings.');
        if (!marketIds.has(market)) throw new ApiError(400, 'Select a supported marketplace.');
        if (categoryId && !/^\d{1,12}$/.test(categoryId)) throw new ApiError(400, 'Category ID must be numeric.');
        const result = await searchItems({ query, market, categoryId, limit: 8 });
        const items = result.items.filter(item => item.id !== excludeId).slice(0, 6);
        return json(res, 200, { items, marketMedian: null, medianUnavailableReason: 'Related listings are for discovery only and are not used in exact-match market calculations.' }, url.pathname + url.search, 60_000);
      }
      if (url.pathname !== '/api/listing') return json(res, 404, { error: 'Page not found.' });
      const input = url.searchParams.get('input')?.trim() ?? '';
      if (input.length > 2048) throw new ApiError(400, 'The URL is too long.');
      const market = url.searchParams.get('market') ?? 'EBAY_US';
      const target = parseListing(input, market);
      const browseId = url.searchParams.get('browseId');
      const categoryHint = url.searchParams.get('categoryId') || '';
      if (categoryHint && !['183454','261328','183050'].includes(categoryHint)) throw new ApiError(400, 'Unsupported trading-card category.');
      json(res, 200, await listing({ ...target, browseId, categoryHint }), url.pathname + url.search, 300_000);
    } catch (error) {
      if (error.retryAfter && !res.headersSent && !res.destroyed) res.setHeader('Retry-After', String(error.retryAfter));
      json(res, error.status ?? 502, { error: (error instanceof ApiError || ['SERVER_BUSY','UPSTREAM_TIMEOUT','REQUEST_CANCELLED','REQUEST_TIMEOUT'].includes(error.code)) ? error.message : 'Could not connect to eBay. Please try again.', ...(error.retryAfter ? { retryAfter: error.retryAfter } : {}), ...(typeof error.code==='string' ? {code:error.code,...(error.resetAt ? {resetAt:error.resetAt}: {})} : {}) });
    }
  })));
  server.requestTimeout=45000;
  server.headersTimeout=15000;
  server.listen(Number(PORT), HOST, () => console.log('Listening on ' + HOST + ':' + PORT));
}

