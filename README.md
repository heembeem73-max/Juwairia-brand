# JUWAIRIA Store

The existing JUWAIRIA storefront is preserved in `index.html`. This repository now includes a Node.js/Express foundation for real order submission and protected order viewing.

## Run locally

1. Install Node.js 20 or newer.
2. In this folder run `npm install`.
3. Copy `.env.example` to `.env` and set a private, random `ADMIN_TOKEN`.
4. Run `npm run dev`.
5. Open http://localhost:3000.

Health check: http://localhost:3000/api/health

## Current status

- Existing storefront UI: preserved.
- API health endpoint: available.
- Order submission endpoint: validates customer details and cart shape.
- Admin order endpoint: protected by `ADMIN_TOKEN`.
- Card payments: **not active yet**. Paymob credentials and a server-side payment-intent/verification flow are required before accepting online card payments. Never put gateway secrets in browser code or commit a real `.env` file.
- Orders currently live in server memory and are lost when the server restarts. A persistent database is required before production.
- Product prices must be moved to a server-controlled catalog before accepting paid orders.

## API

- `GET /api/health`
- `POST /api/orders` with `customer`, `items`, and `paymentMethod` (`cod`, `instapay`, or `paymob`).
- `GET /api/admin/orders` with `Authorization: Bearer <ADMIN_TOKEN>`.

Do not use this starter for live payments or production orders until the remaining payment, database, inventory, privacy, and deployment work is complete.
