const $ = (s) => document.querySelector(s);
const form = $('#form');
let cfg;

const money = (c) => `$${(c / 100).toFixed(2)}`;
const humanDate = (iso) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });

// Данные пользователя вставляются только через textContent, без innerHTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

async function api(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Не получилось связаться с сервером. Попробуйте ещё раз.');
  return data;
}

function selection() {
  const data = new FormData(form);
  return { cake: data.get('cake'), weight: Number(data.get('weight')) };
}

function renderBill() {
  const { cake, weight } = selection();
  const total = Math.round(cfg.cakes[cake].pricePerUnit * 100 * weight);
  const deposit = Math.ceil(total / 2);
  $('#billTitle').textContent = `${cfg.cakes[cake].name}, ${weight} ${cfg.weightUnit}`;
  $('#total').textContent = money(total);
  $('#deposit').textContent = money(deposit);
  $('#balance').textContent = money(total - deposit);
  const kg = cfg.weightUnit === 'lb' ? weight * 0.4536 : weight;
  $('#servings').textContent = `Примерно ${Math.round(kg * 7)}–${Math.round(kg * 9)} порций`;
}

function renderForm() {
  Object.entries(cfg.cakes).forEach(([id, c], i) => {
    $('#cakes').append(el('label', { className: 'cake' },
      el('input', { type: 'radio', name: 'cake', value: id, defaultChecked: i === 0 }),
      el('div', { className: `slice ${id}` }),
      el('strong', {}, c.name),
      el('span', {}, c.about),
      el('b', {}, `$${c.pricePerUnit} за ${cfg.weightUnit}`)));
  });
  cfg.weights.forEach((w, i) => {
    $('#weights').append(el('label', {},
      el('input', { type: 'radio', name: 'weight', value: w, defaultChecked: i === 1 }),
      el('span', {}, `${w} ${cfg.weightUnit}`)));
  });
  const date = form.elements.date;
  date.min = cfg.minDate;
  date.max = cfg.maxDate;
  $('#dateHint').textContent = `Ближайшая дата: ${humanDate(cfg.minDate)}`;
  $('#payHint').textContent = cfg.onlinePayment
    ? 'Дальше откроется страница оплаты Stripe.'
    : cfg.paymentNote;
  if (cfg.onlinePayment) $('#submit').textContent = 'Оформить и внести предоплату';
  renderBill();
}

function showStatus(order, payUrl) {
  const box = $('#status');
  const actions = el('div', { className: 'actions' });

  if (order.canPayOnline) {
    const pay = el('button', { className: 'button', type: 'button' }, `Внести предоплату ${money(order.deposit)}`);
    pay.onclick = async () => {
      pay.disabled = true;
      try {
        location.href = payUrl || (await api(`/api/orders/${order.token}/pay`, { method: 'POST' })).payUrl;
      } catch (e) {
        alert(e.message);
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
    el('p', {}, `${order.cake}, ${order.weight} ${cfg.weightUnit}, доставка ${humanDate(order.date)}. Всего ${money(order.total)}.`),
    el('p', {}, note),
    el('p', {}, 'Сохраните адрес этой страницы — по нему открывается статус заказа.'),
    actions);
  box.hidden = false;
}

form.addEventListener('change', (e) => {
  if (e.target.name === 'cake' || e.target.name === 'weight') renderBill();
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#error').textContent = '';
  if (!form.checkValidity()) return form.reportValidity();

  const data = Object.fromEntries(new FormData(form));
  const button = $('#submit');
  button.disabled = true;
  try {
    const order = await api('/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...data, ...selection(), agree: form.elements.agree.checked }),
    });
    history.replaceState(null, '', `?order=${order.token}`);
    showStatus(order, order.payUrl);
    form.reset();
    renderBill();
    if (order.payUrl) location.href = order.payUrl;
    else $('#status').scrollIntoView();
  } catch (err) {
    $('#error').textContent = err.message;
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
      // После возврата из Stripe ждём подтверждения оплаты.
      for (let i = 0; i < 10 && order.canPayOnline; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        order = await load();
      }
    }
  } catch (e) {
    $('#error').textContent = e.message;
  }
})();
