const form = document.querySelector('form[role="search"]');
const status = document.querySelector('#status');
const result = document.querySelector('#result');
const initialResultPlaceholder = result.querySelector('.empty-result');
const button = form.querySelector('button');
const input = form.querySelector('input[name="input"]');
const marketplace = document.querySelector('#marketplace');
const searchModes = [...document.querySelectorAll('[data-search-mode]')];
const listingSearchMode = searchModes.find(tab => tab.dataset.searchMode === 'listing');
const productResearchMode = searchModes.find(tab => tab.dataset.searchMode === 'keyword');
listingSearchMode?.remove();
if (listingSearchMode) searchModes.splice(searchModes.indexOf(listingSearchMode), 1);
if (productResearchMode) productResearchMode.textContent = 'Product Research';
const searchHeading = document.querySelector('#search-heading');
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
const similarHeading = document.querySelector('.similar-heading');
let similarItems = [];
let similarMedian = null;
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
const HISTORY_LIMIT = 50;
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
const toolCandidates = new Map();
const COMPARE_SELECTION_KEY = 'pf-compare-selection-v1';
const COST_TRANSFER_KEY = 'pf-cost-transfer-v1';
function readToolSession(key, fallback) {
  try { return JSON.parse(sessionStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; }
}
function writeToolSession(key, value) {
  try { sessionStorage.setItem(key, JSON.stringify(value)); } catch {}
}
let compareSelection = readToolSession(COMPARE_SELECTION_KEY, []);
if (!Array.isArray(compareSelection)) compareSelection = [];
function toolKey(item) { return (item.market || 'EBAY_US') + ':' + (item.browseId || item.id); }
function toolItem(item) {
  return { id: String(item.id), market: item.market || marketplace.value, title: item.title,
    price: item.price, shipping: item.shipping, browseId: item.browseId, link: item.link };
}
function appendToolActions(parent, item, costParent = parent) {
  if (!item?.id) return;
  const key = toolKey(item);
  toolCandidates.set(key, toolItem(item));
  const compare = element('button', compareSelection.some(x => toolKey(x) === key) ? '✓ Selected' : 'Compare', 'pf-tool-action');
  compare.type = 'button'; compare.dataset.toolCompare = key;
  compare.setAttribute('aria-pressed', String(compareSelection.some(x => toolKey(x) === key)));
  const cost = element('button', 'Calculate cost', 'pf-tool-action');
  cost.type = 'button'; cost.dataset.toolCost = key;
  parent.append(compare);
  costParent.append(cost);
}
function updateCompareTray(message = '') {
  document.querySelectorAll('[data-tool-compare]').forEach(button => {
    const selected = compareSelection.some(x => toolKey(x) === button.dataset.toolCompare);
    button.textContent = selected ? '✓ Selected' : 'Compare';
    button.setAttribute('aria-pressed', String(selected));
  });
  let tray = document.querySelector('#pf-compare-tray');
  if (!tray) {
    tray = element('aside', '', 'pf-compare-tray'); tray.id = 'pf-compare-tray';
    tray.setAttribute('aria-label', 'Comparison selection'); document.body.append(tray);
  }
  tray.replaceChildren();
  tray.hidden = !compareSelection.length && !message;
  if (tray.hidden) return;
  const status = element('span', message || compareSelection.length + ' of 3 selected');
  status.setAttribute('role', 'status'); tray.append(status);
  const open = element('button', 'Open comparison', 'pf-tray-primary'); open.type = 'button';
  open.disabled = compareSelection.length < 2;
  open.addEventListener('click', () => window.location.assign('/?page=compare'));
  const clear = element('button', 'Clear', 'pf-tool-action'); clear.type = 'button';
  clear.addEventListener('click', () => { compareSelection = []; writeToolSession(COMPARE_SELECTION_KEY, []); updateCompareTray(); });
  tray.append(open, clear);
}
document.addEventListener('click', event => {
  const currentMenu = event.target.closest('.pf-more');
  document.querySelectorAll('.pf-more[open]').forEach(menu => {
    if (menu !== currentMenu || event.target.closest('.pf-more-menu a,.pf-more-menu button')) menu.open = false;
  });
  const compare = event.target.closest('[data-tool-compare]');
  const cost = event.target.closest('[data-tool-cost]');
  if (compare) {
    const key = compare.dataset.toolCompare, item = toolCandidates.get(key);
    if (!item) return;
    const index = compareSelection.findIndex(x => toolKey(x) === key);
    if (index >= 0) compareSelection.splice(index, 1);
    else if (compareSelection.length < 3) compareSelection.push(item);
    else { updateCompareTray('Select up to 3 listings. Clear or deselect one first.'); return; }
    writeToolSession(COMPARE_SELECTION_KEY, compareSelection); updateCompareTray();
  } else if (cost) {
    const item = toolCandidates.get(cost.dataset.toolCost);
    if (!item) return;
    writeToolSession(COST_TRANSFER_KEY, item);
    window.location.assign('/?page=cost&fromListing=1');
  }
});
document.addEventListener('toggle', event => {
  const menu = event.target;
  if (!(menu instanceof HTMLDetailsElement) || !menu.classList.contains('pf-more') || !menu.open) return;
  document.querySelectorAll('.pf-more[open]').forEach(other => { if (other !== menu) other.open = false; });
  const rect = menu.querySelector('summary').getBoundingClientRect();
  menu.classList.toggle('opens-down', rect.top < 170 && window.innerHeight - rect.bottom > rect.top);
}, true);
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  const menu = document.querySelector('.pf-more[open]');
  if (!menu) return;
  menu.open = false;
  menu.querySelector('summary').focus();
});
let compareSlotCount = 2;
let searchMode = 'listing';
let researchMode = 'all';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null && text !== '') node.textContent = text;
  if (className) node.className = className;
  return node;
}

const ICON_PATHS = {
  tag: ['M20 13 11 22 2 13V4h9l9 9Z', 'M7 8h.01'],
  user: ['M20 21a8 8 0 0 0-16 0', 'M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z'],
  star: ['m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z'],
  pin: ['M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z', 'M12 10h.01'],
  truck: ['M3 6h11v11H3z', 'M14 10h4l3 3v4h-7z', 'M7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z', 'M18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'],
  package: ['m12 3 9 5-9 5-9-5 9-5Z', 'M3 8v9l9 5 9-5V8', 'M12 13v9'],
  car: ['m5 11 1.5-5h11L19 11', 'M3 11h18v7H3z', 'M6.5 18v2', 'M17.5 18v2', 'M7 14h.01', 'M17 14h.01'],
  chart: ['M4 19V5', 'M4 19h17', 'M8 15v-4', 'M13 15V8', 'M18 15V4'],
  layers: ['m12 3 9 5-9 5-9-5 9-5Z', 'm3 12 9 5 9-5', 'm3 16 9 5 9-5'],
  down: ['M12 4v15', 'm6 13 6 6 6-6'],
  up: ['M12 20V5', 'm6 11 6-6 6 6'],
  equal: ['M5 9h14', 'M5 15h14'],
  info: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z', 'M12 11v5', 'M12 8h.01'],
};

function iconNode(name, className = 'data-icon') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of ICON_PATHS[name] || []) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function iconText(name, text, className = 'icon-label') {
  const label = element('span', '', className);
  label.append(iconNode(name), element('span', text));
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
  return /\b(auto(?:motive)?|car|truck|motorcycle|vehicle)\b|parts\s*&\s*accessories|tail\s*lights?|taillights?|rear\s*lamps?|rear\s*lights?|head\s*lights?|headlights?|brake\s*pads?|brake\s*rotors?/i.test((item.categoryPath || '') + ' ' + (item.title || ''));
}

function appendCompatibleVehicles(parent, vehicles) {
  if (!Array.isArray(vehicles) || !vehicles.length) return false;
  const disclosure = element('details', '', 'fitment-accordion');
  const summary = element('summary');
  summary.append(iconNode('car'), element('span', `Compatible vehicles (${vehicles.length})`));
  const list = element('ul', '', 'fitment-vehicle-list');
  for (const vehicle of vehicles) list.append(element('li', vehicle));
  disclosure.append(summary, list);
  parent.append(disclosure);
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
    const row = element('tr');
    const term = element('th');
    term.append(iconText(({Price:'tag',Shipping:'truck','Price + shipping':'chart',Condition:'tag',Seller:'user','Seller feedback':'star','Item location':'pin'})[label], label, 'compare-field-label'));
    row.append(term);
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
    const thumb = element('span', '', 'history-thumb');
    thumb.setAttribute('aria-hidden', 'true');
    const saved = watchlist.find(entry => String(entry.id) === String(item.id) && entry.market === item.market)
      || watchlist.find(entry => entry.title === item.title);
    const imageUrl = secureUrl(item.image) || secureUrl(saved?.image);
    const showPlaceholder = () => { thumb.replaceChildren(); thumb.textContent = '▧'; };
    if (imageUrl) {
      const image = element('img');
      image.alt = '';
      image.loading = 'lazy';
      image.addEventListener('error', showPlaceholder, { once: true });
      image.src = imageUrl;
      thumb.append(image);
    } else showPlaceholder();
    row.append(thumb, run, remove);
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
  if (button.classList.contains('watch-icon')) {
    button.textContent = saved ? '★' : '☆';
    button.setAttribute('aria-label', saved ? 'Remove from saved items' : 'Save item');
    button.title = saved ? 'Remove from saved items' : 'Save item';
  } else button.textContent = saved ? '✓ Saved' : (button.classList.contains('listing-save-button') ? '☆ Save item' : (current ? '☆ Save for later' : '☆ Save'));
}

function refreshWatchButtons() {
  document.querySelectorAll('[data-watch-id]').forEach(button => updateWatchButton(button, button.dataset.watchId));
  if (currentListingItem) {
    document.querySelectorAll('[data-watch-current]').forEach(button => updateWatchButton(button, currentListingItem.id, true));
  }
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

let costActiveCurrency = costCurrency.value;
let costPendingCurrency = '';
const costRatePanel = element('div', '', 'cost-rate-panel');
costRatePanel.hidden = true;
const costRateLabel = element('label', 'Exchange rate');
const costRateInput = element('input');
costRateInput.type = 'number'; costRateInput.min = '0.000001'; costRateInput.step = 'any';
costRateLabel.append(costRateInput);
const costApply = element('button', 'Apply exchange rate');
const costCancel = element('button', 'Cancel');
costApply.type = costCancel.type = 'button';
costRatePanel.append(costRateLabel, costApply, costCancel);
costCurrency.closest('label').after(costRatePanel);
costCancel.addEventListener('click', () => { costPendingCurrency = ''; costRatePanel.hidden = true; costCurrency.value = costActiveCurrency; });
costApply.addEventListener('click', () => {
  const rate = Number(costRateInput.value);
  if (!costPendingCurrency || !Number.isFinite(rate) || rate <= 0) { costRateInput.reportValidity(); return; }
  const oldThbRate = Number(costExchangeRateInput.value);
  for (const field of [costPriceInput, costShippingInput, costExtraInput]) {
    if (field.value !== '') field.value = String(Math.round(Number(field.value) * rate * 100) / 100);
  }
  const target = costPendingCurrency;
  costExchangeRateInput.value = target === 'THB' ? '1' : oldThbRate > 0 ? String(oldThbRate / rate) : '';
  costRatePanel.hidden = true; costPendingCurrency = '';
  setCostCurrency(target);
});
function setCostCurrency(currency) {
  const normalized = String(currency || 'USD').toUpperCase();
  if (![...costCurrency.options].some(option => option.value === normalized)) {
    const option = element('option', normalized + ' · Listing currency'); option.value = normalized; costCurrency.append(option);
  }
  costCurrency.value = normalized; costActiveCurrency = normalized;
  costPendingCurrency = ''; costRatePanel.hidden = true;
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
  const previous = history.find(old => String(old.id) === String(item.id) && old.market === item.market);
  const entry = {
    input: inputValue, id: item.id, title: item.title, price: item.price,
    image: secureUrl(item.image) || secureUrl(previous?.image),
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
  const detailIcons = {
    Condition: 'tag', Seller: 'user', 'Seller feedback': 'star', 'Item location': 'pin',
    Shipping: 'truck', 'Estimated quantity sold': 'package', 'Seller-declared grade': 'star',
    'Certification number': 'tag'
  };
  const listingFields = [
    ['Condition', item.condition], ['Seller', item.seller],
    ['Item location', item.location], ['Shipping', money(item.shipping)],
    ['Estimated quantity sold', item.soldQuantity == null ? '' : item.soldQuantity.toLocaleString('en-US')],
    ['Seller feedback', item.feedback == null ? '' : item.feedback + '%'],
  ];
  if (isTradingCardListing(item)) {
    if (item.grading?.company || item.grading?.grade) {
      const declaredGrade = [item.grading.company, item.grading.grade].filter(Boolean).join(' ');
      listingFields.push(['Seller-declared grade', declaredGrade]);
    }
    if (item.grading?.certificationNumber) {
      listingFields.push(['Certification number', item.grading.certificationNumber]);
    }
  }
  for (const [label, value] of listingFields) if (value) {
    const emphasized = label === 'Seller feedback' || label === 'Estimated quantity sold';
    const term = iconText(detailIcons[label], label, 'detail-term');
    const data = element('dd', value);
    if (emphasized) {
      term.classList.add('detail-highlight');
      data.classList.add('detail-highlight');
    }
    if (label === 'Seller-declared grade') {
      term.classList.add('detail-grade-highlight');
      data.classList.add('detail-grade-highlight');
    }
    if (label === 'Estimated quantity sold') {
      term.classList.add('detail-sold');
      data.classList.add('detail-sold');
    }
    fields.append(term, data);
  }
  details.append(fields);
  appendCompatibleVehicles(details, item.compatibleVehicles);
  if (item.vehicleFitment?.length) {
    const fitment = element('section', '', 'fitment-panel');
    fitment.append(iconText('car', 'Vehicle fitment from eBay listing', 'fitment-title'));
    for (const field of item.vehicleFitment) fitment.append(element('span', field.name + ': ' + field.value, 'fitment-chip'));
    details.append(fitment);
  } else if (item.autoMarketStats?.identity?.complete) {
    const fitment=item.autoMarketStats.identity;
    const years=fitment.years?.length ? ' '+fitment.years[0]+'–'+fitment.years[fitment.years.length-1] : '';
    details.append(element('p', 'Title indicates: '+fitment.make+' '+fitment.model+years+'. Confirm exact fitment and trim with the seller before purchase.', 'fitment-unavailable'));
  } else if (isVehicleListing(item)) details.append(element('p', 'eBay does not provide structured vehicle compatibility for this listing. Check the vehicle and year stated in the title before purchase.', 'fitment-unavailable'));
  if (item.description) details.append(element('p', item.description, 'listing-description'));
  const footer = element('div', '', 'listing-footer');
  footer.append(element('span', item.compatibleVehicles?.length ? 'Source: eBay Browse API and Trading API' : 'Source: eBay Browse API', 'listing-source'));
  const footerActions = element('div', '', 'listing-footer-actions');
  appendToolActions(footerActions, item);
  if (item.id && isTradingCardListing(item)) {
    footerActions.append(cardResearchLink(item));
  }
  const link = secureUrl(item.link);
  if (link) {
    const visit = element('a', 'Open on eBay ↗', 'open-ebay');
    visit.href = link; visit.target = '_blank'; visit.rel = 'noopener noreferrer'; footerActions.append(visit);
  }
  footer.append(footerActions);
  details.append(footer); card.append(details);
  result.replaceChildren(toolbar, card);
}

function detectSearchMode(value) {
  const query = String(value || '').trim();
  if (/^\d{9,15}$/.test(query)) return 'listing';
  if (/^(?:https?:\/\/)?(?:www\.)?ebay\.[a-z.]+\/itm\//i.test(query)) return 'listing';
  return 'keyword';
}

function setSearchMode(mode) {
  searchMode = mode;
  const keyword = mode === 'keyword';
  for (const tab of searchModes) {
    const active = searchModes.length === 1 || tab.dataset.searchMode === mode;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  }
  searchHeading.textContent = 'Search eBay';
  searchInputLabel.textContent = 'eBay keyword, link, or Item ID';
  input.placeholder = 'Keyword, eBay link, or Item ID';
  input.setAttribute('aria-label', 'eBay keyword, link, or Item ID');
  if(!button.disabled)searchButtonLabel.textContent = 'Search';
  updateSearchPlaceholder();
  searchHint.textContent = 'Type a keyword or link, or paste, drop, or choose an image in the search field.';
  marketNote.textContent = keyword ? 'Choose a marketplace for your keyword search.' : 'The marketplace is selected from the eBay link.';
  keywordFilters.hidden = !keyword;
}

function updateSearchPlaceholder() {
  if (!initialResultPlaceholder?.isConnected) return;
  const listing=searchMode==='listing';
  result.setAttribute('aria-label',listing?'Listing details':'Search results');
  initialResultPlaceholder.querySelector('strong').textContent=listing?'Listing details will appear here':'Search results will appear here';
  initialResultPlaceholder.querySelector('p').textContent=listing?'Paste an eBay link or enter an Item ID.':
    researchMode==='tcg'?'Search a card name or specify its number, e.g. Radiant Charizard 020/159.':'Search by product name, model, or part number.';
}
function isTradingCardListing(item) {
  return /trading cards?|collectible card games?|ccg individual cards|\b(?:pokemon|pokémon)\s+(?:tcg|card)|\b(?:tcg|sports? card|non.sport card)\b/i
    .test([item.categoryPath, item.title].filter(Boolean).join(' '));
}

function cardResearchLink(item) {
  const link = element('a', 'Analyze card', 'analyze-card-link');
  const params = new URLSearchParams({ page: 'cards', cardItem: String(item.id), market: item.market || marketplace.value });
  if (/^v1\|\d{9,15}\|\d{1,20}$/.test(item.browseId || '')) params.set('browseId', item.browseId);
  link.href = '/?' + params.toString();
  return link;
}

function quotaResetTime(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  }).format(date) + ' (Thailand time)' : '';
}
function setupQuotaMonitor() {
  const panel = document.querySelector('#search-panel');
  if (!panel) return;
  const wrap = element('section', '', 'pf-quota-monitor');
  wrap.setAttribute('aria-label', 'API Usage Monitor');
  const top = element('div','','pf-quota-top');
  const heading = element('strong','API Usage · eBay Browse');
  const value = element('span','Checking…','pf-quota-value');
  const refresh = element('button','Refresh','pf-quota-refresh');
  refresh.type = 'button';
  const track = element('div','','pf-quota-track');
  const bar = element('div','','pf-quota-bar');
  track.append(bar);
  const details = element('div','','pf-quota-details');
  details.setAttribute('aria-live','polite');
  top.append(heading,value,refresh);
  const usageDetail = element('details','','pf-quota-usage');
  const usageBody = element('div');
  usageDetail.append(element('summary','API calls by feature'),usageBody);
  const storageDetail=element('details','','pf-quota-usage');
  const storageStatus=element('div','Local search database · recent results up to 2 hours; active-price samples up to 7 days.');
  const clearData=element('button','Clear local search data','pf-quota-refresh');
  clearData.type='button';
  clearData.addEventListener('click',async()=>{
    if(!confirm('Clear cached search results and local price history? Saved items are not affected.'))return;
    try {
      const store=await getBrowserDataStore();
      if(!store)throw Error('Unavailable');
      await store.clear();
      document.querySelectorAll('.pf-local-price-history').forEach(node=>node.remove());
      storageStatus.textContent='Local search results and price history cleared.';
    }catch{storageStatus.textContent='Browser database unavailable or could not be cleared.';}
    try{localStorage.removeItem(RESEARCH_CACHE_KEY);}catch{}
  });
  storageDetail.append(element('summary','Local search database'),storageStatus,clearData);
  const healthLink=element('a','System health');healthLink.href='/api/health';healthLink.target='_blank';healthLink.rel='noopener';
  const healthRow=element('div','','pf-quota-usage');healthRow.append(healthLink);
  const technical=element('details','','pf-quota-technical');
  technical.append(element('summary','System details'),usageDetail,storageDetail,healthRow);
  void getBrowserDataStore().then(store=>{
    if(store)storageStatus.textContent='Ready · this browser only · results up to 2 hours; active-price samples up to 7 days.';
    else storageStatus.textContent='Browser database unavailable. Recent-result fallback remains in use where supported.';
  });
  wrap.append(top,track,details,technical);
  panel.append(wrap);
  const style = element('style', `
    .pf-quota-monitor{margin-top:16px;padding:12px 14px;border:1px solid #8a939d55;border-radius:8px;background:#23292e55;color:#f0f3f5;font-size:12px}
    .pf-quota-top{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
    .pf-quota-top strong{font-size:13px}.pf-quota-value{margin-left:auto;font-variant-numeric:tabular-nums;font-weight:700}
    .pf-quota-refresh{background:transparent!important;border:1px solid #a4abb455!important;border-radius:5px;padding:4px 9px!important;color:inherit!important;font-size:11px!important;cursor:pointer}
    .pf-quota-track{height:5px;background:#919aa544;border-radius:6px;overflow:hidden;margin:9px 0}
    .pf-quota-bar{height:100%;width:0;background:#a4d143;border-radius:6px}.pf-quota-monitor[data-level=warning] .pf-quota-bar{background:#f1b54c}
    .pf-quota-monitor[data-level=exhausted] .pf-quota-bar{background:#f16b70}
    .pf-quota-technical{margin-top:8px;line-height:1.5}
    .pf-quota-technical>summary{cursor:pointer;color:#e3e9ef;font-weight:650;padding:3px 0}
    .pf-quota-technical[open]>summary{margin-bottom:6px}
    .pf-quota-usage{margin:0;padding:5px 0;line-height:1.6}.pf-quota-usage summary{cursor:pointer}.pf-quota-usage div{padding-top:4px}
    .pf-quota-usage a{color:#e0f95b!important;text-underline-offset:3px}
    .pf-quota-technical:focus-within summary:focus-visible,.pf-quota-usage a:focus-visible{outline:2px solid #d4f500;outline-offset:2px}
    .pf-quota-monitor[data-level=exhausted] .pf-quota-details{color:#ffd2d5}

    .pf-quota-details{line-height:1.5;color:#e0e5eb;overflow-wrap:anywhere}
    @media(max-width:480px){.pf-quota-monitor{padding:10px}.pf-quota-value{margin-left:0}.pf-quota-top strong{flex-basis:100%}}
  `);
  document.head.append(style);
  let pending;
  async function update() {
    if (pending) return pending;
    refresh.disabled = true;
    pending = (async () => {
      try {
        const response = await fetchTimed('/api/quota',{cache:'no-store'},15000);
        if (!response.ok) throw Error('Unavailable');
        const quota = await response.json();
        const labels = {'/api/research':'Product search','/api/card-market':'Card research','/api/listing':'Listing details','/api/search':'Search','/api/similar':'Similar listings','/api/tcg-policy':'Card policy','/api/quota':'Quota monitor'};
        usageBody.replaceChildren(element('div','Current server process only · resets on restart'));
        for (const row of quota.usage?.routes || []) {
          const other = row.metadata + row.trading + row.oauth + row.analytics;
          usageBody.append(element('div',(labels[row.route] || row.route)+' · Browse '+row.browse+' · Cache hits '+row.cacheHits+' · Other API '+other));
        }
        if (quota.source !== 'ebay-analytics' || !(quota.limit > 0)) throw Error('Unavailable');
        const level = quota.remaining === 0 ? 'exhausted' : quota.remaining <= quota.limit * .2 ? 'warning' : 'normal';
        wrap.dataset.level = level;
        bar.style.width = Math.min(100, Math.max(0, 100 * (quota.limit - quota.remaining) / quota.limit)) + '%';
        value.textContent = (quota.estimated ? '≈ ' : '') + quota.count.toLocaleString('en-US') + ' / ' + quota.limit.toLocaleString('en-US');
        const label = level === 'exhausted' ? 'Daily limit reached' : level === 'warning' ? 'Quota warning' : 'Remaining';
        details.textContent = label + ' · ' + quota.remaining.toLocaleString('en-US') + ' calls remaining · Reset: ' + quotaResetTime(quota.resetAt) + (quota.stale ? ' · Last known data' : quota.estimated ? ' · Includes local calls since check' : '');
      } catch {
        wrap.dataset.level = 'unknown';
        value.textContent = 'Unavailable';
        bar.style.width = '0%';
        details.textContent = 'Unable to verify quota with eBay. Search still uses rate-limit safeguards.';
      } finally { refresh.disabled = false; pending = null; }
    })();
    return pending;
  }
  refresh.addEventListener('click', update);
  window.addEventListener('pf-quota-refresh', update);
  update();
  setInterval(() => { if (!document.hidden && !panel.hidden && panel.getClientRects().length) update(); },60000);
}

// Keep only recent completed first pages in this browser. No cross-query
// fallback, no image uploads, no stale results mixed into live pages.
const RESEARCH_CACHE_KEY = 'pf-research-snapshots-v3';
const RESEARCH_CACHE_MAX_AGE = 2 * 60 * 60 * 1000;
function researchCacheKey(state) {
  if (state.image) return null;
  const params = new URLSearchParams(state.params);
  if(params.get('researchMode')==='tcg')params.set('marketSchema','2');
  params.sort();
  return params.toString();
}
function readResearchSnapshot(state) {
  const key = researchCacheKey(state);
  if (!key) return null;
  try {
    const list = JSON.parse(localStorage.getItem(RESEARCH_CACHE_KEY) || '[]');
    const record = list.find(entry => entry.key === key && Date.now() - entry.time >= 0 && Date.now() - entry.time <= RESEARCH_CACHE_MAX_AGE);
    if (!record || !Array.isArray(record.data?.items) || !record.data.items.length) return null;
    return { ...record.data, cachedAt: record.time, nextOffset: null, total: null };
  } catch { return null; }
}
function saveResearchSnapshot(state, data) {
  const key = researchCacheKey(state);
  if (!key || !Array.isArray(data.items) || data.detailFailures || data.cachedAt) return;
  try {
    const list = JSON.parse(localStorage.getItem(RESEARCH_CACHE_KEY) || '[]');
    if (!data.items.length) {
      localStorage.setItem(RESEARCH_CACHE_KEY, JSON.stringify(list.filter(e=>e.key !== key)));
      return;
    }
    const entry = {key,time:Math.min(data.dataFetchedAt || Date.now(),Date.now()),data};
    if(list.some(e=>e.key===key && e.time>entry.time))return;
    if (JSON.stringify(entry).length > 250000) return;
    const next = [entry,...list.filter(e=>e.key !== key && Date.now() - e.time <= RESEARCH_CACHE_MAX_AGE)].slice(0,8);
    localStorage.setItem(RESEARCH_CACHE_KEY, JSON.stringify(next));
  } catch {}
}

let browserDataStorePromise;
function getBrowserDataStore() {
  if (!browserDataStorePromise) browserDataStorePromise=Promise.race([
    import('/data-store.mjs').then(m=>m.openBrowserStore(window.indexedDB)).catch(()=>null),
    new Promise(resolve=>setTimeout(()=>resolve(null),2000))
  ]);
  return browserDataStorePromise;
}
async function readPersistentResearchSnapshot(state) {
  const key=researchCacheKey(state);
  if(!key)return null;
  const legacy=readResearchSnapshot(state);
  try {
    const store=await getBrowserDataStore();
    const row=await store?.get(key);
    const entry=row?.snapshot;
    if(entry?.data?.items?.length && (!legacy || entry.time>legacy.cachedAt)) {
      return {...entry.data,cachedAt:entry.time,cacheSource:'browser-database',nextOffset:null,total:null};
    }
  }catch{}
  return legacy;
}
async function savePersistentResearchSnapshot(state,data) {
  if(data.cachedAt || data.detailFailures)return;
  saveResearchSnapshot(state,data);
  const key=researchCacheKey(state);
  if(!key)return;
  try{
    const store=await getBrowserDataStore();
    await store?.put(key,data,{observedAt:data.dataFetchedAt || Date.now(),recordHistory:data.browseCalls>0});
  }catch{}
}
async function showLocalPriceHistory(state,result,stillCurrent) {
  const key=researchCacheKey(state);
  if(!key)return;
  try {
    const store=await getBrowserDataStore();
    const row=await store?.get(key);
    if(!stillCurrent()||!row?.history?.length)return;
    const details=element('details','','research-note pf-local-price-history');
    details.append(element('summary','Price history · '+row.history.length));
    const caption=element('p','Saved asking-price snapshots · last 7 days','pf-history-caption');
    details.append(caption);
    const table=element('div','','pf-history-table');
    const head=element('div','','pf-history-row pf-history-head');
    for(const label of ['Date','Card / Set','Median','Samples'])head.append(element('span',label));
    table.append(head);
    for(const point of row.history.slice(0,12)){
      const line=element('div','','pf-history-row');
      const date=formatTime(new Date(point.time).toISOString());
      line.append(
        element('span',date,'pf-history-date'),
        element('span',point.label,'pf-history-label'),
        element('strong',(point.indicative?'~':'')+point.value.toFixed(2)+' '+point.currency,'pf-history-price'),
        element('span',String(point.n),'pf-history-count')
      );
      table.append(line);
    }
    details.append(table);
    const summary=result.querySelector('.market-summary');
    if(summary)summary.after(details);
  }catch{}
}
function apiErrorMessage(data, response) {
  const message = data?.error || 'Request failed. Please try again.';
  if (response.status === 429) {
    window.dispatchEvent(new Event('pf-quota-refresh'));
    if (data?.code === 'EBAY_DAILY_QUOTA' && data.resetAt)
      return message + ' · ' + quotaResetTime(data.resetAt);
  }
  const seconds = Number(data?.retryAfter || response.headers.get('Retry-After'));
  return response.status === 429 && seconds > 0
    ? message + ' (Try again in about ' + seconds + ' seconds)' : message;
}

function listingDetailsLink(item, content, className = '') {
  const link = element('a', '', className);
  const params = new URLSearchParams({ page: 'search', q: String(item.id) });
  const market = item.market || marketplace.value;
  if (market !== 'EBAY_US') params.set('market', market);
  if (/^v1\|\d{9,15}\|\d{1,20}$/.test(item.browseId || '')) params.set('browseId', item.browseId);
  link.href = '/?' + params.toString();
  link.dataset.openListing = item.id; link.dataset.market = market;
  if (item.browseId) link.dataset.browseId = item.browseId;
  if (content) link.append(content);
  return link;
}

let tcgNearThreshold=5;
function marketConfidenceLabel(level) {
  return ({insufficient:'Very low sample confidence',low:'Low sample confidence',medium:'Medium sample confidence',higher:'Higher sample confidence'})[level] || 'Unrated';
}

function marketGroupText(group) {
  const median=group?.median || {};
  const name=group?.identityLabel || 'Card identity unavailable';
  const count=Number.isFinite(Number(group?.sampleSize ?? median.sampleSize))?Number(group?.sampleSize ?? median.sampleSize):0;
  if(median.value)return {name,price:median.value+' '+median.currency,meta:'n='+count+' · '+marketConfidenceLabel(median.confidence),indicative:false};
  if(median.indicativeValue)return {name,price:median.indicativeValue+' '+median.currency,meta:'Indicative · n='+count+' · Very low sample confidence',indicative:true};
  return {name,price:'—',meta:'No valid price samples',indicative:true};
}
function englishMarketNote(note,fallback){return typeof note==='string'&&note.trim()&&!/[\u0E00-\u0E7F]/.test(note)?note:fallback;}
function renderMarketDetails(stats, onThresholdChange, isOpen=false) {
  const details=element('details','','pf-market-settings');
  details.open=isOpen;
  details.append(element('summary','Market details & settings'));
  const body=element('div','','pf-market-settings-body');
  body.append(element('small','Sold Data Unavailable. Prices are current asking prices, not verified sale prices.','pf-market-group-meta'));
  if(stats?.coverage)body.append(element('small','Scanned '+stats.coverage.screened+' listings · Used '+stats.coverage.eligible+' · Excluded '+stats.coverage.excluded+' · Partial eBay sample','pf-market-group-meta'));
  const band=element('label','Near-market threshold (±): ','pf-market-band');
  const select=element('select');
  for(const n of [3,5,10,15]){const option=element('option',n+'%');option.value=String(n);option.selected=n===tcgNearThreshold;select.append(option);}
  band.append(select);
  select.addEventListener('change',()=>onThresholdChange(Number(select.value)));
  body.append(band,element('small','Changes price comparison labels only, not the median.','pf-market-band-help'));
  details.append(body);return details;
}
function renderMarketGroup(group) {
  const row=element('div','','pf-market-group');
  const display=marketGroupText(group), m=group.median||{}, card=group.identity||{};
  const count=Number(m.sampleSize??group.sampleSize??0);
  const head=element('div','','pf-market-card-head');const imageUrl=secureUrl(group.image);
  if(imageUrl){const image=element('img');image.src=imageUrl;image.alt=card.cardName||'Card listing';image.loading='lazy';head.append(image);}
  const name=element('div','','pf-market-card-identity');
  name.append(element('strong',[card.cardName,card.number?'#'+card.number:''].filter(Boolean).join(' ')||display.name,'pf-market-group-name'));
  name.append(element('small',[card.set,card.language].filter(Boolean).join(' · ')||'Unknown set / language','pf-market-group-meta'));
  const grade=card.gradingStatus==='Graded'?[card.grader,card.grade,card.gradeDesignation].filter(Boolean).join(' '):card.gradingStatus==='Ungraded'?'Raw · '+(card.cardCondition||'Unknown condition'):'Unknown';
  name.append(element('small',grade,'pf-market-grade'));
  const version=[card.variant,card.edition].filter(Boolean).join(' · ');
  if(version)name.append(element('small',version,'pf-market-group-meta'));
  head.append(name);row.append(head);
  row.append(element('small',count===1?'Asking price (1 listing)':'Active median','pf-market-price-label'),element('strong',display.price,'pf-market-group-price'));
  if(count>1&&m.min!=null&&m.max!=null)row.append(element('small','Price range: '+m.min+'–'+m.max+' '+m.currency,'pf-market-group-meta'));
  const confidence=({Low:'Low',Medium:'Medium',High:'High','Very High':'Very high','Insufficient Data':'Insufficient data'})[m.priceConfidence]||'Insufficient data';
  row.append(element('small',count+' samples · Price confidence: '+confidence,'pf-market-group-meta'));
  if(display.indicative)row.dataset.indicative='true';
  const audit=element('details','','pf-market-audit');audit.append(element('summary','Details & samples ('+count+')'));
  audit.append(element('small','Sold Data Unavailable','pf-market-group-meta'));
  audit.append(element('small','Mean: '+(m.mean??'—')+' '+(m.currency||'')+' · Q1/Q3: '+(m.q1??'—')+' / '+(m.q3??'—'),'pf-market-group-meta'));
  audit.append(element('small','Classification: '+(group.classificationConfidence||'Unknown')+' · Price confidence: '+(m.priceConfidence||marketConfidenceLabel(m.confidence)),'pf-market-group-meta'));
  if(m.shippingIncluded?.sampleSize)audit.append(element('small','Median including shipping: '+m.shippingIncluded.median+' '+m.currency+' ('+m.shippingIncluded.sampleSize+' samples, tax excluded)','pf-market-group-meta'));
  for(const [field,label] of Object.entries({game:'Game',set:'Set',setCode:'Set code',number:'Card number',language:'Language',rarity:'Rarity',variant:'Variant',finish:'Finish',edition:'Edition',printing:'Printing',promotionalStatus:'Promo',specialAttributes:'Special attributes',grader:'Grader',grade:'Grade',gradeDesignation:'Grade designation',cardCondition:'Raw condition'}))audit.append(element('small',label+': '+(card[field]||'Unknown')+(card.evidence?.[field]?.startsWith('reference:')?' · '+card.evidence[field]:''),'pf-market-group-meta'));
  if(m.checkedAt)audit.append(element('small','Updated: '+formatTime(m.checkedAt),'pf-market-group-meta'));
  if(m.outliers?.flagged?.length)audit.append(element('small','IQR flagged '+m.outliers.flagged.length+' / '+m.outliers.before+'; all retained, no price-only exclusions.','pf-market-group-meta'));
  for(const sample of group.samples||[]){const line=element('div','','pf-market-sample-row'),a=element('a',sample.title||sample.id);const link=secureUrl(sample.link);if(link){a.href=link;a.target='_blank';a.rel='noopener noreferrer';}line.append(a,element('small',money(sample.price),'pf-market-group-meta'));audit.append(line);}
  row.append(audit);return row;
}

function renderDiscoveryCards(container, items, actionLabel = 'View details', marketMedian = null, comparableIds = null, exactOnly = false) {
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
    const title = element('span', item.title || ('Item ' + item.id), 'discovery-title');
    if (item.id) {
      const titleLink = listingDetailsLink(item, title, 'discovery-title-link');
      copy.append(titleLink);
      const imageLink = listingDetailsLink(item, photoWrap, 'discovery-image-link');
      imageLink.setAttribute('aria-label', 'View details: ' + (item.title || item.id));
      card.append(imageLink);
    } else { card.append(photoWrap); copy.append(title); }
    if (item.price) copy.append(element('p', money(item.price), 'discovery-price'));
    const metrics = element('div', '', 'discovery-metrics');
    if (item.soldQuantity != null && researchMode!=='tcg') metrics.append(iconText('package', 'Est. sold ' + Number(item.soldQuantity).toLocaleString('en-US'), 'sales-badge'));
    else if (researchMode !== 'tcg') metrics.append(iconText('info', 'Sales data unavailable', 'sales-badge unavailable'));
    if (researchMode === 'tcg') {
      const comparison = item.marketComparison || {};
      const identity=item.tcgIdentity;
      if(identity)metrics.append(iconText('layers',[identity.game||'Game unknown',identity.gradingStatus==='Graded'?[identity.grader,identity.grade,identity.gradeDesignation].filter(Boolean).join(' '):identity.gradingStatus==='Ungraded'?'Raw / '+(identity.cardCondition||'condition unknown'):'Other / Unknown'].join(' · '),'market-sample'));
      const groupMedian = comparison.active?.median || comparison.median;
      const activeCount = Number(groupMedian?.sampleSize ?? comparison.sampleSize ?? 0);
      const peerCount = Number(comparison.peerCount || 0);
      const itemPrice = Number(item.price?.value);
      const provisionalPeer = !comparison.peerMedian && Boolean(comparison.indicativePeerMedian);
      const peerValue = comparison.peerMedian || comparison.indicativePeerMedian;
      const peerPrice = Number(peerValue);
      if (groupMedian?.value) {
        metrics.append(iconText('chart', 'Active median: ' + groupMedian.value + ' ' + groupMedian.currency, 'market-card-median'));
        metrics.append(iconText('info', 'n=' + activeCount + ' · ' + marketConfidenceLabel(groupMedian.confidence), 'market-sample'));
      } else if (groupMedian?.indicativeValue) {
        metrics.append(iconText('chart', 'Observed median: ' + groupMedian.indicativeValue + ' ' + groupMedian.currency, 'market-card-median'));
        metrics.append(iconText('info', 'n=' + activeCount + ' · very low confidence', 'market-sample'));
      } else if (groupMedian) {
        metrics.append(iconText('info', 'No valid price samples', 'market-delta unavailable'));
      } else {
        const label = comparison.status === 'identity-incomplete' ? 'Card details incomplete · no median' :
          comparison.status === 'excluded' ? 'Not comparable · no median' : 'Market data unavailable';
        metrics.append(iconText('info', comparison.missing?.length ? 'Missing: '+comparison.missing.join(', ') : comparison.reason || label, 'market-delta unavailable'));
      }
      if (peerValue && Number.isFinite(itemPrice) && itemPrice > 0 &&
          item.price?.currency === groupMedian?.currency && peerPrice > 0) {
        metrics.append(iconText('chart', (provisionalPeer ? 'Observed peer median: ' : 'Peer median: ') + peerValue + ' ' + groupMedian.currency + ' (n=' + peerCount + ' · ' + marketConfidenceLabel(comparison.peerConfidence) + ')', 'market-card-median'));
        const delta = itemPrice - peerPrice;
        const pct = Math.abs(delta / peerPrice * 100);
        const band=pct<=tcgNearThreshold?'Near active peer median':delta>0?'Above active peer median':'Below active peer median';
        const label = band+' · '+(delta>=0?'+':'−')+Math.abs(delta).toFixed(2)+' '+item.price.currency+' ('+(delta>=0?'+':'−')+pct.toFixed(1)+'%)';
        metrics.append(iconText(provisionalPeer ? 'info' : delta < 0 ? 'down' : delta > 0 ? 'up' : 'equal', (provisionalPeer?'Indicative · ':'')+label,
          'market-delta ' + (provisionalPeer?'unavailable':pct<=tcgNearThreshold?'at':delta<0?'below':'above')));
      } else if (groupMedian?.value || groupMedian?.indicativeValue) {
        metrics.append(iconText('info','No other verified listing for comparison (n=' + peerCount + ')','market-delta unavailable'));
      }
    } else {
      const itemPrice = Number(item.price?.value), medianPrice = Number(marketMedian?.value);
      const isComparable = !comparableIds || comparableIds.has(String(item.id));
      if (marketMedian?.scope !== 'keyword-sample' && isComparable && Number.isFinite(itemPrice) && Number.isFinite(medianPrice) &&
          item.price?.currency === marketMedian.currency && medianPrice > 0) {
        const delta = itemPrice - medianPrice;
        const pct = Math.abs(delta / medianPrice * 100);
        const label = delta === 0 ? 'At market median' :
          Math.abs(delta).toFixed(2) + ' ' + item.price.currency + ' (' + pct.toFixed(1) + '%) ' +
          (delta > 0 ? 'above median' : 'below median');
        metrics.append(iconText(delta < 0 ? 'down' : delta > 0 ? 'up' : 'equal', label,
          'market-delta ' + (delta < 0 ? 'below' : delta > 0 ? 'above' : 'at')));
      } else if (exactOnly && !isComparable) {
        metrics.append(iconText('info', 'Different card — no exact-card comparison', 'market-delta unavailable'));
      }
    }
    copy.append(metrics);
    appendCompatibleVehicles(copy, item.compatibleVehicles);
    if (item.vehicleFitment?.length) {
      const fitmentText = item.vehicleFitment.map(field => field.name + ': ' + field.value).join(' · ');
      copy.append(iconText('car', 'Compatible vehicles: ' + fitmentText, 'fitment-summary'));
    } else if (item.autoMarketStats?.identity?.complete) {
      const fitment=item.autoMarketStats.identity;
      const years=fitment.years?.length ? ' '+fitment.years[0]+'–'+fitment.years[fitment.years.length-1] : '';
      copy.append(element('p','Title indicates: '+fitment.make+' '+fitment.model+years+' · verify fitment','fitment-unavailable'));
    } else if (isVehicleListing(item)) copy.append(element('p', 'No structured eBay fitment data. Verify the vehicle and year in the listing title.', 'fitment-unavailable'));
    const meta = element('div', '', 'discovery-meta');
    if (item.condition) meta.append(iconText('tag', item.condition, 'discovery-meta-item'));
    if (item.seller) meta.append(iconText('user', item.seller, 'discovery-meta-item'));
    if (item.duplicateCount > 1) meta.append(iconText('layers', item.duplicateCount+' matching offers · '+item.duplicateSellers.length+' sellers', 'discovery-meta-item'));
    if (meta.childElementCount) copy.append(meta);
    const actions = element('div', '', 'discovery-actions');
    const more = element('details', '', 'pf-more');
    const summary = element('summary', '⋯', 'pf-more-toggle');
    summary.setAttribute('aria-label', 'More actions for ' + (item.title || 'item'));
    summary.title = 'More actions';
    const menu = element('div', '', 'pf-more-menu');
    more.append(summary, menu);
    const link = secureUrl(item.link);
    if (link) {
      const open = element('a', 'Open on eBay ↗'); open.href = link; open.target = '_blank'; open.rel = 'noopener noreferrer'; menu.append(open);
    }
    if (item.id) {
      const view = element('button', actionLabel, 'pf-view-details'); view.type = 'button';
      view.dataset.openListing = item.id; view.dataset.market = item.market || marketplace.value;
      if (item.browseId) view.dataset.browseId = item.browseId;
      actions.append(view);
      const save = element('button', '', 'watch-toggle');
      save.classList.add('watch-icon');
      save.type = 'button'; save.dataset.watchId = String(item.id);
      watchCandidates.set(String(item.id), item);
      updateWatchButton(save, item.id);
      appendToolActions(actions, item, menu);
      actions.append(save);
      if (researchMode === 'tcg' || isTradingCardListing(item)) menu.append(cardResearchLink(item));
    }
    if (menu.childElementCount) actions.append(more);
    copy.append(actions); card.append(copy); grid.append(card);
  }
}

function renderSortedSimilar() {
  const sort = document.querySelector('#similar-sort')?.value || 'recommended';
  const items = [...similarItems];
  if (sort === 'price-asc' || sort === 'price-desc') {
    const direction = sort === 'price-asc' ? 1 : -1;
    items.sort((a, b) => {
      const priceA = Number(a.price?.value), priceB = Number(b.price?.value);
      const validA = Number.isFinite(priceA), validB = Number.isFinite(priceB);
      if (validA !== validB) return validA ? -1 : 1;
      return validA ? (priceA - priceB) * direction : 0;
    });
  }
  renderDiscoveryCards(similarResults, items, 'View details', similarMedian);
}

function setupSimilarSort() {
  if (!similarHeading || document.querySelector('#similar-sort')) return;
  const controls = element('label', '', 'similar-sort');
  controls.append(element('span', 'Sort by'));
  const select = element('select');
  select.id = 'similar-sort';
  select.setAttribute('aria-label', 'Sort similar listings');
  for (const [value, label] of [['recommended', 'Recommended'], ['price-asc', 'Price: low to high'], ['price-desc', 'Price: high to low']]) {
    const option = element('option', label);
    option.value = value;
    select.append(option);
  }
  select.addEventListener('change', renderSortedSimilar);
  controls.append(select);
  similarHeading.insertBefore(controls, similarHeading.querySelector('.subtle-tag'));
}
setupSimilarSort();

// Keep the timeout signal attached through response body consumption.
function fetchTimed(url, options={}, timeoutMs=45000) {
  const timeout=AbortSignal.timeout(timeoutMs);
  const signal=options?.signal?AbortSignal.any([options.signal,timeout]):timeout;
  return fetch(url,{...options,signal});
}
function searchFailure(error) {
  if(error?.name==='AbortError')return 'Search cancelled.';
  if(error?.name==='TimeoutError')return 'Search took too long. Please try again.';
  return error?.message||'Could not load results. Please try again.';
}
let activeSearchTask;
const cancelSearchButton=element('button','Cancel search','research-button');
cancelSearchButton.type='button';cancelSearchButton.hidden=true;cancelSearchButton.style.marginTop='6px';
const feedbackRow=element('div','','pf-search-feedback');
status.before(feedbackRow);feedbackRow.append(status,cancelSearchButton);
status.setAttribute('role','status');status.setAttribute('aria-live','polite');
function beginSearchTask(){
  activeSearchTask?.abort();
  const controller=new AbortController();activeSearchTask=controller;
  cancelSearchButton.hidden=false;feedbackRow.dataset.loading='true';button.setAttribute('aria-busy','true');result.setAttribute('aria-busy','true');return controller;
}
function endSearchTask(controller){
  if(activeSearchTask===controller){activeSearchTask=undefined;cancelSearchButton.hidden=true;delete feedbackRow.dataset.loading;button.removeAttribute('aria-busy');result.removeAttribute('aria-busy');}
}
cancelSearchButton.addEventListener('click',()=>{
  activeSearchTask?.abort();cancelSearchButton.hidden=true;status.textContent='Cancelling search…';
});
async function fetchKeywordResults(params, endpoint = '/api/search', signal) {
  const response = await fetchTimed(endpoint + '?' + params,{signal});
  const data = await response.json();
  if (!response.ok) throw new Error(apiErrorMessage(data, response));
  return data;
}

function collapseAutomotiveDuplicateCards(items) {
  const groups=new Map();
  for(const item of items||[]) {
    const title=String(item.title||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    const price=String(item.price?.value??'')+' '+String(item.price?.currency||'');
    const condition=String(item.condition||'').toLowerCase();
    const key=[title,price,condition].join('|');
    const group=groups.get(key);
    if(group) {
      group.duplicateCount++;
      if(item.seller&&!group.duplicateSellers.includes(item.seller))group.duplicateSellers.push(item.seller);
    } else groups.set(key,{...item,duplicateCount:1,duplicateSellers:item.seller?[item.seller]:[]});
  }
  return [...groups.values()];
}

async function loadAutomotiveMarket(item,signal) {
  similarSection.hidden=false;similarResults.replaceChildren();similarItems=[];similarMedian=null;
  const summary=document.querySelector('#similar-market-summary');summary.replaceChildren();
  const data=item.autoMarketStats||{},identity=data.identity||{},median=data.active?.median;
  summary.append(element('p','Sold Data Unavailable · active asking prices only. The source listing is excluded.','note'));
  if(identity.complete) {
    const label=[identity.make,identity.model,identity.years.length?identity.years[0]+'–'+identity.years[identity.years.length-1]:'year not specified',identity.type,identity.oem?'OEM '+identity.oem:''].filter(Boolean).join(' · ');
    summary.append(element('strong',label));
    if(median?.observedMedian) {
      summary.append(element('p',(median.status==='ready'?'Active market median: ':'Indicative active median: ')+median.observedMedian+' '+median.currency+' · n='+median.sampleSize+' · '+median.priceConfidence,'market-median'));
      appendMarketFacts(summary,median);
    } else summary.append(element('p','No verified comparable asking prices were found. No unrelated products were used.','note'));
  } else {
    summary.append(element('p',data.reason||'Vehicle identity is incomplete. A market median was not calculated.','note'));
  }
  // Display all related eBay listings; only data.active.items contributes to
  // exact-match pricing. Do not deduplicate or hide discovery results.
  similarItems=(data.related?.items||data.active?.items||[]).map(x=>({...x,autoMarketStats:{identity}}));renderSortedSimilar();
  similarStatus.textContent=similarItems.length
    ? 'Related listings: '+similarItems.length+' · Exact price matches: '+(median?.sampleSize||0)+'.'
    : 'No related listings were returned by eBay for this search.';
}

async function loadSimilar(item,signal) {
  similarSection.hidden = false;
  similarResults.replaceChildren();
  similarStatus.textContent = 'Finding similar listings…';
  delete similarStatus.dataset.error;
  try {
    const params = new URLSearchParams({ q: (item.title || '').slice(0, 120), market: item.market || marketplace.value, exclude: item.id || '' });
    if (item.categoryId) params.set('categoryId', item.categoryId);
    const data = await fetchKeywordResults(params, '/api/similar', signal);
    signal?.throwIfAborted();
    const items = data.items || [];
    similarItems = items;
    similarMedian = null;
    renderSortedSimilar();
    renderMarketSummary(null, item.price);
    similarStatus.textContent = items.length
      ? 'Related listings are shown for discovery only. They are not included in the exact-match market median.'
      : 'No related listings were found in this marketplace.';
  } catch (error) {
    similarStatus.dataset.error = '';
    similarStatus.textContent = error.message || 'Could not load similar listings.';
  }
}

async function loadExactCardMarket(item,signal) {
  similarSection.hidden=false;similarResults.replaceChildren();similarItems=[];similarMedian=null;
  const summary=document.querySelector('#similar-market-summary');summary.replaceChildren();
  const identity=item.tcgIdentity;
  const unavailable=identity?.gradingStatus==='Not specified'||identity?.gradingStatus==='Ungraded'&&!identity.cardCondition||item.tcgIdentityMissing?.length||item.resolvedVariation;
  if(!identity||!item.tcgMarketKey||unavailable){similarStatus.textContent='Exact market group unavailable: '+(item.tcgIdentityMissing?.join(', ')||'unverified grade, raw condition, or listing variation');summary.append(element('p','Sold Data Unavailable · no substitute card prices used.','note'));return;}
  similarStatus.textContent='Checking the exact card market group…';
  try{
    const params=new URLSearchParams({market:item.market,categoryId:identity.categoryId,cardName:identity.cardName,set:identity.set,number:identity.number,language:identity.language,variant:identity.variant,gradeGroup:identity.gradingStatus==='Graded'?'graded':'raw',currency:item.price?.currency||'USD',excludeId:item.browseId||item.id,targetMarketKey:item.tcgMarketKey});
    for(const field of ['game','setCode','rarity','finish','edition','printing','promotionalStatus','specialAttributes','grader','grade','gradeDesignation'])if(identity[field])params.set(field,identity[field]);
    if(identity.cardCondition)params.set('rawCondition',identity.cardCondition);
    const response=await fetchTimed('/api/card-market?'+params,{signal});const data=await response.json();if(!response.ok)throw Error(apiErrorMessage(data,response));signal?.throwIfAborted();
    const group=data.groups?.[0],median=data.active?.median;
    summary.append(element('p','Sold Data Unavailable · exact active asking prices only, excluding the source listing.','note'));
    if(group&&median?.observedMedian){const label=[identity.game,identity.cardName,identity.set,identity.number,identity.language,identity.variant,identity.gradeDesignation,identity.grader,identity.grade,identity.cardCondition].filter(Boolean).join(' · ');summary.append(element('strong',label),element('p','Active median: '+median.observedMedian+' '+median.currency+' · n='+median.sampleSize+' · '+median.priceConfidence+(median.indicativeValue?' · Indicative':''),'market-median'));appendMarketFacts(summary,median);}
    similarItems=(data.active?.items||[]).map(x=>({...x,tcgIdentity:identity,marketComparison:{median:data.active.median,status:data.active.median?.status}}));
    similarStatus.textContent=similarItems.length
      ? 'Exact identity peers: '+similarItems.length+' · scanned '+(data.active?.searchedCandidates||0)+' · bounded sample, not whole eBay market.'
      : (data.reason||'No exact matching card listings were found in the scanned sample. This does not mean the card does not exist.');
    if(!similarItems.length)summary.append(element('p',data.reason||'No exact identity peers were found. The source listing is not counted as a comparable sale.','note'));
    renderSortedSimilar();
  }catch(error){if(!signal?.aborted)similarStatus.textContent=searchFailure(error);}
}

function renderMarketSummary(median, itemPrice) {
  const target = document.querySelector('#similar-market-summary');
  target.replaceChildren();
  target.append(element('span', 'Related listings are for discovery only and are excluded from exact-match market calculations.', 'note'));
}

function appendMarketFacts(target, median) {
  if (!median?.value) return;
  if (median.min != null && median.max != null) {
    target.append(iconText('chart', 'Range: ' + median.min + '–' + median.max + ' ' + median.currency, 'market-range'));
  }
  if (median.checkedAt) target.append(element('span', 'Checked ' + formatTime(median.checkedAt), 'market-checked'));
}

async function fetchListing(inputValue, market, browseId, signal, categoryId = '') {
  const params = new URLSearchParams({ input: inputValue, market });
  if (['183454','261328','183050'].includes(String(categoryId))) {
    params.set('categoryId', categoryId);
  }
  if (/^v1\|\d{9,15}\|\d{1,20}$/.test(browseId || '')) params.set('browseId', browseId);
  const response = await fetchTimed('/api/listing?' + params,{signal});
  const data = await response.json();
  if (!response.ok) throw new Error(apiErrorMessage(data, response));
  return data;
}

async function executeSearch(inputValue, requestedMarket = marketplace.value, browseId) {
  if (!inputValue || button.disabled) return;
  researchUI.clearImage();
  researchUI.prepareSearch();
  input.value = inputValue;
  input.dispatchEvent(new Event('pf-input-value'));
  setSearchMode(detectSearchMode(inputValue));
  const controller=beginSearchTask();
  button.disabled = true; searchButtonLabel.textContent = 'Searching…';
  result.hidden = false; result.replaceChildren(); similarSection.hidden = true; delete status.dataset.error;
  status.textContent = searchMode === 'keyword' ? 'Searching eBay…' : 'Loading eBay listing details…';
  try {
    if (searchMode === 'keyword') {
      await researchUI.runKeyword(inputValue, requestedMarket,controller.signal);
    } else {
      const data = await fetchListing(inputValue, requestedMarket, browseId,controller.signal,researchMode === 'tcg' ? researchUI.categoryId() : '');
      controller.signal.throwIfAborted();
      render(data); status.textContent = data.resolvedVariation ? 'Showing an available eBay variation. Open on eBay to choose another option.' : '';
      await saveHistory(data, inputValue);
      if(researchMode==='tcg')await loadExactCardMarket(data,controller.signal);
      else if(isVehicleListing(data))await loadAutomotiveMarket(data,controller.signal);
      else await loadSimilar(data,controller.signal);
      controller.signal.throwIfAborted();
    }
  } catch (error) {
    if(controller.signal.aborted)delete status.dataset.error;else status.dataset.error='';
    status.textContent = controller.signal.aborted?'Search cancelled.':searchFailure(error);
  } finally { endSearchTask(controller);button.disabled = false; searchButtonLabel.textContent = 'Search'; }
}

// Each search gets its own browser history entry and a shareable URL.
function search(inputValue, requestedMarket = marketplace.value, browseId = '') {
  if (!inputValue) return;
  const url = new URL('/', location.origin);
  url.searchParams.set('page', 'search');
  url.searchParams.set('q', inputValue);
  if (requestedMarket && requestedMarket !== 'EBAY_US') url.searchParams.set('market', requestedMarket);
  if (/^v1\|\d{9,15}\|\d{1,20}$/.test(browseId || '')) url.searchParams.set('browseId', browseId);
  if (detectSearchMode(inputValue) === 'keyword') {
    const filters = researchUI.navigationFilters();
    if (filters) url.searchParams.set('filters', filters);
  }
  if (url.href === location.href) {
    // An explicit repeat search starts a fresh sample.
    const entry = { ...window.history.state };
    delete entry.pfSearchPage;
    window.history.replaceState(entry, '', location.href);
    return executeSearch(inputValue, requestedMarket, browseId);
  }
  saveNavigationScroll();
  window.location.assign(url.href);
}

let previousResultVisibility = null;
input.addEventListener('input', () => {
  setSearchMode(detectSearchMode(input.value));
  const submitted = new URLSearchParams(location.search).get('q') || '';
  if (input.value.trim() !== submitted) {
    if (previousResultVisibility === null) previousResultVisibility = [result.hidden, similarSection.hidden];
    result.hidden = true; similarSection.hidden = true;
  } else if (previousResultVisibility !== null) {
    [result.hidden, similarSection.hidden] = previousResultVisibility;
    previousResultVisibility = null;
  }
});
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
    browseId: row.dataset.browseId,
  }));
  if (queries.some(query => !query.input)) return;
  compareSubmit.disabled = true; compareSubmit.textContent = 'Comparing…';
  compareResult.hidden = true; compareStatus.textContent = 'Loading listing details from eBay…';
  delete compareStatus.dataset.error;
  try {
    const items = await Promise.all(queries.map(query => fetchListing(query.input, query.market, query.browseId)));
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
  const target = costCurrency.value;
  if (target === costActiveCurrency) return;
  const amounts = [costPriceInput, costShippingInput, costExtraInput];
  if (!amounts.some(field => Number(field.value) > 0)) {
    costExchangeRateInput.value = ''; setCostCurrency(target); return;
  }
  costCurrency.value = costActiveCurrency; costPendingCurrency = target;
  costRateLabel.firstChild.textContent = '1 ' + costActiveCurrency + ' in ' + target + ' ';
  costRateInput.value = target === 'THB' ? costExchangeRateInput.value : '';
  costRatePanel.hidden = false; costRateInput.focus();
});

result.addEventListener('click', async event => {
  const save = event.target.closest('[data-watch-current]');
  if (save) return toggleWatchlistItem(currentListingItem);
  const saveSearchResult = event.target.closest('[data-watch-id]');
  if (saveSearchResult) return toggleWatchlistItem(watchCandidates.get(saveSearchResult.dataset.watchId));
  const openListing = event.target.closest('[data-open-listing]');
  if (openListing) {
    if (openListing.tagName === 'A') {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
    }
    setSearchMode('listing');
    return search(openListing.dataset.openListing, openListing.dataset.market || marketplace.value, openListing.dataset.browseId || '');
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
  if (openListing.tagName === 'A') {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
  }
  setSearchMode('listing');
  search(openListing.dataset.openListing, openListing.dataset.market || marketplace.value, openListing.dataset.browseId || '');
});

renderHistory();
renderWatchlist();
calculateProductCost();
addCompareSlot(1);
addCompareSlot(2);
setSearchMode(detectSearchMode(input.value));


/* Add sold counts and an explicit difference column to listing comparisons. */
const renderCompareTableBase = renderCompareTable;
renderCompareTable = function renderCompareTableWithDifferences(items) {
  renderCompareTableBase(items);
  const table = compareResult.querySelector('.compare-table');
  if (!table || !Array.isArray(items) || items.length < 2) return;
  const headerRow = table.querySelector('thead tr');
  headerRow.append(element('th', 'Difference', 'compare-difference-heading'));
  const body = table.querySelector('tbody');
  const itemRows = [...body.querySelectorAll('tr')];
  const rowLabel = row => row.querySelector('th')?.textContent.replace(/\s+/g, ' ').trim().toLowerCase() || '';
  const soldRow = element('tr');
  const soldTerm = element('th');
  soldTerm.append(iconText('package', 'Estimated sold', 'compare-field-label'));
  soldRow.append(soldTerm);
  for (const item of items) {
    const sold = Number(item.soldQuantity);
    soldRow.append(element('td', item.soldQuantity == null || !Number.isFinite(sold) ? 'Not provided' : sold.toLocaleString('en-US') + ' estimated sold'));
  }
  const locationRow = itemRows.find(row => rowLabel(row) === 'item location');
  if (locationRow) body.insertBefore(soldRow, locationRow); else body.append(soldRow);
  const allRows = [...body.querySelectorAll('tr')];
  const numericDiff = (entries, format, higherText) => {
    const valid = entries.map((entry, index) => entry && Number.isFinite(entry.value) ? { ...entry, index } : null).filter(Boolean);
    if (valid.length < 2) return { value: 'Not provided', note: '' };
    const currencies = new Set(valid.map(entry => entry.currency || ''));
    if (currencies.size > 1) return { value: 'Mixed currencies', note: 'Convert before comparing' };
    valid.sort((a, b) => a.value - b.value);
    const low = valid[0], high = valid[valid.length - 1], delta = high.value - low.value;
    if (!delta) return { value: format(0, low.currency), note: 'Same value' };
    return { value: format(delta, low.currency), note: higherText(high.index) };
  };
  const moneyEntry = value => value?.value != null && Number.isFinite(Number(value.value)) ? { value: Number(value.value), currency: value.currency || '' } : null;
  const totalEntry = item => {
    const price = Number(item.price?.value), shipping = Number(item.shipping?.value);
    if (!Number.isFinite(price) || !Number.isFinite(shipping) || item.price?.currency !== item.shipping?.currency) return null;
    return { value: price + shipping, currency: item.price.currency || '' };
  };
  const differenceFor = label => {
    const productName = index => 'Product ' + String(index + 1).padStart(2, '0');
    const currencyMoney = value => value.toFixed(2) + (arguments[1] ? ' ' + arguments[1] : '');
    if (label === 'price') return numericDiff(items.map(item => moneyEntry(item.price)), (value, currency) => value.toFixed(2) + (currency ? ' ' + currency : ''), index => productName(index) + ' costs more');
    if (label === 'shipping') return numericDiff(items.map(item => moneyEntry(item.shipping)), (value, currency) => value.toFixed(2) + (currency ? ' ' + currency : ''), index => productName(index) + ' shipping is higher');
    if (label === 'price + shipping') return numericDiff(items.map(totalEntry), (value, currency) => value.toFixed(2) + (currency ? ' ' + currency : ''), index => productName(index) + ' total is higher');
    if (label === 'seller feedback') return numericDiff(items.map(item => item.feedback == null || !Number.isFinite(Number(item.feedback)) ? null : { value: Number(item.feedback), currency: '%' }), (value) => value.toFixed(1) + ' pp', index => productName(index) + ' feedback is higher');
    if (label === 'estimated sold') return numericDiff(items.map(item => item.soldQuantity == null || !Number.isFinite(Number(item.soldQuantity)) ? null : { value: Number(item.soldQuantity), currency: 'estimated sold' }), value => Math.round(value).toLocaleString('en-US') + ' estimated sold', index => productName(index) + ' has a higher estimated sold quantity');
    const values = items.map(item => {
      if (label === 'condition') return item.condition || '';
      if (label === 'seller') return item.seller || '';
      if (label === 'item location') return item.location || '';
      return '';
    });
    const same = values.every(value => value.toLowerCase() === values[0].toLowerCase());
    return { value: same ? 'Same' : 'Different', note: '' };
  };
  for (const row of allRows) {
    const label = rowLabel(row);
    const diff = differenceFor(label);
    const cell = element('td', '', 'compare-difference-cell');
    cell.append(element('strong', diff.value, 'compare-difference-value'));
    if (diff.note) cell.append(element('span', diff.note, 'compare-difference-direction'));
    row.append(cell);
  }
};


/* Product Finder feature pages */
(() => {
 const main=document.querySelector('main#lookup-top'),shortcuts=document.querySelector('.tool-shortcuts'),workspace=document.querySelector('.workspace');
 if(!main||!shortcuts||!workspace||document.querySelector('#feature-pages'))return;
 const cardResearchPanel=buildCardResearchPanel();
 const items=[
  {id:'compare',label:'Compare listings',title:'COMPARE LISTINGS',icon:'⇄',panel:document.querySelector('#compare-panel')},
  {id:'history',label:'Search history',title:'SEARCH HISTORY',icon:'◷',panel:document.querySelector('#history-panel')},
  {id:'saved',label:'Saved items',title:'SAVED ITEMS',icon:'☆',panel:document.querySelector('#watchlist-panel')},
  {id:'cost',label:'Cost calculator',title:'COST CALCULATOR',icon:'▦',panel:document.querySelector('#cost-calculator-panel')},
  {id:'cards',label:'Card research',title:'CARD RESEARCH',icon:'▤',panel:cardResearchPanel}
 ];
 if(items.some(x=>!x.panel))return;
 const page=document.createElement('section');page.id='feature-pages';page.className='feature-pages';page.hidden=true;
 const banner=document.createElement('header');banner.className='feature-banner';banner.innerHTML='<div><span>PRODUCT FINDER</span><h1></h1><p>Product research, made easier.</p></div><div class="feature-parts" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>';banner.insertAdjacentHTML('beforeend','<a class="feature-search-link" href="/?page=search">Search</a><a class="feature-close" href="/" aria-label="Back to Product Finder" title="Back to Product Finder">×</a>');
 function updateBannerContext(cards){
  banner.querySelector('span').textContent=cards?'PRODUCT FINDER · TRADING CARDS':'PRODUCT FINDER';
  banner.querySelector('p').textContent=cards?'Trading card research, made easier.':'Product research, made easier.';
 }
 try{updateBannerContext(sessionStorage.getItem('pf-research-context')==='tcg');}catch{}
 document.addEventListener('pf-research-context',e=>updateBannerContext(e.detail==='tcg'));
 const nav=document.createElement('nav');nav.className='feature-tabs';nav.setAttribute('aria-label','Product tools');
 const content=document.createElement('div');content.className='feature-content';page.append(banner,nav,content);main.insertBefore(page,workspace);
 const tabs={};const searchSections=[...main.querySelectorAll('#search-panel,.api-panel,#result')];
 items.forEach(x=>{const a=document.createElement('a');a.href='/?page='+x.id;a.className='feature-tab';a.dataset.featurePage=x.id;a.innerHTML='<span>'+x.icon+'</span><strong>'+x.label+'</strong>';nav.append(a);tabs[x.id]=a;x.panel.classList.add('feature-panel');x.panel.hidden=true;content.append(x.panel);});
 shortcuts.replaceWith(nav);
 function activate(id){const x=items.find(i=>i.id===id);if(!x)return;document.body.classList.add('feature-mode');const intro=main.querySelector('.hero-landing');if(intro)intro.hidden=true;workspace.hidden=true;searchSections.forEach(section=>section.hidden=true);page.hidden=false;banner.querySelector('h1').textContent=x.title;items.forEach(i=>{i.panel.hidden=i.id!==id;tabs[i.id].classList.toggle('is-active',i.id===id);if(i.id===id)tabs[i.id].setAttribute('aria-current','page');else tabs[i.id].removeAttribute('aria-current');});page.dataset.active=id;if(new URLSearchParams(location.search).get('page')!==id)window.history.replaceState(window.history.state,'','/?page='+id);window.scrollTo({top:0,behavior:'auto'});}
 function home(){document.body.classList.remove('feature-mode');page.hidden=true;workspace.hidden=false;searchSections.forEach(section=>section.hidden=false);const intro=main.querySelector('.hero-landing');if(intro)intro.hidden=false;items.forEach(i=>i.panel.hidden=true);window.history.replaceState(window.history.state,'','#lookup-top');}
 // Use normal links for navigation so browser Back and Forward retain every page.
 document.addEventListener('click',e=>{
   const old=e.target.closest('[data-open-watchlist],[data-open-history],[data-open-cost],a[href="#compare-panel"]');
   if(!old || e.defaultPrevented || e.button!==0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)return;
   e.preventDefault();e.stopImmediatePropagation();
   const id=old.hasAttribute('data-open-watchlist')?'saved':old.hasAttribute('data-open-history')?'history':old.hasAttribute('data-open-cost')?'cost':'compare';
   saveNavigationScroll();window.location.assign('/?page='+id);
 },true);

 function filterInput(panel,placeholder,id){const actions=panel.querySelector('.history-heading-actions');if(!actions)return null;const input=document.createElement('input');input.type='search';input.className='feature-filter';input.placeholder=placeholder;input.id=id;input.setAttribute('aria-label',placeholder);actions.prepend(input);return input;}
 const saved=document.querySelector('#watchlist-panel'),recent=document.querySelector('#history-panel');
 const sf=filterInput(saved,'Filter saved items','saved-filter'),hf=filterInput(recent,'Filter history','history-filter');
 document.querySelectorAll('.hide-history').forEach(x=>x.remove());
 const updateSaved=()=>{const h=saved.querySelector('h2');if(h)h.textContent='Saved items ('+watchlist.length+')';};
 const updateHistory=()=>{const h=recent.querySelector('h2');if(h)h.textContent='Recent searches ('+history.length+')';};
 sf?.addEventListener('input',()=>document.querySelectorAll('.watchlist-entry').forEach(r=>r.hidden=!r.textContent.toLowerCase().includes(sf.value.toLowerCase())));
 hf?.addEventListener('input',()=>document.querySelectorAll('.history-entry').forEach(r=>r.hidden=!r.textContent.toLowerCase().includes(hf.value.toLowerCase())));
 const decoSaved=()=>{document.querySelectorAll('.watchlist-remove').forEach(b=>{if(b.textContent!=='☆')b.textContent='☆';b.title='Remove saved item';});document.querySelectorAll('.watchlist-ebay').forEach(a=>{if(a.textContent!=='View on eBay ↗')a.textContent='View on eBay ↗';});updateSaved();};
 const decoHistory=()=>{updateHistory();};
 new MutationObserver(decoSaved).observe(document.querySelector('#watchlist-list'),{childList:true,subtree:true});
 new MutationObserver(decoHistory).observe(document.querySelector('#history-list'),{childList:true,subtree:true});decoSaved();decoHistory();
 const style=document.createElement('style');style.id='pf-feature-style';document.head.append(style);
 const pageId=new URLSearchParams(location.search).get('page');const first=items.find(x=>x.id===pageId||x.id===location.hash.slice(1));if(first)activate(first.id);else if(pageId==='search'){document.body.classList.add('feature-mode','search-mode');const intro=main.querySelector('.hero-landing');if(intro)intro.hidden=true;page.hidden=true;main.insertBefore(nav,workspace);workspace.hidden=false;searchSections.forEach(section=>section.hidden=false);window.scrollTo({top:0,behavior:'auto'});}
})();

document.getElementById('pf-feature-style').textContent="\nbody.feature-mode{background:#eef0f2!important;color:#202329!important}\nbody.feature-mode main{width:min(1240px,calc(100% - 48px));padding:26px 0 64px}\n.feature-pages{overflow:hidden;border:1px solid #d8dde2;border-radius:10px;background:#fff;box-shadow:0 12px 34px rgba(24,38,52,.08)}\n.feature-banner{position:relative;min-height:168px;display:flex;align-items:center;overflow:hidden;padding:26px clamp(24px,5vw,58px);background:linear-gradient(110deg,#71869a,#b7c7d1 48%,#718395);color:#fff}\n.feature-banner:before{content:\"\";position:absolute;inset:0;background:linear-gradient(90deg,rgba(24,40,55,.3),transparent 70%),repeating-linear-gradient(0deg,rgba(255,255,255,.07) 0 1px,transparent 1px 4px)}\n.feature-banner>div:first-child{position:relative;z-index:1;max-width:56%}\n.feature-banner>div:first-child>span{font-size:10px;font-weight:700;letter-spacing:.18em;color:#eaff57}\n.feature-banner h1{margin:8px 0 6px;color:#fff;font:500 clamp(28px,4vw,43px)/1.05 \"IBM Plex Sans\",\"IBM Plex Sans Thai\",Arial,sans-serif;letter-spacing:.09em}\n.feature-banner p{margin:0;color:#f4f7fa;font-size:13px}\n.feature-parts{position:absolute;right:4%;top:15px;bottom:15px;width:45%;display:flex;align-items:center;justify-content:center;gap:clamp(8px,2vw,25px);filter:drop-shadow(0 10px 8px rgba(27,38,48,.28))}\n.feature-parts i{display:block;flex:0 0 clamp(42px,6vw,78px);height:clamp(42px,6vw,78px);border:4px solid #dbe4eb;border-radius:50%;background:radial-gradient(circle,#687886 0 23%,#f4f7f8 25% 32%,#7c8c98 34% 47%,#dce5eb 49% 57%,#667581 60% 100%);box-shadow:inset 0 0 12px rgba(13,23,31,.65),0 1px 2px #fff}\n.feature-parts i:nth-child(2),.feature-parts i:nth-child(4){height:clamp(58px,8vw,96px);flex-basis:clamp(30px,4.4vw,58px);border-radius:12px;background:repeating-linear-gradient(90deg,#566672 0 5px,#d9e1e6 6px 9px,#738592 10px 13px)}\n.feature-parts i:nth-child(3){width:clamp(54px,7vw,90px);height:clamp(54px,7vw,90px);flex-basis:clamp(54px,7vw,90px);border-width:8px;background:radial-gradient(circle,#3d4c58 0 22%,#e6edf0 24% 28%,#6f7f8b 30% 48%,#e6edf0 50% 59%,#63737f 61%)}\n.feature-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));background:#fff;border-bottom:1px solid #dfe3e7}\n.feature-tab{position:relative;min-height:88px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;border-right:1px solid #e0e3e6;color:#171a1e;text-decoration:none}\n.feature-tab:after{content:\"\";position:absolute;right:0;bottom:0;left:0;height:5px;background:#d7ff00;transform:scaleX(0)}\n.feature-tab.is-active:after{transform:scaleX(1)}\n.feature-tab>span{width:42px;height:42px;display:grid;place-items:center;border:1px solid #e3edaa;border-radius:50%;background:#f5f9d8;color:#191c1d;font-size:25px;line-height:1}\n.feature-tab strong{font-size:14px;font-weight:700}\n.feature-content{padding:26px clamp(18px,4vw,42px) 36px;background:#fff}\n.feature-panel[hidden]{display:none!important}\n.feature-panel{overflow:visible;margin:0;border:0!important;border-radius:0!important;background:#fff!important;box-shadow:none!important;color:#202329!important}\n.feature-panel .history-heading{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:0 0 14px;border-bottom:1px solid #d5d9de;background:#fff}\n.feature-panel .history-heading h2,.feature-panel>h2{color:#171a1e!important;font:700 27px/1.2 \"IBM Plex Sans\",\"IBM Plex Sans Thai\",Arial,sans-serif!important}\n.feature-panel .history-heading p{color:#6d737a!important;font-size:12px}\n.history-heading-actions{display:flex;align-items:center;gap:10px}\n.feature-filter{width:min(360px,36vw);height:40px;border:1px solid #c7cdd3;border-radius:7px;background:#fff;color:#202329;padding:0 14px;font-size:14px}\n.feature-filter::placeholder{color:#717980}\n.feature-panel .text-button{color:#252a2e;font-size:13px;font-weight:700}\n.feature-panel .history-empty{padding:35px 14px;color:#343a40}\n.feature-panel .history-empty strong{color:#22272c;font:700 18px/1.3 \"IBM Plex Sans\",\"IBM Plex Sans Thai\",Arial,sans-serif}\n.feature-panel .history-empty p{max-width:none;color:#70777e;font-size:13px}\n.feature-panel .history-foot{padding:12px 0;border:0;background:#fff;color:#757b82;font-size:11px}\n.watchlist-list{grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;padding-top:18px}\n.watchlist-entry{display:flex;flex-direction:column;align-items:stretch;gap:0;overflow:hidden;padding:0;border:1px solid #cbd1d7;border-radius:12px;background:#fff;box-shadow:0 3px 10px rgba(28,42,54,.06)}\n.watchlist-image{width:100%;height:165px;border:0;border-bottom:1px solid #e1e4e7;background:linear-gradient(145deg,#f0f2f4,#dfe3e7)}\n.watchlist-image img{object-fit:contain}\n.watchlist-copy{padding:12px 14px 5px}\n.watchlist-open{color:#171a1e;font-size:16px;line-height:1.35;white-space:normal}\n.watchlist-price{margin:8px 0;color:#15191d;font-size:21px;font-weight:750}\n.watchlist-meta{color:#727980;font-size:11px}\n.watchlist-actions{justify-content:space-between;padding:9px 14px 13px;border-top:1px solid #e1e4e7}\n.watchlist-ebay{border:0;background:#fff;color:#171a1e;font-size:13px;font-weight:700}\n.watchlist-remove{width:32px;height:32px;border:1px solid #c6ccd1;border-radius:50%;background:#fff;color:#191d21;font-size:23px}\n.history-entry{grid-template-columns:72px minmax(0,1fr) 38px;gap:14px;align-items:center;padding:11px 4px;border-color:#d6dade;background:#fff}\n.history-thumb{width:64px;height:54px;display:grid;place-items:center;overflow:hidden;border-radius:6px;background:linear-gradient(145deg,#edf0f3,#d9dfe4);color:#596775;font-size:25px}\n.history-thumb img{width:100%;height:100%;object-fit:contain}\n.history-name{color:#171a1e;font-size:14px;font-weight:700}\n.history-meta{justify-content:flex-start;gap:18px;color:#626970;font-size:11px}\n.history-price{margin-left:auto;color:#171a1e;font-size:17px;font-weight:750}\n.cost-calculator-body{display:grid;grid-template-columns:1fr 1fr;gap:20px;padding-top:20px}\n.cost-fields{display:grid;align-content:start;gap:13px;padding:22px;border:1px solid #d4d9de;border-radius:12px;background:#fff}\n.cost-fields label{display:grid;grid-template-columns:minmax(100px,.45fr) minmax(0,1fr);align-items:center;gap:12px;color:#24292e;font-size:14px;font-weight:700}\n.cost-fields input,.cost-fields select{height:43px;min-width:0;border:1px solid #c7cdd3;border-radius:7px;background:#fff;color:#202329;padding:0 12px;font-size:14px}\n.feature-panel .cost-total{margin:0;padding:22px;border:1px solid #d4d9de;border-radius:12px;background:#f2f5f7;color:#171a1e}\n.feature-panel .cost-total>span{color:#171a1e;font-size:17px;font-weight:700}\n.feature-panel .cost-total>strong{display:block;margin:8px 0;color:#15191d;font-size:32px}\n.feature-panel .cost-total small{color:#626970;font-size:12px}\n.compare-search-panel{padding:0!important}\n.compare-search-panel>.section-kicker{color:#65707a}\n.compare-search-panel h2{color:#171a1e;font:700 27px/1.2 \"IBM Plex Sans\",\"IBM Plex Sans Thai\",Arial,sans-serif}\n.compare-input-row{background:#f7f8f4!important;border-color:#ccd2d7!important}\n.compare-submit{background:#d7ff00!important;border-color:#d7ff00!important;color:#1c2024!important}\n@media(max-width:700px){body.feature-mode main{width:calc(100% - 24px);padding:14px 0 34px}.feature-banner{min-height:132px;padding:20px}.feature-banner>div:first-child{max-width:68%}.feature-banner p{font-size:11px}.feature-parts{right:-8%;width:48%;opacity:.82}.feature-parts i{transform:scale(.78)}.feature-tabs{grid-template-columns:repeat(2,minmax(0,1fr))}.feature-tab{min-height:75px}.feature-tab strong{font-size:12px}.feature-content{padding:19px 15px 24px}.history-heading-actions{width:100%;flex-wrap:wrap}.feature-filter{width:min(100%,300px)}.history-entry{grid-template-columns:52px minmax(0,1fr) 30px;gap:9px}.history-thumb{width:48px;height:44px}.cost-calculator-body{grid-template-columns:1fr}.cost-fields{padding:17px}.cost-fields label{grid-template-columns:1fr;gap:5px}}\n";


// Product research controls. Images stay in memory until explicitly searched.
const researchUI = setupResearch();

function setupResearch() {
  const style = document.createElement('style');
  style.textContent = `
    #search-panel [hidden]{display:none!important}
    .discovery-title-link{color:inherit;text-decoration:none;display:block}
    .discovery-title-link:hover,.discovery-title-link:focus-visible{text-decoration:underline}
    .discovery-image-link{display:block;color:inherit;text-decoration:none;min-width:0}
    .similar-section #similar-results .discovery-image-link{height:100%}
    .similar-section #similar-results .discovery-image-link .discovery-image{height:100%;min-height:174px}
    .discovery-title-link:hover .discovery-title,.discovery-title-link:focus-visible .discovery-title{text-decoration:underline}
    .discovery-title-link:focus-visible,.discovery-image-link:focus-visible{outline:2px solid #b4dc00;outline-offset:3px}
    #status[data-error]{color:#7b1b25!important;background:#fff1f2!important;border-color:#b83245!important;font-size:14px!important}
    .research-mode-switch{display:flex;gap:5px;padding:4px;margin:0 0 16px;border:1px solid #66717a;border-radius:9px;width:max-content;max-width:100%;background:#30383f}
    .research-mode-switch button{border:0;border-radius:6px;background:transparent;color:#e5e7eb;padding:9px 14px;font:600 14px/1.3 inherit;cursor:pointer}
    .research-mode-switch button[aria-pressed=true]{background:#d4f500;color:#182000}
    .research-mode-switch button:focus-visible{outline:2px solid #fff;outline-offset:2px}
    .research-tcg{display:grid;gap:10px}
    .research-tcg h3{font-size:16px;margin:0;color:#f8fafc}
    #search-panel select{color-scheme:light!important;color:#f8fafc!important;background-color:#414a53!important}
    #search-panel select option,#search-panel select optgroup{color:#17212b!important;background-color:#fff!important}
    #search-panel select option:checked{color:#fff!important;background-color:#1769c2!important}
    #search-panel select:focus-visible{outline:2px solid #d4f500!important;outline-offset:2px}
    .unified-search{position:relative}
    .unified-search input:not([type=file]){padding-right:48px!important}
    .unified-image-choose,.unified-image-clear{position:absolute;top:50%;transform:translateY(-50%);display:grid;place-items:center;border:0;border-radius:6px;background:transparent;color:#e6eaed;cursor:pointer;padding:0;width:34px;height:34px}
    .unified-image-choose{right:7px}.unified-image-clear{right:41px;font-size:23px}
    .unified-image-choose:hover,.unified-image-clear:hover{background:#ffffff24}
    .unified-image-choose:focus-visible,.unified-image-clear:focus-visible{outline:2px solid #d4f500}
    .unified-image-choose svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
    .unified-image-preview{position:absolute;left:8px;top:50%;transform:translateY(-50%);width:36px;height:36px;object-fit:contain;background:#fff;border-radius:4px;pointer-events:none}
    .unified-search.has-search-image input:not([type=file]){padding-left:54px!important;padding-right:78px!important}
    .unified-search.has-search-image .input-mark{visibility:hidden}
    .unified-search.image-dragging input{outline:2px dashed #d4f500;outline-offset:2px}
    .unified-image-status{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
    .unified-search [hidden]{display:none!important}
    .research-options{display:grid;gap:12px;margin:14px 0;color:#f1f3f5}
    .research-image-row,.research-settings{display:flex;flex-wrap:wrap;align-items:end;gap:10px 14px}
    .research-file-label,.research-field{display:grid;gap:5px;font-size:13px;font-weight:600;color:inherit}
    .research-options input,.research-options select{height:auto;min-height:38px;max-width:100%;padding:7px 9px;border:1px solid #777;border-radius:6px;font-size:14px}
    .research-options input[type=file]{width:235px}
    .research-button{padding:8px 14px;border:1px solid #aaa;border-radius:6px;background:#fff;color:#202124;font:600 14px/1.3 inherit;cursor:pointer}
    .research-button:disabled{opacity:.5;cursor:default}
    .research-button[aria-current=page]{background:#d4f500;border-color:#a8bf00;color:#182000}
    .research-preview{width:60px;height:52px;object-fit:contain;background:#fff;border-radius:5px}
    .research-preview[hidden],.research-options [hidden]{display:none!important}
    .research-note{font-size:13px;color:inherit;opacity:.85;margin:0}
    .research-tcg{border:1px solid #72777b;border-radius:7px;padding:10px}
    .research-tcg summary{cursor:pointer;font-weight:600}
    .research-tcg .research-settings,.research-tcg .research-note{margin-top:10px}
    .research-advanced{margin:14px 0;border:1px solid #66717a;border-radius:8px;padding:12px;color:#f1f3f5}
    .research-advanced>summary{cursor:pointer;font-size:15px;font-weight:700}
    .research-advanced>summary:focus-visible{outline:2px solid #d4f500;outline-offset:4px}
    .research-advanced .keyword-filters,.research-advanced .research-tcg{margin-top:12px}
    .tcg-explanation{margin:4px 0 0;padding:10px 12px;border-left:3px solid #d4f500;background:#30383f;color:#f1f5f9;font-size:14px;line-height:1.5}
    .tcg-explanation[hidden]{display:none!important}
    .research-pagination{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin:22px 0;padding:16px;background:#fff;color:#20252b;border:1px solid #d9dfe4;border-radius:9px}
    .research-page-buttons,.research-pagination .research-settings{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
    .research-pagination .research-settings{margin-left:auto;gap:12px}
    .research-pagination .research-field{color:#20252b;font-size:13px}
    .research-pagination select{min-height:38px;padding:6px 10px;border:1px solid #aeb7bf;border-radius:6px;background:#fff;color:#20252b;color-scheme:light}
    .research-pagination select option{background:#fff;color:#20252b}
    .research-pagination .research-button{min-height:38px;padding:7px 11px}
    .research-page-count{flex-basis:100%;font-size:13px;color:#505b65}
    @media(max-width:600px){.research-pagination .research-settings{margin-left:0}.research-pagination{padding:12px}}
  `;
  document.head.append(style);
  const advanced = element('details', '', 'research-advanced');
  advanced.append(element('summary', 'Advanced filters'));
  const modeSwitch = element('div', '', 'research-mode-switch');
  modeSwitch.setAttribute('role','group'); modeSwitch.setAttribute('aria-label','Search mode');
  const allMode = element('button', 'All products'); allMode.type = 'button';
  const cardMode = element('button', 'Trading Cards (TCG)'); cardMode.type = 'button';
  modeSwitch.append(allMode, cardMode); form.prepend(modeSwitch);
  const inputWrap = input.closest('.input-wrap');
  inputWrap.classList.add('unified-search');
  const file = element('input'); file.type = 'file'; file.accept = 'image/jpeg,image/png,image/webp'; file.hidden = true;
  const choose = element('button', '', 'unified-image-choose'); choose.type = 'button';
  choose.setAttribute('aria-label', 'Choose an image to search'); choose.title = 'Choose an image';
  choose.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 17 5-5 3 3 4-5 5 6"/></svg>';
  const clear = element('button', '×', 'unified-image-clear'); clear.type = 'button'; clear.hidden = true;
  clear.setAttribute('aria-label', 'Remove selected image'); clear.title = 'Remove image';
  const preview = element('img'); preview.className = 'unified-image-preview'; preview.alt = 'Selected image'; preview.hidden = true;
  const imageNote = element('span', '', 'unified-image-status'); imageNote.setAttribute('role','status');
  const clearText=element('button','×','unified-text-clear');clearText.type='button';clearText.hidden=true;
  clearText.setAttribute('aria-label','Clear search text');clearText.title='Clear search text';
  function updateClearText(){clearText.hidden=!input.value || inputWrap.classList.contains('has-search-image');inputWrap.classList.toggle('has-search-text',!clearText.hidden);}
  clearText.addEventListener('click',()=>{input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();});
  input.addEventListener('input',updateClearText);input.addEventListener('pf-input-value',updateClearText);
  inputWrap.append(file, choose, clear, clearText, preview, imageNote);updateClearText();
  const options = element('div', '', 'research-settings');
  function selectField(label, entries) {
    const wrap = element('label', label + ' ', 'research-field');
    const select = element('select');
    for (const [value, name] of entries) {
      const option = element('option', name); option.value = value; select.append(option);
    }
    wrap.append(select);
    return { wrap, select };
  }
  const perPage = selectField('Items per page', [['6','6'],['12','12'],['24','24']]);
  perPage.select.value = '12';
  const maxResults = selectField('Maximum results', [['24','24'],['48','48'],['120','120'],['240','240'],['10000','Up to 10,000']]);
  maxResults.select.value = '120';
  options.append(perPage.wrap, maxResults.wrap);
  const tcg = element('section', '', 'research-tcg');
  const heading = element('h3', 'Trading card filters');
  const tcgFields = element('div', '', 'research-settings');
  const cardCategory = selectField('Card category', [['183454','CCG individual cards'],['261328','Sports trading card singles'],['183050','Non-sport trading card singles'],['custom','Custom category ID']]);
  const custom = element('input'); custom.type = 'text'; custom.inputMode = 'numeric'; custom.placeholder = 'Category ID'; custom.hidden = true;
  const cardType = selectField('Card condition', [['','Any card condition'],['2750','Graded'],['4000','Ungraded'],['3000','Used']]);
  const descriptorFields = element('div', '', 'research-settings');
  const policyNote = element('p', '', 'research-note'); policyNote.setAttribute('aria-live','polite');
  tcgFields.append(cardCategory.wrap, custom, cardType.wrap);
  const explanation = element('p', '', 'tcg-explanation');
  explanation.setAttribute('aria-live','polite');
  tcg.append(heading, tcgFields, descriptorFields, explanation, policyNote);
  tcg.hidden = true;
  form.insertBefore(advanced, form.querySelector('.search-footer'));
  const resetFilters=element('button','Reset filters','pf-filter-reset');resetFilters.type='button';
  const filterActions=element('div','','pf-filter-actions');filterActions.append(resetFilters);
  advanced.append(keywordFilters, tcg, options, filterActions);
  let imageData = '', imageVersion = 0, policyVersion = 0, requestVersion = 0;
  let descriptors = {}, descriptorSelects = {}, active = null, busy = false;
  const category = () => cardCategory.select.value === 'custom' ? custom.value.trim() : cardCategory.select.value;
  function updateFilterSummary(){
    const cards=researchMode==='tcg';
    const count=[cards?(cardCategory.select.value!=='183454'?cardCategory.select.value:''):categoryIdInput.value,
      cards?cardType.select.value:conditionFilter.value,minPriceInput.value,maxPriceInput.value,
      sortOrder.value!=='BEST_MATCH'?sortOrder.value:'',...(cards?Object.values(descriptorSelects).map(v=>v.value):[])].filter(Boolean).length;
    advanced.querySelector('summary').textContent='Advanced filters'+(cards?' · Trading cards':'')+(count?' ('+count+')':'');
    resetFilters.disabled=!count;
  }
  resetFilters.addEventListener('click',()=>{
    categoryIdInput.value='';conditionFilter.value='';minPriceInput.value='';maxPriceInput.value='';sortOrder.value='BEST_MATCH';
    cardCategory.select.value='183454';custom.value='';cardType.select.value='';
    void loadPolicy();updateFilterSummary();
  });
  advanced.addEventListener('input',updateFilterSummary);
  advanced.addEventListener('change',updateFilterSummary);
  function explainCondition() {
    const type = cardType.select.value;
    explanation.hidden = false;
    if (type === '2750') {
      const grader = descriptorSelects.grader?.selectedOptions[0]?.textContent || '';
      const grade = descriptorSelects.grade?.value;
      const shortName = grader.match(/\(([^)]+)\)$/)?.[1] || grader;
      explanation.textContent = shortName && grade
        ? shortName + ' ' + descriptorSelects.grade.selectedOptions[0].textContent + ' means the card received that grade from ' + shortName + '. Grades describe condition on the grader’s scale.'
        : 'Graded means a grading company has assessed the card. Choose a grader and a grade, for example PSA and 10.';
    } else if (type === '4000') {
      explanation.textContent = 'Ungraded (raw) means the card has no professional grade. Choose its condition, such as Near Mint, if available.';
    } else if (type === '3000') {
      explanation.textContent = 'Used searches cards listed as used. Check the listing photos and description for wear.';
    } else {
      explanation.textContent = 'Any card condition includes all available card conditions. Choose Graded or Ungraded to narrow your search.';
    }
  }
  async function loadPolicy() {
    const version = ++policyVersion;
    descriptorFields.replaceChildren(); descriptorSelects = {}; descriptors = {};
    explainCondition();updateFilterSummary();
    custom.hidden = cardCategory.select.value !== 'custom';
    if (researchMode !== 'tcg' || !cardType.select.value || cardType.select.value === '3000' || !/^\d{1,12}$/.test(category())) {
      policyNote.textContent = '';
      return;
    }
    policyNote.textContent = 'Loading eBay card conditions…';
    try {
      const response = await fetchTimed('/api/tcg-policy?' + new URLSearchParams({ market: marketplace.value, categoryId: category() }),{},15000);
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      if (version !== policyVersion) return;
      descriptors = data[cardType.select.value] || [];
      for (const d of descriptors) {
        const field = selectField(d.name, [['','Any'], ...d.values.map(v => [v.id,v.name])]);
        descriptorSelects[d.kind] = field.select;
        field.select.addEventListener('change', explainCondition);
        descriptorFields.append(field.wrap);
      }
      explainCondition();
      policyNote.textContent = descriptors.length ? 'Options supplied by eBay. Detailed filters may take longer.' : 'No subconditions available for this category and marketplace.';
    } catch (error) {
      if (version === policyVersion) policyNote.textContent = error.message || 'Could not load card conditions.';
    }
  }
  function switchMode(mode, remember = true) {
    researchMode = mode;
    const cards = mode === 'tcg';
    if (remember) {
      try { sessionStorage.setItem('pf-research-context', cards ? 'tcg' : 'all'); } catch {}
      document.dispatchEvent(new CustomEvent('pf-research-context', { detail: cards ? 'tcg' : 'all' }));
    }
    updateFilterSummary();updateSearchPlaceholder();
    allMode.setAttribute('aria-pressed', String(!cards));
    cardMode.setAttribute('aria-pressed', String(cards));
    tcg.hidden = !cards;
    categoryIdInput.closest('label').hidden = cards;
    conditionFilter.closest('label').hidden = cards;
    keywordFilters.hidden = detectSearchMode(input.value)==='listing';
    return loadPolicy();
  }
  allMode.addEventListener('click', () => switchMode('all'));
  cardMode.addEventListener('click', () => switchMode('tcg'));
  let savedResearchMode = 'all';
  try { savedResearchMode = sessionStorage.getItem('pf-research-context') === 'tcg' ? 'tcg' : 'all'; } catch {}
  switchMode(savedResearchMode, false);
  cardCategory.select.addEventListener('change', loadPolicy);
  cardType.select.addEventListener('change', loadPolicy);
  custom.addEventListener('change', loadPolicy);
  marketplace.addEventListener('change', loadPolicy);
  function clearImage() {
    ++imageVersion;
    imageData = ''; file.value = ''; preview.hidden = true; preview.removeAttribute('src'); clear.hidden = true;
    inputWrap.classList.remove('has-search-image', 'image-dragging');
    input.required = true; input.placeholder = 'Keyword, eBay link, or Item ID';
    imageNote.textContent = ''; choose.disabled = false;updateClearText();
  }
  async function selectImage(selected) {
    clearImage();
    const version = imageVersion;
    if (!selected) return;
    if (!['image/jpeg','image/png','image/webp'].includes(selected.type) || selected.size > 8 * 1024 * 1024) {
      imageNote.textContent = 'Choose a JPEG, PNG or WebP under 8 MB.'; return;
    }
    input.value = ''; updateClearText();input.required = false; input.placeholder = 'Loading image…';
    choose.disabled = true;
    const url = URL.createObjectURL(selected);
    try {
      const photo = new Image(); photo.src = url; await photo.decode();
      if (version !== imageVersion) return;
      const scale = Math.min(1, 1200 / Math.max(photo.naturalWidth, photo.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(photo,0,0,canvas.width,canvas.height);
      const data = canvas.toDataURL('image/jpeg', .8);
      imageData = data.split(',')[1]; preview.src = data; preview.hidden = false; clear.hidden = false;
      inputWrap.classList.add('has-search-image');
      input.placeholder = 'Image selected — click Search';
      imageNote.textContent = 'Image selected. Ready to search.';updateClearText();
      keywordFilters.hidden = false;
    } catch {
      if (version === imageVersion) { clearImage(); imageNote.textContent = 'Could not read this image.'; }
    } finally { URL.revokeObjectURL(url); if (version === imageVersion) choose.disabled = false; }
  }
  choose.addEventListener('click', () => file.click());
  file.addEventListener('change', () => { const selected = file.files[0]; if (selected) selectImage(selected); });
  clear.addEventListener('click', () => { clearImage(); setSearchMode(detectSearchMode(input.value)); input.focus(); });
  input.addEventListener('input', () => {
    if (imageData || !input.required) clearImage();
  });
  inputWrap.addEventListener('paste', event => {
    const image = [...(event.clipboardData?.items || [])].find(item => item.type.startsWith('image/'));
    if (image) { event.preventDefault(); selectImage(image.getAsFile()); }
  });
  const searchRow = input.closest('.search-row');
  searchRow.addEventListener('dragover', event => {
    if ([...(event.dataTransfer?.types || [])].includes('Files')) {
      event.preventDefault(); inputWrap.classList.add('image-dragging');
    }
  });
  searchRow.addEventListener('dragleave', event => {
    if (!searchRow.contains(event.relatedTarget)) inputWrap.classList.remove('image-dragging');
  });
  searchRow.addEventListener('drop', event => {
    inputWrap.classList.remove('image-dragging');
    const selected = event.dataTransfer?.files[0];
    if (selected) { event.preventDefault(); selectImage(selected); }
  });
  function normalizeTcgKeywordQuery(value) {
    return String(value || '').replace(/^share\s+(?=pok[eé]mon\b)/i, '').trim();
  }
  function prepareSearch(){if(!advanced.contains(options))advanced.insertBefore(options,filterActions);}
  function snapshot(market, image, query) {
    const params = new URLSearchParams({ market, sort: sortOrder.value, limit: perPage.select.value, cap: maxResults.select.value });
    const searchQuery = researchMode === 'tcg' ? normalizeTcgKeywordQuery(query) : query;
    if (searchQuery !== query) {input.value = searchQuery;updateClearText();}
    if (!image) params.set('q', searchQuery);
    if (researchMode === 'tcg') {
      if (!/^\d{1,12}$/.test(category())) throw Error('Enter a valid card category ID.');
      params.set('researchMode', 'tcg');
      params.set('categoryId', category());
      if (cardType.select.value) params.set('tcg', cardType.select.value);
      for (const [kind, select] of Object.entries(descriptorSelects)) if (select.value && cardType.select.value) params.set(kind, select.value);
    } else {
      if (categoryIdInput.value.trim()) params.set('categoryId', categoryIdInput.value.trim());
      if (conditionFilter.value) params.set('condition', conditionFilter.value);
    }
    if (minPriceInput.value) params.set('minPrice', minPriceInput.value);
    if (maxPriceInput.value) params.set('maxPrice', maxPriceInput.value);
    return { params, image, offsets: [0], pages: new Map(), pendingPages: new Map(), page: 0, cap: Number(maxResults.select.value), limit: Number(perPage.select.value) };
  }
  function isSubconditionSearch(state) {
    return ['grader','grade','cardCondition'].some(kind => state.params.has(kind));
  }
  async function getPage(state, pageIndex) {
    const continueCurrent = state.continuePageIndex === pageIndex;
    if (continueCurrent) state.continuePageIndex = null;
    const existing = state.pages.get(pageIndex) || null;
    if (existing && !continueCurrent) return existing;
    if (state.pendingPages.has(pageIndex)) return state.pendingPages.get(pageIndex);
    const work = (async () => {
      const isTcg = state.params.get('researchMode') === 'tcg';
      const previousCount = isTcg ? Array.from({length:pageIndex},(_,i)=>state.pages.get(i)?.items.length ?? state.limit).reduce((a,b)=>a+b,0) : pageIndex * state.limit;
      const target = Math.min(state.limit, state.cap - previousCount);
      let cursor = continueCurrent && existing ? existing.nextOffset : state.offsets[pageIndex];
      if (cursor == null || target <= (existing?.items?.length || 0)) return existing || { items: [], nextOffset: null };
      const collected = [...(continueCurrent ? existing?.items || [] : [])];
      const seen = new Set(isTcg ? [...state.pages.entries()].filter(([i])=>i<pageIndex || (continueCurrent && i===pageIndex)).flatMap(([,p])=>p.items.map(item=>String(item.browseId || item.id))) : []);
      let last = existing, failures = existing?.detailFailures || 0, marketStats = existing?.marketStats || null, marketMedian = existing?.marketMedian || null, medianUnavailableReason = existing?.medianUnavailableReason || null;
      let batchCount = 0, browseCalls = 0, oldestFetchedAt = existing?.dataFetchedAt || Infinity;
      // Strict TCG filters can yield very sparse matches. Allow enough upstream verification calls to collect the requested page before exposing a continuation page.
      // Restore the previous TCG per-page Browse API ceiling; do not trade pagination correctness for unbounded API usage.
      const pageCallBudget = 36;
      const deadline=AbortSignal.timeout(90000);
      const pageSignal=state.signal?AbortSignal.any([state.signal,deadline]):deadline;
      // Fill the user-facing page using multiple upstream batches, bounded to protect API quota.
      // Keep scanning filtered TCG candidates until the visible page is full, the upstream search is exhausted, or the API-call budget is reached. The old six-batch cap split a small set of exact matches across multiple UI pages.
      const maxBatches = isTcg ? 36 : Number.POSITIVE_INFINITY;
      do {
        batchCount++;
        const params = new URLSearchParams(state.params);
        params.set('offset', String(cursor));
        params.set('take', String(target - collected.length));
        const requestOptions = state.image ? {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: state.image })
        } : undefined;
        let response, batch, interrupted=false;
        // Render/eBay can briefly return gateway errors during long TCG scans.
        // Retry transient 502/503/504 and network failures with bounded backoff;
        // never retry 429 automatically because it may represent an API quota limit.
        for (let attempt = 0; ; attempt++) {
          try {
            state.signal?.throwIfAborted();
            response = await fetchTimed('/api/research?' + params, {...requestOptions,signal:pageSignal});
            browseCalls += Number(response.headers?.get('X-Browse-Calls') || 0) || 0;
            batch = await response.json().catch(error => {if(response.ok)throw error;return {};});
            if(response.ok&&!Array.isArray(batch.items))throw Error('Invalid search response from server.');
            if (isTcg && [502, 503, 504].includes(response.status) && !['LOCAL_DAILY_BUDGET','REQUEST_TIMEOUT','UPSTREAM_TIMEOUT','REQUEST_CANCELLED','SERVER_BUSY'].includes(batch.code) && !pageSignal.aborted && browseCalls < pageCallBudget && attempt < 3) {
              await new Promise(resolve => setTimeout(resolve, 800 * (2 ** attempt)));
              continue;
            }
            break;
          } catch (error) {
            state.signal?.throwIfAborted();
            if (!isTcg || attempt >= 3 || pageSignal.aborted || error.name==='TimeoutError') {
              if(last && isTcg){failures++;interrupted=true;break;}
              if (!last && pageIndex === 0 && !state.image) {
                const cached=await readPersistentResearchSnapshot(state);
                state.signal?.throwIfAborted();
                if(cached){state.pages.set(pageIndex,cached);return cached;}
              }
              throw error;
            }
            await new Promise(resolve => setTimeout(resolve, 800 * (2 ** attempt)));
          }
        }
        if(interrupted)break;
        state.signal?.throwIfAborted();
        if (!response.ok) {
          if (!last && ([429,502,503,504].includes(response.status) || batch.code === 'LOCAL_DAILY_BUDGET') && pageIndex === 0 && !state.image) {
            const cached = await readPersistentResearchSnapshot(state);
            state.signal?.throwIfAborted();
            if (cached) {
              state.pages.set(pageIndex, cached);
              return cached;
            }
          }
          if (last && isTcg && [429,502,503,504].includes(response.status)) {
            failures++;
            break;
          }
          throw Error(apiErrorMessage(batch, response));
        }
        last = batch;
        const fetchedAt=Number(response.headers?.get('X-Data-Fetched-At')||0);
        oldestFetchedAt=Math.min(oldestFetchedAt,fetchedAt>0&&fetchedAt<=Date.now()?fetchedAt:Date.now());
        if (last.marketStats) marketStats = last.marketStats;
        if (!marketMedian && last.marketMedian) marketMedian = last.marketMedian;
        if (!medianUnavailableReason && last.medianUnavailableReason) medianUnavailableReason = last.medianUnavailableReason;
        for (const item of last.items || []) {
          const key = String(item.browseId || item.id);
          if (isTcg && seen.has(key)) continue;
          seen.add(key);
          collected.push(item);
        }
        failures += last.detailFailures || 0;
        const next = last.nextOffset;
        cursor = next != null && next > cursor ? next : null;
      } while (collected.length < target && cursor != null && batchCount < maxBatches && (!isTcg || browseCalls < pageCallBudget) && !pageSignal.aborted);
      state.signal?.throwIfAborted();
      const result = {
        ...last, items: collected, nextOffset: cursor, detailFailures: failures, browseCalls, dataFetchedAt:Number.isFinite(oldestFetchedAt)?oldestFetchedAt:Date.now(),
        scanBudgetReached: isTcg && browseCalls >= pageCallBudget && cursor != null && collected.length < target,
        marketStats: marketStats || last.marketStats || null,
        marketMedian: marketMedian || last.marketMedian || null,
        medianUnavailableReason: marketStats?.reason || medianUnavailableReason || last.medianUnavailableReason,
      };
      // Never compare unlike products or card variants against one search median.
      state.pages.set(pageIndex, result);
      if (pageIndex === 0 && !state.image) await savePersistentResearchSnapshot(state, result);
      if (cursor != null && previousCount + collected.length < state.cap)
        state.offsets[pageIndex+1] = cursor;
      return result;
    })();
    state.pendingPages.set(pageIndex, work);
    try { return await work; } finally { state.pendingPages.delete(pageIndex); }
  }
  async function load(state, pageIndex, version) {
    const data = await getPage(state, pageIndex);
    if (version !== requestVersion || state.signal?.aborted) return;
    state.page = pageIndex;
    const items = data.items || [];
    if (data.marketStats?.identity || Array.isArray(data.marketStats?.groups)) {
      if (!state.marketStats || (data.marketStats.checkedAt || 0) >= (state.marketStats.checkedAt || 0)) state.marketStats = data.marketStats;
    }
    else if (pageIndex === 0) state.marketStats = data.marketStats || null;
    const marketStats = state.marketStats || data.marketStats || null;
    if (state.params.get('researchMode') === 'tcg' && Array.isArray(marketStats?.groups)) {
      const groupsById = new Map(marketStats.groups.flatMap(group => (group.itemIds || []).map(id=>[String(id),group])));
      for (const item of items) {
        const group = groupsById.get(String(item.browseId || item.id));
        if (group) item.marketComparison = { status: group.median.status, median: group.median, sampleSize: group.sampleSize, peerMedian: group.peerMedians?.[String(item.browseId || item.id)] || null, indicativePeerMedian: group.indicativePeerMedians?.[String(item.browseId || item.id)] || null, peerCount: group.peerCount, peerConfidence: group.peerConfidence };
      }
    }
    const resultHeader=element('div','','pf-result-heading');
    resultHeader.append(element('div',(data.cachedAt?'CACHED RESULTS':'SEARCH RESULTS')+' · '+items.length+' ITEMS','result-title'));
    const contextParts=[state.image?'Image search':state.params.get('q'),MARKET_OPTIONS.find(([id])=>id===state.params.get('market'))?.[1]||state.params.get('market'),state.params.get('researchMode')==='tcg'?'Trading Cards':'All products'].filter(Boolean);
    resultHeader.append(element('p',contextParts.join(' · '),'pf-result-context'));
    result.setAttribute('aria-label','Search results');
    result.replaceChildren(resultHeader);
    if (data.cachedAt) {
      const note = element('p', 'Cached search results · ' + quotaResetTime(data.cachedAt) + ' · Prices and availability may have changed. Not live market data.', 'research-note');
      note.setAttribute('role','status');
      result.append(note);
    }
    const summary = element('div', '', 'market-summary');
    let comparisonMedian = data.marketMedian || null;
    let comparableIds = null;
    let exactOnly = false;
    if (state.params.get('researchMode') === 'tcg') {
      const marketTitle=element('div','','pf-market-heading');
      marketTitle.append(
        element('strong','Market overview','market-section-heading'),
        element('span','Active listings only','pf-market-tag')
      );
      if (marketStats?.checkedAt) marketTitle.append(element('span','Updated '+formatTime(new Date(marketStats.checkedAt).toISOString()),'market-checked'));
      summary.append(marketTitle);
      const groups = Array.isArray(marketStats?.groups) ? marketStats.groups : [];
      const active = marketStats?.active || null;
      const activeMedian = active?.median;
      comparisonMedian = marketStats?.comparisonMedian || (activeMedian?.value ? activeMedian : null);
      comparableIds = new Set((marketStats?.comparisonItemIds || [
        marketStats?.anchorItemId,
        ...(active?.items || []).map(item => item.id),
      ]).filter(Boolean).map(String));
      exactOnly = Boolean(marketStats?.ready);
      if (groups.length) {
        for(const [label,status] of [['Raw / Ungraded','Ungraded'],['Graded','Graded'],['Other / Unknown','Other']]){
          const matching=groups.filter(g=>status==='Other'?!['Ungraded','Graded'].includes(g.identity?.gradingStatus):g.identity?.gradingStatus===status);
          if(!matching.length)continue;
          summary.append(element('strong',label+' · '+matching.length+' market groups','market-section-heading'));
          const grid=element('div','','pf-market-groups');for(const group of matching.slice(0,4))grid.append(renderMarketGroup(group));summary.append(grid);
          if(matching.length>4){const more=element('details','','pf-market-more');more.append(element('summary','View all '+matching.length+' market groups'));const rest=element('div','','pf-market-groups');for(const group of matching.slice(4))rest.append(renderMarketGroup(group));more.append(rest);summary.append(more);}
        }
        const exclusions=marketStats?.audit||[];if(exclusions.length){const audit=element('details','','pf-market-more');audit.append(element('summary','Excluded / unverified candidates ('+exclusions.length+(marketStats.coverage?.excluded>exclusions.length?'+':'')+')'));for(const e of exclusions)audit.append(element('p',(e.title||e.id)+' · '+(e.reason||'Not eligible'),'market-sample'));summary.append(audit);}

      } else {
        summary.append(element('span', englishMarketNote(marketStats?.reason || data.medianUnavailableReason, 'No sufficiently identified cards for an exact market median.'), 'note'));
        if (Array.isArray(marketStats?.missing) && marketStats.missing.length)
          summary.append(element('span', 'Missing details: ' + marketStats.missing.join(', '), 'note'));
      }
      const marketDetails=renderMarketDetails(marketStats,next=>{
        tcgNearThreshold=next;state.marketDetailsOpen=true;void load(state,pageIndex,version);
      },Boolean(state.marketDetailsOpen));
      marketDetails.addEventListener('toggle',()=>{state.marketDetailsOpen=marketDetails.open;});
      summary.append(marketDetails);
    } else {
      const median = data.marketMedian;
      if (median?.value) {
        summary.append(element('span', 'Search sample median (Active listings): ' + median.value + ' ' + median.currency, 'market-median'));
        summary.append(element('span','Keyword sample only — products may be different models. Not an exact market valuation.','note'));
        summary.append(element('span', 'Sample size: ' + median.sampleSize + ' listings · ' + marketConfidenceLabel(median.confidence), 'market-sample'));
        if (median.min != null && median.max != null)
          summary.append(element('span', 'Range: ' + median.min + '–' + median.max + ' ' + median.currency, 'market-range'));
      } else {
        summary.append(element('span', median ? 'Insufficient keyword sample: '+median.sampleSize+'/'+(median.minimumSampleSize||5)+' listings' : englishMarketNote(data.medianUnavailableReason, 'Search sample median unavailable.'), 'note'));
      }
    }
    if (summary.childElementCount) result.append(summary);
    if (!state.image) void showLocalPriceHistory(state,result,()=>version===requestVersion);
    if (items.length) {
      const grid=element('div','','similar-grid');
      renderDiscoveryCards(grid,items,'View details',comparisonMedian,comparableIds,exactOnly);
      result.append(grid);
    } else {
      const emptyMessage = data.nextOffset != null
        ? (state.params.get('researchMode') === 'tcg'
          ? 'No exact card matches on this page. Continue to the next page.'
          : 'No matching subconditions in this batch. Continue to the next page.')
        : 'No matching listings found.';
      result.append(element('div', emptyMessage, 'empty-result'));
    }
    if (state.params.get('researchMode') === 'tcg' && data.nextOffset != null && items.length < state.limit) result.append(element('p', data.scanBudgetReached ? 'API scan paused to save quota. Load more to continue filling this page.' : 'More candidates remain. Load more to continue filling this page.', 'research-note'));
    if (data.detailFailures) result.append(element('p', 'Some listing details could not be checked. Results may be incomplete.', 'research-note'));
    if (!data.cachedAt) result.append(makePagination(state, pageIndex, data, items));
    else prepareSearch();

    status.textContent = '';
  }
  function makePagination(state, pageIndex, data, items) {
    const nav = element('nav', '', 'research-pagination'); nav.setAttribute('aria-label','Search result pages');
    const pageButtons = element('div', '', 'research-page-buttons');
    const addPage = (label, target, disabled = false) => {
      const b = element('button', label, 'research-button'); b.type = 'button'; b.disabled = disabled;
      if (target === pageIndex && /^\d+$/.test(label)) b.setAttribute('aria-current','page');
      b.addEventListener('click', event => {
        if (target !== pageIndex) navigate(state, target, event.detail === 0);
      }); pageButtons.append(b);
    };
    addPage('← Previous', pageIndex - 1, pageIndex === 0);
    if (state.params.get('researchMode') === 'tcg' && items.length < state.limit && data.nextOffset != null) {
      const more = element('button', 'Load more', 'research-button research-load-more');
      more.type = 'button';
      more.addEventListener('click', () => continueCurrentPage(state, pageIndex));
      pageButtons.append(more);
    }
    const knownTotal = data.total == null ? null : Math.min(data.total, state.cap);
    if (knownTotal != null) {
      const count = Math.max(1, Math.ceil(knownTotal / state.limit));
      const first = Math.max(0, Math.min(pageIndex - 2, count - 5));
      for (let i = first; i < Math.min(count, first + 5); i++) {
        state.offsets[i] = i * state.limit; addPage(String(i + 1), i);
      }
    } else {
      // Filtered pages have no reliable total. Only link offsets already discovered
      // from eBay, including the next page when it is available.
      const count = Math.max(pageIndex + 1, ...[...state.pages.entries()].filter(([,p]) => p.items.length).map(([i]) => i+1));
      const first = Math.max(0, Math.min(pageIndex - 2, count - 5));
      for (let i = first; i < Math.min(count, first + 5); i++) {
        if (state.offsets[i] != null) addPage(String(i + 1), i);
      }
    }
    const canNext = knownTotal == null
      ? state.offsets[pageIndex+1] != null && (state.params.get('researchMode') === 'tcg' ? items.length >= state.limit : ((pageIndex+1)*state.limit < state.cap && (!state.pages.has(pageIndex+1) || state.pages.get(pageIndex+1).items.length > 0)))
      : data.nextOffset != null && (pageIndex+1)*state.limit < knownTotal;
    addPage('Next →', pageIndex + 1, !canNext);
    const countText = element('div', knownTotal == null ? 'Page ' + (pageIndex + 1) + ' · filtered results' :
      (items.length ? 'Showing ' + (pageIndex * state.limit + 1) + '–' + (pageIndex * state.limit + items.length) : 'Showing 0') + ' of ' + knownTotal.toLocaleString('en-US') + ' listings', 'research-page-count');
    nav.append(pageButtons, options, countText);
    return nav;
  }
  async function prefetchPages(state, pageIndex, version) {
    // Scan only the immediately following TCG page in the background so the market
    // accumulator includes later-page listings without requiring manual clicks.
    if (state.params.get('researchMode') !== 'tcg' || state.prefetchingPages) return;
    state.prefetchingPages = true;
    const currentNav = result.querySelector('.research-pagination');
    const note = element('span', 'Collecting price samples from the next page…', 'research-loading-label');
    note.setAttribute('role','status');
    if (state.offsets[pageIndex+1] != null) currentNav?.append(note);
    let marketUpdated = false;
    try {
      for (let i = pageIndex + 1; i <= pageIndex + 1; i++) {
        if (version !== requestVersion || state.offsets[i] == null || i*state.limit >= state.cap) break;
        try {
          const next = await getPage(state, i);
          if (version !== requestVersion) break;
          if (next.marketStats?.checkedAt &&
              next.marketStats.checkedAt >= (state.marketStats?.checkedAt || 0)) {
            state.marketStats = next.marketStats;
            marketUpdated = true;
          }
          const current = state.pages.get(pageIndex);
          const nav = result.querySelector('.research-pagination');
          if (nav && current) nav.replaceWith(makePagination(state, pageIndex, current, current.items));
          if (!next.items.length) break;
        } catch {
          // Keep current results usable; the user can still navigate and retry.
          break;
        }
      }
      // Re-render the visible page with the newest cross-page market groups.
      if (marketUpdated && version === requestVersion) await load(state, pageIndex, version);
    } finally {
      note.remove();
      state.prefetchingPages = false;
    }
  }
  function updatePageSize() {
    if (!active || busy || !options.isConnected) return;
    if (!active.image) {
      search(input.value.trim(), marketplace.value);
      return;
    }
    active.limit = Number(perPage.select.value); active.cap = Number(maxResults.select.value);
    active.params.set('limit', String(active.limit)); active.params.set('cap', String(active.cap));
    active.offsets = [0]; active.pages.clear(); active.pendingPages.clear();
    navigate(active, 0);
  }
  perPage.select.addEventListener('change', updatePageSize);
  maxResults.select.addEventListener('change', updatePageSize);
  async function navigate(state, pageIndex, keyboard = false) {
    if (busy || pageIndex < 0 || state.offsets[pageIndex] == null) return;
    if (!state.image) saveNavigationScroll();
    const controller=beginSearchTask();state.signal=controller.signal;
    busy = true; const version = ++requestVersion; status.textContent = 'Loading results…';
    const nav = result.querySelector('.research-pagination');
    const buttons = [...(nav?.querySelectorAll('.research-button') || [])].map(b => [b, b.disabled]);
    let feedback;
    if (nav) {
      nav.classList.add('is-loading'); nav.setAttribute('aria-busy', 'true');
      buttons.forEach(([b]) => { b.disabled = true; });
      feedback = element('span', 'Loading page…', 'research-loading-label');
      feedback.setAttribute('role', 'status'); nav.append(feedback);
    }
    try {
      await load(state, pageIndex, version);
      if (version === requestVersion) {
        if (!state.image) writePageEntry(state, pageIndex);
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        result.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
        if (keyboard) {
          const heading = result.querySelector('.result-title');
          if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
        }
      }
    }
    catch (error) {
      if (version === requestVersion) {
        if(controller.signal.aborted)delete status.dataset.error;else status.dataset.error=''; status.textContent = controller.signal.aborted?'Search cancelled.':searchFailure(error);
        if (feedback) { feedback.textContent = 'Could not load page. Try again.'; feedback.classList.add('is-error'); }
      }
    }
    finally {
      endSearchTask(controller);busy = false;
      nav?.classList.remove('is-loading'); nav?.removeAttribute('aria-busy');
      buttons.forEach(([b, disabled]) => { b.disabled = disabled; });
      if (feedback && !feedback.classList.contains('is-error')) feedback.remove();
    }
  }
  async function continueCurrentPage(state, pageIndex) {
    if (busy) return;
    const controller=beginSearchTask();state.signal=controller.signal;
    busy=true;const version=++requestVersion;
    const nav=result.querySelector('.research-pagination');
    const buttons=[...(nav?.querySelectorAll('.research-button')||[])];
    buttons.forEach(button=>button.disabled=true);
    nav?.classList.add('is-loading');nav?.setAttribute('aria-busy','true');
    status.textContent='Loading more results…';
    try {
      state.continuePageIndex=pageIndex;
      await load(state,pageIndex,version);
      if(version===requestVersion&&!state.image)writePageEntry(state,pageIndex,true);
    } catch(error) {
      if(version===requestVersion){if(controller.signal.aborted)delete status.dataset.error;else status.dataset.error='';status.textContent=controller.signal.aborted?'Search cancelled.':searchFailure(error);}
    } finally {
      endSearchTask(controller);busy=false;
      const currentNav=result.querySelector('.research-pagination');
      currentNav?.classList.remove('is-loading');currentNav?.removeAttribute('aria-busy');
    }
  }
  function writePageEntry(state, index, replace = false) {
    const url = new URL(location.href);
    if (index) url.searchParams.set('p', String(index + 1)); else url.searchParams.delete('p');
    const offset = state.offsets[index] ?? 0;
    if (index && offset !== index * state.limit) url.searchParams.set('offset', String(offset));
    else url.searchParams.delete('offset');
    const id = replace ? navigationEntry : (globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random());
    const entry = { ...window.history.state, [navigationKey]: id, pfSearchPage: { median: state.median, offsets: [...state.offsets] } };
    window.history[replace ? 'replaceState' : 'pushState'](entry, '', url);
    navigationEntry = id;
  }
  async function restorePage(entry) {
    if (!active || active.image) return;
    const params = new URLSearchParams(location.search);
    const index = Math.max(0, Math.min(Math.ceil(active.cap / active.limit) - 1, (Number.parseInt(params.get('p'), 10) || 1) - 1));
    const saved = entry?.pfSearchPage;
    if (saved?.median) active.median = saved.median;
    if (Array.isArray(saved?.offsets)) active.offsets = [...saved.offsets];
    const offset = Number(params.get('offset') ?? index * active.limit);
    if (Number.isInteger(offset) && offset >= 0 && offset < 10000) active.offsets[index] = offset;
    for (let i = 0; i < index; i++) if (active.offsets[i] == null) active.offsets[i] = i * active.limit;
    const version = ++requestVersion;
    await load(active, index, version);
  }
  async function start(market, image, query, signal) {
    const version = ++requestVersion;
    active = snapshot(market, image, query);active.signal=signal;
    delete status.dataset.error;
    const saved = window.history.state?.pfSearchPage;
    if (saved?.median) active.median = saved.median;
    await load(active, 0, version);
    if (version !== requestVersion || image || signal?.aborted) return;
    const index = Math.max(0, Math.min(Math.ceil(active.cap / active.limit) - 1, (Number.parseInt(new URLSearchParams(location.search).get('p'), 10) || 1) - 1));
    if (index && !active.pages.get(0)?.cachedAt) await restorePage(window.history.state);
    writePageEntry(active, active.page, true);
    if (active.params.get('researchMode') === 'tcg') void prefetchPages(active, active.page, version);
  }
  form.addEventListener('submit', async event => {
    if (!imageData) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (button.disabled) return;
    prepareSearch();
    const controller=beginSearchTask();
    button.disabled = true; searchButtonLabel.textContent = 'Searching…';
    result.hidden = false; result.replaceChildren(); similarSection.hidden = true; status.textContent = 'Searching eBay by image…';
    try { await start(marketplace.value, imageData, '',controller.signal); }
    catch (error) { if(controller.signal.aborted)delete status.dataset.error;else status.dataset.error=''; status.textContent = controller.signal.aborted?'Search cancelled.':searchFailure(error); }
    finally { endSearchTask(controller);button.disabled = false; searchButtonLabel.textContent = 'Search'; }
  }, true);
  function navigationFilters() {
    const params = new URLSearchParams();
    if (researchMode === 'tcg') {
      params.set('mode', 'tcg');
      if (cardCategory.select.value !== '183454') params.set('category', cardCategory.select.value);
      if (custom.value) params.set('custom', custom.value);
      if (cardType.select.value) params.set('type', cardType.select.value);
      for (const [kind, select] of Object.entries(descriptorSelects)) if (select.value) params.set('d_' + kind, select.value);
    } else {
      params.set('mode','all');
      if (categoryIdInput.value) params.set('categoryId', categoryIdInput.value);
      if (conditionFilter.value) params.set('condition', conditionFilter.value);
    }
    if (sortOrder.value !== 'BEST_MATCH') params.set('sort', sortOrder.value);
    if (minPriceInput.value) params.set('minPrice', minPriceInput.value);
    if (maxPriceInput.value) params.set('maxPrice', maxPriceInput.value);
    if (perPage.select.value !== '12') params.set('limit', perPage.select.value);
    if (maxResults.select.value !== '120') params.set('cap', maxResults.select.value);
    return params.toString();
  }
  async function restoreNavigationFilters(value) {
    if (!value || value.length > 1500) return;
    const params = new URLSearchParams(value);
    const setSelect = (select, key) => {
      const v = params.get(key);
      if (v != null && [...select.options].some(option => option.value === v)) select.value = v;
    };
    setSelect(sortOrder, 'sort'); setSelect(perPage.select, 'limit'); setSelect(maxResults.select, 'cap');
    minPriceInput.value = params.get('minPrice') || ''; maxPriceInput.value = params.get('maxPrice') || '';
    if (params.get('mode') === 'tcg') {
      setSelect(cardCategory.select, 'category'); custom.value = params.get('custom') || '';
      setSelect(cardType.select, 'type'); await switchMode('tcg');
      for (const [kind, select] of Object.entries(descriptorSelects)) setSelect(select, 'd_' + kind);
      explainCondition();updateFilterSummary();
    } else {
      if(params.get('mode')==='all')switchMode('all');
      setSelect(conditionFilter, 'condition'); categoryIdInput.value = params.get('categoryId') || '';updateFilterSummary();
    }
  }
  return { clearImage, prepareSearch, navigationFilters, restoreNavigationFilters, restorePage, categoryId: () => category(), runKeyword: (query, market,signal) => start(market, '', query,signal) };
}

// Listing wording can flag custom cards, but cannot authenticate a physical card.
function classifyCardListing(title, aspects = []) {
  const text = [title, ...aspects.filter(a => /^(parallel|variety|features|card type)$/i.test(a.name || '')).map(a => a.value)].join(' ');
  if (/\b(custom(?:\s+made|\s+art|\s+card)?|proxy|replica|reproduction|unofficial|fake|counterfeit|fan[ -]?made)\b/i.test(text)) {
    return 'custom';
  }
  if (/\b(reprint|metal|lot|bundle|mystery|assorted|choose your|pick your|digital|proxy)\b/i.test(text)) return 'uncertain';
  return 'review';
}

function isMultiCardListing(title, aspects = []) {
  const text = String(title || '');
  const splitValues = value => (Array.isArray(value) ? value : [value])
    .flatMap(entry => String(entry ?? '').split(/[,;|]/))
    .map(entry => entry.trim()).filter(Boolean);
  const characters = aspects.filter(a => /^character$/i.test(a?.name || ''))
    .flatMap(a => splitValues(a.value));
  const namedCards = aspects.filter(a => /^card name$/i.test(a?.name || ''))
    .flatMap(a => splitValues(a.value));
  const titleSignals = /\b(?:lot of|bundle of|collection of|assorted|various sets?|multiple cards?|complete\s+\d+|set of \d+|\d+\s+(?:cards|trading cards))\b|\+\s*\d+\b/i.test(text);
  return titleSignals || characters.length > 1 || namedCards.length > 1;
}

// Card research uses active Browse listings and explicitly labelled user-recorded sales.
function buildCardResearchPanel() {
  const panel = element('section', '', 'card-research');
  panel.id = 'card-research-panel';
  panel.setAttribute('aria-label', 'Trading card research');
  panel.append(element('h2', 'Trading card research'));
  const style = element('style');
  style.textContent = `
    .feature-tabs:has([data-feature-page="cards"]){grid-template-columns:repeat(5,minmax(0,1fr))}
    .discovery-actions .analyze-card-link,.listing-footer-actions .analyze-card-link{background:var(--lime,#d5fb18)!important;color:#202319!important;border:1px solid #b9d512!important;font-weight:700;text-decoration:none}
    .listing-footer-actions .analyze-card-link{display:inline-flex;align-items:center;justify-content:center;min-height:38px;padding:0 14px;border-radius:4px;font-size:13px}
    .card-research{max-width:1296px;margin:0 auto;color:#20211e!important}
    .card-research>h2{font-size:clamp(22px,2.3vw,30px);font-weight:700;letter-spacing:-.025em;color:#20211e!important;margin:0 0 16px}
    .card-research .cr-section{background:#fbfbf8;border:1px solid #d9dad5;border-radius:6px;padding:clamp(16px,2vw,26px);margin:0 0 16px;box-shadow:0 4px 14px #25261b0a}
    .card-research .cr-section h3{font-size:19px;font-weight:700;letter-spacing:-.015em;color:#20211e!important;margin:0 0 14px}
    .card-research p,.card-research small{color:#575c54!important;line-height:1.5}
    .card-research .cr-fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
    .card-research .cr-section:first-of-type>.cr-fields{grid-template-columns:1fr}
    .card-research label{display:grid;gap:5px;font-size:13px;font-weight:600;color:#353831!important}
    .card-research input,.card-research select{width:100%;min-width:0;height:44px;padding:8px 11px;border:1px solid #c8cbc2;border-radius:4px;background:#fff!important;color:#20211e!important;font:inherit;font-size:15px;box-sizing:border-box}
    .card-research input::placeholder{color:#73776e;opacity:1}
    .card-research button{min-height:42px;padding:9px 16px;border:1px solid #c8cbc2;border-radius:4px;background:#fbfbf8;color:#252720;font-size:14px;font-weight:600;cursor:pointer}
    .card-research button.cr-primary{background:var(--lime,#d5fb18);border-color:#c5e211;color:#202319;font-weight:700}
    .card-research button.cr-primary:hover,.listing-footer-actions .analyze-card-link:hover{background:#e1ff47!important}
    .card-research button:disabled{opacity:.6;cursor:wait}
    .card-research input:focus,.card-research select:focus,.card-research button:focus-visible{outline:2px solid #728300;outline-offset:2px}
    .card-research .cr-exchange:not([hidden]),.cost-rate-panel:not([hidden]){padding:12px;margin:12px 0;border:1px solid #c8cbc2;border-radius:6px;background:#f1f2e6}
    .card-research .cr-exchange[hidden],.card-research .cr-exchange [hidden],.cost-rate-panel[hidden]{display:none!important}
    .card-research .cr-actions{display:flex;gap:10px;flex-wrap:wrap;margin:12px 0}
    .card-research p:empty{display:none}
    .card-research .cr-edit-details{margin-top:16px;border-top:1px solid #dedfd8;padding:14px 0 0}
    .card-research .cr-edit-details>strong{font-size:14px;color:#33362e!important}
    .card-research .cr-edit-details .cr-fields{margin-top:10px}
    .card-research .cr-lot-choice{margin-top:12px;max-width:520px}
    .card-research .cr-lot-choice[hidden]{display:none!important}
    .card-research .cr-overview:not([hidden]){display:flex;gap:16px;align-items:center;padding:12px;background:#f1f2ed;border:1px solid #d9dad5;border-radius:4px;margin:14px 0}
    .card-research .cr-overview img{width:76px;height:104px;object-fit:contain;background:#e6e7e1}
    .card-research .cr-overview-text{display:grid;gap:4px}
    .card-research .cr-overview-text small{letter-spacing:.09em;font-size:10px;font-weight:700}
    .card-research .cr-overview-text strong{color:#20211e!important;font-size:16px}
    .card-research .cr-listed-price{color:#394600;font-weight:700;font-size:19px}
    .card-research .cr-output{margin-top:12px;overflow-wrap:anywhere}
    .card-research .cr-grade-grid,.card-research .cr-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0;border:1px solid #d9dad5;border-radius:4px;overflow:hidden;background:#f4f5ef}
    .card-research .cr-grade-tile,.card-research .cr-metric{padding:14px;display:grid;gap:4px;min-width:0;border-right:1px solid #d9dad5;background:transparent}
    .card-research .cr-grade-tile:last-child,.card-research .cr-metric:last-child{border-right:0}
    .card-research .cr-grade-tile small,.card-research .cr-metric small{font-size:13px;font-weight:700}
    .card-research .cr-grade-tile strong,.card-research .cr-metric strong{font-size:clamp(19px,2vw,26px);color:#20211e!important;letter-spacing:-.025em}
    .card-research .cr-grade-tile span{font-size:12px;color:#62665e}
    .card-research .cr-metrics{grid-template-columns:repeat(4,minmax(0,1fr));margin-top:16px}
    .card-research .cr-metric:nth-child(n+3){background:#eef1dc}
    .card-research .cr-metrics[data-loss="true"] .cr-metric:nth-child(n+3){background:#fff0f0}
    .card-research .cr-metrics[data-loss="true"] .cr-metric:nth-child(n+3) strong{color:#a33131!important}
    .card-research .cr-output details{margin:9px 0;border-top:1px solid #dedfd8;padding:10px 0}
    .card-research summary{cursor:pointer;color:#353831;font-weight:600}
    .card-research a{color:#576a00!important;text-decoration:underline}
    .card-research .cr-warning{border-left:3px solid #9aab3b;padding:8px 12px;background:#f1f2e6;color:#484e32!important;font-size:13px}
    .card-research .cr-identity-notice{margin:16px 0 0;padding:14px 18px;border:1px solid #e5d297;border-left:5px solid #b88a16;border-radius:6px;background:#fff7df;color:#614600!important;font-size:15px;line-height:1.5}
    .card-research .cr-identity-notice strong{display:block;font-size:17px;font-weight:700;color:inherit;margin-bottom:3px}
    .card-research .cr-identity-notice[data-kind="custom"]{border-color:#efb4b4;border-left-color:#dc2626;background:#fdecec;color:#991b1b!important}
    .card-research .cr-identity-notice[data-kind="review"],.card-research .cr-identity-notice[data-kind="manual"]{border-color:#d9dad5;border-left-color:#87917c;background:#f1f2ed;color:#454b40!important}
    .card-research .cr-confirm:not([hidden]){display:flex;align-items:center;gap:8px;margin:10px 0}
    .card-research .cr-confirm input{width:18px;height:18px;flex:none}
    .card-research .cr-confirm[hidden]{display:none!important}
    @media(max-width:850px){.card-research .cr-fields,.card-research .cr-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.card-research .cr-metric:nth-child(2){border-right:0}}
    @media(max-width:700px){.feature-tabs:has([data-feature-page="cards"]){grid-template-columns:repeat(2,minmax(0,1fr))}.card-research .cr-grade-grid{grid-template-columns:1fr}.card-research .cr-grade-tile{border-right:0;border-bottom:1px solid #d9dad5}.card-research .cr-grade-tile:last-child{border-bottom:0}.card-research .cr-section{padding:15px}}
    @media(max-width:420px){.card-research .cr-fields{grid-template-columns:1fr}}
  `;
  document.head.append(style);
  const makeSection = title => { const s=element('section','','cr-section'); s.append(element('h3',title)); panel.append(s); return s; };
  function field(parent, label, type='text', placeholder='', value='') {
    const wrap=element('label',label); const input=element('input'); input.type=type;
    input.placeholder=placeholder; input.value=value;
    if(type==='number'){input.min='0';input.step='0.01';}
    wrap.append(input);parent.append(wrap);return input;
  }
  function select(parent,label,values) {
    const wrap=element('label',label), input=element('select');
    for(const value of values){const o=element('option',value);o.value=value;input.append(o);}
    wrap.append(input);parent.append(wrap);return input;
  }
  function action(parent,label,fn,primary=false){
    const b=element('button',label,primary?'cr-primary':'');b.type='button';b.addEventListener('click',fn);parent.append(b);return b;
  }
  const identity=makeSection('1 · Card identification');
  const lookupFields=element('div','','cr-fields');identity.append(lookupFields);
  const listingInput=field(lookupFields,'eBay listing URL or Item ID','text','https://www.ebay.com/itm/…');
  const lookupActions=element('div','','cr-actions');identity.append(lookupActions);
  const lookupStatus=element('p');lookupStatus.setAttribute('aria-live','polite');identity.append(lookupStatus);
  const overview=element('div','','cr-overview');overview.hidden=true;identity.append(overview);
  let lookupVersion=0,autoPurchaseValue='',selectedBrowseId='',lookupController;
  const lookupButton=action(lookupActions,'Analyze card',()=>analyzeListing(),true);
  async function analyzeListing(){
    const inputValue=listingInput.value.trim(),version=++lookupVersion;
    if(!inputValue){lookupStatus.textContent='Enter an eBay URL or Item ID.';return;}
    lookupController?.abort();const controller=new AbortController();lookupController=controller;
    lookupButton.disabled=true;lookupStatus.textContent='Loading listing details…';
    try{
      const params=new URLSearchParams({input:inputValue,market:marketplace.value});
      if(selectedBrowseId)params.set('browseId',selectedBrowseId);
      const response=await fetchTimed('/api/listing?'+params,{signal:controller.signal});
      const data=await response.json();if(!response.ok)throw Error(data.error||'Listing lookup failed');
      if(version!==lookupVersion)return;
      overview.replaceChildren();
      const imageUrl=secureUrl(data.image);
      if(imageUrl){const photo=element('img');photo.src=imageUrl;photo.alt=data.title||'Card listing';overview.append(photo);}
      const overviewText=element('div','','cr-overview-text');
      overviewText.append(element('small','EBAY LISTING'),element('strong',data.title||'Card listing'));
      if(data.price)overviewText.append(element('span',data.price.value+' '+data.price.currency,'cr-listed-price'));
      overview.append(overviewText);overview.hidden=false;
      const parsed=data.tcgIdentity||{};
      multiCardListing=Boolean(parsed.listingType&&parsed.listingType!=='Single card');
      listingClassification=parsed.listingType==='Non-genuine / custom'?'custom':multiCardListing||parsed.conflicts?.length?'uncertain':'review';
      cardNameAmbiguous=!parsed.cardName;lotSelectionConfirmed=!multiCardListing;lotCardPicker.hidden=true;lotCardSelect.replaceChildren();
      updateIdentityNotice();
      name.value=parsed.cardName||'';set.value=parsed.set||'';number.value=parsed.number||'';game.value=parsed.game||'';
      for(const [k,input] of Object.entries(identityExtras))input.value=parsed[k]||'';
      if(parsed.language&&![...language.options].some(o=>o.value===parsed.language)){const option=element('option',parsed.language);option.value=parsed.language;language.append(option);}
      language.value=parsed.language||'';variant.value=parsed.variant||'';rawCondition.value=parsed.cardCondition||'';
      cardCategory.value=({'183050':'Non-sport trading card singles','261328':'Sports trading card singles','183454':'CCG individual cards'})[String(data.categoryId)]||'';
      const detected=parsed.gradingStatus==='Graded'?[null,parsed.grader,parsed.grade]:null;
      if(parsed.conflicts?.length)overviewText.append(element('span','Unverified: '+parsed.conflicts.join('; '),'cr-warning'));
      const price=Number(data.price?.value),listedCurrency=data.price?.currency;
      if(autoPurchaseValue&&buy.value===autoPurchaseValue){buy.value='';autoPurchaseValue='';}
      if(Number.isFinite(price)&&price>0&&(!buy.value||buy.value===autoPurchaseValue)){
        const otherMoney=[inbound,sell,fixed,outbound,extra].some(i=>i.value!==''&&Number(i.value)!==0);
        if(listedCurrency&&(!otherMoney||currency.value===listedCurrency)){
          if(![...currency.options].some(o=>o.value===listedCurrency)){
            const option=element('option',listedCurrency);option.value=listedCurrency;currency.append(option);
          }
          currency.value=listedCurrency;activeCurrency=listedCurrency;pendingCurrency='';ratePanel.hidden=true;
          buy.value=String(price);autoPurchaseValue=buy.value;
        }
      }
      lookupStatus.textContent=multiCardListing
        ?'Multiple-card listing detected. Choose one exact card and enter its card number to compare grades.'
        :detected?'Detected grade: '+detected[1].toUpperCase()+' '+detected[2]:'';
      refresh();
      if(valid()&&listingClassification==='review'&&!multiCardListing)gradeOut.replaceChildren(element('p','Card identified. Select Search grade prices to compare exact listings.'));
      else if(multiCardListing)gradeOut.replaceChildren(element('p','This listing contains multiple cards. Choose one card and complete its exact card name, set/expansion, and card number. Complete the remaining identity fields, then select Search grade prices.','cr-warning'));
      else if(listingClassification!=='custom')gradeOut.replaceChildren(element('p','Exact-match comparison requires Card name, Set / expansion, Card number, Language, Variant / print and Card category. Complete any missing fields before searching.'));
    }catch(error){if(version===lookupVersion)lookupStatus.textContent=error.message;}
    finally{if(version===lookupVersion)lookupButton.disabled=false;}
  }
  listingInput.addEventListener('input',()=>{
    selectedBrowseId='';
    overview.hidden=true;
    listingClassification='manual';cardNameAmbiguous=false;multiCardListing=false;lotSelectionConfirmed=false;
    lotCardPicker.hidden=true;lotCardSelect.replaceChildren();
    updateIdentityNotice();
    name.value='';set.value='';number.value='';variant.value='';rawCondition.value='';
    refresh();
    lookupStatus.textContent='';
    ++lookupVersion;lookupController?.abort();lookupButton.disabled=false;
  });
  const incoming = new URLSearchParams(location.search);
  const incomingId = incoming.get('cardItem'), incomingMarket = incoming.get('market');
  if (incoming.get('page') === 'cards' && /^\d{9,15}$/.test(incomingId || '')) {
    if ([...marketplace.options].some(option => option.value === incomingMarket)) marketplace.value = incomingMarket;
    listingInput.value = incomingId;
    const browseId=incoming.get('browseId')||'';
    if(/^v1\|\d{9,15}\|\d{1,20}$/.test(browseId)&&browseId.split('|')[1]===incomingId)selectedBrowseId=browseId;
    setTimeout(analyzeListing, 0);
  }
  const editDetails=element('div','','cr-edit-details');identity.append(editDetails);
  editDetails.append(element('strong','Card details'));
  const fields=element('div','','cr-fields');editDetails.append(fields);
  const name=field(fields,'Card name','text','Enter exact card name');
  const set=field(fields,'Set / expansion','text','e.g. Base Set');
  const number=field(fields,'Card number','text','e.g. 4/102');
  const language=select(fields,'Language',['','English','Japanese','Korean','Chinese','German','French','Spanish','Italian','Portuguese','Thai','Dutch','Russian','Other']);
  const game=field(fields,'TCG game','text','e.g. Pokémon');
  const identityExtras={};for(const [key,label] of Object.entries({setCode:'Set code',rarity:'Rarity',finish:'Finish',edition:'Edition',printing:'Printing / release',promotionalStatus:'Promo status',specialAttributes:'Special attributes'}))identityExtras[key]=field(fields,label,'text','Unknown');
  const variant=field(fields,'Variant / print','text','Holo, 1st edition, etc.');
  const rawCondition=field(fields,'Raw card condition','text','e.g. Near Mint or Better');
  const cardCategory=select(fields,'Card category',['CCG individual cards','Sports trading card singles','Non-sport trading card singles','']);
  const currency=select(fields,'Currency',['USD','THB','GBP','EUR','AUD','CAD']);
  let listingClassification='manual',cardNameAmbiguous=false,multiCardListing=false,lotSelectionConfirmed=false;
  const identityNotice=element('div','','cr-identity-notice');identityNotice.setAttribute('aria-live','polite');
  identityNotice.tabIndex=-1;
  editDetails.append(identityNotice);
  const lotCardPicker=element('label','Choose a card to compare','cr-lot-choice');
  const lotCardSelect=element('select');lotCardPicker.append(lotCardSelect);editDetails.append(lotCardPicker);
  lotCardPicker.hidden=true;
  function updateIdentityNotice(){
    const custom=listingClassification==='custom';
    const ambiguous=listingClassification==='uncertain'&&cardNameAmbiguous;
    identityNotice.dataset.kind=listingClassification;
    identityNotice.hidden=!(custom||ambiguous||multiCardListing);
    if(custom){
      identityNotice.replaceChildren(element('strong','⚠ Custom / Replica detected'),element('span','This listing may be a custom or replica card. PSA price comparison is disabled for this listing.'));
    }else if(multiCardListing){
      identityNotice.replaceChildren(element('strong','⚠ Multiple-card listing detected'),element('span','This listing appears to contain more than one card. Choose the exact card to compare, then complete its card name, set/expansion, and card number. Use a single-card listing to compare prices.'));
    }else if(ambiguous){
      identityNotice.replaceChildren(element('strong','⚠ Multiple characters detected'),element('span','eBay lists several Pokémon characters for this item. Card name was left blank because the exact card cannot be identified from this listing. Enter the specific card name manually.'));
    }else{
      identityNotice.replaceChildren();
    }
  }
  updateIdentityNotice();
  let activeCurrency=currency.value, pendingCurrency='';
  const exchangeRates=new Map();
  function exchangeRate(from,to,seen=new Set()){
    if(from===to)return 1;
    if(seen.has(from))return null;
    seen.add(from);
    for(const [pair,rate] of exchangeRates){
      const [a,b]=pair.split(':');
      const next=a===from?[b,rate]:b===from?[a,1/rate]:null;
      if(!next||seen.has(next[0]))continue;
      const rest=exchangeRate(next[0],to,new Set(seen));
      if(rest!=null)return next[1]*rest;
    }
    return null;
  }
  const ratePanel=element('div','','cr-exchange');identity.append(ratePanel);
  const rateLabel=element('label'),rateInput=element('input');
  rateInput.type='number';rateInput.min='0.000001';rateInput.step='any';rateInput.placeholder='Enter exchange rate';
  rateLabel.append(rateInput);
  const rateTitle=element('p');ratePanel.append(rateTitle,rateLabel);
  const rateApply=action(ratePanel,'Apply exchange rate',()=>{
    const rate=Number(rateInput.value);
    if(!pendingCurrency||!Number.isFinite(rate)||rate<=0){rateInput.setCustomValidity('Enter a positive exchange rate.');rateInput.reportValidity();return;}
    const from=activeCurrency,to=pendingCurrency;
    exchangeRates.delete(to+':'+from);exchangeRates.set(from+':'+to,rate);
    for(const field of [buy,inbound,sell,fixed,outbound,extra]){
      if(field.value!==''&&Number.isFinite(Number(field.value)))field.value=String(Math.round(Number(field.value)*rate*100)/100);
    }
    activeCurrency=to;currency.value=to;pendingCurrency='';
    rateLabel.hidden=true;rateApply.hidden=true;rateCancel.hidden=true;
    rateTitle.textContent='Manual rate applied '+formatTime(new Date().toISOString())+': 1 '+from+' = '+rate+' '+to+'.';
    autoPurchaseValue='';refresh();
  });
  const rateCancel=action(ratePanel,'Cancel',()=>{pendingCurrency='';currency.value=activeCurrency;ratePanel.hidden=true;});
  rateInput.addEventListener('input',()=>rateInput.setCustomValidity(''));
  ratePanel.hidden=true;
  currency.addEventListener('change',()=>{
    const target=currency.value;
    if(target===activeCurrency)return;
    currency.value=activeCurrency;pendingCurrency=target;
    rateTitle.textContent='Enter the rate for 1 '+activeCurrency+' in '+target+'. Existing amounts will be converted.';
    rateInput.value=String(exchangeRate(activeCurrency,target)??'');
    rateInput.setCustomValidity('');rateLabel.hidden=false;rateApply.hidden=false;rateCancel.hidden=false;ratePanel.hidden=false;rateInput.focus();
  });
  const identifyStatus=element('p','','cr-warning'); identifyStatus.hidden=true; identity.append(identifyStatus);
  const key=()=>JSON.stringify([name.value,set.value,number.value,language.value,variant.value,rawCondition.value,cardCategory.value,currency.value,listingClassification,game.value,...Object.values(identityExtras).map(f=>f.value),marketplace.value].map(v=>v.trim().toLowerCase()));
  const valid=()=>[name,set,number,language,variant,cardCategory].every(x=>String(x.value||'').trim());
  const money=n=>n==null?'—':Number(n).toFixed(2)+' '+currency.value;
  const metric=(parent,label,value)=>{const box=element('div','','cr-metric');box.append(element('small',label),element('strong',String(value)));parent.append(box);};
  const grade=makeSection('2 · Grade comparison');
  const gradeActions=element('div','','cr-actions');grade.append(gradeActions);
  const gradeInputs=element('div','','cr-fields');grade.append(gradeInputs);
  const comparisonGrader=select(gradeInputs,'Grading company',['PSA','BGS','CGC','SGC','ACE','TAG','BVG','CSG','GMA','HGA','KSA','PCG','AGS']);
  const gradeA=select(gradeInputs,'Grade A',['9','9.5','10','8.5','8','7','6','5','4','3','2','1']);const gradeB=select(gradeInputs,'Grade B',['10','9.5','9','8.5','8','7','6','5','4','3','2','1']);
  const gradeDesignation=field(gradeInputs,'Grade designation (optional)','text','e.g. Black Label');
  const gradeOut=element('div','','cr-output');gradeOut.setAttribute('aria-live','polite');grade.append(gradeOut);
  let gradeController;
  const marketButton=action(gradeActions,'Search grade prices',async()=>{
    if(listingClassification==='custom'||multiCardListing){identifyStatus.hidden=false;identifyStatus.textContent='Select an individual genuine card before market comparison.';identityNotice.focus();return;}
    if(!valid()){
      identifyStatus.hidden=false;
      identifyStatus.textContent='Complete Card name, Set, Card number, Language, Variant / print and Card category before searching.';
      name.focus();return;
    }
    gradeController?.abort();
    const controller=new AbortController();gradeController=controller;
    identifyStatus.hidden=true;marketButton.disabled=true;gradeOut.replaceChildren(element('p','Searching exact active card listings…'));
    const requestKey=key()+JSON.stringify([comparisonGrader.value,gradeA.value,gradeB.value,gradeDesignation.value]),selectedCurrency=activeCurrency,market=marketplace.value;
    const marketCurrency=({EBAY_US:'USD',EBAY_GB:'GBP',EBAY_DE:'EUR',EBAY_AU:'AUD',EBAY_CA:'CAD',EBAY_FR:'EUR',EBAY_IT:'EUR',EBAY_ES:'EUR'})[market]||selectedCurrency;
    const categoryId=({'CCG individual cards':'183454','Sports trading card singles':'261328','Non-sport trading card singles':'183050'})[cardCategory.value];
    const identity={cardName:name.value.trim(),set:set.value.trim(),number:number.value.trim(),language:language.value.trim(),variant:variant.value.trim()};
    const groups=[{label:'Raw',group:'raw',rawCondition:rawCondition.value.trim()},...[...new Set([gradeA.value,gradeB.value])].map(g=>({label:comparisonGrader.value+' '+g,group:'graded',grader:comparisonGrader.value,grade:g}))];
    const results=[];
    let blockedMarketError='';
    for(const group of groups){
      if(blockedMarketError){results.push({...group,ready:false,reason:blockedMarketError});continue;}
      try{
        if(group.group==='raw'&&!group.rawCondition){
          results.push({...group,ready:false,reason:'Enter the exact raw-card condition to compare Raw listings.'});
          continue;
        }
        const q=new URLSearchParams({
          market,categoryId,cardName:identity.cardName,set:identity.set,number:identity.number,
          language:identity.language,variant:identity.variant,gradeGroup:group.group,currency:marketCurrency
        });
        if(game.value.trim())q.set('game',game.value.trim());
        for(const [k,f] of Object.entries(identityExtras))if(f.value.trim())q.set(k,f.value.trim());
        if(group.group==='graded'&&gradeDesignation.value.trim())q.set('gradeDesignation',gradeDesignation.value.trim());
        const sourceId=listingInput.value.match(/(?:^|\/itm\/(?:[^/]+\/)?)(\d{9,15})/i)?.[1]||(/^(\d{9,15})$/.test(listingInput.value.trim())?listingInput.value.trim():'');
        if(sourceId)q.set('excludeId',selectedBrowseId||sourceId);
        if(group.group==='raw')q.set('rawCondition',group.rawCondition);
        else{q.set('grader',group.grader);q.set('grade',group.grade);}
        const response=await fetchTimed('/api/card-market?'+q,{signal:controller.signal});
        const data=await response.json();
        if(!response.ok)throw Object.assign(Error(apiErrorMessage(data,response)),{status:response.status,code:data.code});
        results.push({...group,...data});
      }catch(error){
        if(controller.signal.aborted)return;
        results.push({...group,ready:false,reason:error.message});
        if(error.status===429||['LOCAL_DAILY_BUDGET','REQUEST_TIMEOUT','UPSTREAM_TIMEOUT','SERVER_BUSY'].includes(error.code)||error.name==='TimeoutError') blockedMarketError=searchFailure(error);
      }
      if(controller.signal.aborted)return;
      if(key()+JSON.stringify([comparisonGrader.value,gradeA.value,gradeB.value,gradeDesignation.value])!==requestKey){
        gradeOut.replaceChildren(element('p','Card details changed. Search again.'));
        marketButton.disabled=false;return;
      }
    }
    gradeOut.replaceChildren();
    gradeOut.append(element('p','Exact Match Only · Sampled active asking prices (excluding shipping and identified auctions). 1–4 exact listings show an indicative median only (very low confidence); verified sold prices are unavailable. Grade, language, variant and condition are kept separate.','cr-warning'));
    const comparison=element('div','','cr-grade-grid');
    const displayAmount=item=>{
      const value=Number(item?.price?.value),code=item?.price?.currency||'';
      const rate=exchangeRate(code,selectedCurrency);
      return Number.isFinite(value)&&rate!=null?money(value*rate):item?.price?.value+' '+code;
    };
    const displayMedian=median=>{
      const value=median?.value||median?.indicativeValue;
      if(!value)return 'No verified sample';
      const rate=exchangeRate(median.currency,selectedCurrency);
      return (median.value?'':'Indicative · ')+(rate!=null?money(Number(value)*rate):value+' '+median.currency);
    };
    for(const group of results){
      const tile=element('article','','cr-grade-tile');
      const activeMedian=group.active?.median;
      tile.append(element('small',group.label));
      tile.append(element('strong',displayMedian(activeMedian)));
      tile.append(element('span',group.reason||(activeMedian ? (activeMedian.sampleSize||0)+' exact active matches · '+marketConfidenceLabel(activeMedian.confidence) : 'Identity incomplete')));
      if(group.active?.searchedCandidates!=null) tile.append(element('span','Screened '+group.active.searchedCandidates+' candidates across '+group.active.queryCount+' query variants'));
      if(group.active?.uncheckedByBudget>0) tile.append(element('span',group.active.uncheckedByBudget+' candidates not verified due to API budget; sample is incomplete.'));
      comparison.append(tile);
    }
    gradeOut.append(comparison);
    for(const group of results){
      const details=element('details');
      details.append(element('summary',group.label+' · verified active listings'));
      if(group.reason)details.append(element('p',group.reason));
      if(group.groups?.length>1){for(const g of group.groups){const id=g.identity||{};details.append(element('p',[id.game,id.cardName,id.set,id.number,id.language,id.variant,id.edition,id.printing,id.gradeDesignation].filter(Boolean).join(' · ')+' — '+displayMedian(g.median)+' · n='+g.median.sampleSize));for(const item of g.items||[]){const link=element('a',item.title||'Active listing');const url=secureUrl(item.link);if(url){link.href=url;link.target='_blank';link.rel='noopener noreferrer';}const line=element('p');line.append(link,document.createTextNode(' · '+displayAmount(item)));details.append(line);}}}
      else if(group.active?.available){
        details.append(element('p','Active Listings · '+(group.active.items?.length||0)+' exact matches'));
        if(!group.active.items?.length)details.append(element('p','No active listings passed every exact-match rule.'));
        for(const item of group.active.items||[]){
          const row=element('p');const link=element('a',item.title||'Active listing');
          const url=secureUrl(item.link);if(url){link.href=url;link.target='_blank';link.rel='noopener noreferrer';}
          row.append(link,document.createTextNode(' · '+displayAmount(item)));details.append(row);
        }
      }
      gradeOut.append(details);
    }
    marketButton.disabled=false;
  },true);
  const profit=makeSection('3 · Profit & ROI calculator');
  const pf=element('div','','cr-fields');profit.append(pf);
  const buy=field(pf,'Purchase price','number','0.00'), inbound=field(pf,'Purchase shipping / costs','number','0.00');
  const sell=field(pf,'Expected sale price','number','0.00'), fee=field(pf,'Selling fee (%)','number','0');
  fee.max='100';const fixed=field(pf,'Fixed selling fees','number','0.00'), outbound=field(pf,'Shipping to buyer','number','0.00');
  const extra=field(pf,'Other costs (grading, tax etc.)','number','0.00');
  buy.addEventListener('input',()=>{autoPurchaseValue='';});
  const profitOut=element('div','','cr-metrics');profit.append(profitOut);
  function calculate(){
    profitOut.replaceChildren();
    if(sell.value===''){
      metric(profitOut,'Total investment',money(Number(buy.value)+Number(inbound.value)+Number(extra.value)));
      metric(profitOut,'Selling costs','—');metric(profitOut,'Estimated profit','—');metric(profitOut,'ROI','—');
      profitOut.dataset.loss='false';return;
    }
    const inputs=[buy,inbound,sell,fee,fixed,outbound,extra];
    if(inputs.some(i=>i.value!==''&&(!Number.isFinite(Number(i.value))||Number(i.value)<0))||Number(fee.value)>100){
      profitOut.append(element('p','Enter nonnegative amounts and a fee from 0 to 100%.'));return;
    }
    const cost=Number(buy.value)+Number(inbound.value)+Number(extra.value);
    const revenue=Number(sell.value),fees=revenue*Number(fee.value)/100+Number(fixed.value)+Number(outbound.value);
    const net=revenue-fees-cost;
    profitOut.dataset.loss=String(net<0);
    metric(profitOut,'Total investment',money(cost));metric(profitOut,'Selling costs',money(fees));
    metric(profitOut,'Estimated profit',money(net));metric(profitOut,'ROI',cost>0?(net/cost*100).toFixed(2)+'%':'—');
  }
  pf.addEventListener('input',calculate);
  const refresh=()=>{gradeController?.abort();marketButton.disabled=false;identifyStatus.hidden=true;gradeOut.replaceChildren();calculate();};
  gradeInputs.addEventListener('change',refresh);marketplace.addEventListener('change',refresh);
  lotCardSelect.addEventListener('change',()=>{
    if(!lotCardSelect.value)return;
    name.value=lotCardSelect.value;
    lotSelectionConfirmed=true;
    refresh();
    if(valid())gradeOut.replaceChildren(element('p','Select Search grade prices to compare exact listings.'));
  });
  identity.addEventListener('input',event=>{
    if(multiCardListing&&(event.target===name||event.target===number))lotSelectionConfirmed=true;
    refresh();
  });
  identity.addEventListener('change',event=>{
    refresh();
    if(valid()&&(!multiCardListing||lotSelectionConfirmed))gradeOut.replaceChildren(element('p','Select Search grade prices to compare exact listings.'));
  });
  calculate();
  return panel;
}

// Restore explicit hand-offs from result cards in this browser tab.
{
  const page = new URLSearchParams(location.search);
  compareInputGrid.addEventListener('input', event => {
    const row = event.target.closest('.compare-input-row');
    if (row) delete row.dataset.browseId;
  });
  compareInputGrid.addEventListener('change', event => {
    const row = event.target.closest('.compare-input-row');
    if (row) delete row.dataset.browseId;
  });
  if (page.get('page') === 'compare' && compareSelection.length) {
    if (compareSelection.length === 3 && compareSlotCount < 3) compareAddButton.click();
    const rows = [...compareInputGrid.querySelectorAll('.compare-input-row')];
    compareSelection.slice(0, 3).forEach((item, index) => {
      if (!rows[index] || !/^\d{9,15}$/.test(item.id || '')) return;
      rows[index].querySelector('[data-compare-input]').value = item.id;
      const market = rows[index].querySelector('[data-compare-market]');
      if ([...market.options].some(o => o.value === item.market)) market.value = item.market;
      if (item.browseId) rows[index].dataset.browseId = item.browseId;
    });
    if (compareSelection.length >= 2) compareForm.requestSubmit();
  } else if (page.get('page') === 'cost' && page.get('fromListing') === '1') {
    const item = readToolSession(COST_TRANSFER_KEY, null);
    if (item?.price) fillCostFromListing(item);
    window.history.replaceState(window.history.state, '', '/?page=cost');
  } else if (compareSelection.length) updateCompareTray();
}

// Suggest matching live eBay listing titles, with a local recent-search fallback.
{
  const key = 'pf-keyword-suggestions-v2';
  const RECENT_SEARCH_LIMIT = 50;
  const SUGGESTION_LIMIT = 8;
  const normalize = value => String(value || '').normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');
  const valid = value => value.length >= 2 && value.length <= 120 && !/https?:|www\.|ebay\.[a-z]|^\d{9,15}$/i.test(value);
  let recent = [];
  try {
    const stored = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(stored)) recent = stored.filter(v => v && typeof v.value === 'string' && valid(v.value)).slice(0,RECENT_SEARCH_LIMIT);
  } catch {}
  const wrap = input.closest('.input-wrap');
  const popup = element('div', '', 'pf-suggest');
  popup.hidden = true;
  const list = element('ul', '', 'pf-suggest-list');
  list.id = 'pf-suggestion-list'; list.setAttribute('role','listbox');
  list.setAttribute('aria-label','Search suggestions');
  popup.append(list); document.body.append(popup);
  input.setAttribute('autocomplete','off'); form.setAttribute('autocomplete','off');
  input.setAttribute('role','combobox'); input.setAttribute('aria-autocomplete','list');
  input.setAttribute('aria-controls',list.id); input.setAttribute('aria-expanded','false');
  let options = [], active = -1;
  function positionPopup() {
    if (popup.hidden) return;
    const rect = input.getBoundingClientRect(), gap = 5, margin = 8;
    const below = window.innerHeight - rect.bottom - gap - margin;
    const above = rect.top - gap - margin, flip = below < 150 && above > below;
    popup.style.left = Math.max(margin, rect.left) + 'px';
    popup.style.width = Math.min(rect.width, window.innerWidth - Math.max(margin, rect.left) - margin) + 'px';
    list.style.maxHeight = Math.min(360, Math.max(60, flip ? above : below)) + 'px';
    popup.style.top = flip ? 'auto' : (rect.bottom + gap) + 'px';
    popup.style.bottom = flip ? (window.innerHeight - rect.top + gap) + 'px' : 'auto';
  }
  window.addEventListener('resize',positionPopup);
  window.addEventListener('scroll',positionPopup,true);
  function close() {
    popup.hidden = true; active = -1;
    input.setAttribute('aria-expanded','false'); input.removeAttribute('aria-activedescendant');
  }
  function highlight(index) {
    active = index;
    [...list.children].forEach((row,i) => {
      row.setAttribute('aria-selected',String(i === index));
      row.classList.toggle('is-active',i === index);
    });
    if (index >= 0) {
      input.setAttribute('aria-activedescendant',list.children[index].id);
      list.children[index].scrollIntoView({block:'nearest'});
    } else input.removeAttribute('aria-activedescendant');
  }
  function pick(index) {
    if (!options[index]) return;
    input.value = options[index].value;
    input.dispatchEvent(new Event('input',{bubbles:true}));
    close(); input.focus();
  }
  function show(items) {
    const seen = new Set();
    options = items.filter(item => {
      const value = normalize(item.value);
      if (!value || seen.has(value)) return false;
      seen.add(value); return true;
    }).slice(0,SUGGESTION_LIMIT);
    list.replaceChildren(); active = -1; input.removeAttribute('aria-activedescendant');
    options.forEach((item,index) => {
      const row = element('li','','pf-suggest-option');
      row.id = 'pf-suggestion-' + index; row.setAttribute('role','option'); row.setAttribute('aria-selected','false');
      const icon = element('span',item.recent ? '◷' : '⌕','pf-suggest-icon'); icon.setAttribute('aria-hidden','true');
      const copy = element('span','','pf-suggest-copy');
      copy.append(element('span',item.value,'pf-suggest-name'),element('small',item.category,'pf-suggest-category'));
      row.append(icon,copy);
      row.addEventListener('mousedown',event => event.preventDefault());
      row.addEventListener('click',() => pick(index));
      list.append(row);
    });
    popup.hidden = !options.length;
    input.setAttribute('aria-expanded',String(!!options.length));
    positionPopup();
  }
  function renderSuggestions() {
    close();
    const query = input.value.trim(), normalized = normalize(query);
    if (wrap.classList.contains('has-search-image')) return;
    if (!query) {
      show(recent.map(item => ({value:item.value,category:'Recent search',recent:true}))); return;
    }
    if (!valid(query)) return;
    const historyMatches = recent.filter(item => normalize(item.value).includes(normalized))
      .map(item => ({value:item.value,category:'Recent search',recent:true}));
    // Suggestions are local only; typing must never consume a Browse API call.
    show([...historyMatches,{value:query,category:'Use this search'}]);
  }
  input.addEventListener('input',renderSuggestions);
  input.addEventListener('focus',renderSuggestions);
  input.addEventListener('blur',close);
  document.addEventListener('pf-research-context',() => { if (document.activeElement === input) renderSuggestions(); else close(); });
  marketplace.addEventListener('change',() => { if (document.activeElement === input) renderSuggestions(); else close(); });
  input.addEventListener('keydown',event => {
    if (event.isComposing) return;
    if (event.key === 'Escape') { if (!popup.hidden) { event.preventDefault(); close(); } return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (popup.hidden) renderSuggestions();
      if (popup.hidden) return;
      event.preventDefault();
      highlight(event.key === 'ArrowDown' ? (active + 1) % options.length : (active <= 0 ? options.length - 1 : active - 1));
    } else if (event.key === 'Enter' && !popup.hidden && active >= 0) {
      event.preventDefault(); pick(active);
    }
  });
  document.addEventListener('pointerdown',event => { if (!wrap.contains(event.target) && !popup.contains(event.target)) close(); });
  form.addEventListener('submit',() => {
    const value = input.value.trim();
    if (valid(value)) {
      recent = [{value,scope:researchMode === 'tcg' ? 'tcg' : ''},...recent.filter(old => normalize(old.value) !== normalize(value))].slice(0,RECENT_SEARCH_LIMIT);
      try { localStorage.setItem(key,JSON.stringify(recent)); } catch {}
    }
    close();
  },true);
  wrap.querySelector('.unified-image-choose')?.addEventListener('click',close);
  wrap.addEventListener('drop',close);
  wrap.addEventListener('paste',event => {
    if ([...(event.clipboardData?.items || [])].some(item => item.type.startsWith('image/'))) close();
  });
  const style = document.createElement('style');
  style.textContent = `
    .unified-search { overflow:visible!important }
    .pf-suggest[hidden] { display:none!important }
    .pf-suggest { position:fixed; z-index:10000; box-sizing:border-box; background:#fff; color:#20262d; border:1px solid #c6ced6; border-radius:10px; box-shadow:0 12px 30px #17202d30; overflow:hidden; animation:pfSuggestIn .14s ease-out }
    .pf-suggest-list { list-style:none; margin:0; padding:5px; max-height:min(360px,55vh); overflow-y:auto }
    .pf-suggest-option { display:flex; align-items:center; gap:12px; padding:9px 12px; border-radius:6px; cursor:pointer; text-align:left; line-height:1.3; transition:background .12s ease }
    .pf-suggest-option:hover,.pf-suggest-option.is-active { background:#edf2d3 }
    .pf-suggest-icon { font-size:21px; line-height:1; color:#596570; width:20px; text-align:center; flex:none }
    .pf-suggest-copy { display:grid; gap:2px; min-width:0 }
    .pf-suggest-name { font-size:14px; font-weight:600; color:#20262d; overflow-wrap:anywhere }
    .pf-suggest-category { color:#596570; font-size:11px; font-weight:400 }
    @keyframes pfSuggestIn { from { opacity:0; transform:translateY(-4px) } to { opacity:1; transform:translateY(0) } }
    @media(prefers-reduced-motion:reduce) { .pf-suggest,.pf-suggest-option { animation:none; transition:none } }
  `;
  document.head.append(style);
}

// Preserve scroll per browser entry, including pages restored from the back/forward cache.
const navigationKey = 'pf-navigation-entry';
const navigationScrollKey = 'pf-navigation-scroll:';
let navigationEntry = window.history.state?.[navigationKey];
if (!navigationEntry) {
  navigationEntry = globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random();
  window.history.replaceState({ ...window.history.state, [navigationKey]: navigationEntry }, '', location.href);
}
if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
function saveNavigationScroll() {
  try { sessionStorage.setItem(navigationScrollKey + navigationEntry, JSON.stringify([window.scrollX, window.scrollY])); } catch {}
}
function restoreNavigationScroll() {
  try {
    const position = JSON.parse(sessionStorage.getItem(navigationScrollKey + navigationEntry) || 'null');
    if (Array.isArray(position)) window.scrollTo({ left: position[0], top: position[1], behavior: 'instant' });
  } catch {}
}
function clearPageLoading() {
  const overlay = document.getElementById('pf-page-loading');
  if (overlay) overlay.hidden = true;
  if(!activeSearchTask){button.disabled = false;searchButtonLabel.textContent = 'Search';}
}
window.addEventListener('pagehide',()=>{saveNavigationScroll();activeSearchTask?.abort();});
window.addEventListener('pageshow', event => {
  clearPageLoading();
  if (event.persisted) requestAnimationFrame(restoreNavigationScroll);
});
let scrollFrame = 0;
window.addEventListener('scroll', () => {
  if (!scrollFrame) scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; saveNavigationScroll(); });
}, { passive: true });
async function restoreSearchEntry() {
  const params = new URLSearchParams(location.search);
  const query = params.get('q');
  if (params.get('page') === 'search' && query) {
    const market = params.get('market') || 'EBAY_US';
    if ([...marketplace.options].some(option => option.value === market)) marketplace.value = market;
    await researchUI.restoreNavigationFilters(params.get('filters'));
    await executeSearch(query, marketplace.value, params.get('browseId') || '');
  }
  requestAnimationFrame(restoreNavigationScroll);
}
window.addEventListener('popstate', async event => {
  if (!event.state?.[navigationKey]) return;
  navigationEntry = event.state[navigationKey];
  const params = new URLSearchParams(location.search);
  if (params.get('page') === 'search' && params.has('q')) {
    try { await researchUI.restorePage(event.state); } catch (error) { status.textContent = error.message; }
    requestAnimationFrame(restoreNavigationScroll);
  }
});
setupQuotaMonitor();
restoreSearchEntry();
