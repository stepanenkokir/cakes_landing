// Запускает сервер с поддельными Telegram и Stripe и проходит весь путь заказа.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shop, dayFromToday } from '../server/config.js';
import { price } from '../public/pricing.js';

const sent = [];
const payments = [];
const queue = [];
const fake = createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  res.setHeader('content-type', 'application/json');
  if (req.url === '/v1/checkout/sessions') {
    payments.push(body);
    return res.end(JSON.stringify({ url: 'https://pay.example/s' }));
  }
  const method = req.url.split('/').pop();
  if (method === 'getUpdates') {
    await new Promise((r) => setTimeout(r, 50));
    return res.end(JSON.stringify({ ok: true, result: queue.splice(0) }));
  }
  sent.push({ method, ...JSON.parse(body) });
  res.end(JSON.stringify({ ok: true, result: { message_id: sent.length } }));
}).listen(0);
await new Promise((r) => fake.on('listening', r));
const fakeUrl = `http://127.0.0.1:${fake.address().port}`;

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function until(label, fn, ms = 5000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`timeout: ${label}`);
}

const dir = mkdtempSync(join(tmpdir(), 'stekir-'));
const PORT = await freePort();
const app = spawn(process.execPath, ['server/index.js'], {
  cwd: new URL('..', import.meta.url),
  env: {
    ...process.env, PORT, DB_PATH: join(dir, 'o.db'),
    TELEGRAM_API_URL: fakeUrl, TELEGRAM_BOT_TOKEN: 't', TELEGRAM_BOT_USERNAME: 'test_bot',
    TELEGRAM_CHANNEL_ID: '-100500', ADMIN_IDS: '42',
    STRIPE_API_URL: fakeUrl, STRIPE_SECRET_KEY: 'sk_test', STRIPE_WEBHOOK_SECRET: 'whsec_test',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await Promise.race([
  new Promise((r) => app.stdout.once('data', r)),
  new Promise((_, reject) => setTimeout(() => reject(new Error('сервер не запустился')), 5000)),
]);

const url = `http://127.0.0.1:${PORT}`;
const good = {
  cake: 'medovik', weight: 3, date: dayFromToday(2),
  address: '1 Test Street', apt: '2', city: 'folsom', zip: '95630',
  name: 'Анна <b>', phone: '+1 916 555 0100', email: 'a@example.com', comment: '', agree: true,
};
const bill = price(shop.cakes.medovik.pricePerUnit, 3, shop.zones.folsom.fee);
let ip = 0;
const post = (body) => fetch(`${url}/api/orders`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.0.0.${++ip}` },
  body: JSON.stringify(body),
});

try {
  for (const bad of [
    { date: dayFromToday(1) }, { date: '2027-02-31' }, { date: dayFromToday(200) },
    { weight: 7 }, { cake: 'constructor' }, { agree: false }, { phone: 'abc' }, { website: 'x' },
    { zip: '90001' }, { email: 'nope' },
  ]) {
    assert.equal((await post({ ...good, ...bad })).status, 400, JSON.stringify(bad));
  }
  const outside = await post({ ...good, zip: '90001' });
  assert.equal((await outside.json()).field, 'zip');
  const badMail = await post({ ...good, email: 'nope' });
  assert.equal((await badMail.json()).field, 'email');

  const res = await post(good);
  assert.equal(res.status, 201);
  const order = await res.json();
  assert.equal(order.total, bill.total);
  assert.equal(order.deposit, bill.deposit);
  assert.equal(order.payUrl, 'https://pay.example/s');
  assert.match(sent[0].text, /Анна &lt;b&gt;/);
  assert.match(sent[0].text, /Folsom, CA 95630/);
  assert.match(sent[0].text, /a@example.com/);
  assert.match(payments[0], /customer_email=a%40example\.com/);

  queue.push({ update_id: 1, message: { chat: { id: 7, type: 'private' }, text: `/start ${order.token}` } });
  await until('подключён', () => sent.some((m) => m.chat_id === 7 && m.text.includes('подключён')));

  const hook = JSON.stringify({
    type: 'checkout.session.completed',
    data: { object: { payment_status: 'paid', amount_total: bill.deposit, metadata: { token: order.token } } },
  });
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', 'whsec_test').update(`${t}.${hook}`).digest('hex');
  const webhook = (s) => fetch(`${url}/api/stripe/webhook`, {
    method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${s}` }, body: hook,
  });
  assert.equal((await webhook('00')).status, 400);
  assert.equal((await webhook(sig)).status, 200);
  const broken = JSON.stringify({ type: 'checkout.session.completed' });
  const brokenSig = createHmac('sha256', 'whsec_test').update(`${t}.${broken}`).digest('hex');
  assert.equal((await fetch(`${url}/api/stripe/webhook`, {
    method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${brokenSig}` }, body: broken,
  })).status, 200);
  const status = async () => (await fetch(`${url}/api/orders/${order.token}`)).json();
  assert.equal((await status()).status, 'accepted');

  const answered = (id) => sent.some((m) => m.callback_query_id === String(id));
  const press = (id, from, s) => queue.push({
    update_id: id,
    callback_query: { id: String(id), from: { id: from }, data: `s:${order.id}:${s}`, message: { chat: { id: -100500 } } },
  });
  press(2, 999, 'baking');
  await until('отказ чужому', () => answered(2));
  assert.equal((await status()).status, 'accepted', 'чужой не может менять статус');
  press(3, 42, 'baking');
  await until('baking', async () => (await status()).status === 'baking');
  await until('уведомление клиенту', () => sent.some((m) => m.chat_id === 7 && m.text.includes('Печётся')));

  const cfg = await (await fetch(`${url}/api/config`)).json();
  assert.equal('name' in cfg, false);
  assert.equal(cfg.leadDays, 2);

  console.log('OK: все проверки пройдены');
} finally {
  app.kill();
  fake.close();
  rmSync(dir, { recursive: true, force: true });
}
