const form = document.querySelector('form[role="search"]');
const status = document.querySelector('#status');
const result = document.querySelector('#result');
const button = form.querySelector('button');
const input = form.querySelector('input[name="input"]');
const marketplace = document.querySelector('#marketplace');
const compareForm = document.querySelector('#compare-form');
const compareInputGrid = document.querySelector('#compare-input-grid');
const compareAddButton = document.querySelector('#compare-add');
const compareSubmit = document.querySelector('#compare-submit');
const compareStatus = document.querySelector('#compare-status');
const compareResult = document.querySelector('#compare-result');
const historyList = document.querySelector('#history-list');
const historyEmpty = document.querySelector('#history-empty');
const clearHistoryButton = document.querySelector('#clear-history');
const historyNote = document.querySelector('#history-note');
const authOpen = document.querySelector('#auth-open');
const authDialog = document.querySelector('#auth-dialog');
const authClose = document.querySelector('#auth-close');
const authFormPanel = document.querySelector('#auth-form-panel');
const authForm = document.querySelector('#email-auth-form');
const authFeedback = document.querySelector('#auth-feedback');
const authSetupNote = document.querySelector('#auth-setup-note');
const googleButton = document.querySelector('#google-auth');
const emailSubmit = document.querySelector('#email-auth-submit');
const authSwitch = document.querySelector('#auth-switch');
const accountPanel = document.querySelector('#account-panel');
const accountEmail = document.querySelector('#account-email');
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
let supabase;
let currentUser;
let isSignup = false;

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

function renderAccount() {
  const signedIn = Boolean(currentUser);
  authOpen.dataset.signedIn = String(signedIn);
  document.querySelector('#auth-label').textContent = signedIn ? (currentUser.email || 'Account') : 'Sign in';
  authFormPanel.hidden = signedIn;
  accountPanel.hidden = !signedIn;
  authSetupNote.hidden = Boolean(supabase);
  if (signedIn) accountEmail.textContent = 'Signed in as ' + currentUser.email;
  historyNote.textContent = signedIn ? 'ประวัตินี้บันทึกในบัญชีของคุณและเปิดดูได้จากทุกอุปกรณ์' : 'ประวัติบันทึกในเบราว์เซอร์เครื่องนี้เท่านั้น';
}

async function loadAccountHistory() {
  if (!supabase || !currentUser) return;
  const { data, error } = await supabase.from('listing_search_history')
    .select('item_id,input,title,price,market,searched_at')
    .eq('user_id', currentUser.id).order('searched_at', { ascending: false }).limit(HISTORY_LIMIT);
  if (error) {
    authFeedback.dataset.error = '';
    authFeedback.textContent = 'ลงชื่อเข้าใช้แล้ว แต่โหลดประวัติไม่ได้ ตรวจการตั้งค่าตารางใน Supabase';
    return;
  }
  history = (data || []).map(row => ({
    id: row.item_id, input: row.input, title: row.title, price: row.price,
    market: row.market, searchedAt: row.searched_at,
  }));
  renderHistory();
}

async function syncAccount() {
  const { data } = await supabase.auth.getSession();
  currentUser = data.session?.user ?? undefined;
  renderAccount();
  if (currentUser) await loadAccountHistory();
  else { history = readHistory(); renderHistory(); }
}

async function saveHistory(item, inputValue) {
  const entry = {
    input: inputValue, id: item.id, title: item.title, price: item.price,
    market: item.market, searchedAt: new Date().toISOString(),
  };
  history = [entry, ...history.filter(old => old.id !== entry.id)].slice(0, HISTORY_LIMIT);
  if (currentUser && supabase) {
    const { error } = await supabase.from('listing_search_history').upsert({
      user_id: currentUser.id, item_id: String(item.id), input: inputValue,
      title: item.title ?? null, price: item.price ?? null, market: item.market ?? null,
      searched_at: entry.searchedAt,
    }, { onConflict: 'user_id,item_id' });
    renderHistory();
    if (error) {
      status.dataset.error = '';
      status.textContent = 'ค้นหาสำเร็จ แต่บันทึกประวัติในบัญชีไม่สำเร็จ ตรวจการตั้งค่า Supabase';
    }
    return;
  }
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
  ]) if (value) fields.append(element('dt', label), element('dd', value));
  details.append(fields);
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

async function fetchListing(inputValue, market) {
  const response = await fetch('/api/listing?' + new URLSearchParams({ input: inputValue, market }));
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

async function search(inputValue, requestedMarket = marketplace.value) {
  if (!inputValue || button.disabled) return;
  input.value = inputValue; button.disabled = true; button.textContent = 'Searching…';
  result.replaceChildren(); delete status.dataset.error; status.textContent = 'กำลังดึงข้อมูลรายการจาก eBay…';
  try {
    const data = await fetchListing(inputValue, requestedMarket);
    render(data); status.textContent = '';
    await saveHistory(data, inputValue);
  } catch (error) {
    status.dataset.error = ''; status.textContent = error.message || 'ดึงข้อมูลไม่สำเร็จ ลองตรวจลิงก์หรือหมายเลขสินค้า';
  } finally { button.disabled = false; button.textContent = 'Search listing'; }
}

function setAuthMessage(message, isError = false) {
  authFeedback.textContent = message;
  if (isError) authFeedback.dataset.error = '';
  else delete authFeedback.dataset.error;
}

function showAuthDialog() {
  setAuthMessage('');
  if (currentUser) {
    document.querySelector('#auth-title').textContent = 'Your account';
    document.querySelector('#auth-description').textContent = 'ประวัติการค้นหาของคุณจะซิงก์กับบัญชีนี้';
  } else {
    document.querySelector('#auth-title').textContent = isSignup ? 'Create your account' : 'Sign in';
    document.querySelector('#auth-description').textContent = 'ลงชื่อเข้าใช้เพื่อเก็บประวัติการค้นหาไว้กับบัญชีของคุณ';
  }
  authDialog.showModal();
}

function setSignupMode(value) {
  isSignup = value;
  document.querySelector('#auth-title').textContent = isSignup ? 'Create your account' : 'Sign in';
  document.querySelector('#auth-description').textContent = isSignup ? 'สร้างบัญชีด้วยอีเมลเพื่อซิงก์ประวัติการค้นหา' : 'ลงชื่อเข้าใช้เพื่อเก็บประวัติการค้นหาไว้กับบัญชีของคุณ';
  emailSubmit.textContent = isSignup ? 'Create account' : 'Sign in with email';
  authSwitch.textContent = isSignup ? 'Already have an account? Sign in' : 'New here? Create an account';
  document.querySelector('#auth-password').autocomplete = isSignup ? 'new-password' : 'current-password';
  setAuthMessage('');
}

async function initializeAuth() {
  try {
    const response = await fetch('/api/config', { cache: 'no-store' });
    const config = await response.json();
    if (!config.supabaseUrl || !config.supabaseAnonKey) {
      authSetupNote.hidden = false;
      for (const control of [googleButton, emailSubmit, authSwitch]) control.disabled = true;
      return;
    }
    const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
    supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    for (const control of [googleButton, emailSubmit, authSwitch]) control.disabled = false;
    authSetupNote.hidden = true;
    await syncAccount();
    supabase.auth.onAuthStateChange((_event, session) => {
      currentUser = session?.user ?? undefined;
      renderAccount();
      if (currentUser) setTimeout(() => loadAccountHistory(), 0);
      else { history = readHistory(); renderHistory(); }
    });
  } catch {
    authSetupNote.hidden = false;
    for (const control of [googleButton, emailSubmit, authSwitch]) control.disabled = true;
    authSetupNote.textContent = 'เชื่อมต่อระบบบัญชีไม่ได้ ตรวจ SUPABASE_URL และ SUPABASE_ANON_KEY ในการตั้งค่าโฮสต์';
  }
}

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

historyList.addEventListener('click', async event => {
  const run = event.target.closest('[data-history-index]');
  if (run) {
    const item = history[Number(run.dataset.historyIndex)];
    return search(item?.input, item?.market || marketplace.value);
  }
  const remove = event.target.closest('[data-remove-index]');
  if (!remove) return;
  const item = history[Number(remove.dataset.removeIndex)];
  if (currentUser && supabase && item) {
    const { error } = await supabase.from('listing_search_history').delete().eq('user_id', currentUser.id).eq('item_id', String(item.id));
    if (error) return setAuthMessage('ลบประวัติไม่ได้ ลองใหม่อีกครั้ง', true);
  }
  history.splice(Number(remove.dataset.removeIndex), 1); renderHistory();
  if (!currentUser) saveLocalHistory();
});

clearHistoryButton.addEventListener('click', async () => {
  if (currentUser && supabase) {
    const { error } = await supabase.from('listing_search_history').delete().eq('user_id', currentUser.id);
    if (error) return setAuthMessage('ล้างประวัติไม่ได้ ลองใหม่อีกครั้ง', true);
  }
  history = []; renderHistory();
  if (!currentUser) saveLocalHistory();
});

result.addEventListener('click', async event => {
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

authOpen.addEventListener('click', showAuthDialog);
authClose.addEventListener('click', () => authDialog.close());
authDialog.addEventListener('click', event => { if (event.target === authDialog) authDialog.close(); });
authSwitch.addEventListener('click', () => setSignupMode(!isSignup));

googleButton.addEventListener('click', async () => {
  if (!supabase) return;
  googleButton.disabled = true; setAuthMessage('กำลังเปิด Google…');
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google', options: { redirectTo: window.location.origin },
  });
  if (error) { googleButton.disabled = false; setAuthMessage(error.message, true); }
});

authForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!supabase) return;
  emailSubmit.disabled = true; setAuthMessage(isSignup ? 'กำลังสร้างบัญชี…' : 'กำลังลงชื่อเข้าใช้…');
  const email = document.querySelector('#auth-email').value.trim();
  const password = document.querySelector('#auth-password').value;
  const result = isSignup
    ? await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } })
    : await supabase.auth.signInWithPassword({ email, password });
  emailSubmit.disabled = false;
  if (result.error) return setAuthMessage(result.error.message, true);
  if (isSignup && !result.data.session) {
    setAuthMessage('สมัครแล้ว กรุณาเปิดอีเมลเพื่อยืนยันบัญชีก่อนลงชื่อเข้าใช้');
  } else {
    setAuthMessage('ลงชื่อเข้าใช้สำเร็จ');
    await syncAccount();
    setTimeout(() => authDialog.close(), 700);
  }
});

document.querySelector('#signout-button').addEventListener('click', async () => {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) return setAuthMessage('ออกจากระบบไม่สำเร็จ ลองใหม่อีกครั้ง', true);
  currentUser = undefined; history = readHistory(); renderHistory(); renderAccount();
  setAuthMessage('ออกจากระบบแล้ว');
  setTimeout(() => authDialog.close(), 500);
});

renderHistory();
renderAccount();
addCompareSlot(1);
addCompareSlot(2);
initializeAuth();
