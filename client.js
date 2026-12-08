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
const HISTORY_KEY = 'ebay-listing-lookup-history-v1';
const HISTORY_LIMIT = 8;
const MARKET_OPTIONS = [
  ['EBAY_US', 'United States · EBAY_US'], ['EBAY_GB', 'United Kingdom · EBAY_GB'],
  ['EBAY_DE', 'Germany · EBAY_DE'], ['EBAY_AU', 'Australia · EBAY_AU'],
  ['EBAY_CA', 'Canada · EBAY_CA'], ['EBAY_FR', 'France · EBAY_FR'],
  ['EBAY_IT', 'Italy · EBAY_IT'], ['EBAY_ES', 'Spain · EBAY_ES'],
];
let history = readHistory();
let compareSlotCount = 2;
let searchMode = 'listing';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null && text !== '') node.textContent = text;
  if (className) node.className = className;
  return node;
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
  try { return new Intl.DateTimeFormat('th-TH', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)); }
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
    run.title = 'ค้นหารายการนี้อีกครั้ง';
    run.append(element('span', item.title || ('Item ' + item.id), 'history-name'));
    const meta = element('span', '', 'history-meta');
    meta.append(element('span', formatTime(item.searchedAt)));
    meta.append(element('span', money(item.price), 'history-price'));
    run.append(meta);
    const remove = element('button', '×', 'history-remove');
    remove.type = 'button';
    remove.dataset.removeIndex = String(index);
    remove.setAttribute('aria-label', 'ลบออกจากประวัติ');
    row.append(run, remove);
    historyList.append(row);
  }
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
  const toolbar = element('div', '', 'result-toolbar');
  toolbar.append(element('span', 'LISTING DETAILS', 'result-title'));
  const actions = element('div', '', 'result-actions');
  actions.append(element('span', 'Checked ' + formatTime(new Date().toISOString()), 'result-time'));
  const copyId = element('button', 'Copy item ID', 'action-button');
  copyId.type = 'button'; copyId.dataset.copyId = item.id ?? '';
  actions.append(copyId); toolbar.append(actions);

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
  for (const [label, value] of [
    ['Condition', item.condition], ['Seller', item.seller],
    ['Seller feedback', item.feedback == null ? '' : item.feedback + '%'],
    ['Item location', item.location], ['Shipping', money(item.shipping)],
    ['Estimated quantity sold', item.soldQuantity == null ? '' : item.soldQuantity.toLocaleString()],
  ]) if (value) fields.append(element('dt', label), element('dd', value));
  details.append(fields);
  if (item.vehicleFitment?.length) {
    const fitment = element('section', '', 'fitment-panel');
    fitment.append(element('strong', 'Vehicle fitment from eBay listing'));
    for (const field of item.vehicleFitment) fitment.append(element('span', field.name + ': ' + field.value, 'fitment-chip'));
    details.append(fitment);
  } else if (isVehicleListing(item)) details.append(element('p', 'Vehicle fitment details are not provided by this eBay listing.', 'fitment-unavailable'));
  if (item.description) details.append(element('p', item.description, 'listing-description'));
  const footer = element('div', '', 'listing-footer');
  footer.append(element('span', 'Source: eBay Browse API', 'listing-source'));
  const link = secureUrl(item.link);
  if (link) {
    const visit = element('a', 'Open on eBay ↗', 'open-ebay');
    visit.href = link; visit.target = '_blank'; visit.rel = 'noopener noreferrer'; footer.append(visit);
  }
  details.append(footer); card.append(details); result.replaceChildren(toolbar, card);
}

function setSearchMode(mode) {
  searchMode = mode;
  const keyword = mode === 'keyword';
  for (const tab of searchModes) {
    const active = tab.dataset.searchMode === mode;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  }
  searchHeading.textContent = keyword ? 'Search eBay products' : 'Find an eBay listing';
  searchDescription.textContent = keyword ? 'Search by product name or keywords' : 'Search by product URL or item number';
  searchInputLabel.textContent = keyword ? 'Product name or keywords' : 'Product link or Item ID';
  input.placeholder = keyword ? 'e.g. Toyota Hilux grille' : 'วางลิงก์ eBay หรือ Item ID';
  input.setAttribute('aria-label', keyword ? 'ชื่อสินค้าหรือคำค้น eBay' : 'ลิงก์หรือหมายเลขสินค้า eBay');
  searchButtonLabel.textContent = keyword ? 'Search products' : 'Search listing';
  searchHint.textContent = keyword ? 'ค้นหาได้ด้วยชื่อสินค้า เลือกหมวดหมู่ สภาพ ช่วงราคา และการเรียงได้' : 'รองรับลิงก์ที่มี /itm/ และหมายเลข Item ID';
  marketNote.textContent = keyword ? 'ใช้ค้นหาใน Marketplace นี้' : 'มีผลเมื่อกรอก Item ID อย่างเดียว';
  keywordFilters.hidden = !keyword;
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
    if (item.soldQuantity != null) metrics.append(element('span', 'Est. sold ' + Number(item.soldQuantity).toLocaleString(), 'sales-badge'));
    else metrics.append(element('span', 'Sales data unavailable', 'sales-badge unavailable'));
    const itemPrice = Number(item.price?.value), medianPrice = Number(marketMedian?.value);
    if (Number.isFinite(itemPrice) && Number.isFinite(medianPrice) && item.price?.currency === marketMedian.currency && medianPrice > 0) {
      const delta = itemPrice - medianPrice;
      const pct = Math.abs(delta / medianPrice * 100);
      const label = delta === 0 ? 'At market median' : (delta < 0 ? '−' : '+') + Math.abs(delta).toFixed(2) + ' (' + pct.toFixed(1) + '%) vs median';
      metrics.append(element('span', label, 'market-delta ' + (delta < 0 ? 'below' : delta > 0 ? 'above' : 'at')));
    }
    copy.append(metrics);
    if (item.vehicleFitment?.length) {
      const fitmentText = item.vehicleFitment.map(field => field.name + ': ' + field.value).join(' · ');
      copy.append(element('p', 'Compatible vehicle data: ' + fitmentText, 'fitment-summary'));
    } else if (isVehicleListing(item)) copy.append(element('p', 'Vehicle fitment details unavailable', 'fitment-unavailable'));
    const meta = [item.condition, item.seller].filter(Boolean).join(' · ');
    if (meta) copy.append(element('p', meta, 'discovery-meta'));
    const actions = element('div', '', 'discovery-actions');
    const link = secureUrl(item.link);
    if (link) {
      const open = element('a', 'Open on eBay ↗'); open.href = link; open.target = '_blank'; open.rel = 'noopener noreferrer'; actions.append(open);
    }
    if (item.id) {
      const view = element('button', actionLabel); view.type = 'button';
      view.dataset.openListing = item.id; view.dataset.market = item.market || marketplace.value;
      actions.append(view);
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
  similarStatus.textContent = 'กำลังค้นหารายการใกล้เคียง…';
  delete similarStatus.dataset.error;
  try {
    const params = new URLSearchParams({ q: (item.title || '').slice(0, 120), market: item.market || marketplace.value, exclude: item.id || '' });
    if (item.categoryId) params.set('categoryId', item.categoryId);
    const data = await fetchKeywordResults(params, '/api/similar');
    const items = data.items || [];
    renderDiscoveryCards(similarResults, items, 'View details', data.marketMedian);
    renderMarketSummary(data.marketMedian, item.price);
    similarStatus.textContent = items.length ? 'ราคากลางคำนวณจากราคาเสนอขายปัจจุบันของรายการใกล้เคียง ' + (data.marketMedian?.sampleSize || 0) + ' รายการ; ไม่ใช่ราคาปิดการขาย' : 'ยังไม่พบรายการใกล้เคียงใน Marketplace นี้';
  } catch (error) {
    similarStatus.dataset.error = '';
    similarStatus.textContent = error.message || 'ค้นหารายการใกล้เคียงไม่สำเร็จ';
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
  input.value = inputValue; button.disabled = true; searchButtonLabel.textContent = 'Searching…';
  result.replaceChildren(); similarSection.hidden = true; delete status.dataset.error;
  status.textContent = searchMode === 'keyword' ? 'กำลังค้นหาสินค้าบน eBay…' : 'กำลังดึงข้อมูลรายการจาก eBay…';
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
        status.textContent = 'พบ ' + items.length + ' รายการใน ' + requestedMarket;
      } else {
        result.append(element('div', 'No matching listings found', 'empty-result'));
        status.textContent = 'ไม่พบสินค้า ลองเปลี่ยนคำค้นหรือ Marketplace';
      }
    } else {
      const data = await fetchListing(inputValue, requestedMarket);
      render(data); status.textContent = '';
      await saveHistory(data, inputValue);
      loadSimilar(data);
    }
  } catch (error) {
    status.dataset.error = ''; status.textContent = error.message || 'ดึงข้อมูลไม่สำเร็จ ลองตรวจลิงก์หรือหมายเลขสินค้า';
  } finally { button.disabled = false; searchButtonLabel.textContent = searchMode === 'keyword' ? 'Search products' : 'Search listing'; }
}

for (const tab of searchModes) tab.addEventListener('click', () => setSearchMode(tab.dataset.searchMode));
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
  compareResult.hidden = true; compareStatus.textContent = 'กำลังดึงข้อมูลสินค้าจาก eBay…';
  delete compareStatus.dataset.error;
  try {
    const items = await Promise.all(queries.map(query => fetchListing(query.input, query.market)));
    renderCompareTable(items);
    compareStatus.textContent = 'เปรียบเทียบ ' + items.length + ' รายการแล้ว';
    for (let index = 0; index < items.length; index += 1) await saveHistory(items[index], queries[index].input);
  } catch (error) {
    compareStatus.dataset.error = '';
    compareStatus.textContent = error.message || 'ดึงข้อมูลเปรียบเทียบไม่สำเร็จ ตรวจลิงก์หรือ Item ID แล้วลองใหม่';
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

result.addEventListener('click', async event => {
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
  const openListing = event.target.closest('[data-open-listing]');
  if (!openListing) return;
  setSearchMode('listing');
  search(openListing.dataset.openListing, openListing.dataset.market || marketplace.value);
});

renderHistory();
addCompareSlot(1);
addCompareSlot(2);
setSearchMode(new URLSearchParams(location.search).get('mode') === 'keyword' ? 'keyword' : 'listing');
