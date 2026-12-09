const form = document.querySelector('form[role="search"]');
const status = document.querySelector('#status');
const result = document.querySelector('#result');
const button = form.querySelector('button');
const input = form.querySelector('input[name="input"]');
const marketplace = document.querySelector('#marketplace');
const searchModes = [...document.querySelectorAll('[data-search-mode]')];
const searchHeading = document.querySelector('#search-heading');
const searchDescription = document.querySelector('#search-description');
const searchInputLabel = document.querySelector('#search-input-label');
const searchButtonLabel = document.querySelector('#search-button-label');
const searchHint = document.querySelector('#search-hint');
const marketNote = document.querySelector('#market-note');
const keywordFilters = document.querySelector('#keyword-filters');
const categoryIdInput = document.querySelector('#category-id');
const conditionFilter = document.querySelector('#condition-filter');
const minPriceInput = document.querySelector('#min-price');
const maxPriceInput = document.querySelector('#max-price');
const sortOrder = document.querySelector('#sort-order');
const similarSection = document.querySelector('#similar-section');
const similarResults = document.querySelector('#similar-results');
const similarStatus = document.querySelector('#similar-status');
const compareForm = document.querySelector('#compare-form');
const compareInputGrid = document.querySelector('#compare-input-grid');
const compareAddButton = document.querySelector('#compare-add');
const compareSubmit = document.querySelector('#compare-submit');
const compareStatus = document.querySelector('#compare-status');
const compareResult = document.querySelector('#compare-result');
const historyList = document.querySelector('#history-list');
const historyEmpty = document.querySelector('#history-empty');
const clearHistoryButton = document.querySelector('#clear-history');
const watchlistList = document.querySelector('#watchlist-list');
const watchlistEmpty = document.querySelector('#watchlist-empty');
const clearWatchlistButton = document.querySelector('#clear-watchlist');
const costCurrency = document.querySelector('#cost-currency');
const costPriceInput = document.querySelector('#cost-price');
const costShippingInput = document.querySelector('#cost-shipping');
const costExtraInput = document.querySelector('#cost-extra');
const costExchangeRateInput = document.querySelector('#cost-exchange-rate');
const costTotalNative = document.querySelector('#cost-total-native');
const costTotalThb = document.querySelector('#cost-total-thb');
const HISTORY_KEY = 'ebay-listing-lookup-history-v1';
const HISTORY_LIMIT = 8;
const WATCHLIST_KEY = 'ebay-listing-lookup-watchlist-v1';
const WATCHLIST_LIMIT = 100;
const MARKET_OPTIONS = [
  ['EBAY_US', 'United States · EBAY_US'], ['EBAY_GB', 'United Kingdom · EBAY_GB'],
  ['EBAY_DE', 'Germany · EBAY_DE'], ['EBAY_AU', 'Australia · EBAY_AU'],
  ['EBAY_CA', 'Canada · EBAY_CA'], ['EBAY_FR', 'France · EBAY_FR'],
  ['EBAY_IT', 'Italy · EBAY_IT'], ['EBAY_ES', 'Spain · EBAY_ES'],
];
let history = readHistory();
let watchlist = readWatchlist();
let currentListingItem = null;
const watchCandidates = new Map();
let compareSlotCount = 2;
let searchMode = 'listing';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null && text !== '') node.textContent = text;
  if (className) node.className = className;
  return node;
}

const iconPaths = {
  chart: '<path d="M4 19V5m0 14h16M8 15l3-4 3 2 5-6"/>',
  tag: '<path d="M20 13 11 22l-9-9V2h11l9 9a2 2 0 0 1-2 2Z"/><circle cx="7" cy="7" r="1"/>',
  store: '<path d="M3 10v10h18V10M3 10l2-6h14l2 6M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M9 20v-5h6v5"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
  pin: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  truck: '<path d="M3 6h11v12H3zM14 10h4l3 3v5h-7z"/><circle cx="7.5" cy="18" r="1.8"/><circle cx="17.5" cy="18" r="1.8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  bookmark: '<path d="M6 4h12v17l-6-4-6 4z"/>',
  compare: '<path d="M4 7h15l-3-3m4 13H5l3 3"/>',
  down: '<path d="M12 4v15m-6-6 6 6 6-6"/>',
  up: '<path d="M12 20V5m-6 6 6-6 6 6"/>',
  equal: '<path d="M5 9h14M5 15h14"/>',
};

function icon(name, className = 'ui-icon') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false'); svg.classList.add(className);
  svg.innerHTML = iconPaths[name] || iconPaths.chart;
  return svg;
}

function iconLabel(name, text, className = 'icon-label') {
  const label = element('span', '', className);
  label.append(icon(name), element('span', text));
  return label;
}

function secureUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch { return null; }
}

function money(value) {
  return value?.value != null ? value.value + ' ' + (value.currency ?? '') : '';
}

function isVehicleListing(item) {
  return /\b(auto(?:motive)?|car|truck|motorcycle|vehicle)\b|parts\s*&\s*accessories/i.test((item.categoryPath || '') + ' ' + (item.title || ''));
}

function appendCompatibleVehicles(parent, vehicles) {
  if (!Array.isArray(vehicles) || !vehicles.length) return false;
  const disclosure = element('details', '', 'fitment-accordion');
  disclosure.style.cssText = 'margin:12px 0;border:1px solid #54232d;border-radius:5px;background:#1a1114;color:#f0e8ea;font-size:11px';
  const summary = element('summary', `Compatible vehicles (${vehicles.length})`);
  summary.style.cssText = 'padding:10px 12px;cursor:pointer;font-weight:600';
  disclosure.append(summary);
  const list = element('ul', '', 'fitment-vehicle-list');
  list.style.cssText = 'display:grid;gap:7px;max-height:280px;overflow:auto;margin:0;padding:12px 14px 12px 32px;color:#d9cdd0;line-height:1.5';
  for (const vehicle of vehicles) list.append(element('li', vehicle));
  disclosure.append(list); parent.append(disclosure);
  return true;
}

function addCompareSlot(slotNumber) {
  const row = element('div', '', 'compare-input-row');
  const number = element('span', String(slotNumber).padStart(2, '0'), 'compare-slot-number');
  const fields = element('div', '', 'compare-slot-fields');
  const productLabel = element('label', 'Product ' + String(slotNumber).padStart(2, '0'), 'compare-input-label');
  const productInput = element('input');
  productInput.type = 'text'; productInput.required = true; productInput.maxLength = 2048;
  productInput.dataset.compareInput = '';
  productInput.placeholder = 'eBay URL or Item ID';
  productLabel.append(productInput);
  const marketLabel = element('label', 'Marketplace for Item ID', 'compare-input-label');
  const select = element('select'); select.dataset.compareMarket = '';
  for (const [value, label] of MARKET_OPTIONS) {
    const option = element('option', label); option.value = value; select.append(option);
  }
  marketLabel.append(select);
  fields.append(productLabel, marketLabel);
  row.append(number, fields);
  compareInputGrid.append(row);
}

function renderCompareTable(items) {
  const wrap = element('div', '', 'compare-table-wrap');
  const table = element('table', '', 'compare-table');
  const head = element('thead');
  const headerRow = element('tr');
  headerRow.append(element('th', 'LISTING'));
  for (const item of items) {
    const cell = element('th');
    const link = secureUrl(item.link);
    if (link) {
      const title = element('a', item.title || ('Item ' + item.id), 'compare-product-link');
      title.href = link; title.target = '_blank'; title.rel = 'noopener noreferrer'; cell.append(title);
    } else cell.append(element('span', item.title || ('Item ' + item.id), 'compare-product-link'));
    cell.append(element('span', (item.market || '') + ' · ' + (item.id || ''), 'compare-item-id'));
    headerRow.append(cell);
  }
  head.append(headerRow); table.append(head);
  const body = element('tbody');
  const fields = [
    ['Price', item => money(item.price) || '—'],
    ['Shipping', item => money(item.shipping) || 'Not provided'],
    ['Price + shipping', item => {
      const price = Number(item.price?.value), shipping = Number(item.shipping?.value);
      if (!Number.isFinite(price) || !Number.isFinite(shipping) || item.price?.currency !== item.shipping?.currency) return '—';
      return (price + shipping).toFixed(2) + ' ' + item.price.currency;
    }],
    ['Condition', item => item.condition || '—'],
    ['Seller', item => item.seller || '—'],
    ['Seller feedback', item => item.feedback == null ? '—' : item.feedback + '%'],
    ['Item location', item => item.location || '—'],
  ];
  for (const [label, getValue] of fields) {
    const row = element('tr'); row.append(element('th', label));
    for (const item of items) row.append(element('td', getValue(item)));
    body.append(row);
  }
  table.append(body); wrap.append(table); compareResult.replaceChildren(wrap); compareResult.hidden = false;
}

function readHistory() {
  try {
    const items = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(items) ? items.filter(item => item && typeof item.input === 'string').slice(0, HISTORY_LIMIT) : [];
  } catch { return []; }
}

function saveLocalHistory() {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, HISTORY_LIMIT))); } catch {}
}

function formatTime(value) {
  try { return new Intl.DateTimeFormat('en-US', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)); }
  catch { return ''; }
}

function renderHistory() {
  historyList.replaceChildren();
  historyEmpty.hidden = history.length > 0;
  clearHistoryButton.hidden = history.length === 0;
  for (const [index, item] of history.entries()) {
    const row = element('div', '', 'history-entry');
    const run = element('button', '', 'history-main');
    run.type = 'button';
    run.dataset.historyIndex = String(index);
    run.title = 'Search this listing again';
    run.append(element('span', item.title || ('Item ' + item.id), 'history-name'));
    const meta = element('span', '', 'history-meta');
    meta.append(element('span', formatTime(item.searchedAt)));
    meta.append(element('span', money(item.price), 'history-price'));
    run.append(meta);
    const remove = element('button', '×', 'history-remove');
    remove.type = 'button';
    remove.dataset.removeIndex = String(index);
    remove.setAttribute('aria-label', 'Remove from history');
    row.append(run, remove);
    historyList.append(row);
  }
}

function readWatchlist() {
  try {
    const items = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || '[]');
    return Array.isArray(items) ? items.filter(item => item && item.id).slice(0, WATCHLIST_LIMIT) : [];
  } catch { return []; }
}

function saveLocalWatchlist() {
  try { localStorage.setItem(WATCHLIST_KEY, JSON.stringify(watchlist.slice(0, WATCHLIST_LIMIT))); } catch {}
}

function isWatchlisted(id) {
  return watchlist.some(item => String(item.id) === String(id));
}

function updateWatchButton(button, id, current = false) {
  const saved = isWatchlisted(id);
  button.classList.toggle('is-saved', saved);
  button.setAttribute('aria-pressed', String(saved));
  button.textContent = saved ? (current ? '✓ Saved' : '✓ Saved') : (current ? '☆ Save for later' : '☆ Save');
}

function refreshWatchButtons() {
  document.querySelectorAll('[data-watch-id]').forEach(button => updateWatchButton(button, button.dataset.watchId));
  const currentButton = document.querySelector('[data-watch-current]');
  if (currentButton && currentListingItem) updateWatchButton(currentButton, currentListingItem.id, true);
}

function renderWatchlist() {
  watchlistList.replaceChildren();
  watchlistEmpty.hidden = watchlist.length > 0;
  clearWatchlistButton.hidden = watchlist.length === 0;
  for (const [index, item] of watchlist.entries()) {
    const row = element('article', '', 'watchlist-entry');
    const imageWrap = element('div', '', 'watchlist-image');
    const imageUrl = secureUrl(item.image);
    if (imageUrl) {
      const image = element('img'); image.src = imageUrl; image.alt = item.title || 'eBay item'; image.loading = 'lazy'; imageWrap.append(image);
    } else imageWrap.textContent = 'No image';
    const copy = element('div', '', 'watchlist-copy');
    const open = element('button', item.title || ('Item ' + item.id), 'watchlist-open');
    open.type = 'button'; open.dataset.watchOpen = String(index); open.title = item.title || ('Item ' + item.id);
    copy.append(open);
    if (item.price) copy.append(element('p', money(item.price), 'watchlist-price'));
    copy.append(element('p', 'Saved on ' + formatTime(item.savedAt), 'watchlist-meta'));
    const actions = element('div', '', 'watchlist-actions');
    const url = secureUrl(item.link);
    if (url) {
      const ebayLink = element('a', 'eBay ↗', 'watchlist-ebay');
      ebayLink.href = url; ebayLink.target = '_blank'; ebayLink.rel = 'noopener noreferrer'; actions.append(ebayLink);
    }
    const remove = element('button', '×', 'watchlist-remove');
    remove.type = 'button'; remove.dataset.watchRemove = String(index); remove.setAttribute('aria-label', 'Remove saved item');
    actions.append(remove); row.append(imageWrap, copy, actions); watchlistList.append(row);
  }
}

function toggleWatchlistItem(item) {
  if (!item?.id) return;
  const existingIndex = watchlist.findIndex(saved => String(saved.id) === String(item.id));
  if (existingIndex >= 0) watchlist.splice(existingIndex, 1);
  else {
    const saved = {
      id: item.id, title: item.title || ('Item ' + item.id), price: item.price || null,
      market: item.market || marketplace.value, link: secureUrl(item.link), image: secureUrl(item.image),
      condition: item.condition || '', seller: item.seller || '', savedAt: new Date().toISOString(),
    };
    watchlist = [saved, ...watchlist].slice(0, WATCHLIST_LIMIT);
  }
  saveLocalWatchlist();
  renderWatchlist();
  refreshWatchButtons();
}

function formatMoneyAmount(amount, currency) {
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount); }
  catch { return amount.toFixed(2) + ' ' + currency; }
}

function calculateProductCost() {
  const currency = costCurrency.value || 'USD';
  const inputs = [costPriceInput, costShippingInput, costExtraInput];
  const hasValue = inputs.some(field => field.value !== '');
  const amount = inputs.reduce((sum, field) => {
    const value = Number(field.value);
    return sum + (Number.isFinite(value) && value > 0 ? value : 0);
  }, 0);
  for (const id of ['cost-price-currency', 'cost-shipping-currency', 'cost-extra-currency', 'cost-rate-currency']) {
    document.getElementById(id).textContent = currency;
  }
  costTotalNative.textContent = hasValue ? formatMoneyAmount(amount, currency) : '—';
  const exchangeRate = Number(costExchangeRateInput.value);
  costTotalThb.textContent = hasValue && Number.isFinite(exchangeRate) && exchangeRate > 0
    ? 'About ' + formatMoneyAmount(amount * exchangeRate, 'THB')
    : 'Enter an exchange rate to show the total in Thai baht.';
}

function setCostCurrency(currency) {
  const normalized = String(currency || 'USD').toUpperCase();
  if (![...costCurrency.options].some(option => option.value === normalized)) {
    const option = element('option', normalized + ' · Listing currency'); option.value = normalized; costCurrency.append(option);
  }
  costCurrency.value = normalized;
  if (normalized === 'THB') costExchangeRateInput.value = '1';
  else if (costExchangeRateInput.value === '1') costExchangeRateInput.value = '';
  calculateProductCost();
}

function fillCostFromListing(item) {
  const currency = item.price?.currency || item.shipping?.currency || 'USD';
  costPriceInput.value = item.price?.value ?? '';
  costShippingInput.value = item.shipping?.value ?? '';
  costExtraInput.value = '';
  if (currency !== 'THB') costExchangeRateInput.value = '';
  setCostCurrency(currency);
}

async function saveHistory(item, inputValue) {
  const entry = {
    input: inputValue, id: item.id, title: item.title, price: item.price,
    market: item.market, searchedAt: new Date().toISOString(),
  };
  history = [entry, ...history.filter(old => old.id !== entry.id)].slice(0, HISTORY_LIMIT);
  saveLocalHistory();
  renderHistory();
}

function render(item) {
  currentListingItem = item;
  fillCostFromListing(item);
  const toolbar = element('div', '', 'result-toolbar');
  toolbar.append(element('span', 'LISTING DETAILS', 'result-title'));
  const actions = element('div', '', 'result-actions');
  actions.append(element('span', 'Checked ' + formatTime(new Date().toISOString()), 'result-time'));
  const copyId = element('button', 'Copy item ID', 'action-button');
  copyId.type = 'button'; copyId.dataset.copyId = item.id ?? '';
  actions.append(copyId);
  const save = element('button', '', 'action-button watch-toggle');
  save.type = 'button'; save.dataset.watchCurrent = '';
  if (item.id) updateWatchButton(save, item.id, true);
  else { save.textContent = '☆ Save for later'; save.disabled = true; }
  actions.append(save); toolbar.append(actions);

  const card = element('article', '', 'listing-card');
  const image = secureUrl(item.image);
  if (image) {
    const photo = element('img'); photo.className = 'listing-photo';
    photo.src = image; photo.alt = item.title ?? 'Product image'; card.append(photo);
  } else card.append(element('div', 'No product image available', 'listing-placeholder'));

  const details = element('div', '', 'listing-content');
  const topLine = element('div', '', 'listing-topline');
  topLine.append(element('span', item.market || 'eBay listing', 'market-badge'));
  topLine.append(element('span', item.id ? 'ITEM ID ' + item.id : '', 'item-reference'));
  details.append(topLine, element('h2', item.title ?? 'Listing details'));
  if (item.price) details.append(element('p', money(item.price), 'listing-price'));
  const fields = element('dl', '', 'listing-details');
  for (const [name, label, value] of [
    ['tag', 'Condition', item.condition], ['store', 'Seller', item.seller],
    ['check', 'Seller feedback', item.feedback == null ? '' : item.feedback + '%'],
    ['pin', 'Item location', item.location], ['truck', 'Shipping', money(item.shipping)],
    ['chart', 'Estimated quantity sold', item.soldQuantity == null ? '' : item.soldQuantity.toLocaleString()],
  ]) if (value) fields.append(iconLabel(name, label, 'detail-label'), element('dd', value));
  details.append(fields);
  appendCompatibleVehicles(details, item.compatibleVehicles);
  if (item.vehicleFitment?.length) {
    const fitment = element('section', '', 'fitment-panel');
    fitment.append(element('strong', 'Vehicle fitment from eBay listing'));
    for (const field of item.vehicleFitment) fitment.append(element('span', field.name + ': ' + field.value, 'fitment-chip'));
    details.append(fitment);
  } else if (isVehicleListing(item)) details.append(element('p', 'Vehicle fitment details are not provided by this eBay listing.', 'fitment-unavailable'));
  if (item.description) details.append(element('p', item.description, 'listing-description'));
  const footer = element('div', '', 'listing-footer');
  footer.append(element('span', item.compatibleVehicles?.length ? 'Source: eBay Browse API and Trading API' : 'Source: eBay Browse API', 'listing-source'));
  const link = secureUrl(item.link);
  if (link) {
    const visit = element('a', 'Open on eBay ↗', 'open-ebay');
    visit.href = link; visit.target = '_blank'; visit.rel = 'noopener noreferrer'; footer.append(visit);
  }
  details.append(footer); card.append(details); result.replaceChildren(toolbar, card);
}

function detectSearchMode(value) {
  const query = String(value || '').trim();
  if (!query) return 'listing';
  if (/^\d{9,15}$/.test(query)) return 'listing';
  if (/^(?:https?:\/\/)?(?:www\.)?ebay\.[a-z.]+\/itm\//i.test(query)) return 'listing';
  return 'keyword';
}

function setSearchMode(mode) {
  searchMode = mode;
  const keyword = mode === 'keyword';
  for (const tab of searchModes) {
    const active = tab.dataset.searchMode === mode;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  }
  searchHeading.textContent = keyword ? 'Search all eBay' : 'Look up a listing';
  searchDescription.textContent = keyword
    ? 'Find current eBay listings by product name, model, or part number.'
    : 'Paste an eBay listing link or enter an Item ID to see its details.';
  searchInputLabel.textContent = keyword ? 'Product name or keywords' : 'eBay listing URL or Item ID';
  input.placeholder = keyword ? 'Search any product, model, or part number' : 'Paste an eBay link or enter an Item ID';
  input.setAttribute('aria-label', keyword ? 'Product name or keywords' : 'eBay listing URL or Item ID');
  searchButtonLabel.textContent = 'Search';
  searchHint.textContent = keyword
    ? 'Use filters below to narrow results by category, condition, and price.'
    : 'Search by listing link or Item ID. Paste either directly into this field.';
  marketNote.textContent = keyword ? 'Choose a marketplace for your keyword search.' : 'The marketplace is selected from the eBay link.';
  keywordFilters.hidden = !keyword || !input.value.trim();
}

function renderDiscoveryCards(container, items, actionLabel = 'View details', marketMedian = null) {
  const grid = container;
  grid.replaceChildren();
  for (const item of items) {
    const card = element('article', '', 'discovery-card');
    const photoWrap = element('div', '', 'discovery-image');
    const imageUrl = secureUrl(item.image);
    if (imageUrl) {
      const photo = element('img'); photo.src = imageUrl; photo.alt = item.title || 'eBay listing'; photo.loading = 'lazy';
      photoWrap.append(photo);
    } else photoWrap.append(element('span', 'Image unavailable', 'discovery-no-image'));
    const copy = element('div', '', 'discovery-copy');
    copy.append(element('div', item.title || ('Item ' + item.id), 'discovery-title'));
    if (item.price) copy.append(element('p', money(item.price), 'discovery-price'));
    const metrics = element('div', '', 'discovery-metrics');
    if (item.soldQuantity != null) metrics.append(iconLabel('chart', 'Est. sold ' + Number(item.soldQuantity).toLocaleString(), 'sales-badge'));
    else metrics.append(iconLabel('chart', 'Sales data unavailable', 'sales-badge unavailable'));
    const itemPrice = Number(item.price?.value), medianPrice = Number(marketMedian?.value);
    if (Number.isFinite(itemPrice) && Number.isFinite(medianPrice) && item.price?.currency === marketMedian.currency && medianPrice > 0) {
      const delta = itemPrice - medianPrice;
      const pct = Math.abs(delta / medianPrice * 100);
      const label = delta === 0 ? 'At market median' : (delta < 0 ? '−' : '+') + Math.abs(delta).toFixed(2) + ' (' + pct.toFixed(1) + '%) vs median';
      metrics.append(iconLabel(delta < 0 ? 'down' : delta > 0 ? 'up' : 'equal', label, 'market-delta ' + (delta < 0 ? 'below' : delta > 0 ? 'above' : 'at')));
    }
    copy.append(metrics);
    appendCompatibleVehicles(copy, item.compatibleVehicles);
    if (item.vehicleFitment?.length) {
      const fitmentText = item.vehicleFitment.map(field => field.name + ': ' + field.value).join(' · ');
      copy.append(element('p', 'Compatible vehicle data: ' + fitmentText, 'fitment-summary'));
    } else if (isVehicleListing(item)) copy.append(element('p', 'Vehicle fitment details unavailable', 'fitment-unavailable'));
    const meta = element('div', '', 'discovery-meta');
    if (item.condition) meta.append(iconLabel('tag', item.condition));
    if (item.seller) meta.append(iconLabel('store', item.seller));
    if (item.location) meta.append(iconLabel('pin', item.location));
    if (meta.childElementCount) copy.append(meta);
    const actions = element('div', '', 'discovery-actions');
    const link = secureUrl(item.link);
    if (link) {
      const open = element('a', 'Open on eBay ↗'); open.href = link; open.target = '_blank'; open.rel = 'noopener noreferrer'; actions.append(open);
    }
    if (item.id) {
      const view = element('button', actionLabel); view.type = 'button';
      view.dataset.openListing = item.id; view.dataset.market = item.market || marketplace.value;
      actions.append(view);
      const save = element('button', '', 'watch-toggle');
      save.type = 'button'; save.dataset.watchId = String(item.id);
      watchCandidates.set(String(item.id), item);
      updateWatchButton(save, item.id);
      actions.append(save);
    }
    copy.append(actions); card.append(photoWrap, copy); grid.append(card);
  }
}

async function fetchKeywordResults(params, endpoint = '/api/search') {
  const response = await fetch(endpoint + '?' + params);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

async function loadSimilar(item) {
  similarSection.hidden = false;
  similarResults.replaceChildren();
  similarStatus.textContent = 'Finding similar listings…';
  delete similarStatus.dataset.error;
  try {
    const params = new URLSearchParams({ q: (item.title || '').slice(0, 120), market: item.market || marketplace.value, exclude: item.id || '' });
    if (item.categoryId) params.set('categoryId', item.categoryId);
    const data = await fetchKeywordResults(params, '/api/similar');
    const items = data.items || [];
    renderDiscoveryCards(similarResults, items, 'View details', data.marketMedian);
    renderMarketSummary(data.marketMedian, item.price);
    similarStatus.textContent = items.length ? 'The median is based on current asking prices from ' + (data.marketMedian?.sampleSize || 0) + ' similar listings, not completed sales.' : 'No similar listings were found in this marketplace.';
  } catch (error) {
    similarStatus.dataset.error = '';
    similarStatus.textContent = error.message || 'Could not load similar listings.';
  }
}

function renderMarketSummary(median, itemPrice) {
  const target = document.querySelector('#similar-market-summary');
  target.replaceChildren();
  if (!median?.value) return;
  const price = Number(itemPrice?.value), mid = Number(median.value);
  target.append(element('span', 'Active listing median: ' + median.value + ' ' + median.currency, 'market-median'));
  target.append(element('span', 'Sample: ' + median.sampleSize + ' similar listings', 'market-sample'));
  if (Number.isFinite(price) && itemPrice.currency === median.currency && mid > 0) {
    const delta = price - mid;
    const pct = delta / mid * 100;
    const label = delta === 0 ? 'This item is at the median' : Math.abs(delta).toFixed(2) + ' ' + median.currency + ' (' + Math.abs(pct).toFixed(1) + '%) ' + (delta < 0 ? 'below' : 'above') + ' median';
    target.append(element('span', label, 'market-delta ' + (delta < 0 ? 'below' : delta > 0 ? 'above' : 'at')));
  }
}

async function fetchListing(inputValue, market) {
  const response = await fetch('/api/listing?' + new URLSearchParams({ input: inputValue, market }));
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

async function search(inputValue, requestedMarket = marketplace.value) {
  if (!inputValue || button.disabled) return;
  input.value = inputValue;
  setSearchMode(detectSearchMode(inputValue));
  button.disabled = true; searchButtonLabel.textContent = 'Searching…';
  result.replaceChildren(); similarSection.hidden = true; delete status.dataset.error;
  status.textContent = searchMode === 'keyword' ? 'Searching eBay…' : 'Loading eBay listing details…';
  try {
    if (searchMode === 'keyword') {
      const params = new URLSearchParams({ q: inputValue, market: requestedMarket, sort: sortOrder.value });
      if (categoryIdInput.value.trim()) params.set('categoryId', categoryIdInput.value.trim());
      if (conditionFilter.value) params.set('condition', conditionFilter.value);
      if (minPriceInput.value) params.set('minPrice', minPriceInput.value);
      if (maxPriceInput.value) params.set('maxPrice', maxPriceInput.value);
      const data = await fetchKeywordResults(params);
      const items = data.items || [];
      result.replaceChildren();
      if (items.length) {
        result.append(element('div', 'SEARCH RESULTS · ' + items.length + ' ITEMS', 'result-title'));
        const summary = element('div', '', 'market-summary');
        if (data.marketMedian?.value) summary.append(element('span', 'Active listing median: ' + data.marketMedian.value + ' ' + data.marketMedian.currency, 'market-median'), element('span', 'Sample: ' + data.marketMedian.sampleSize + ' listings', 'market-sample'));
        result.append(summary);
        const grid = element('div', '', 'similar-grid'); renderDiscoveryCards(grid, items, 'View details', data.marketMedian); result.append(grid);
        status.textContent = 'Found ' + items.length + ' listings on ' + requestedMarket;
      } else {
        result.append(element('div', 'No matching listings found', 'empty-result'));
        status.textContent = 'No listings found. Try another keyword or marketplace.';
      }
    } else {
      const data = await fetchListing(inputValue, requestedMarket);
      render(data); status.textContent = '';
      await saveHistory(data, inputValue);
      loadSimilar(data);
    }
  } catch (error) {
    status.dataset.error = ''; status.textContent = error.message || 'Could not load listing details. Check the link or item number and try again.';
  } finally { button.disabled = false; searchButtonLabel.textContent = 'Search'; }
}

input.addEventListener('input', () => setSearchMode(detectSearchMode(input.value)));
searchModes.forEach(tab => tab.addEventListener('click', () => {
  input.value = '';
  setSearchMode(tab.dataset.searchMode);
  input.focus();
}));
form.addEventListener('submit', event => { event.preventDefault(); search(input.value.trim(), marketplace.value); });

compareAddButton.addEventListener('click', () => {
  if (compareSlotCount >= 3) return;
  compareSlotCount += 1;
  addCompareSlot(compareSlotCount);
  compareAddButton.disabled = compareSlotCount >= 3;
  if (compareSlotCount >= 3) compareAddButton.textContent = 'Maximum of 3 listings';
});

compareForm.addEventListener('submit', async event => {
  event.preventDefault();
  const queries = [...compareInputGrid.querySelectorAll('.compare-input-row')].map(row => ({
    input: row.querySelector('[data-compare-input]').value.trim(),
    market: row.querySelector('[data-compare-market]').value,
  }));
  if (queries.some(query => !query.input)) return;
  compareSubmit.disabled = true; compareSubmit.textContent = 'Comparing…';
  compareResult.hidden = true; compareStatus.textContent = 'Loading listing details from eBay…';
  delete compareStatus.dataset.error;
  try {
    const items = await Promise.all(queries.map(query => fetchListing(query.input, query.market)));
    renderCompareTable(items);
    compareStatus.textContent = 'Compared ' + items.length + ' listings.';
    for (let index = 0; index < items.length; index += 1) await saveHistory(items[index], queries[index].input);
  } catch (error) {
    compareStatus.dataset.error = '';
    compareStatus.textContent = error.message || 'Could not load comparison data. Check the links or Item IDs and try again.';
  } finally {
    compareSubmit.disabled = false; compareSubmit.textContent = 'Compare listings';
  }
});

historyList.addEventListener('click', event => {
  const run = event.target.closest('[data-history-index]');
  if (run) {
    const item = history[Number(run.dataset.historyIndex)];
    return search(item?.input, item?.market || marketplace.value);
  }
  const remove = event.target.closest('[data-remove-index]');
  if (!remove) return;
  history.splice(Number(remove.dataset.removeIndex), 1);
  saveLocalHistory();
  renderHistory();
});

clearHistoryButton.addEventListener('click', () => {
  history = [];
  saveLocalHistory();
  renderHistory();
});

watchlistList.addEventListener('click', event => {
  const open = event.target.closest('[data-watch-open]');
  if (open) {
    const item = watchlist[Number(open.dataset.watchOpen)];
    return search(item?.id, item?.market || marketplace.value);
  }
  const remove = event.target.closest('[data-watch-remove]');
  if (!remove) return;
  watchlist.splice(Number(remove.dataset.watchRemove), 1);
  saveLocalWatchlist(); renderWatchlist(); refreshWatchButtons();
});

clearWatchlistButton.addEventListener('click', () => {
  watchlist = []; saveLocalWatchlist(); renderWatchlist(); refreshWatchButtons();
});

[costPriceInput, costShippingInput, costExtraInput, costExchangeRateInput].forEach(field => field.addEventListener('input', calculateProductCost));
costCurrency.addEventListener('change', () => {
  if (costCurrency.value === 'THB') costExchangeRateInput.value = '1';
  else if (costExchangeRateInput.value === '1') costExchangeRateInput.value = '';
  calculateProductCost();
});

result.addEventListener('click', async event => {
  const save = event.target.closest('[data-watch-current]');
  if (save) return toggleWatchlistItem(currentListingItem);
  const saveSearchResult = event.target.closest('[data-watch-id]');
  if (saveSearchResult) return toggleWatchlistItem(watchCandidates.get(saveSearchResult.dataset.watchId));
  const openListing = event.target.closest('[data-open-listing]');
  if (openListing) {
    setSearchMode('listing');
    return search(openListing.dataset.openListing, openListing.dataset.market || marketplace.value);
  }
  const copy = event.target.closest('[data-copy-id]');
  if (!copy || !copy.dataset.copyId) return;
  try {
    await navigator.clipboard.writeText(copy.dataset.copyId); copy.textContent = 'Copied';
    setTimeout(() => { if (copy.isConnected) copy.textContent = 'Copy item ID'; }, 1400);
  } catch {
    copy.textContent = 'Copy unavailable';
    setTimeout(() => { if (copy.isConnected) copy.textContent = 'Copy item ID'; }, 1600);
  }
});

similarResults.addEventListener('click', event => {
  const save = event.target.closest('[data-watch-id]');
  if (save) return toggleWatchlistItem(watchCandidates.get(save.dataset.watchId));
  const openListing = event.target.closest('[data-open-listing]');
  if (!openListing) return;
  setSearchMode('listing');
  search(openListing.dataset.openListing, openListing.dataset.market || marketplace.value);
});

renderHistory();
renderWatchlist();
calculateProductCost();
addCompareSlot(1);
addCompareSlot(2);
setSearchMode(detectSearchMode(input.value));
