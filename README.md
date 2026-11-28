# Gather Kitchen / Delivery Network

Single-kitchen delivery platform on four Fastify services and three database engines.
The original DBMS saga project is preserved; the customer interface no longer exposes
card test tokens, saga logs or localhost service addresses.

## 5-minute evaluator guide (DBMS CP)

The fastest path from zero to every requirement, on any machine with Docker:

```
docker compose up -d --build          # all services; wait for health
node --env-file=.env scripts/seed.mjs # menu, stock, drivers, operator accounts
```

Then, in order:

1. **Place an order** at http://localhost:3000 (register any account, pick items,
   pay with the demo card). Watch the tracker step through the stages.
2. **Roles:** open http://localhost:3000/driver.html and sign in as
   **Asha / PIN 4170 (admin)**, **Rohan / 2256 (kitchen)** or **Vikas / 8873 (driver)**.
   Each role sees only the actions it may perform (the API enforces it too).
3. **Admin view:** from the kitchen board as Asha, open *Admin view* for stock,
   drivers, the payment ledger and the live saga log.
4. **Cancel + refund:** as the customer, cancel a confirmed order from its tracker
   page, or as Asha from the board. The saga undoes driver, stock and payment in
   reverse; the MySQL ledger shows the hold released or refunded.
5. **Password reset:** *Forgot your password?* on the sign-in page (the local build
   shows the token inline; production would email it).
6. **Showcase queries:** `node --env-file=.env scripts/queries.mjs` runs eleven
   queries across all four databases (guide: `docs/QUERIES.md`).
7. **ER diagrams + data model:** `docs/ER.md`. **Backup/restore:**
   `node scripts/backup.mjs` then `node scripts/restore.mjs backups/<dir>`.
8. **Failure cases:** `docs/DEMO.md` scripts declined payment, out-of-stock and
   no-driver runs and the saga compensation for each.

## What's built

- Responsive menu, search/category filters, device-local favorites and persistent cart.
- Item modifiers and quantities, server-side pricing and delivery-area validation.
- Password accounts, saved delivery address, HttpOnly expiring cookie sessions.
- Cash-on-delivery checkout, atomic idempotency keys and customer-owned order history.
- Order tracking with actual fulfillment states and an optional Google map.
- Protected kitchen workspace (`/driver.html`): prepare, ready, pickup, deliver,
  cash-collection confirmation and opt-in browser GPS. No synthetic driving.
- Internal authentication, same-origin browser APIs, CSP, rate limiting and bounded bodies.
- PostgreSQL atomic checkout + durable saga, MongoDB guarded inventory and consumption,
  PostGIS nearest-driver/replay/release, retained MySQL mock-payment ledger tests.

**This is not an online payment provider or a public deployment.** Customer checkout
uses cash on delivery, not fake card authorization. The original mock card gateway
is retained behind private service APIs for coursework tests, not presented to users.

## Start locally (Node 22.15+ and Docker)

```bash
cp .env.example .env
npm ci
# All services first. Do not seed before dispatch/database startup.
docker compose up -d --build
# Load .env into the process (Node's built-in loader):
node --env-file=.env scripts/seed.mjs
```

The seed is non-destructive: existing menus/drivers are left unchanged. The initial
catalog is starter content, not a real restaurant integration. No driver is invented
by default. For a **local-only** example driver:

```bash
# POSIX; in PowerShell: $env:SEED_EXAMPLE_DRIVERS="1"
SEED_EXAMPLE_DRIVERS=1 node --env-file=.env scripts/seed.mjs
```

Customer: http://localhost:3000 . Kitchen workspace: http://localhost:3000/driver.html .
The local workspace key is the `OPERATOR_TOKEN` in `.env`. Replace it before launch.
MySQL binds only to loopback port **3307** by default, avoiding common Windows 3306
conflicts. Internal services/databases bind only to loopback in local compose.

To pull updates without wiping existing data:

```bash
git pull
npm ci
docker compose up -d --build
```

Never run `docker compose down -v` as an upgrade step. Existing order/dispatch/payment
schemas stay compatible. The platform account/checkout table and index are created
additively at order-service startup. The Mongo migration drops the old destructive
reservation TTL index, not the records.

## Test without Docker

```bash
npm ci
npm run lint
npm test                 # 49 tests incl real MongoDB + four-service HTTP integration
npm audit --audit-level=moderate
npx playwright install chromium
npm run test:browser     # real browser, isolated ephemeral preview data
npm run preview:local    # explicit in-memory preview only, never production storage
```

`preview:local` uses ephemeral sample data and the test-only key `preview-operator-only`.
It is clearly a separate script from the durable database-backed production entrypoint.
Browser screenshots are written to `/tmp/gather-screenshots` (override `SCREENSHOT_DIR`).
CI additionally runs `test:db` against disposable MySQL 8 and Postgres 16/PostGIS.
The database script refuses to run without `ALLOW_DISPOSABLE_DB_TESTS=1`.

## Production deployment

See [deploy/OPERATIONS.md](deploy/OPERATIONS.md), [.env.example](.env.example),
[docker-compose.prod.yml](docker-compose.prod.yml) and [the implementation plan](docs/plans/PLATFORM.md).
Only Caddy exposes ports 80/443. Databases and internal APIs have no host port bindings.
Production rejects missing/weak service tokens, operator tokens and a non-HTTPS origin.
No paid hosting or domain is provisioned by this repository.

## Debug log

The terminal stays quiet on purpose (warnings and errors only). Everything else, including every saga step and each call between services, goes to `./logs/order.log`, `menu.log`, `payment.log` and `dispatch.log` as one JSON event per line. Run `docker compose up -d --build`, then `docker compose logs -f order` or open the files. Set `LOG_LEVEL=debug` in `.env` to see everything in the terminal.

When an order is cancelled, search `order.log` for `order.cancelled` (the failing step and code) and `upstream.rejected` (what the other service answered).

## Mock payment

Pay now (demo) runs a real database transaction flow with no real money or card data: hold, assign a driver, capture, all recorded in an append-only ledger. A failure at any step rolls back through the saga, releasing stock and voiding the hold. Duplicate checkouts never charge twice. Cash on delivery remains available.

## Maps

Set `GOOGLE_MAPS_API_KEY` in the environment. It is never compiled into source or
committed. **A Maps JavaScript browser key is visible in the browser by design**;
restrict it to the intended websites and APIs. Google's demo key is for testing,
not a production credential. The keyless state displays the saved destination and
coordinates, not a fake map. Driver positions appear only after GPS is shared and
are hidden after two minutes without a fresh update. There are no invented ETAs.

## Data boundaries and remaining launch gates

- The deployment is for one kitchen and a configured delivery radius (10 km default).
  Supply a real catalog, stock and driver roster before serving customers.
- Kitchen access is a single shared operator key, held in memory only by the browser.
  For multiple untrusted staff, add per-person roles, audit identity and revocation.
- Password reset, email verification, online payment, messaging, cancellation/refund
  workflow, tax invoicing and automated account deletion are not implemented.
- Fulfillment uses idempotent cross-service side effects and atomic state compare-and-set.
  Cash collection is an operator attestation, not bank reconciliation.
- MongoDB is private-network-only in the supplied profile, without separate auth.
  A hostile-host/multi-tenant environment needs TLS/auth and least-privilege DB roles.
- One orchestrator instance is supported. Horizontal scaling needs a saga worker lease.
- Rate limits are per-process. Add edge/distributed limits before multi-instance launch.
- Backups/restore drills, privacy policy, business terms, TLS/domain and monitoring are
  operator responsibilities. Do not claim compliance or a penetration test from unit tests.

## Verification record

Local verification: lint clean, 49 tests green, npm audit zero reported vulnerabilities;
real browser checkout/account/cart/history/operator flow reached DELIVERED, zero JS errors;
customer and kitchen desktop/mobile screenshots inspected. Real MongoDB is tested locally.
MySQL/Postgres/PostGIS CI checks and Docker build/runtime are **not yet claimed green**
until the current commit's CI run is observed. Laptop Docker and live Google Maps are
separate checks, not implied by a local preview.
