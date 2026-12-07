const form = document.querySelector('form');
const status = document.querySelector('#status');
const result = document.querySelector('#result');
const button = form.querySelector('button');
const input = form.querySelector('input[name="input"]');
const historyList = document.querySelector('#history-list');
const historyEmpty = document.querySelector('#history-empty');
const clearHistoryButton = document.querySelector('#clear-history');
const HISTORY_KEY = 'ebay-listing-lookup-history-v1';
const HISTORY_LIMIT = 8;
let history = readHistory();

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
  } catch {
    return null;
  }
}

function money(value) {
  return value?.value != null ? value.value + ' ' + (value.currency ?? '') : '';
}

function readHistory() {
  try {
    const items = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(items) ? items.filter(item => item && typeof item.input === 'string').slice(0, HISTORY_LIMIT) : [];
  } catch {
    return [];
  }
}

function saveHistory() {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, HISTORY_LIMIT))); } catch {}
  renderHistory();
}

function formatTime(value) {
  try {
    return new Intl.DateTimeFormat('th-TH', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
  } catch { return ''; }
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

function remember(inputValue, item) {
  history = history.filter(entry => entry.input !== inputValue && entry.id !== item.id);
  history.unshift({
    input: inputValue,
    id: item.id,
    title: item.title,
    price: item.price,
    market: item.market,
    searchedAt: new Date().toISOString(),
  });
  history = history.slice(0, HISTORY_LIMIT);
  saveHistory();
}

function render(item) {
  const toolbar = element('div', '', 'result-toolbar');
  toolbar.append(element('span', 'LISTING DETAILS', 'result-title'));
  const actions = element('div', '', 'result-actions');
  actions.append(element('span', 'Checked ' + formatTime(new Date().toISOString()), 'result-time'));
  const copyId = element('button', 'Copy item ID', 'action-button');
  copyId.type = 'button';
  copyId.dataset.copyId = item.id ?? '';
  actions.append(copyId);
  toolbar.append(actions);

  const card = element('article', '', 'listing-card');
  const image = secureUrl(item.image);
  if (image) {
    const photo = element('img');
    photo.className = 'listing-photo';
    photo.src = image;
    photo.alt = item.title ?? 'Product image';
    card.append(photo);
  } else {
    card.append(element('div', 'No product image available', 'listing-placeholder'));
  }

  const details = element('div', '', 'listing-content');
  const topLine = element('div', '', 'listing-topline');
  topLine.append(element('span', item.market || 'eBay listing', 'market-badge'));
  topLine.append(element('span', item.id ? 'ITEM ID ' + item.id : '', 'item-reference'));
  details.append(topLine, element('h2', item.title ?? 'Listing details'));
  if (item.price) details.append(element('p', money(item.price), 'listing-price'));

  const fields = element('dl', '', 'listing-details');
  const rows = [
    ['Condition', item.condition], ['Seller', item.seller],
    ['Seller feedback', item.feedback == null ? '' : item.feedback + '%'],
    ['Item location', item.location], ['Shipping', money(item.shipping)],
  ];
  for (const [label, value] of rows) {
    if (value) fields.append(element('dt', label), element('dd', value));
  }
  details.append(fields);
  if (item.description) details.append(element('p', item.description, 'listing-description'));
  const footer = element('div', '', 'listing-footer');
  footer.append(element('span', 'Source: eBay Browse API', 'listing-source'));
  const link = secureUrl(item.link);
  if (link) {
    const visit = element('a', 'Open on eBay ↗', 'open-ebay');
    visit.href = link;
    visit.target = '_blank';
    visit.rel = 'noopener noreferrer';
    footer.append(visit);
  }
  details.append(footer);
  card.append(details);
  result.replaceChildren(toolbar, card);
}

async function search(inputValue) {
  if (!inputValue || button.disabled) return;
  input.value = inputValue;
  button.disabled = true;
  button.textContent = 'Searching…';
  result.replaceChildren();
  delete status.dataset.error;
  status.textContent = 'กำลังดึงข้อมูลรายการจาก eBay…';
  try {
    const response = await fetch('/api/listing?' + new URLSearchParams({ input: inputValue }));
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    render(data);
    remember(inputValue, data);
    status.textContent = '';
  } catch (error) {
    status.dataset.error = '';
    status.textContent = error.message || 'ดึงข้อมูลไม่สำเร็จ ลองตรวจลิงก์หรือหมายเลขสินค้า';
  } finally {
    button.disabled = false;
    button.textContent = 'Search listing';
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  search(input.value.trim());
});

historyList.addEventListener('click', event => {
  const run = event.target.closest('[data-history-index]');
  if (run) return search(history[Number(run.dataset.historyIndex)]?.input);
  const remove = event.target.closest('[data-remove-index]');
  if (remove) {
    history.splice(Number(remove.dataset.removeIndex), 1);
    saveHistory();
  }
});

clearHistoryButton.addEventListener('click', () => {
  history = [];
  saveHistory();
});

result.addEventListener('click', async event => {
  const copy = event.target.closest('[data-copy-id]');
  if (!copy || !copy.dataset.copyId) return;
  try {
    await navigator.clipboard.writeText(copy.dataset.copyId);
    copy.textContent = 'Copied';
    setTimeout(() => { if (copy.isConnected) copy.textContent = 'Copy item ID'; }, 1400);
  } catch {
    copy.textContent = 'Copy unavailable';
    setTimeout(() => { if (copy.isConnected) copy.textContent = 'Copy item ID'; }, 1600);
  }
});

renderHistory();
