const form = document.querySelector('form[role="search"]');
const status = document.querySelector('#status');
const result = document.querySelector('#result');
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
  return /\b(auto(?:motive)?|car|truck|motorcycle|vehicle)\b|parts\s*&\s*accessories/i.test((item.categoryPath || '') + ' ' + (item.title || ''));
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
    if (label === 'sold') return numericDiff(items.map(item => item.soldQuantity == null || !Number.isFinite(Number(item.soldQuantity)) ? null : { value: Number(item.soldQuantity), currency: 'sold' }), value => Math.round(value).toLocaleString() + ' sold', index => productName(index) + ' has more sold');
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
 const items=[
  {id:'compare',label:'Compare listings',title:'COMPARE LISTINGS',icon:'⇄',panel:document.querySelector('#compare-panel')},
  {id:'history',label:'Search history',title:'SEARCH HISTORY',icon:'◷',panel:document.querySelector('#history-panel')},
  {id:'saved',label:'Saved items',title:'SAVED ITEMS',icon:'☆',panel:document.querySelector('#watchlist-panel')},
  {id:'cost',label:'Cost calculator',title:'COST CALCULATOR',icon:'▦',panel:document.querySelector('#cost-calculator-panel')}
 ];
 if(items.some(x=>!x.panel))return;
 const page=document.createElement('section');page.id='feature-pages';page.className='feature-pages';page.hidden=true;
 const banner=document.createElement('header');banner.className='feature-banner';banner.innerHTML='<div><span>PRODUCT FINDER · AUTOMOTIVE</span><h1></h1><p>Automotive parts research, made easier.</p></div><div class="feature-parts" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>';
 const nav=document.createElement('nav');nav.className='feature-tabs';nav.setAttribute('aria-label','Product tools');
 const content=document.createElement('div');content.className='feature-content';page.append(banner,nav,content);main.insertBefore(page,workspace);
 const tabs={};
 items.forEach(x=>{const a=document.createElement('a');a.href='#'+x.id;a.className='feature-tab';a.dataset.featurePage=x.id;a.innerHTML='<span>'+x.icon+'</span><strong>'+x.label+'</strong>';nav.append(a);tabs[x.id]=a;x.panel.classList.add('feature-panel');x.panel.hidden=true;content.append(x.panel);});
 shortcuts.replaceWith(nav);
 function activate(id){const x=items.find(i=>i.id===id);if(!x)return;document.body.classList.add('feature-mode');const intro=main.querySelector('.hero-landing');if(intro)intro.hidden=true;workspace.hidden=true;page.hidden=false;banner.querySelector('h1').textContent=x.title;items.forEach(i=>{i.panel.hidden=i.id!==id;tabs[i.id].classList.toggle('is-active',i.id===id);});page.dataset.active=id;history.replaceState(null,'','#'+id);window.scrollTo({top:0,behavior:'smooth'});}
 function home(){document.body.classList.remove('feature-mode');page.hidden=true;workspace.hidden=false;const intro=main.querySelector('.hero-landing');if(intro)intro.hidden=false;items.forEach(i=>i.panel.hidden=true);history.replaceState(null,'','#lookup-top');}
 document.addEventListener('click',e=>{const a=e.target.closest('[data-feature-page]');if(a){e.preventDefault();activate(a.dataset.featurePage);return;}const old=e.target.closest('[data-open-watchlist],[data-open-history],[data-open-cost],a[href="#compare-panel"]');if(old){e.preventDefault();e.stopImmediatePropagation();activate(old.hasAttribute('data-open-watchlist')?'saved':old.hasAttribute('data-open-history')?'history':old.hasAttribute('data-open-cost')?'cost':'compare');document.querySelector('.drawer')?.classList.remove('is-open');return;}if(e.target.closest('.brand')&&document.body.classList.contains('feature-mode')){e.preventDefault();home();}},true);
 function filterInput(panel,placeholder,id){const actions=panel.querySelector('.history-heading-actions');if(!actions)return null;const input=document.createElement('input');input.type='search';input.className='feature-filter';input.placeholder=placeholder;input.id=id;input.setAttribute('aria-label',placeholder);actions.prepend(input);return input;}
 const saved=document.querySelector('#watchlist-panel'),recent=document.querySelector('#history-panel');
 const sf=filterInput(saved,'Filter saved items','saved-filter'),hf=filterInput(recent,'Filter history','history-filter');
 document.querySelectorAll('.hide-history').forEach(x=>x.remove());
 const updateSaved=()=>{const h=saved.querySelector('h2');if(h)h.textContent='Saved items ('+watchlist.length+')';};
 const updateHistory=()=>{const h=recent.querySelector('h2');if(h)h.textContent='Recent searches ('+history.length+')';};
 sf?.addEventListener('input',()=>document.querySelectorAll('.watchlist-entry').forEach(r=>r.hidden=!r.textContent.toLowerCase().includes(sf.value.toLowerCase())));
 hf?.addEventListener('input',()=>document.querySelectorAll('.history-entry').forEach(r=>r.hidden=!r.textContent.toLowerCase().includes(hf.value.toLowerCase())));
 const decoSaved=()=>{document.querySelectorAll('.watchlist-remove').forEach(b=>{if(b.textContent!=='☆')b.textContent='☆';b.title='Remove saved item';});document.querySelectorAll('.watchlist-ebay').forEach(a=>{if(a.textContent!=='View on eBay ↗')a.textContent='View on eBay ↗';});updateSaved();};
 const decoHistory=()=>{document.querySelectorAll('.history-entry').forEach(r=>{if(r.querySelector('.history-thumb'))return;const t=r.querySelector('.history-name')?.textContent||'',match=watchlist.find(i=>i.title===t),s=document.createElement('span');s.className='history-thumb';if(match?.image){const im=document.createElement('img');im.src=match.image;im.alt='';s.append(im);}else s.textContent='⚙';r.prepend(s);});updateHistory();};
 new MutationObserver(decoSaved).observe(document.querySelector('#watchlist-list'),{childList:true,subtree:true});
 new MutationObserver(decoHistory).observe(document.querySelector('#history-list'),{childList:true,subtree:true});decoSaved();decoHistory();
 const style=document.createElement('style');style.id='pf-feature-style';document.head.append(style);
 const first=items.find(x=>x.id===location.hash.slice(1));if(first)activate(first.id);
})();


document.getElementById('pf-feature-style').textContent="\nbody.feature-mode{background:#eef0f2!important;color:#202329!important}\nbody.feature-mode main{width:min(1240px,calc(100% - 48px));padding:26px 0 64px}\n.feature-pages{overflow:hidden;border:1px solid #d8dde2;border-radius:10px;background:#fff;box-shadow:0 12px 34px rgba(24,38,52,.08)}\n.feature-banner{position:relative;min-height:168px;display:flex;align-items:center;overflow:hidden;padding:26px clamp(24px,5vw,58px);background:linear-gradient(110deg,#71869a,#b7c7d1 48%,#718395);color:#fff}\n.feature-banner:before{content:\"\";position:absolute;inset:0;background:linear-gradient(90deg,rgba(24,40,55,.3),transparent 70%),repeating-linear-gradient(0deg,rgba(255,255,255,.07) 0 1px,transparent 1px 4px)}\n.feature-banner>div:first-child{position:relative;z-index:1;max-width:56%}\n.feature-banner>div:first-child>span{font-size:10px;font-weight:700;letter-spacing:.18em;color:#eaff57}\n.feature-banner h1{margin:8px 0 6px;color:#fff;font:500 clamp(28px,4vw,43px)/1.05 \"IBM Plex Sans\",\"IBM Plex Sans Thai\",Arial,sans-serif;letter-spacing:.09em}\n.feature-banner p{margin:0;color:#f4f7fa;font-size:13px}\n.feature-parts{position:absolute;right:4%;top:15px;bottom:15px;width:45%;display:flex;align-items:center;justify-content:center;gap:clamp(8px,2vw,25px);filter:drop-shadow(0 10px 8px rgba(27,38,48,.28))}\n.feature-parts i{display:block;flex:0 0 clamp(42px,6vw,78px);height:clamp(42px,6vw,78px);border:4px solid #dbe4eb;border-radius:50%;background:radial-gradient(circle,#687886 0 23%,#f4f7f8 25% 32%,#7c8c98 34% 47%,#dce5eb 49% 57%,#667581 60% 100%);box-shadow:inset 0 0 12px rgba(13,23,31,.65),0 1px 2px #fff}\n.feature-parts i:nth-child(2),.feature-parts i:nth-child(4){height:clamp(58px,8vw,96px);flex-basis:clamp(30px,4.4vw,58px);border-radius:12px;background:repeating-linear-gradient(90deg,#566672 0 5px,#d9e1e6 6px 9px,#738592 10px 13px)}\n.feature-parts i:nth-child(3){width:clamp(54px,7vw,90px);height:clamp(54px,7vw,90px);flex-basis:clamp(54px,7vw,90px);border-width:8px;background:radial-gradient(circle,#3d4c58 0 22%,#e6edf0 24% 28%,#6f7f8b 30% 48%,#e6edf0 50% 59%,#63737f 61%)}\n.feature-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));background:#fff;border-bottom:1px solid #dfe3e7}\n.feature-tab{position:relative;min-height:88px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;border-right:1px solid #e0e3e6;color:#171a1e;text-decoration:none}\n.feature-tab:after{content:\"\";position:absolute;right:0;bottom:0;left:0;height:5px;background:#d7ff00;transform:scaleX(0)}\n.feature-tab.is-active:after{transform:scaleX(1)}\n.feature-tab>span{width:42px;height:42px;display:grid;place-items:center;border:1px solid #e3edaa;border-radius:50%;background:#f5f9d8;color:#191c1d;font-size:25px;line-height:1}\n.feature-tab strong{font-size:14px;font-weight:700}\n.feature-content{padding:26px clamp(18px,4vw,42px) 36px;background:#fff}\n.feature-panel[hidden]{display:none!important}\n.feature-panel{overflow:visible;margin:0;border:0!important;border-radius:0!important;background:#fff!important;box-shadow:none!important;color:#202329!important}\n.feature-panel .history-heading{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:0 0 14px;border-bottom:1px solid #d5d9de;background:#fff}\n.feature-panel .history-heading h2,.feature-panel>h2{color:#171a1e!important;font:700 27px/1.2 \"IBM Plex Sans\",\"IBM Plex Sans Thai\",Arial,sans-serif!important}\n.feature-panel .history-heading p{color:#6d737a!important;font-size:12px}\n.history-heading-actions{display:flex;align-items:center;gap:10px}\n.feature-filter{width:min(360px,36vw);height:40px;border:1px solid #c7cdd3;border-radius:7px;background:#fff;color:#202329;padding:0 14px;font-size:14px}\n.feature-filter::placeholder{color:#717980}\n.feature-panel .text-button{color:#252a2e;font-size:13px;font-weight:700}\n.feature-panel .history-empty{padding:35px 14px;color:#343a40}\n.feature-panel .history-empty strong{color:#22272c;font:700 18px/1.3 \"IBM Plex Sans\",\"IBM Plex Sans Thai\",Arial,sans-serif}\n.feature-panel .history-empty p{max-width:none;color:#70777e;font-size:13px}\n.feature-panel .history-foot{padding:12px 0;border:0;background:#fff;color:#757b82;font-size:11px}\n.watchlist-list{grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;padding-top:18px}\n.watchlist-entry{display:flex;flex-direction:column;align-items:stretch;gap:0;overflow:hidden;padding:0;border:1px solid #cbd1d7;border-radius:12px;background:#fff;box-shadow:0 3px 10px rgba(28,42,54,.06)}\n.watchlist-image{width:100%;height:165px;border:0;border-bottom:1px solid #e1e4e7;background:linear-gradient(145deg,#f0f2f4,#dfe3e7)}\n.watchlist-image img{object-fit:contain}\n.watchlist-copy{padding:12px 14px 5px}\n.watchlist-open{color:#171a1e;font-size:16px;line-height:1.35;white-space:normal}\n.watchlist-price{margin:8px 0;color:#15191d;font-size:21px;font-weight:750}\n.watchlist-meta{color:#727980;font-size:11px}\n.watchlist-actions{justify-content:space-between;padding:9px 14px 13px;border-top:1px solid #e1e4e7}\n.watchlist-ebay{border:0;background:#fff;color:#171a1e;font-size:13px;font-weight:700}\n.watchlist-remove{width:32px;height:32px;border:1px solid #c6ccd1;border-radius:50%;background:#fff;color:#191d21;font-size:23px}\n.history-entry{grid-template-columns:72px minmax(0,1fr) 38px;gap:14px;align-items:center;padding:11px 4px;border-color:#d6dade;background:#fff}\n.history-thumb{width:64px;height:54px;display:grid;place-items:center;overflow:hidden;border-radius:6px;background:linear-gradient(145deg,#edf0f3,#d9dfe4);color:#596775;font-size:25px}\n.history-thumb img{width:100%;height:100%;object-fit:contain}\n.history-name{color:#171a1e;font-size:14px;font-weight:700}\n.history-meta{justify-content:flex-start;gap:18px;color:#626970;font-size:11px}\n.history-price{margin-left:auto;color:#171a1e;font-size:17px;font-weight:750}\n.cost-calculator-body{display:grid;grid-template-columns:1fr 1fr;gap:20px;padding-top:20px}\n.cost-fields{display:grid;align-content:start;gap:13px;padding:22px;border:1px solid #d4d9de;border-radius:12px;background:#fff}\n.cost-fields label{display:grid;grid-template-columns:minmax(100px,.45fr) minmax(0,1fr);align-items:center;gap:12px;color:#24292e;font-size:14px;font-weight:700}\n.cost-fields input,.cost-fields select{height:43px;min-width:0;border:1px solid #c7cdd3;border-radius:7px;background:#fff;color:#202329;padding:0 12px;font-size:14px}\n.feature-panel .cost-total{margin:0;padding:22px;border:1px solid #d4d9de;border-radius:12px;background:#f2f5f7;color:#171a1e}\n.feature-panel .cost-total>span{color:#171a1e;font-size:17px;font-weight:700}\n.feature-panel .cost-total>strong{display:block;margin:8px 0;color:#15191d;font-size:32px}\n.feature-panel .cost-total small{color:#626970;font-size:12px}\n.compare-search-panel{padding:0!important}\n.compare-search-panel>.section-kicker{color:#65707a}\n.compare-search-panel h2{color:#171a1e;font:700 27px/1.2 \"IBM Plex Sans\",\"IBM Plex Sans Thai\",Arial,sans-serif}\n.compare-input-row{background:#f7f8f4!important;border-color:#ccd2d7!important}\n.compare-submit{background:#d7ff00!important;border-color:#d7ff00!important;color:#1c2024!important}\n@media(max-width:700px){body.feature-mode main{width:calc(100% - 24px);padding:14px 0 34px}.feature-banner{min-height:132px;padding:20px}.feature-banner>div:first-child{max-width:68%}.feature-banner p{font-size:11px}.feature-parts{right:-8%;width:48%;opacity:.82}.feature-parts i{transform:scale(.78)}.feature-tabs{grid-template-columns:repeat(2,minmax(0,1fr))}.feature-tab{min-height:75px}.feature-tab strong{font-size:12px}.feature-content{padding:19px 15px 24px}.history-heading-actions{width:100%;flex-wrap:wrap}.feature-filter{width:min(100%,300px)}.history-entry{grid-template-columns:52px minmax(0,1fr) 30px;gap:9px}.history-thumb{width:48px;height:44px}.cost-calculator-body{grid-template-columns:1fr}.cost-fields{padding:17px}.cost-fields label{grid-template-columns:1fr;gap:5px}}\n";
