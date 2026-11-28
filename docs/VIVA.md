# Viva sheet - questions to expect and crisp answers

## Why four databases?

Each service owns the model that fits its data. The menu is polymorphic
(pizzas and drinks have different shapes) - a document store models that
naturally. Payments need strict relational integrity and an auditable ledger -
MySQL InnoDB. Dispatch is geographic - PostGIS. Orders coordinate everything
and need strong transactions plus advisory locks - Postgres. Using all four
is also the point of the project: it forces the saga.

## What is a saga? Why not 2PC?

A saga splits a distributed transaction into local transactions, each with a
compensating action. Two-phase commit needs a coordinator holding locks
across every database and blocks on failure; a saga never holds
cross-database locks, stays available during partial failure, and matches the
business reality: you cannot "un-cook" a pizza, but you can void a hold,
release a driver and restock ingredients.

## Walk me through placing an order.

Reserve stock (Mongo conditional update) -> authorize hold (MySQL AUTH
ledger row) -> assign nearest driver (PostGIS kNN) -> capture payment
(CAPTURE row) -> confirm. Each step is logged in `saga_step_log`. If step 3
finds no driver: undo 2 (VOID the hold), undo 1 (restock), order becomes
CANCELLED with `failure_reason = 'NO_DRIVER'`.

## How do you prevent double charging?

Three layers. API: the checkout idempotency key - a retried POST returns the
same order. Database: `payment.order_id` is UNIQUE - a second insert fails.
Command level: `processed_command` stores `<orderId>:<STEP>:<DO|UNDO>` - a
replayed saga step is a no-op.

## How is the money ledger protected?

`ledger_entry` is append-only: BEFORE UPDATE / BEFORE DELETE triggers raise
errors. Corrections are new rows (VOID, REFUND), never edits, so the ledger
is a complete audit trail. `v_ledger_totals` reconciles it per payment.

## Where are the triggers / views / procedures?

- Triggers: MySQL append-only ledger guards; Postgres `trg_order_status`
  audit writer.
- Views: `v_ledger_totals`, `v_saga_summary`, `v_driver_load`.
- Procedure: `refund_payment` - transactional, validates CAPTURED state,
  refuses double refunds.
- All in `services/*/db/init.sql`, demo-able live (docs/DEMO.md #5).

## What isolation problems can appear and how are they handled?

- **Overselling:** two orders racing for the last pizza base - the stock
  reservation is a single conditional update (`onHand >= qty`), so one fails
  cleanly and its saga compensates.
- **Double saga execution:** service restart mid-saga - the pg advisory lock
  (`withSagaLock`) is the worker lease; `resumeActive` re-runs unfinished
  sagas, and idempotency keys make re-runs safe.
- **Phantom reads in reports:** showcase aggregate queries read committed
  snapshot data; the append-only ledger makes financial reports repeatable.

## Normalization: is the schema in 3NF?

Orders/payments/dispatch tables are in 3NF: every non-key attribute depends
on the key only. Deliberate denormalization: checkout copies the item name
and unit price into the order (a price must not change retroactively when
the menu changes), and `order_status_history` duplicates status for audit.
Both are documented trade-offs.

## Why MongoDB for the menu? Show the polymorphism.

One `menu_items` collection holds pizzas (modifierGroups with priced
options), drinks (sizes), and parcel services - different shapes, queried
together (`scripts/queries.mjs` Q1). A relational design would need EAV or
wide nullable tables; the document model keeps each item self-describing.
The application validates shape (pricing.js refuses unknown groups).

## How does the driver matching work?

`driver.last_location` is a PostGIS geography point with a GiST index.
Assignment runs `ORDER BY last_location <-> kitchen LIMIT 1` over AVAILABLE
drivers inside a transaction that flips the driver to BUSY - the kNN
operator uses the index, and the status flip is atomic so two orders never
get the same driver (plus `assignment.order_id` is UNIQUE).

## What happens when the order service crashes mid-saga?

The saga state is in the database, not memory. On boot, `resumeActive`
finds sagas not in a terminal state and resumes them from the last logged
step; completed steps are skipped via idempotency, so the saga converges
without duplicating effects.

## Weaknesses / future work?

Single orchestrator (would shard by order id), the outbox is an audit table
rather than a broker feed (NATS/Kafka upgrade path), mock payment gateway,
no TLS in the local build. All listed in the README launch gates.
