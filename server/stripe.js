// Stripe Checkout без SDK. Если STRIPE_SECRET_KEY не задан, предоплата принимается вручную.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { shop, cakeName } from './config.js';

const KEY = process.env.STRIPE_SECRET_KEY;
const API = process.env.STRIPE_API_URL || 'https://api.stripe.com';
export const enabled = Boolean(KEY);

export async function checkoutUrl(order, baseUrl) {
  const back = `${baseUrl}/?order=${order.token}`;
  const body = new URLSearchParams({
    mode: 'payment',
    success_url: back,
    cancel_url: back,
    client_reference_id: String(order.id),
    'metadata[token]': order.token,
    ...(order.email ? { customer_email: order.email } : {}),
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': shop.currency,
    'line_items[0][price_data][unit_amount]': String(order.deposit),
    'line_items[0][price_data][product_data][name]':
      `Предоплата 50% (невозвратная): ${cakeName(order.cake)}, ${order.weight} ${shop.weightUnit}, заказ №${order.id}`,
  });
  const res = await fetch(`${API}/v1/checkout/sessions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${KEY}` },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.url) throw new Error(`Stripe: ${data?.error?.message || res.status}`);
  return data.url;
}

/** Проверка подписи вебхука (заголовок Stripe-Signature). */
export function verifyWebhook(rawBody, header = '') {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return null;
  const parts = header.split(',').map((p) => p.split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  if (!t || Math.abs(Date.now() / 1000 - Number(t)) > 300) return null;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest();
  const ok = parts.some(([k, v]) => {
    if (k !== 'v1') return false;
    const got = Buffer.from(v || '', 'hex');
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  return ok ? JSON.parse(rawBody) : null;
}
