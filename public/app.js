import { price, money } from './pricing.js';
import { mountDatepicker } from './datepicker.js';
import { mountAddress } from './address.js';

const $ = (s) => document.querySelector(s);
const form = $('#form');
const DRAFT_KEY = 'stekir-order';
const FIELD_ORDER = ['date', 'address', 'apt', 'city', 'zip', 'name', 'phone', 'email', 'comment', 'agree'];
let cfg;
let datepicker;

const humanDate = (iso) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });

const daysWord = (n) => {
  const a = n % 10;
  const b = n % 100;
  if (a === 1 && b !== 11) return 'день';
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return 'дня';
  return 'дней';
};

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

async function api(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || 'Не получилось связаться с сервером. Попробуйте ещё раз.');
    error.field = data.field || '';
    throw error;
  }
  return data;
}

function selection() {
  const data = new FormData(form);
  return { cake: data.get('cake'), weight: Number(data.get('weight')) };
}

const zoneNames = () => Object.values(cfg.zones).map((z) => z.name).join(', ');

const zoneIdForZip = (zip) => Object.entries(cfg.zones).find(([, z]) => z.zips.includes(zip))?.[0] || '';

function matchedZone() {
  const zone = cfg.zones[form.elements.city.value];
  if (!zone) return null;
  const zip = form.elements.zip.value;
  if (zip && !zone.zips.includes(zip)) return null;
  return zone;
}

function renderBill() {
  const { cake, weight } = selection();
  if (!cake || !cfg.cakes[cake]) return;
  const zone = matchedZone();
  const bill = price(cfg.cakes[cake].pricePerUnit, weight, zone ? zone.fee : 0);
  $('#billTitle').textContent = `${cfg.cakes[cake].name}, ${weight} ${cfg.weightUnit}`;
  $('#total').textContent = money(bill.total, cfg.currency);
  $('#deposit').textContent = money(bill.deposit, cfg.currency);
  $('#balance').textContent = money(bill.total - bill.deposit, cfg.currency);
  $('#delivery').textContent = zone ? money(bill.delivery, cfg.currency) : '—';
  const kg = cfg.weightUnit === 'lb' ? weight * 0.4536 : weight;
  $('#servings').textContent = `Примерно ${Math.round(kg * 7)}–${Math.round(kg * 9)} порций`;
  $('#deliveryNote').textContent = zone
    ? `Доставка в ${zone.name}: ${money(Math.round(zone.fee * 100), cfg.currency)}`
    : `Доставляем в ${zoneNames()}.`;
}

function control(name) {
  return name === 'date' ? $('#dateBtn') : form.elements[name];
}

function setError(name, message) {
  const slot = document.getElementById(`err-${name}`);
  if (slot) slot.textContent = message;
  const node = control(name);
  if (!node) return;
  node.setAttribute('aria-invalid', message ? 'true' : 'false');
  const described = [];
  if (name === 'date') described.push('dateHint');
  if (name === 'email') described.push('emailHint');
  described.push(`err-${name}`);
  node.setAttribute('aria-describedby', described.join(' '));
}

function phoneDigits(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  return digits;
}

const checks = {
  date: () => {
    const value = form.elements.date.value;
    return value >= cfg.minDate && value <= cfg.maxDate ? '' : 'Выберите дату доставки';
  },
  address: () => {
    const n = form.elements.address.value.trim().length;
    if (n < 5) return 'Укажите улицу и номер дома';
    if (n > 200) return 'Слишком длинный адрес';
    return '';
  },
  apt: () => (form.elements.apt.value.trim().length > 40 ? 'Слишком длинное значение' : ''),
  city: () => (cfg.zones[form.elements.city.value] ? '' : 'Выберите город'),
  zip: () => {
    const zip = form.elements.zip.value;
    if (!/^\d{5}$/.test(zip)) return 'ZIP — пять цифр';
    const id = zoneIdForZip(zip);
    if (!id) return 'Сюда пока не доставляем';
    const city = form.elements.city.value;
    if (city && cfg.zones[city] && !cfg.zones[city].zips.includes(zip)) {
      return `Этот ZIP не относится к городу ${cfg.zones[city].name}`;
    }
    return '';
  },
  name: () => (form.elements.name.value.trim().length >= 2 ? '' : 'Укажите имя'),
  phone: () => (phoneDigits(form.elements.phone.value).length === 10 ? '' : 'Укажите телефон из 10 цифр'),
  email: () => {
    const value = form.elements.email.value.trim();
    if (!value) return '';
    return value.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? '' : 'Проверьте email';
  },
  comment: () => (form.elements.comment.value.length <= 500 ? '' : 'Комментарий — до 500 символов'),
  agree: () => (form.elements.agree.checked ? '' : 'Нужно согласие с условиями предоплаты'),
};

const clearIfFixed = (name) => {
  if (!checks[name]()) setError(name, '');
};

function validateAll() {
  let first = '';
  for (const name of FIELD_ORDER) {
    const message = checks[name]();
    setError(name, message);
    if (message && !first) first = name;
  }
  return first;
}

function focusField(name) {
  const node = control(name);
  if (!node) return;
  node.focus();
  node.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function maskPhone(input) {
  const start = input.selectionStart ?? input.value.length;
  const before = input.value.slice(0, start).replace(/\D/g, '').length;
  const digits = phoneDigits(input.value).slice(0, 10);
  let out = digits;
  if (digits.length > 6) out = `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  else if (digits.length > 3) out = `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  else if (digits.length === 3) out = `(${digits})`;
  input.value = out;
  let seen = 0;
  let pos = out.length;
  const target = Math.min(before, digits.length);
  for (let i = 0; i < out.length; i++) {
    if (/\d/.test(out[i]) && ++seen === target) {
      pos = i + 1;
      break;
    }
  }
  input.setSelectionRange(pos, pos);
}

function saveDraft() {
  const data = Object.fromEntries(new FormData(form));
  delete data.website;
  sessionStorage.setItem(DRAFT_KEY, JSON.stringify(data));
}

function restoreDraft() {
  let data;
  try { data = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); }
  catch { return; }
  if (!data || typeof data !== 'object') return;
  for (const [key, value] of Object.entries(data)) {
    if (typeof value !== 'string' || key === 'website') continue;
    const radios = form.querySelectorAll(`input[type="radio"][name="${CSS.escape(key)}"]`);
    if (radios.length) {
      const match = [...radios].find((radio) => radio.value === value);
      if (match) match.checked = true;
      continue;
    }
    const node = form.elements[key];
    if (!node) continue;
    if (node.type === 'checkbox') node.checked = value === 'on';
    else node.value = value;
  }
  const date = form.elements.date.value;
  if (date && (date < cfg.minDate || date > cfg.maxDate)) form.elements.date.value = '';
  datepicker.paint();
}

function applyPlace({ street, apt, city, zip }) {
  if (street) form.elements.address.value = street;
  if (apt) form.elements.apt.value = apt;
  const zip5 = String(zip || '').replace(/\D/g, '').slice(0, 5);
  if (zip5) form.elements.zip.value = zip5;
  const id = zoneIdForZip(zip5)
    || Object.entries(cfg.zones).find(([, z]) => z.name.toLowerCase() === String(city || '').toLowerCase())?.[0];
  if (id) form.elements.city.value = id;
  for (const name of ['address', 'city', 'zip']) clearIfFixed(name);
  renderBill();
  saveDraft();
}

function renderForm() {
  Object.entries(cfg.cakes).forEach(([id, cake], i) => {
    const visual = cake.photo
      ? el('img', { className: 'cake-photo', src: cake.photo, alt: '' })
      : el('div', { className: `slice ${id}` });
    $('#cakes').append(el('label', { className: 'cake' },
      el('input', { type: 'radio', name: 'cake', value: id, defaultChecked: i === 0 }),
      visual,
      el('strong', {}, cake.name),
      el('span', {}, cake.about),
      el('b', {}, `${money(cake.pricePerUnit * 100, cfg.currency)} за ${cfg.weightUnit}`)));
  });
  cfg.weights.forEach((w, i) => {
    $('#weights').append(el('label', {},
      el('input', { type: 'radio', name: 'weight', value: w, defaultChecked: i === 1 }),
      el('span', {}, `${w} ${cfg.weightUnit}`)));
  });
  for (const [id, zone] of Object.entries(cfg.zones)) form.elements.city.append(new Option(zone.name, id));

  datepicker = mountDatepicker({
    button: $('#dateBtn'),
    input: form.elements.date,
    min: cfg.minDate,
    max: cfg.maxDate,
    today: cfg.today,
    onChange: () => {
      clearIfFixed('date');
      saveDraft();
    },
  });
  $('#dateHint').textContent = `Ближайшая дата: ${humanDate(cfg.minDate)}`;
  $('#leadLine').textContent =
    `Наполеон, сметанник и медовик нужного вам веса. Заказывайте минимум за ${cfg.leadDays} ${daysWord(cfg.leadDays)}, привезём по вашему адресу.`;
  $('#payHint').textContent = cfg.onlinePayment
    ? 'Дальше откроется страница оплаты Stripe.'
    : cfg.paymentNote;
  if (cfg.onlinePayment) $('#submit').textContent = 'Оформить и внести предоплату';
  restoreDraft();
  renderBill();
  mountAddress({ input: form.elements.address, mapsKey: cfg.mapsKey, onPlace: applyPlace });
}

function showError(message) {
  $('#error').textContent = message;
}

function showStatus(order) {
  const box = $('#status');
  const actions = el('div', { className: 'actions' });

  if (order.canPayOnline) {
    const pay = el('button', { className: 'button', type: 'button' }, `Внести предоплату ${money(order.deposit, cfg.currency)}`);
    pay.onclick = async () => {
      pay.disabled = true;
      showError('');
      try {
        location.href = order.payUrl || (await api(`/api/orders/${order.token}/pay`, { method: 'POST' })).payUrl;
      } catch (e) {
        showError(e.message);
        pay.disabled = false;
      }
    };
    actions.append(pay);
  }
  if (order.telegramLink) {
    actions.append(el('a', { className: 'button', href: order.telegramLink, target: '_blank', rel: 'noopener' }, 'Следить в Telegram'));
  }

  let note = '';
  if (!order.depositPaid && order.status === 'new') {
    note = cfg.onlinePayment
      ? 'Заказ будет принят в работу после предоплаты. Если вы уже заплатили, статус обновится через минуту.'
      : cfg.paymentNote;
  }
  box.replaceChildren(
    el('h2', {}, `Заказ №${order.id}: ${order.statusText.toLowerCase()}`),
    el('p', {}, `${order.cake}, ${order.weight} ${cfg.weightUnit}, доставка ${humanDate(order.date)}. Всего ${money(order.total, cfg.currency)}.`),
    el('p', {}, note),
    el('p', {}, 'Сохраните адрес этой страницы — по нему открывается статус заказа.'),
    actions);
  box.hidden = false;
}

form.addEventListener('input', (e) => {
  const name = e.target.name;
  if (name === 'phone') maskPhone(e.target);
  if (name === 'zip') {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 5);
    const id = zoneIdForZip(e.target.value);
    if (id) form.elements.city.value = id;
  }
  if (name === 'cake' || name === 'weight' || name === 'city' || name === 'zip') renderBill();
  if (checks[name]) clearIfFixed(name);
  if (name === 'zip') clearIfFixed('city');
  saveDraft();
});

form.addEventListener('change', (e) => {
  const name = e.target.name;
  if (name === 'cake' || name === 'weight' || name === 'city' || name === 'zip') renderBill();
  if (checks[name]) setError(name, checks[name]());
  saveDraft();
});

form.addEventListener('focusout', (e) => {
  const name = e.target.name;
  if (!checks[name]) return;
  if (name === 'address' && document.getElementById('suggest')?.contains(e.relatedTarget)) return;
  setError(name, checks[name]());
});

$('#dateBtn').addEventListener('focusout', (e) => {
  const cal = document.getElementById('calendar');
  if (cal?.contains(e.relatedTarget)) return;
  setError('date', checks.date());
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError('');
  const first = validateAll();
  if (first) return focusField(first);

  const data = Object.fromEntries(new FormData(form));
  const button = $('#submit');
  button.disabled = true;
  try {
    const order = await api('/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...data, ...selection(), agree: form.elements.agree.checked }),
    });
    sessionStorage.removeItem(DRAFT_KEY);
    history.replaceState(null, '', `?order=${order.token}`);
    showStatus(order);
    form.reset();
    datepicker.paint();
    renderBill();
    if (order.payUrl) location.href = order.payUrl;
    else $('#status').scrollIntoView();
  } catch (err) {
    if (err.field && checks[err.field]) {
      setError(err.field, err.message);
      focusField(err.field);
    } else showError(err.message);
  } finally {
    button.disabled = false;
  }
});

(async () => {
  try {
    cfg = await api('/api/config');
    renderForm();
    const token = new URLSearchParams(location.search).get('order');
    if (token) {
      const load = async () => {
        const order = await api(`/api/orders/${encodeURIComponent(token)}`);
        showStatus(order);
        return order;
      };
      let order = await load();
      $('#status').scrollIntoView();
      for (let i = 0; i < 10 && order.canPayOnline; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        order = await load();
      }
    }
  } catch (e) {
    showError(e.message);
  }
})();
