# SteKir Cakes — лендинг предзаказа

Node.js 22.13+, без npm-зависимостей (встроенные `http` и `node:sqlite`).

    public/          лендинг, форма, pricing.js (общая цена)
    config/shop.json цены, торты, зоны доставки  <-- начните отсюда
    server/config.js сроки и расчёт цены
    server/orders.js проверка заказа и переходы статусов
    server/index.js  API и вебхук Stripe
    server/telegram.js канал и бот
    deploy/          Caddyfile и systemd-юнит

## Локально
    cp .env.example .env    # для локальной проверки поставьте BASE_URL=http://localhost:3000
    npm start
    npm test                # тесты с имитацией Telegram и Stripe

## Telegram
1. @BotFather → /newbot. Токен и username — в `.env`.
2. Создайте приватный канал, добавьте бота администратором (право публиковать).
3. ID канала: перешлите пост из канала боту @userinfobot.
4. Ваш ID от @userinfobot — в `ADMIN_IDS`. Только эти люди могут нажимать кнопки статусов.

Статусы: ждёт предоплату → принят → печётся → готов → в пути → доставлен (или отменён).
Клиент после заказа жмёт «Следить в Telegram», затем Start — и получает уведомления.

## Stripe (необязательно)
1. `STRIPE_SECRET_KEY` из Dashboard (сначала тестовый `sk_test_...`).
2. Webhook на `https://ВАШ-ДОМЕН/api/stripe/webhook`, события
   `checkout.session.completed` и `checkout.session.async_payment_succeeded`.
3. Секрет вебхука `whsec_...` — в `STRIPE_WEBHOOK_SECRET`.

## Деплой на Ubuntu (AWS)
В Security Group открыты 80 и 443; A-запись домена указывает на сервер.
Если на этом сервере уже работает Nginx, он занимает 80/443 — Caddy не запустится.
Тогда либо добавьте proxy_pass на 127.0.0.1:3000 в Nginx, либо перенесите сайты в Caddy.

    node -v                                  # должно быть 22.13 или новее
    sudo useradd --system --no-create-home stekir
    sudo mkdir -p /opt/stekir-landing
    sudo cp -r . /opt/stekir-landing/
    cd /opt/stekir-landing
    sudo cp .env.example .env && sudo nano .env
    sudo chown root:root .env && sudo chmod 600 .env
    sudo cp deploy/stekir.service /etc/systemd/system/
    sudo systemctl daemon-reload && sudo systemctl enable --now stekir
    journalctl -u stekir -f                  # логи

Затем добавьте блок из `deploy/Caddyfile` в `/etc/caddy/Caddyfile` и
`sudo systemctl reload caddy`. Если node лежит не в `/usr/bin/node` (nvm), поправьте `ExecStart`.

## Бэкап
    sudo apt install sqlite3
    sudo sqlite3 /var/lib/stekir/orders.db ".backup /root/orders-backup.db"

## Перед запуском
- Поставьте свои цены, зоны и стоимость доставки в `config/shop.json` (сейчас примерные) и проверьте единицу веса.
- Фото торта: файл в `public/img/` и поле `photo` (например `/img/napoleon.webp`). Без фото остаётся рисунок.
- Подсказки адреса: `GOOGLE_MAPS_KEY` в `.env`. Ключ ограничьте по HTTP referrer. Пусто — адрес вводится вручную.
- Добавьте на сайт контакты и политику обработки данных (имя, телефон, адрес).
