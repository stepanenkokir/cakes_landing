import { shop, dayFromToday } from './config.js';

export class HttpError extends Error {
  constructor(status, message, field = '') { super(message); this.status = status; this.field = field; }
}

export const STATUS = {
  new: 'Ждёт предоплату',
  accepted: 'Принят в работу',
  baking: 'Печётся',
  ready: 'Готов',
  delivering: 'В пути',
  done: 'Доставлен',
  cancelled: 'Отменён',
};

export const NEXT = {
  new: ['accepted', 'cancelled'],
  accepted: ['baking', 'cancelled'],
  baking: ['ready', 'cancelled'],
  ready: ['delivering', 'done'],
  delivering: ['done'],
  done: [],
  cancelled: [],
};

export const canMove = (order, status) => NEXT[order.status].includes(status);

/** Поля заказа при ручной смене статуса. «Принят» фиксирует получение предоплаты. */
export function statusFields(order, status) {
  const fields = { status };
  if (status === 'accepted') fields.deposit_paid = 1;
  return fields;
}

/** Поля заказа после успешной онлайн-оплаты. Уже начатый заказ не откатывается в «принят». */
export function paidFields(order) {
  return {
    deposit_paid: 1,
    status: order.status === 'new' ? 'accepted' : order.status,
  };
}

function usPhone(v) {
  const digits = String(v ?? '').replace(/\D/g, '');
  const local = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (local.length !== 10) throw new HttpError(400, 'Укажите телефон из 10 цифр', 'phone');
  return `(${local.slice(0, 3)}) ${local.slice(3, 6)}-${local.slice(6)}`;
}

export function validate(b) {
  const text = (v, min, max, label, field) => {
    const s = typeof v === 'string' ? v.trim() : '';
    if (s.length < min || s.length > max) throw new HttpError(400, label, field);
    return s;
  };
  if (!Object.hasOwn(shop.cakes, b.cake)) throw new HttpError(400, 'Выберите торт', 'cake');
  if (!shop.weights.includes(b.weight)) throw new HttpError(400, 'Выберите вес из списка', 'weight');

  const min = dayFromToday(shop.leadDays);
  const max = dayFromToday(shop.maxDaysAhead);
  const d = String(b.date);
  const real = /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d))
    && new Date(d).toISOString().startsWith(d);
  if (!real || d < min || d > max) throw new HttpError(400, `Дата доставки: от ${min} до ${max}`, 'date');

  if (!Object.hasOwn(shop.zones, b.city)) throw new HttpError(400, 'Выберите город доставки', 'city');
  const zip = typeof b.zip === 'string' ? b.zip.trim() : '';
  if (!/^\d{5}$/.test(zip) || !shop.zones[b.city].zips.includes(zip)) {
    throw new HttpError(400, 'Сюда пока не доставляем', 'zip');
  }

  const email = typeof b.email === 'string' ? b.email.trim() : '';
  if (email && (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new HttpError(400, 'Проверьте email', 'email');
  }
  if (b.agree !== true) throw new HttpError(400, 'Нужно согласие с условиями предоплаты', 'agree');

  return {
    cake: b.cake,
    weight: b.weight,
    date: d,
    phone: usPhone(b.phone),
    name: text(b.name, 2, 80, 'Укажите имя', 'name'),
    address: text(b.address, 5, 200, 'Укажите улицу и номер дома', 'address'),
    apt: text(typeof b.apt === 'string' ? b.apt : '', 0, 40, 'Квартира — до 40 символов', 'apt'),
    city: b.city,
    zip,
    email,
    comment: text(typeof b.comment === 'string' ? b.comment : '', 0, 500, 'Комментарий — до 500 символов', 'comment'),
  };
}
