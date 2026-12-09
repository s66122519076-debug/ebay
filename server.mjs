import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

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
const page = await readFile(new URL('./index.html', import.meta.url));
const client = await readFile(new URL('./client.js', import.meta.url));
const searchPage = await readFile(new URL('./search.html', import.meta.url));
const searchClient = await readFile(new URL('./search.js', import.meta.url));
const searchStyles = await readFile(new URL('./search.css', import.meta.url));
const redesignStyles = await readFile(new URL('./redesign.css', import.meta.url));
let cached;
let pending;
const { API_RATE_LIMIT = '12', API_RATE_WINDOW_MS = '60000', API_GLOBAL_RATE_LIMIT = '60', EBAY_BROWSE_DAILY_BUDGET = '4500', EBAY_TRADING_DAILY_BUDGET = '4500', EBAY_OAUTH_DAILY_BUDGET = '900' } = process.env;
const apiWindows = new Map();
const apiGlobalWindow = { startedAt: Date.now(), count: 0 };
const apiDailyUsage = { day: '', browse: 0, trading: 0, oauth: 0 };
const ebayResponseCache = new Map();
const ebayResponsePending = new Map();
const apiDailyBudgets = {
  browse: Number(EBAY_BROWSE_DAILY_BUDGET),
  trading: Number(EBAY_TRADING_DAILY_BUDGET),
  oauth: Number(EBAY_OAUTH_DAILY_BUDGET),
};

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function checkRequestLimit(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const address = (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const windowMs = Math.max(1000, Number(API_RATE_WINDOW_MS) || 60000);
  const limit = Math.max(1, Number(API_RATE_LIMIT) || 24);
  const globalLimit = Math.max(1, Number(API_GLOBAL_RATE_LIMIT) || 60);
  if (now - apiGlobalWindow.startedAt >= windowMs) {
    apiGlobalWindow.startedAt = now;
    apiGlobalWindow.count = 0;
  }
  if (apiGlobalWindow.count >= globalLimit) return false;
  let bucket = apiWindows.get(address);
  if (!bucket || now - bucket.startedAt >= windowMs) bucket = { startedAt: now, count: 0 };
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  apiGlobalWindow.count += 1;
  apiWindows.set(address, bucket);
  if (apiWindows.size > 5000) {
    for (const [key, value] of apiWindows) if (now - value.startedAt >= windowMs) apiWindows.delete(key);
  }
  return true;
}

function reserveEbayCall(service) {
  const today = new Date().toISOString().slice(0, 10);
  if (apiDailyUsage.day !== today) Object.assign(apiDailyUsage, { day: today, browse: 0, trading: 0, oauth: 0 });
  const budget = apiDailyBudgets[service];
  if (Number.isFinite(budget) && budget > 0 && apiDailyUsage[service] >= budget) {
    throw new ApiError(429, 'Daily eBay API safety limit reached. Please try again after the daily reset.');
  }
  apiDailyUsage[service] += 1;
}

async function cachedEbayData(key, load, ttlMs = 30000) {
  const now = Date.now();
  const stored = ebayResponseCache.get(key);
  if (stored && stored.expiresAt > now) return structuredClone(stored.value);
  if (stored) ebayResponseCache.delete(key);
  if (ebayResponsePending.has(key)) return structuredClone(await ebayResponsePending.get(key));
  const pendingRequest = Promise.resolve().then(load).then(value => {
    ebayResponseCache.set(key, { value, expiresAt: Date.now() + ttlMs });
    if (ebayResponseCache.size > 1000) {
      for (const [cacheKey, entry] of ebayResponseCache) if (entry.expiresAt <= Date.now()) ebayResponseCache.delete(cacheKey);
    }
    return value;
  }).finally(() => ebayResponsePending.delete(key));
  ebayResponsePending.set(key, pendingRequest);
  return structuredClone(await pendingRequest);
}

function parseListing(value, idMarket = 'EBAY_US') {
  if (/^\d{9,15}$/.test(value)) {
    if (!marketIds.has(idMarket)) throw new ApiError(400, 'Choose a supported marketplace.');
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
  throw new ApiError(400, 'Enter an eBay item link containing /itm/ or an item number.');
}

function isVehicleListing(item) {
  return /\b(auto(?:motive)?|car|truck|motorcycle|vehicle)\b|parts\s*&\s*accessories/i.test((item.categoryPath || '') + ' ' + (item.title || ''));
}

async function mintToken() {
  reserveEbayCall('oauth');
  const credentials = Buffer.from(EBAY_CLIENT_ID + ':' + EBAY_CLIENT_SECRET).toString('base64');
  const response = await fetch(base + '/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + credentials, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'https://api.ebay.com/oauth/api_scope' }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new ApiError(502, 'Could not get an access token (eBay HTTP ' + response.status + '). Check the App ID, Cert ID, and environment.');
  const { access_token, expires_in } = await response.json();
  if (!access_token || !(expires_in > 0)) throw new ApiError(502, 'eBay returned incomplete token data.');
  cached = { token: access_token, expires: Date.now() + expires_in * 1000 };
  return cached.token;
}

async function token() {
  if (!EBAY_CLIENT_ID || !EBAY_CLIENT_SECRET) throw new ApiError(503, 'Set the App ID and Cert ID in your environment, then restart the server.');
  if (cached && cached.expires - Date.now() > 60000) return cached.token;
  pending ??= mintToken().finally(() => { pending = undefined; });
  return pending;
}

async function listing(options) {
  const { id, market, variation, includeVehicles = true } = options;
  const cacheKey = `listing:${market}:${id}:${variation || ''}:${includeVehicles ? 'fitment' : 'basic'}`;
  return cachedEbayData(cacheKey, () => loadListing(options));
}

async function loadListing({ id, market, variation, includeVehicles = true }) {
  const url = new URL(base + '/buy/browse/v1/item/get_item_by_legacy_id');
  url.searchParams.set('legacy_item_id', id);
  if (variation) url.searchParams.set('legacy_variation_id', variation);
  const call = bearer => fetch(url, {
    headers: { Authorization: 'Bearer ' + bearer, 'X-EBAY-C-MARKETPLACE-ID': market },
    signal: AbortSignal.timeout(10000),
  });
  const bearer = await token();
  reserveEbayCall('browse');
  let response = await call(bearer);
  if (response.status === 401) {
    await response.body?.cancel();
    if (cached?.token === bearer) cached = undefined;
    const refreshed = await token();
    reserveEbayCall('browse');
    response = await call(refreshed);
  }
  const messages = {
    400: 'eBay could not accept this item number or variation.',
    403: 'eBay denied Browse API access. Check your key permissions and environment.',
    404: 'Item not found or the listing may have ended. Check the item number and marketplace.',
    429: 'The eBay API request limit was reached. Please try again later.',
  };
  if (!response.ok) throw new ApiError(messages[response.status] ? response.status : 502,
    messages[response.status] ?? 'Could not retrieve eBay listing data (HTTP ' + response.status + ').');
  const item = await response.json();
  const soldQuantity = (item.estimatedAvailabilities || []).reduce((max, entry) =>
    entry.estimatedSoldQuantity != null && Number.isFinite(Number(entry.estimatedSoldQuantity)) ? Math.max(max ?? 0, Number(entry.estimatedSoldQuantity)) : max, null);
  const fitmentFields = [...(item.compatibilityProperties || []), ...(item.localizedAspects || [])];
  const vehicleFitment = fitmentFields.filter(field => /compatible\s*(vehicle|make|model|year)|vehicle\s*(fitment|application)|fitment/i.test(field.name || ''))
    .map(field => ({ name: field.name, value: field.value })).filter(field => field.value);
  const compatibleVehicles = includeVehicles && isVehicleListing(item) ? await getCompatibleVehicles(id, market) : [];
  return {
    id, market, title: item.title, image: item.image?.imageUrl,
    price: item.currentBidPrice ?? item.price, condition: item.condition,
    seller: item.seller?.username, feedback: item.seller?.feedbackPercentage,
    shipping: item.shippingOptions?.[0]?.shippingCost, link: item.itemWebUrl,
    description: item.shortDescription, location: item.itemLocation?.country,
    categoryId: item.leafCategoryIds?.[0], categoryPath: item.categoryPath,
    soldQuantity, vehicleFitment, compatibleVehicles,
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
    reserveEbayCall('trading');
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

async function browseGet(path, market) {
  const cacheKey = `browse:${market}:${path}`;
  return cachedEbayData(cacheKey, () => loadBrowseResponse(path, market));
}

async function loadBrowseResponse(path, market) {
  const call = bearer => fetch(base + path, {
    headers: { Authorization: 'Bearer ' + bearer, 'X-EBAY-C-MARKETPLACE-ID': market },
    signal: AbortSignal.timeout(12000),
  });
  const bearer = await token();
  reserveEbayCall('browse');
  let response = await call(bearer);
  if (response.status === 401) {
    await response.body?.cancel();
    if (cached?.token === bearer) cached = undefined;
    const refreshed = await token();
    reserveEbayCall('browse');
    response = await call(refreshed);
  }
  if (!response.ok) {
    const messages = {
      400: 'Invalid search filters. Check the query, category, and price range.',
      403: 'eBay denied Browse API access. Check your key permissions and environment.',
      429: 'The eBay API request limit was reached. Please try again later.',
    };
    throw new ApiError(messages[response.status] ? response.status : 502,
      messages[response.status] ?? 'eBay search failed (HTTP ' + response.status + ').');
  }
  return response.json();
}

function shapeSummary(item, market) {
  const soldQuantity = (item.estimatedAvailabilities || []).reduce((max, entry) =>
    entry.estimatedSoldQuantity != null && Number.isFinite(Number(entry.estimatedSoldQuantity)) ? Math.max(max ?? 0, Number(entry.estimatedSoldQuantity)) : max, null);
  return {
    id: item.legacyItemId || item.itemId?.split('|')[1] || '',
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
  return { value: median.toFixed(2), currency: first.price.currency, sampleSize: prices.length };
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
  const candidates = items.map((item, index) => ({ item, index })).filter(({ item }) => item.id && item.soldQuantity == null).slice(0, 4);
  const workers = Array.from({ length: Math.min(concurrency, candidates.length) }, async () => {
    while (next < candidates.length) {
      const { item, index } = candidates[next++];
      try {
        const details = await listing({ id: item.id, market, includeVehicles: false });
        enriched[index] = {
          ...item,
          soldQuantity: item.soldQuantity ?? details.soldQuantity,
          vehicleFitment: item.vehicleFitment?.length ? item.vehicleFitment : details.vehicleFitment,
        };
      } catch {
        // Search summaries are still useful if an individual listing can't be enriched.
      }
    }
  });
  await Promise.all(workers);
  return enriched;
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

if (process.argv.includes('--check-token')) {
  try {
    await token();
    console.log('OAuth succeeded (' + EBAY_ENV + '); token expires in ' + Math.floor((cached.expires - Date.now()) / 1000) + ' seconds.');
  } catch (error) {
    console.error(error instanceof ApiError ? error.message : 'OAuth connection failed.');
    process.exitCode = 1;
  }
} else {
  createServer(async (req, res) => {
    if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      if (!checkRequestLimit(req)) {
        res.setHeader('Retry-After', '60');
        return json(res, 429, { error: 'Too many searches in a short time. Please wait a minute and try again.' });
      }
    }
    if (url.pathname === '/search') {
      res.writeHead(302, { Location: '/?mode=keyword#search-panel', 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (url.pathname === '/' || url.pathname === '/client.js' || url.pathname === '/redesign.css' || url.pathname === '/search' || url.pathname === '/search.js' || url.pathname === '/search.css') {
      const assets = {
        '/': [page, 'text/html; charset=utf-8'],
        '/client.js': [client, 'text/javascript; charset=utf-8'],
        '/redesign.css': [redesignStyles, 'text/css; charset=utf-8'],
        '/search': [searchPage, 'text/html; charset=utf-8'],
        '/search.js': [searchClient, 'text/javascript; charset=utf-8'],
        '/search.css': [searchStyles, 'text/css; charset=utf-8'],
      };
      res.writeHead(200, { 'Content-Type': assets[url.pathname][1] });
      return res.end(assets[url.pathname][0]);
    }
    try {
      if (url.pathname === '/api/search') {
        const query = url.searchParams.get('q')?.trim() ?? '';
        if (query.length < 2 || query.length > 2048) throw new ApiError(400, 'Search terms or links must be between 2 and 2,048 characters.');
        const market = url.searchParams.get('market') ?? 'EBAY_US';
        if (!marketIds.has(market)) throw new ApiError(400, 'Choose a supported marketplace.');
        const categoryId = url.searchParams.get('categoryId')?.trim() ?? '';
        if (categoryId && !/^\d{1,12}$/.test(categoryId)) throw new ApiError(400, 'Category ID must be numeric.');
        const condition = url.searchParams.get('condition') ?? '';
        if (condition && !['NEW', 'USED', 'LIKE_NEW', 'VERY_GOOD', 'GOOD', 'ACCEPTABLE'].includes(condition)) throw new ApiError(400, 'Choose a valid item condition.');
        const minPrice = url.searchParams.get('minPrice')?.trim() ?? '';
        const maxPrice = url.searchParams.get('maxPrice')?.trim() ?? '';
        for (const value of [minPrice, maxPrice]) if (value && (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) <= 0)) throw new ApiError(400, 'Prices must be numbers greater than zero.');
        if (minPrice && maxPrice && Number(minPrice) > Number(maxPrice)) throw new ApiError(400, 'Minimum price must not exceed maximum price.');
        const sort = url.searchParams.get('sort') ?? 'BEST_MATCH';
        if (!['BEST_MATCH', 'price', '-price'].includes(sort)) throw new ApiError(400, 'Choose a valid sort order.');
        const listingInput = /^\d{9,15}$/.test(query) || /^(?:https?:\/\/|www\.|(?:[a-z0-9-]+\.)?ebay\.)/i.test(query);
        if (listingInput) {
          const target = parseListing(query, market);
          const exact = await listing(target);
          if (!exact.title) throw new ApiError(404, 'Could not find a product title for this link. Check the link or item number.');
          if (exact.title.length > 120) throw new ApiError(400, 'The item title is too long to search for similar listings.');
          const similar = await searchItems({ query: exact.title, market: target.market, categoryId, condition, minPrice, maxPrice, sort });
          const comparable = similar.items.filter(item => item.id !== exact.id);
          const enriched = await enrichListingMetrics(comparable, target.market);
          const items = [exact, ...enriched].slice(0, 12);
          return json(res, 200, { items, total: similar.total, marketMedian: marketMedian(items), matchedInput: 'listing', listingTitle: exact.title });
        }
        if (query.length > 120) throw new ApiError(400, 'Search terms must be 120 characters or fewer.');
        const result = await searchItems({ query, market, categoryId, condition, minPrice, maxPrice, sort });
        result.items = await enrichListingMetrics(result.items, market);
        return json(res, 200, { ...result, marketMedian: marketMedian(result.items), matchedInput: 'keywords' });
      }
      if (url.pathname === '/api/similar') {
        const query = url.searchParams.get('q')?.trim() ?? '';
        const market = url.searchParams.get('market') ?? 'EBAY_US';
        const excludeId = url.searchParams.get('exclude') ?? '';
        const categoryId = url.searchParams.get('categoryId')?.trim() ?? '';
        if (query.length < 2 || query.length > 120) throw new ApiError(400, 'No valid item title was found for similar listings.');
        if (!marketIds.has(market)) throw new ApiError(400, 'Choose a supported marketplace.');
        if (categoryId && !/^\d{1,12}$/.test(categoryId)) throw new ApiError(400, 'Category ID must be numeric.');
        const result = await searchItems({ query, market, categoryId, limit: 8 });
        const items = await enrichListingMetrics(result.items.filter(item => item.id !== excludeId).slice(0, 6), market);
        return json(res, 200, { items, marketMedian: marketMedian(items) });
      }
      if (url.pathname !== '/api/listing') return json(res, 404, { error: 'Page not found.' });
      const input = url.searchParams.get('input')?.trim() ?? '';
      if (input.length > 2048) throw new ApiError(400, 'The link is too long.');
      const market = url.searchParams.get('market') ?? 'EBAY_US';
      json(res, 200, await listing(parseListing(input, market)));
    } catch (error) {
      if (error.status === 429) res.setHeader('Retry-After', error.message.startsWith('Daily ') ? '86400' : '60');
      json(res, error.status ?? 502, { error: error instanceof ApiError ? error.message : 'Could not connect to eBay. Please try again.' });
    }
  }).listen(Number(PORT), HOST, () => console.log('Listening on ' + HOST + ':' + PORT));
}
