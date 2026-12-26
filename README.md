# JUWAIRIA Store

The original storefront remains in `index.html`. The project now has a Node.js/Express API, persistent SQLite storage, server-side product pricing, checkout order creation, and a protected order dashboard.

## Run locally

1. Install Node.js 20 or newer.
2. Clone/download this repository and check out the `store-upgrade` branch.
3. In the project folder run `npm install`.
4. Copy `.env.example` to `.env`.
5. Set `ADMIN_TOKEN` to a long random secret. Keep `.env` private; it is ignored by Git.
6. Run `npm run dev`.
7. Open http://localhost:3000. Admin dashboard: http://localhost:3000/admin.html.

## Included

- Original storefront design and product collection.
- `GET /api/health` and `GET /api/products`.
- `POST /api/orders`: validates customer data and cart, calculates prices from the server catalog, and stores orders in SQLite.
- `GET /api/admin/orders`: protected by the admin token.
- `PATCH /api/admin/orders/:id`: protected order-status updates.
- Rate limiting, security headers, and private environment configuration.

## Important before accepting real customers

- Checkout currently supports **Cash on Delivery and InstaPay as manually confirmed methods**. It does not collect card details or claim a transfer is paid.
- Card payments are not enabled. Create a merchant account with a supported Egyptian payment provider (such as Paymob), then implement its server-side payment-intent, callback/webhook signature verification, and payment status reconciliation using private credentials. Never place gateway secrets in browser code or commit `.env`.
- The SQLite database is suitable for local testing or a single persistent server. Production hosting must provide persistent disk/managed database and backups.
- Review privacy policy, returns, shipping fees, inventory/stock controls, tax/invoicing, customer notifications, and production deployment before launch.
- Change the seeded product catalog and prices in `server.js` before taking orders if they are not the final approved prices.

This repository is a working development foundation, not a declaration that card processing or production compliance is complete.
