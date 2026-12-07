const form = document.querySelector('form');
const status = document.querySelector('#status');
const result = document.querySelector('#result');
const button = form.querySelector('button');

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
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

function render(item) {
  const heading = element('div', '', 'result-head');
  heading.append(element('span', 'LISTING DETAILS', 'result-title'));
  heading.append(element('span', item.id ? 'ITEM ID ' + item.id : '', 'result-id'));
  const card = element('article', '', 'card');
  const image = secureUrl(item.image);
  if (image) {
    const photo = element('img');
    photo.src = image;
    photo.alt = item.title ?? 'รูปสินค้า';
    card.append(photo);
  }
  const details = element('div');
  details.append(element('h2', item.title ?? 'รายละเอียดสินค้า'));
  if (item.price) details.append(element('p', money(item.price), 'price'));
  const fields = element('dl');
  const rows = [
    ['หมายเลขสินค้า', item.id], ['Marketplace', item.market],
    ['สภาพสินค้า', item.condition], ['ผู้ขาย', item.seller],
    ['คะแนนผู้ขาย', item.feedback == null ? '' : item.feedback + '%'],
    ['ประเทศที่ตั้งสินค้า', item.location], ['ค่าจัดส่งที่ API ส่งคืน', money(item.shipping)],
  ];
  for (const [label, value] of rows) {
    if (value) fields.append(element('dt', label), element('dd', value));
  }
  details.append(fields);
  if (item.description) details.append(element('p', item.description, 'description'));
  const link = secureUrl(item.link);
  if (link) {
    const visit = element('a', 'ดูหน้าสินค้าบน eBay', 'visit');
    visit.href = link;
    visit.target = '_blank';
    visit.rel = 'noopener noreferrer';
    details.append(visit);
  }
  card.append(details);
  result.replaceChildren(heading, card);
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  const input = new FormData(form).get('input').trim();
  button.disabled = true;
  result.replaceChildren();
  delete status.dataset.error;
  status.textContent = 'กำลังดึงข้อมูลจาก eBay…';
  try {
    const response = await fetch('/api/listing?' + new URLSearchParams({ input }));
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    render(data);
    status.textContent = '';
  } catch (error) {
    status.dataset.error = '';
    status.textContent = error.message || 'โหลดข้อมูลไม่สำเร็จ';
  } finally {
    button.disabled = false;
  }
});
