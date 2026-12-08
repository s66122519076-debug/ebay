const form = document.querySelector('#search-form');
const query = document.querySelector('#query');
const market = document.querySelector('#market');
const condition = document.querySelector('#condition');
const minPrice = document.querySelector('#min-price');
const maxPrice = document.querySelector('#max-price');
const sort = document.querySelector('#sort');
const button = form.querySelector('button');
const status = document.querySelector('#status');
const summary = document.querySelector('#summary');
const results = document.querySelector('#results');

function node(tag, text, className) {
  const item = document.createElement(tag);
  if (text != null) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function safeUrl(value) {
  try { const url = new URL(value); return url.protocol === 'https:' ? url.href : null; }
  catch { return null; }
}

function price(value) {
  return value?.value != null ? `${value.value} ${value.currency || ''}`.trim() : 'Price unavailable';
}

function isVehicleListing(item) {
  return /\b(auto(?:motive)?|car|truck|motorcycle|vehicle)\b|parts\s*&\s*accessories/i.test((item.categoryPath || '') + ' ' + (item.title || ''));
}

function appendCompatibleVehicles(parent, vehicles) {
  if (!Array.isArray(vehicles) || !vehicles.length) return false;
  const disclosure = node('details', null, 'fitment-accordion');
  disclosure.style.cssText = 'margin:10px 0;border:1px solid #ded7cc;border-radius:4px;background:#fffaf3;color:#443c33;font-size:10px';
  const summary = node('summary', `Compatible vehicles (${vehicles.length})`);
  summary.style.cssText = 'padding:8px 10px;cursor:pointer;font-weight:700';
  disclosure.append(summary);
  const list = node('ul', null, 'fitment-vehicle-list');
  list.style.cssText = 'display:grid;gap:6px;max-height:220px;overflow:auto;margin:0;padding:10px 12px 10px 28px;color:#62594f;line-height:1.45';
  for (const vehicle of vehicles) list.append(node('li', vehicle));
  disclosure.append(list); parent.append(disclosure);
  return true;
}

function showSummary(data) {
  summary.replaceChildren();
  const median = data.marketMedian;
  summary.append(node('strong', `${data.total ?? data.items.length} matching listings`));
  if (median?.value) {
    summary.append(node('span', `Median active listing: ${median.value} ${median.currency}`, 'median'));
    summary.append(node('span', `Calculated from ${median.sampleSize} returned listings`));
  }
  summary.append(node('span', 'eBay prices are current asking prices; this is not a sold-price average.', 'note'));
  summary.hidden = false;
}

function renderCards(items, median) {
  results.replaceChildren();
  if (!items.length) {
    results.append(node('div', 'No matching listings found. Try broader keywords or another marketplace.', 'empty'));
    return;
  }
  for (const item of items) {
    const card = node('article', null, 'result-card');
    const photo = node('div', null, 'photo');
    const imageUrl = safeUrl(item.image);
    if (imageUrl) {
      const img = node('img'); img.src = imageUrl; img.alt = item.title || 'eBay product'; img.loading = 'lazy'; photo.append(img);
    } else photo.append(node('span', 'Image unavailable', 'no-photo'));
    const copy = node('div', null, 'result-copy');
    const url = safeUrl(item.link);
    if (url) { const title = node('a', item.title || `Item ${item.id}`, 'title'); title.href = url; title.target = '_blank'; title.rel = 'noopener noreferrer'; copy.append(title); }
    else copy.append(node('div', item.title || `Item ${item.id}`, 'title'));
    copy.append(node('p', price(item.price), 'price'));
    const line = node('div', null, 'line-meta');
    line.append(node('span', item.soldQuantity == null ? 'Sales data unavailable' : `Estimated sold: ${Number(item.soldQuantity).toLocaleString()}`, `pill ${item.soldQuantity == null ? 'no-data' : 'sales'}`));
    const amount = Number(item.price?.value), mid = Number(median?.value);
    if (Number.isFinite(amount) && Number.isFinite(mid) && item.price.currency === median.currency && mid > 0) {
      const delta = amount - mid;
      const percent = Math.abs(delta / mid * 100);
      const text = delta === 0 ? 'At market median' : `${delta < 0 ? '−' : '+'}${Math.abs(delta).toFixed(2)} (${percent.toFixed(1)}%) vs median`;
      line.append(node('span', text, `delta ${delta < 0 ? 'below' : delta > 0 ? 'above' : 'at'}`));
    }
    copy.append(line);
    const meta = [item.condition, item.seller, item.location].filter(Boolean).join(' · ');
    if (meta) copy.append(node('p', meta, 'meta'));
    appendCompatibleVehicles(copy, item.compatibleVehicles);
    if (item.vehicleFitment?.length) {
      copy.append(node('p', `Vehicle fitment from listing: ${item.vehicleFitment.map(field => `${field.name}: ${field.value}`).join(' · ')}`, 'fitment'));
    } else if (isVehicleListing(item)) copy.append(node('p', 'Vehicle fitment details unavailable', 'fitment-unavailable'));
    if (url) { const open = node('a', 'Open listing on eBay ↗', 'open'); open.href = url; open.target = '_blank'; open.rel = 'noopener noreferrer'; copy.append(open); }
    card.append(photo, copy); results.append(card);
  }
}

async function search(value = query.value.trim()) {
  if (value.length < 2) return;
  query.value = value;
  const params = new URLSearchParams({ q: value, market: market.value, sort: sort.value });
  if (condition.value) params.set('condition', condition.value);
  if (minPrice.value) params.set('minPrice', minPrice.value);
  if (maxPrice.value) params.set('maxPrice', maxPrice.value);
  const url = new URL(location.href); url.searchParams.set('q', value); history.replaceState(null, '', url);
  button.disabled = true; button.textContent = 'Searching…';
  status.classList.remove('error'); status.textContent = 'Searching current eBay listings…';
  summary.hidden = true; summary.replaceChildren(); results.replaceChildren();
  try {
    const response = await fetch('/api/search?' + params);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Search failed. Please try again.');
    showSummary(data); renderCards(data.items || [], data.marketMedian);
    const source = data.matchedInput === 'listing'
      ? `Exact listing and similar results for “${data.listingTitle}”`
      : `Showing ${(data.items || []).length} listings for “${value}”`;
    const selectedMarket = data.matchedInput === 'listing'
      ? (data.items?.[0]?.market || market.value)
      : market.value;
    status.textContent = `${source} on ${selectedMarket}.`;
  } catch (error) {
    status.classList.add('error'); status.textContent = error.message || 'Could not search eBay right now.';
  } finally { button.disabled = false; button.textContent = 'Search'; }
}

form.addEventListener('submit', event => { event.preventDefault(); search(); });
const initialQuery = new URL(location.href).searchParams.get('q');
if (initialQuery) { query.value = initialQuery; search(initialQuery); }
