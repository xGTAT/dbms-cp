# Gather Kitchen / Delivery Network - DBMS Course Project Report

**Course:** Database Management Systems (CP)
**Exam:** Wednesday, December 2, 11:00 AM - 1:00 PM

## 1. Abstract

Gather Kitchen is a food ordering and delivery platform built as four
microservices - menu, order, payment, dispatch - each owning its own database
of a different kind: MongoDB (document), PostgreSQL (relational + PostGIS),
MySQL (relational), and PostgreSQL again for dispatch. Because no single
transaction can span four databases, cross-service consistency is implemented
as a **saga**: a sequence of local transactions with compensating undo steps,
driven by an orchestrator in the order service. The project demonstrates
schema design across data models, triggers, views, stored procedures,
idempotency keys, an append-only financial ledger, geographic indexing, and
failure handling with automatic compensation.

## 2. Objectives

- Model one business domain across multiple database paradigms and justify
  the choice for each service.
- Implement a distributed transaction pattern (saga) with visible,
  queryable compensation.
- Use DBMS features as coursework objects: triggers, views, stored
  procedures, window functions, aggregation pipelines, spatial indexes.
- Guarantee financial integrity with an append-only ledger and hold /
  capture / void / refund payment lifecycle.
- Make every failure case (declined payment, out of stock, no driver)
  demonstrable end to end.

## 3. System architecture

```
browser --> order service (Fastify, :3000, serves web UI + BFF API)
                |---> menu service     --> MongoDB (menus)
                |---> payment service  --> MySQL   (payments)
                |---> dispatch service --> Postgres (dispatch, PostGIS)
                '---> order saga store --> Postgres (orders)
```

The order service is the only public entry point. It authenticates customers
(cookie sessions) and operators (PIN sign-in with roles: admin, kitchen,
driver), then calls the internal services over HTTP with a service token.

## 4. Data design

Full ER diagrams per database: `docs/ER.md`. Highlights:

- **Menu (MongoDB):** polymorphic `menu_items` collection - pizzas carry
  modifier groups, drinks carry sizes, one collection serves both
  (`restaurantId` + `type` indexed). Stock rows live beside them with
  `onHand` / `threshold`.
- **Orders (Postgres):** `orders`, `saga_instance` (1:1 with an order),
  `saga_step_log` (every DO/UNDO attempt), `outbox`, and
  `order_status_history`, which is written **only by a trigger**.
- **Payments (MySQL):** `payment` (one row per order, unique key =
  idempotency) and `ledger_entry` (append-only; UPDATE and DELETE are
  rejected by triggers). `processed_command` stores idempotency keys for
  every saga command.
- **Dispatch (Postgres + PostGIS):** `driver` with a `geography(Point,4326)`
  location (GiST index), `assignment` (one per order), sampled
  `location_history`.

## 5. The saga

Placing an order runs five steps, each a local transaction in one database:

| # | Step (DO) | Undo (compensation) |
|---|-----------|---------------------|
| 1 | Reserve stock (Mongo conditional update, `onHand >= qty`) | Restock |
| 2 | Authorize payment hold (MySQL: payment + AUTH ledger row) | Void the hold, or refund if captured |
| 3 | Assign nearest available driver (PostGIS `ORDER BY <->`) | Release driver to AVAILABLE |
| 4 | Capture payment (MySQL CAPTURE ledger row) | Refund |
| 5 | Confirm order | Mark cancelled |

Every step attempt is logged in `saga_step_log` with direction and attempt
number; the orchestrator retries a failed undo three times before flagging
the saga `MANUAL_REVIEW`. A per-order pg advisory lock (`withSagaLock`) is
the saga worker lease: only one worker can run a given order's saga, and
`resumeActive()` re-runs interrupted sagas at boot.

Idempotency is layered: unique keys (`payment.order_id`,
`assignment.order_id`), the `processed_command` table, and the checkout
idempotency key in the API mean any retried request returns the original
result instead of duplicating effects.

## 6. Coursework DBMS features

- **Triggers:** MySQL `ledger_entry_no_update` / `ledger_entry_no_delete`
  (append-only money ledger); Postgres `trg_order_status` (audit history).
- **Views:** `v_ledger_totals` (money roll-up), `v_saga_summary` (saga
  health), `v_driver_load` (driver workload).
- **Stored procedure:** `refund_payment(order_id)` - validates state,
  writes the REFUND ledger row, flips status, all in one transaction;
  refuses double refunds.
- **Transactions / isolation:** stock reservation is a conditional atomic
  update; payment state changes are multi-statement transactions; the saga
  lock uses `pg_advisory_lock`.
- **Window functions & aggregation:** running totals over orders (Q6),
  MongoDB `$group`/`$avg` pipeline (Q2), conditional aggregation by day (Q8).
- **Spatial:** GiST-indexed geography column, nearest-driver kNN query (Q9).

All eleven queries: `scripts/queries.mjs`, documented in `docs/QUERIES.md`.

## 7. Roles and security

Operator accounts are seeded with scrypt-hashed PINs. The API enforces role
gates server-side: kitchen may only advance PREPARING/READY, drivers only
OUT_FOR_DELIVERY/DELIVERED and may share GPS, admins additionally manage
stock, drivers, and view payments and sagas. Customer passwords are
scrypt-hashed; reset tokens are single-use and expire in 30 minutes;
sessions are invalidated on password reset. The UI hides actions a role may
not take, but enforcement never relies on the UI.

## 8. Testing and verification

- 58 automated tests (vitest) cover pricing, saga compensation, idempotency,
  auth, and repository behavior against real databases in Docker.
- `scripts/e2e-walk.mjs` performs a live end-to-end walk: register, order,
  saga confirmation, role logins, role gates, admin endpoints, customer
  cancel with payment reversal, and a password reset round trip.
- Failure demos are scripted in `docs/DEMO.md` with the exact database
  evidence each one leaves behind.
- Backup and restore of all four databases: `scripts/backup.mjs` /
  `scripts/restore.mjs`.

## 9. Results

The system places, tracks, cancels and refunds orders end to end across four
databases; every cross-database inconsistency introduced by a forced failure
is compensated automatically and the compensation is itself queryable
(`saga_step_log`, `v_ledger_totals`, `order_status_history`). The remaining
gap between this and a production system is discussed in the README's launch
gates: real payment gateway, message broker for the outbox, TLS termination,
and secret management.

## 10. References

- Garcia-Molina & Salem, "Sagas", SIGMOD 1987.
- PostgreSQL, MySQL 8, MongoDB and PostGIS reference manuals.
- Fowler, *Patterns of Enterprise Application Architecture* (Unit of Work,
  Identity Map patterns behind the repositories).
