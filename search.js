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

const iconPaths = {
  chart: '<path d="M4 19V5m0 14h16M8 15l3-4 3 2 5-6"/>',
  tag: '<path d="M20 13 11 22l-9-9V2h11l9 9a2 2 0 0 1-2 2Z"/><circle cx="7" cy="7" r="1"/>',
  store: '<path d="M3 10v10h18V10M3 10l2-6h14l2 6M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M9 20v-5h6v5"/>',
  pin: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  down: '<path d="M12 4v15m-6-6 6 6 6-6"/>',
  up: '<path d="M12 20V5m-6 6 6-6 6 6"/>',
  equal: '<path d="M5 9h14M5 15h14"/>',
};

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false'); svg.classList.add('ui-icon');
  svg.innerHTML = iconPaths[name] || iconPaths.chart;
  return svg;
}

function iconLabel(name, text, className = 'icon-label') {
  const label = node('span', null, className);
  label.append(icon(name), node('span', text));
  return label;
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
  summary.append(node('strong', String(data.total ?? data.items.length) + ' listings'));
  const stats = data.marketStats;
  if (data.matchedInput === 'listing' && stats?.ready) {
    const sold = stats.sold;
    const soldMedian = sold?.median;
    if (sold?.available && soldMedian?.value) {
      summary.append(node('span', 'Sold market median (90 days): ' + soldMedian.value + ' ' + soldMedian.currency, 'median'));
      summary.append(node('span', soldMedian.sampleSize + ' exact sold matches'));
    } else if (sold?.available) {
      summary.append(node('span', 'Sold median unavailable: ' + (soldMedian?.sampleSize || 0) + ' exact matches; minimum 5 required', 'note'));
      if (sold.reason) summary.append(node('span', sold.reason, 'note'));
    } else {
      summary.append(node('span', 'Sold data unavailable: ' + (sold?.reason || 'eBay API access required.'), 'note'));
    }
    const active = stats.active?.median;
    if (active?.value) {
      summary.append(node('span', 'Active listing median: ' + active.value + ' ' + active.currency, 'active-median'));
      summary.append(node('span', active.sampleSize + ' exact active matches'));
    } else {
      summary.append(node('span', 'Active median unavailable: ' + (active?.sampleSize || 0) + ' exact matches; minimum 5 required', 'note'));
    }
    summary.append(node('span', 'Exact Match Only · sold and active samples are calculated separately.', 'note'));
    if (soldMedian) appendMarketFacts(summary, soldMedian);
  } else {
    const reason = stats?.reason || data.medianUnavailableReason || 'Market median is not calculated because the card identity could not be verified.';
    summary.append(node('span', reason, 'note'));
    if (Array.isArray(stats?.missing) && stats.missing.length) summary.append(node('span', 'Missing identity: ' + stats.missing.join(', '), 'note'));
  }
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
    line.append(iconLabel('chart', item.soldQuantity == null ? 'Sales data unavailable' : `Estimated sold: ${Number(item.soldQuantity).toLocaleString()}`, `pill ${item.soldQuantity == null ? 'no-data' : 'sales'}`));
    const amount = Number(item.price?.value), mid = Number(median?.value);
    if (Number.isFinite(amount) && Number.isFinite(mid) && item.price.currency === median.currency && mid > 0) {
      const delta = amount - mid;
      const percent = Math.abs(delta / mid * 100);
      const text = delta === 0 ? 'At market median' : `${delta < 0 ? '−' : '+'}${Math.abs(delta).toFixed(2)} (${percent.toFixed(1)}%) vs sold median`;
      line.append(iconLabel(delta < 0 ? 'down' : delta > 0 ? 'up' : 'equal', text, `delta ${delta < 0 ? 'below' : delta > 0 ? 'above' : 'at'}`));
    }
    copy.append(line);
    const meta = node('div', null, 'meta');
    if (item.condition) meta.append(iconLabel('tag', item.condition));
    if (item.seller) meta.append(iconLabel('store', item.seller));
    if (item.location) meta.append(iconLabel('pin', item.location));
    if (meta.childElementCount) copy.append(meta);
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
      ? 'Exact listing and verified exact-match comparables for “' + data.listingTitle + '”'
      : 'Showing ' + (data.items || []).length + ' listings for “' + value + '”';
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
