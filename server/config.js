// Всё, что вы будете менять чаще всего: цены, вес, сроки.
export const shop = {
  name: 'SteKir Cakes',
  currency: 'usd',
  weightUnit: 'lb',            // 'lb' или 'kg' — цены ниже задаются за эту единицу
  weights: [2, 3, 4, 5, 6, 8], // доступные размеры
  leadDays: 2,                 // минимум дней от сегодня до доставки
  maxDaysAhead: 90,
  timeZone: 'America/Los_Angeles',
  cakes: {
    napoleon:  { name: 'Наполеон',  pricePerUnit: 22, about: 'Тонкие слоёные коржи и заварной крем. Хрустящая крошка сверху.' },
    smetannik: { name: 'Сметанник', pricePerUnit: 20, about: 'Мягкие коржи и сметанный крем с лёгкой кислинкой.' },
    medovik:   { name: 'Медовик',   pricePerUnit: 21, about: 'Медовые коржи, пропитанные кремом. Насыщенный и нежный.' },
  },
};

/** Сегодняшняя дата (YYYY-MM-DD) в часовом поясе кондитерской, плюс n дней. */
export function dayFromToday(n, now = new Date()) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: shop.timeZone }).format(now);
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Считаем в центах, чтобы не было ошибок округления. */
export function price(cakeId, weight) {
  const total = Math.round(shop.cakes[cakeId].pricePerUnit * 100 * weight);
  const deposit = Math.ceil(total / 2);
  return { total, deposit, balance: total - deposit };
}

export const money = (cents) => `$${(cents / 100).toFixed(2)}`;
