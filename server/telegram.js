import { shop, money, cakeName } from './config.js';
import { STATUS, NEXT, canMove, statusFields } from './orders.js';
import * as db from './db.js';

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHANNEL = process.env.TELEGRAM_CHANNEL_ID;
const API = process.env.TELEGRAM_API_URL || 'https://api.telegram.org';
const ADMINS = new Set((process.env.ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean));

export const botUsername = process.env.TELEGRAM_BOT_USERNAME || '';
export const enabled = Boolean(TOKEN && CHANNEL);

const BUTTON = {
  accepted: 'Предоплата получена',
  baking: 'Печём',
  ready: 'Готов',
  delivering: 'Везём',
  done: 'Доставлен',
  cancelled: 'Отменить',
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function call(method, body, timeoutMs = 10_000) {
  const res = await fetch(`${API}/bot${TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => null);
  if (!data?.ok) throw new Error(`Telegram ${method}: ${data?.description || res.status}`);
  return data.result;
}

async function safeCall(method, body) {
  try {
    return await call(method, body);
  } catch (e) {
    console.error(e.message);
  }
}

function formatAddress(o) {
  const street = [o.address, o.apt].filter(Boolean).join(', ');
  const city = shop.zones[o.city]?.name || o.city || '';
  const tail = city || o.zip ? `${city}${city ? ', ' : ''}CA${o.zip ? ` ${o.zip}` : ''}` : '';
  return [street, tail].filter(Boolean).join(', ');
}

function channelText(o) {
  return [
    `<b>Заказ №${o.id}</b> — ${STATUS[o.status]}`,
    '',
    `${cakeName(o.cake)}, ${o.weight} ${shop.weightUnit}`,
    `Доставка: ${o.date}`,
    `Адрес: ${esc(formatAddress(o))}`,
    `Клиент: ${esc(o.name)}, ${esc(o.phone)}`,
    o.email ? `Email: ${esc(o.email)}` : null,
    o.comment ? `Комментарий: ${esc(o.comment)}` : null,
    '',
    o.delivery_fee ? `Доставка: ${money(o.delivery_fee)}` : null,
    `Итого: ${money(o.total)}`,
    `Предоплата: ${money(o.deposit)} — ${o.deposit_paid ? 'получена' : 'НЕ получена'}`,
    `При получении: ${money(o.total - o.deposit)}`,
  ].filter((l) => l !== null).join('\n');
}

const keyboard = (o) => ({
  inline_keyboard: [NEXT[o.status].map((s) => ({ text: BUTTON[s], callback_data: `s:${o.id}:${s}` }))],
});

/** Отправить новый заказ в канал или обновить уже отправленное сообщение. */
export async function syncChannel(o) {
  if (!enabled) return;
  const msg = { chat_id: CHANNEL, text: channelText(o), parse_mode: 'HTML', reply_markup: keyboard(o) };
  if (o.channel_message_id) {
    await safeCall('editMessageText', { ...msg, message_id: o.channel_message_id });
    return;
  }
  const sent = await safeCall('sendMessage', msg);
  if (sent) db.update(o.id, { channel_message_id: sent.message_id });
}

export async function alertChannel(text) {
  if (!enabled) return;
  await safeCall('sendMessage', { chat_id: CHANNEL, text });
}

export async function notifyClient(o) {
  if (!enabled || !o.tg_chat_id) return;
  const text = `Заказ №${o.id} (${cakeName(o.cake)}, ${o.date}): ${STATUS[o.status]}`;
  await safeCall('sendMessage', { chat_id: o.tg_chat_id, text });
}

/** Канал и клиент узнают об одном и том же изменении заказа. */
export async function orderChanged(order) {
  await syncChannel(order);
  await notifyClient(order);
}

async function onCallback(q) {
  const answer = (text) => call('answerCallbackQuery', { callback_query_id: q.id, text });
  if (!ADMINS.has(String(q.from.id))) return answer('Нет доступа');
  if (String(q.message?.chat.id) !== CHANNEL && `@${q.message?.chat.username}` !== CHANNEL) return answer('Нет доступа');

  const [, id, status] = /^s:(\d+):(\w+)$/.exec(q.data || '') || [];
  const order = id && db.byId(Number(id));
  if (!order || !canMove(order, status)) return answer('Статус уже изменён');

  const updated = db.update(order.id, statusFields(order, status));
  await answer(STATUS[status]);
  await orderChanged(updated);
}

async function onMessage(m) {
  if (m.chat.type !== 'private' || !m.text) return;
  const say = (text) => call('sendMessage', { chat_id: m.chat.id, text });
  const [cmd, arg] = m.text.trim().split(/\s+/);

  if (cmd === '/start' && arg) {
    const order = db.byToken(arg);
    if (!order) return say('Заказ не найден. Откройте ссылку со страницы заказа ещё раз.');
    db.update(order.id, { tg_chat_id: m.chat.id });
    return say(`Заказ №${order.id} подключён. Сейчас: ${STATUS[order.status]}.\nНапишу, когда статус изменится.`);
  }
  if (cmd === '/status' || cmd === '/start') {
    const orders = db.byChat(m.chat.id);
    if (!orders.length) return say('Заказов пока нет. После оформления на сайте нажмите «Следить в Telegram».');
    return say(orders.map((o) => `№${o.id} ${cakeName(o.cake)}, ${o.date}: ${STATUS[o.status]}`).join('\n'));
  }
  return say('Команда /status покажет статус ваших заказов.');
}

export async function startBot() {
  if (!enabled) return console.warn('Telegram выключен: задайте TELEGRAM_BOT_TOKEN и TELEGRAM_CHANNEL_ID');

  // Повторная отправка заказов, которые не ушли в канал из-за сбоя.
  setInterval(async () => {
    for (const o of db.unposted()) await syncChannel(o);
  }, 60_000).unref();

  let offset = 0;
  for (;;) {
    try {
      const updates = await call('getUpdates',
        { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] }, 40_000);
      for (const u of updates) {
        offset = u.update_id + 1;
        try {
          if (u.callback_query) await onCallback(u.callback_query);
          else if (u.message) await onMessage(u.message);
        } catch (e) {
          console.error(e.message);
        }
      }
    } catch (e) {
      console.error(e.message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}
