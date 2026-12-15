import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { shop, dayFromToday, price, cakeName } from './config.js';
import { HttpError, STATUS, paidFields, validate } from './orders.js';
import * as db from './db.js';
import * as tg from './telegram.js';
import * as stripe from './stripe.js';

const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/pricing.js': ['pricing.js', 'text/javascript; charset=utf-8'],
  '/datepicker.js': ['datepicker.js', 'text/javascript; charset=utf-8'],
  '/address.js': ['address.js', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/favicon.ico': ['favicon.svg', 'image/svg+xml'],
  '/og.svg': ['og.svg', 'image/svg+xml'],
};

function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'Слишком большой запрос');
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// Не больше 5 заказов с одного IP за 10 минут.
const hits = new Map();
function rateLimit(req) {
  // Сервер слушает только 127.0.0.1, поэтому X-Forwarded-For выставляет Caddy.
  const ip = req.headers['x-forwarded-for']?.split(',').pop().trim() || req.socket.remoteAddress;
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 600_000);
  if (recent.length >= 5) throw new HttpError(429, 'Слишком много заказов подряд. Попробуйте через 10 минут.');
  hits.set(ip, [...recent, now]);
}
setInterval(() => hits.clear(), 3_600_000).unref();

const publicOrder = (o) => ({
  id: o.id,
  token: o.token,
  cake: cakeName(o.cake),
  weight: o.weight,
  date: o.date,
  total: o.total,
  deposit: o.deposit,
  depositPaid: Boolean(o.deposit_paid),
  status: o.status,
  statusText: STATUS[o.status],
  telegramLink: tg.botUsername ? `https://t.me/${tg.botUsername}?start=${o.token}` : null,
  canPayOnline: stripe.enabled && !o.deposit_paid && o.status === 'new',
});

async function route(req, res) {
  const { pathname } = new URL(req.url, 'http://x');

  if (req.method === 'GET' && Object.hasOwn(FILES, pathname)) {
    const [file, type] = FILES[pathname];
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' });
    return res.end(await readFile(PUBLIC + file));
  }

  if (req.method === 'GET' && pathname.startsWith('/img/')) {
    const name = decodeURIComponent(pathname.slice('/img/'.length));
    if (!/^[\w.-]+\.(webp|png|jpe?g)$/i.test(name)) throw new HttpError(404, 'Не найдено');
    const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    const types = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
    try {
      const buf = await readFile(new URL(`../public/img/${name}`, import.meta.url));
      res.writeHead(200, { 'content-type': types[ext], 'cache-control': 'public, max-age=86400' });
      return res.end(buf);
    } catch {
      throw new HttpError(404, 'Не найдено');
    }
  }

  if (req.method === 'GET' && pathname === '/api/config') {
    return send(res, 200, {
      ...shop,
      minDate: dayFromToday(shop.leadDays),
      maxDate: dayFromToday(shop.maxDaysAhead),
      today: dayFromToday(0),
      mapsKey: process.env.GOOGLE_MAPS_KEY || '',
      onlinePayment: stripe.enabled,
      paymentNote: process.env.PAYMENT_NOTE || 'Мы свяжемся с вами и пришлём реквизиты для предоплаты.',
    });
  }

  if (req.method === 'POST' && pathname === '/api/orders') {
    // Только JSON: чужой сайт не сможет отправить такую форму без CORS-разрешения.
    if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'Нужен JSON');
    let body;
    try { body = JSON.parse(await readBody(req, 10_000)); }
    catch (e) { throw e.status ? e : new HttpError(400, 'Некорректные данные'); }
    if (!body || typeof body !== 'object') throw new HttpError(400, 'Некорректные данные');
    if (body.website) throw new HttpError(400, 'Заказ отклонён'); // ловушка для спам-ботов

    const input = validate(body);
    rateLimit(req);
    const order = db.createOrder({ ...input, ...price(input.cake, input.weight, shop.zones[input.city].fee) });
    await tg.syncChannel(order);

    let payUrl = null;
    if (stripe.enabled) {
      // Заказ уже сохранён: если Stripe недоступен, клиент оплатит со страницы заказа.
      payUrl = await stripe.checkoutUrl(order, BASE_URL).catch((e) => { console.error(e.message); return null; });
    }
    return send(res, 201, { ...publicOrder(order), payUrl });
  }

  const m = /^\/api\/orders\/([A-Za-z0-9_-]{22})(\/pay)?$/.exec(pathname);
  if (m) {
    const order = db.byToken(m[1]);
    if (!order) throw new HttpError(404, 'Заказ не найден');
    if (req.method === 'GET' && !m[2]) return send(res, 200, publicOrder(order));
    if (req.method === 'POST' && m[2]) {
      if (!publicOrder(order).canPayOnline) throw new HttpError(409, 'Оплата для этого заказа не нужна');
      return send(res, 200, { payUrl: await stripe.checkoutUrl(order, BASE_URL) });
    }
  }

  if (req.method === 'POST' && pathname === '/api/stripe/webhook') {
    const event = stripe.verifyWebhook(await readBody(req, 200_000), req.headers['stripe-signature']);
    if (!event) throw new HttpError(400, 'bad signature');
    const s = event.data?.object;
    const paidEvent = ['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type);
    const order = paidEvent && s?.payment_status === 'paid' && db.byToken(s.metadata?.token || '');
    if (order && !order.deposit_paid && s.amount_total === order.deposit) {
      const updated = db.update(order.id, paidFields(order));
      await tg.orderChanged(updated);
      await tg.alertChannel(order.status === 'cancelled'
        ? `Внимание: оплачен ОТМЕНЁННЫЙ заказ №${order.id}. Свяжитесь с клиентом.`
        : `Получена предоплата по заказу №${order.id}`);
    }
    return send(res, 200, { received: true });
  }

  throw new HttpError(404, 'Не найдено');
}

createServer((req, res) => {
  route(req, res).catch((e) => {
    if (!e.status) console.error(e);
    if (!res.headersSent) {
      const body = { error: e.status ? e.message : 'Ошибка сервера. Попробуйте ещё раз.' };
      if (e.field) body.field = e.field;
      send(res, e.status || 500, body);
    }
  });
}).listen(PORT, '127.0.0.1', () => console.log(`http://127.0.0.1:${PORT}`));

tg.startBot();
