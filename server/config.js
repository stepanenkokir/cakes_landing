// Данные магазина — в config/shop.json. Здесь только даты и цена.
import shop from '../config/shop.json' with { type: 'json' };
import { price as calcPrice, money as formatMoney } from '../public/pricing.js';

export { shop };

/** Сегодняшняя дата (YYYY-MM-DD) в часовом поясе кондитерской, плюс n дней. */
export function dayFromToday(n, now = new Date()) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: shop.timeZone }).format(now);
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** fee — доставка в долларах. Суммы возвращаются в центах. */
export function price(cakeId, weight, fee = 0) {
  return calcPrice(shop.cakes[cakeId].pricePerUnit, weight, fee);
}

export const money = (cents) => formatMoney(cents, shop.currency);

export const cakeName = (cakeId) => shop.cakes[cakeId].name;

export { calcPrice, formatMoney };
