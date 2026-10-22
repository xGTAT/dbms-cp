# Implementation Plan - Microservices-Based Delivery Network

Course project for Database Structures and Management. Three isolated services, each
with its own database engine, coordinated by an orchestrated Saga. No cross-database
transaction exists anywhere in the system; every step is a local transaction with a
written compensating transaction.

## Stack decision

- **Language/runtime:** Node.js 22, one language for all services (JavaScript, ESM).
- **HTTP framework:** Fastify 5 per service (stateless, horizontally scalable).
- **Payments:** MySQL 8 (InnoDB) - strict ACID, row locks, append-only ledger.
- **Menus/inventory:** MongoDB 7 - polymorphic menu documents, atomic stock guards,
  multi-document transactions (requires a replica set, even a one-node one).
- **Dispatch + saga state:** PostgreSQL 16 + PostGIS - nearest-driver with
  `FOR UPDATE SKIP LOCKED`, saga tables, and Supabase-compatible SQL (Supabase is
  Postgres; the same schema runs on hosted Supabase).
- **Realtime GPS:** behind a small adapter. `supabase` mode uses Supabase Realtime
  Broadcast on private per-order channels with RLS policies (SQL in
  `services/dispatch/db/`). `local` mode (default for dev) uses a WebSocket server
  inside the dispatch service so the whole demo runs offline with no accounts.
- **Messaging between services:** authenticated HTTP commands with idempotency keys,
  retries with backoff, and a persisted saga log for crash recovery. The transactional
  outbox is implemented for order status events (see `services/order/db/init.sql`); a
  broker (RabbitMQ/Kafka) is a documented upgrade path, not a dependency.
- **Frontend:** plain HTML + Leaflet (OpenStreetMap), no build step. Customer page and
  driver-simulator page.
- **Dev environment:** Docker Compose (MySQL, MongoDB one-node replica set, PostGIS,
  all four services). No paid services required.

## Step order (Saga)

`PENDING -> RESERVE_STOCK -> AUTHORIZE_PAYMENT -> ASSIGN_DRIVER -> CAPTURE_PAYMENT (pivot) -> CONFIRMED`

The brief's wording (charge card, lock inventory, assign driver) is deliberately
reordered: the hardest-to-undo step (capturing money) comes last. A hold is voided
cheaply; a capture needs a refund. The refund variant is implemented and selectable
(`SAGA_CAPTURE_BEFORE_ASSIGN=1`) to demonstrate the brief's original order.

## Failure cases under test

A. Driver assignment fails -> void authorization (MySQL), release stock (MongoDB),
   order CANCELLED (`NO_DRIVER`).
B. Payment declined -> release stock, order CANCELLED (`PAYMENT_DECLINED`).
C. Out of stock -> nothing reserved, order CANCELLED (`OUT_OF_STOCK`).
D. Compensation fails -> retried with backoff; after N attempts the saga stays in
   `COMPENSATING` and a manual-review record is written.
E. Orchestrator crash mid-saga -> on restart, saga state + step log drive recovery
   (idempotency keys make re-execution safe).

## Milestones (one commit each)

- M0  Scaffold: npm workspaces, eslint, vitest, docker-compose, CI, env template,
      conventions + decision log.
- M1  `packages/saga-core`: persisted orchestrator state machine + unit tests for the
      success path and cases A-E.
- M2  `services/menu`: MongoDB schema, polymorphic menu seed, atomic guarded
      reserve/release with transactions, idempotency; integration tests on a real
      MongoDB (in-memory replica set binary).
- M3  `services/payment`: MySQL schema (payment, ledger_entry, processed_command),
      authorize/capture/void/refund as single local transactions, mock gateway;
      unit tests against the repository contract, compose-tested against real MySQL.
- M4  `services/dispatch`: Postgres schema (driver, assignment, location_history),
      nearest-driver pick with `FOR UPDATE SKIP LOCKED`, realtime adapter
      (local ws + Supabase), RLS policies SQL for Supabase mode.
- M5  `services/order`: orders table, saga tables, orchestrator wiring over HTTP with
      idempotency keys, dev failure-injection toggles, status API.
- M6  Web demo (customer + driver sim, Leaflet map) + CLI driver simulator.
- M7  E2E test (full saga over real HTTP, in-memory DB stand-ins), demo scripts,
      README, CI green, push.

## Definition of done per milestone

Tests pass (`npm test`), lint clean (`npm run lint`), no stray files, README/decision
log updated when behavior changes. Integration paths that need Docker are scripted
and documented, and are marked as verified-on-compose rather than claimed locally.

## Known limits (stated, not hidden)

- HTTP command transport means a crashed service is retried by the orchestrator, not
  by a broker; the outbox covers order status events only.
- `local` realtime mode has no auth; Supabase mode carries the RLS policies.
- MongoDB transactions need a replica set; the compose file runs a one-node set.
- Money is integer minor units (paise) everywhere; never floats.
- Card data is never stored; the gateway is a mock with deterministic test tokens.
