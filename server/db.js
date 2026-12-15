import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

const path = process.env.DB_PATH || './data/orders.db';
mkdirSync(dirname(path), { recursive: true });
const db = new DatabaseSync(path);

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token TEXT NOT NULL UNIQUE,
    cake TEXT NOT NULL,
    weight REAL NOT NULL,
    date TEXT NOT NULL,
    address TEXT NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    comment TEXT NOT NULL DEFAULT '',
    total INTEGER NOT NULL,
    deposit INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    deposit_paid INTEGER NOT NULL DEFAULT 0,
    tg_chat_id INTEGER,
    channel_message_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

const COLUMNS = new Set(['status', 'deposit_paid', 'tg_chat_id', 'channel_message_id']);

export function createOrder(o) {
  const token = randomBytes(16).toString('base64url');
  const r = db.prepare(`
    INSERT INTO orders (token, cake, weight, date, address, name, phone, comment, total, deposit)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(token, o.cake, o.weight, o.date, o.address, o.name, o.phone, o.comment, o.total, o.deposit);
  return byId(Number(r.lastInsertRowid));
}

export const byId = (id) => db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
export const byToken = (t) => db.prepare('SELECT * FROM orders WHERE token = ?').get(t);
export const byChat = (chat) =>
  db.prepare('SELECT * FROM orders WHERE tg_chat_id = ? ORDER BY id DESC LIMIT 5').all(chat);
export const unposted = () =>
  db.prepare('SELECT * FROM orders WHERE channel_message_id IS NULL LIMIT 10').all();

export function update(id, fields) {
  const keys = Object.keys(fields).filter((k) => COLUMNS.has(k));
  db.prepare(`UPDATE orders SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
    .run(...keys.map((k) => fields[k]), id);
  return byId(id);
}
