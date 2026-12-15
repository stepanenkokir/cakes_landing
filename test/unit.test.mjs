import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { price as calcPrice, money } from '../public/pricing.js';
import { price, dayFromToday } from '../server/config.js';
import { HttpError, validate, statusFields, paidFields, canMove } from '../server/orders.js';
import { verifyWebhook } from '../server/stripe.js';

process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';

const good = () => ({
  cake: 'medovik',
  weight: 3,
  date: dayFromToday(2),
  address: '1 Test Street',
  apt: '2',
  city: 'folsom',
  zip: '95630',
  name: 'Анна',
  phone: '+1 916 555 0100',
  email: '',
  comment: '',
  agree: true,
});

test('price matches on the server and in the browser bundle', () => {
  assert.deepEqual(calcPrice(21, 3), { total: 6300, deposit: 3150, delivery: 0 });
  assert.deepEqual(calcPrice(21, 3, 15), { total: 7800, deposit: 3900, delivery: 1500 });
  assert.deepEqual(calcPrice(21, 3, 0.01), { total: 6301, deposit: 3151, delivery: 1 });
  assert.deepEqual(price('medovik', 3), { total: 6300, deposit: 3150, delivery: 0 });
  assert.deepEqual(price('medovik', 3, 15), { total: 7800, deposit: 3900, delivery: 1500 });
  assert.equal(money(3150, 'usd'), '$31.50');
  assert.equal(money(6300, 'USD'), '$63.00');
});

test('dayFromToday follows the bakery time zone', () => {
  assert.equal(dayFromToday(2, new Date('2026-12-14T20:00:00Z')), '2026-12-16');
  assert.equal(dayFromToday(0, new Date('2026-12-15T07:59:00Z')), '2026-12-14');
  assert.equal(dayFromToday(0, new Date('2026-12-15T08:00:00Z')), '2026-12-15');
});

test('validate accepts a complete order and rejects bad input', () => {
  const order = validate(good());
  assert.equal(order.cake, 'medovik');
  assert.equal(order.name, 'Анна');
  assert.equal(order.city, 'folsom');
  assert.equal(order.zip, '95630');
  assert.equal(order.phone, '(916) 555-0100');
  assert.equal(order.email, '');
  assert.equal(validate({ ...good(), email: 'a@b.co', phone: '9165550100' }).email, 'a@b.co');

  for (const bad of [
    { cake: 'constructor' },
    { weight: 7 },
    { date: '2027-02-31' },
    { date: dayFromToday(1) },
    { date: dayFromToday(200) },
    { agree: false },
    { phone: 'abc' },
    { name: 'A' },
    { address: '1 St' },
  ]) {
    assert.throws(() => validate({ ...good(), ...bad }), (e) => e instanceof HttpError && e.status === 400);
  }
  assert.throws(() => validate({ ...good(), zip: '90001' }), (e) => e.field === 'zip');
  assert.throws(() => validate({ ...good(), city: 'sacramento', zip: '95630' }), (e) => e.field === 'zip');
  assert.throws(() => validate({ ...good(), email: 'nope' }), (e) => e.field === 'email');
  assert.throws(() => validate({ ...good(), phone: 'abc' }), (e) => e.field === 'phone');
});

test('status changes follow one set of rules', () => {
  assert.equal(canMove({ status: 'new' }, 'accepted'), true);
  assert.equal(canMove({ status: 'new' }, 'baking'), false);
  assert.equal(canMove({ status: 'done' }, 'cancelled'), false);

  assert.deepEqual(statusFields({ status: 'new' }, 'accepted'), { status: 'accepted', deposit_paid: 1 });
  assert.deepEqual(statusFields({ status: 'accepted' }, 'baking'), { status: 'baking' });

  assert.deepEqual(paidFields({ status: 'new' }), { deposit_paid: 1, status: 'accepted' });
  assert.deepEqual(paidFields({ status: 'cancelled' }), { deposit_paid: 1, status: 'cancelled' });
});

test('verifyWebhook checks the signature and the timestamp', () => {
  const raw = JSON.stringify({ type: 'checkout.session.completed' });
  const t = Math.floor(Date.now() / 1000);
  const sign = (stamp) => createHmac('sha256', 'whsec_test').update(`${stamp}.${raw}`).digest('hex');

  assert.equal(verifyWebhook(raw, `t=${t},v1=${sign(t)}`).type, 'checkout.session.completed');
  assert.equal(verifyWebhook(raw, `t=${t},v1=${'00'.repeat(32)}`), null);
  assert.equal(verifyWebhook(raw, `t=${t - 600},v1=${sign(t - 600)}`), null);
  assert.equal(verifyWebhook('{}', ''), null);
});
