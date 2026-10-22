# Microservices-Based Delivery Network

A food/package delivery backend where three isolated services, each owning a
different database engine, act in unison through an orchestrated Saga. There is
no cross-database transaction anywhere: every step is one local ACID
transaction with a written compensating transaction. DBMS course project.

| Service | Owns | Engine | Why that engine |
|---|---|---|---|
| order | order record, saga state + step log, outbox | Postgres 16 | the saga must survive an orchestrator crash |
| payment | charges, refunds, append-only ledger | MySQL 8 (InnoDB) | money needs strict ACID and row locks |
| menu | polymorphic menus, stock, reservations | MongoDB 7 | nested modifiers are one document read, not a 5-table JOIN |
| dispatch | drivers, assignments, GPS breadcrumbs | Postgres 16 + PostGIS | nearest-driver with `FOR UPDATE SKIP LOCKED` |

## Run it

Everything is free and local. Node.js >= 20 and Docker are required.

```bash
docker compose up -d mysql mongo postgres   # databases
npm ci
npm run seed                                # menu data + demo drivers (needs services up)
docker compose up -d --build menu payment dispatch order
```

Open http://localhost:3000 for the customer demo (menu, place order, live map,
saga log). Open http://localhost:3000/driver.html for the driver GPS simulator.

Without Docker, the test suite still runs fully: `npm test` uses real HTTP
between the four services with in-memory database stand-ins, plus a real
MongoDB (in-memory replica-set binary) for the menu service. See
*Verified vs not verified* below.

## The Saga

`PENDING -> RESERVE_STOCK -> AUTHORIZE_PAYMENT -> ASSIGN_DRIVER -> CAPTURE_PAYMENT (pivot) -> CONFIRMED`

The brief's order (charge, lock, assign) is deliberately reordered so the
hardest-to-undo step comes last: a voided hold is cheap, a refund is not. Set
`SAGA_CAPTURE_BEFORE_ASSIGN=1` to run the brief's original order; the payment
compensation then falls back from void to refund automatically. Both variants
are covered by tests.

Failure cases, all implemented and tested:

- **No driver** - void authorization (MySQL), release stock (MongoDB), order
  `CANCELLED/NO_DRIVER`. Demo: `npm run demo:fail-driver`.
- **Card declined** - release stock, order `CANCELLED/PAYMENT_DECLINED`. Use
  card token `tok_decline`.
- **Out of stock** - order `CANCELLED/OUT_OF_STOCK`, nothing else touched.
- **Compensation fails** - retried with backoff; after 5 attempts the saga
  stays `COMPENSATING` (stuck) for manual review instead of silently giving up.
- **Orchestrator crash** - on restart the service resumes non-terminal sagas
  from the persisted step log. Idempotency keys (`<orderId>:<STEP>:<DO|UNDO>`)
  make re-execution safe on every service.

## The three hard parts (what the project demonstrates)

1. **Distributed transactions without 2PC.** Orchestrated Saga over HTTP
   commands with a persisted state machine (`packages/saga-core`). Each
   service's command is one local transaction plus an idempotency marker.
2. **Polymorphic menus.** Pizza (nested modifier groups: half-pepperoni,
   gluten-free crust), drinks (sizes) and parcel services share one MongoDB
   collection. Stock is reserved with a guarded atomic `$inc`
   (`onHand - reserved >= qty`) inside a multi-document transaction, so
   concurrent orders cannot oversell - tested with 50 parallel orders for 10
   units.
3. **Real-time geolocation.** Driver GPS pings go to dispatch, which samples
   breadcrumbs into Postgres (never every ping) and broadcasts on a per-order
   channel. Two modes behind one adapter: `local` (built-in WebSocket, no
   auth, dev only) and `supabase` (Realtime Broadcast on private channels;
   RLS policies in `services/dispatch/db/supabase-rls.sql`).

## Repo layout

```
packages/saga-core/      persisted orchestrator state machine (engine-agnostic)
services/order/          orders API + saga wiring + static demo UI
services/menu/           MongoDB menus/inventory
services/payment/        MySQL payments + mock gateway
services/dispatch/       Postgres/PostGIS drivers + GPS realtime adapter
web/                     customer + driver demo pages (Leaflet/OpenStreetMap)
scripts/                 seed, failure-injection demo, CLI driver simulator
PLAN.md  CONVENTIONS.md  DECISIONS.md  docker-compose.yml
```

## Testing

```bash
npm test        # 36 tests: unit + real-MongoDB integration + 4-service HTTP e2e
npm run lint
```

Useful demos: `npm run demo:fail-driver` (forced compensation), the
concurrency test in `services/menu/test/menu.int.test.js` (no oversell), and
placing an order with `tok_decline` in the UI.

## Verified vs not verified

- Verified locally by tests: saga state machine (all failure cases), MongoDB
  reserve/release on a real `mongod` including 50-way concurrency, payment
  state machine and ledger, dispatch nearest-driver and idempotency, and the
  full 4-service saga over real HTTP (with in-memory DB stand-ins).
- Verified only by construction (needs `docker compose up`): the MySQL and
  Postgres repositories, whose SQL mirrors the tested memory stand-ins. The
  compose path is scripted but was not executed in the build sandbox (no
  Docker there).
- Supabase mode is code-complete (Broadcast via REST, RLS policies included)
  but untested against a live Supabase project; it needs a hosted project and
  `REALTIME_MODE=supabase` with `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`.
- `local` realtime mode has no authentication. Treat it as demo-only.

## Honest limits

- Service-to-service transport is HTTP with retries, not a broker. The
  transactional outbox is written for order status events (durable audit
  trail); a relay to RabbitMQ/Kafka is a documented upgrade, not built.
- The payment gateway is a deterministic mock (`tok_ok` / `tok_decline` /
  limit). No real card network is involved; no card data is stored anywhere
  (gateway tokens only, integer paise only).
- MongoDB transactions require a replica set; compose runs a one-node `rs0`.
- Saga isolation anomalies are mitigated (semantic stock locks, SKIP LOCKED,
  unique constraints), not eliminated; the `PENDING` state is visible to
  customers by design.
