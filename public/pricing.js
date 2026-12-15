/** Считаем в центах, чтобы не было ошибок округления. fee — доставка в долларах. Предоплата — половина итога, округление вверх. */
export function price(pricePerUnit, weight, fee = 0) {
  const cake = Math.round(pricePerUnit * 100 * weight);
  const delivery = Math.round(Number(fee) * 100);
  const total = cake + delivery;
  return { total, deposit: Math.ceil(total / 2), delivery };
}

export function money(cents, currency = 'USD') {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: String(currency).toUpperCase(),
  }).format(cents / 100);
}
