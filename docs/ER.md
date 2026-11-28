# Data model and ER diagrams

Four databases, one per bounded context. Services own their tables; nobody
reads another service's database. Cross-service consistency is the saga's job.

## Orders (Postgres, `orders` database)

```mermaid
erDiagram
  ORDERS ||--|| SAGA_INSTANCE : "tracked by"
  SAGA_INSTANCE ||--o{ SAGA_STEP_LOG : "logs"
  ORDERS ||--o{ ORDER_STATUS_HISTORY : "audited by trigger"
  ORDERS ||--o{ OUTBOX : "emits"

  ORDERS {
    char36 order_id PK
    varchar customer_id
    varchar restaurant_id
    jsonb items
    bigint amount_minor
    text status "PENDING|CONFIRMED|CANCELLED|DELIVERED"
    text failure_reason
    text card_token "gateway token, never PAN"
    jsonb pickup
    jsonb dropoff
    timestamptz created_at
    timestamptz updated_at
  }
  SAGA_INSTANCE {
    uuid saga_id PK
    char36 order_id UK
    text state "STARTED..CONFIRMED|COMPLETED|COMPENSATING|CANCELLED"
    text failure_reason
    timestamptz updated_at
  }
  SAGA_STEP_LOG {
    bigserial id PK
    uuid saga_id FK
    char36 order_id
    text step
    text direction "DO|UNDO"
    text status "SENT|OK|FAILED"
    int attempt
    timestamptz created_at
  }
  ORDER_STATUS_HISTORY {
    bigserial id PK
    char36 order_id
    text old_status
    text new_status
    timestamptz changed_at
  }
  OUTBOX {
    bigserial id PK
    char36 order_id
    text event
    jsonb payload
    timestamptz created_at
  }
```

- `trg_order_status` (trigger) writes `ORDER_STATUS_HISTORY` on every status change.
- `v_saga_summary` (view) summarizes sagas per state (stuck / cancelled / completed) for the admin saga monitor.
- The orchestrator takes a pg advisory lock per order (`withSagaLock`) so only one
  worker runs a saga at a time - the lease the gap list asks about.

## Payments (MySQL, `payments` database)

```mermaid
erDiagram
  PAYMENT ||--o{ LEDGER_ENTRY : "append-only"
  PAYMENT {
    bigint payment_id PK
    char36 order_id UK "one payment per order (idempotency)"
    varchar customer_id
    bigint amount_minor
    char3 currency
    enum status "AUTHORIZED|CAPTURED|VOIDED|REFUNDED|FAILED"
    varchar gateway_ref
    datetime created_at
    datetime updated_at
  }
  LEDGER_ENTRY {
    bigint entry_id PK
    bigint payment_id FK
    enum kind "AUTH|CAPTURE|VOID|REFUND"
    bigint amount_minor
    datetime created_at
  }
  PROCESSED_COMMAND {
    varchar idempotency_key PK "orderId:STEP:DO|UNDO"
    datetime processed_at
  }
```

- `ledger_entry_no_update` / `ledger_entry_no_delete` (triggers) make the ledger
  append-only: money history can never be rewritten.
- `refund_payment(order_id)` (stored procedure) validates, inserts the REFUND
  entry and flips status in one transaction; a second call errors.
- `v_ledger_totals` (view) rolls holds/captures/voids/refunds up per payment.
- Hold -> capture on delivery, void on pre-capture cancel, refund after capture:
  the full hold/capture/void/refund lifecycle is visible in the ledger.

## Dispatch (Postgres + PostGIS, `dispatch` database)

```mermaid
erDiagram
  DRIVER ||--o{ ASSIGNMENT : "works"
  DRIVER ||--o{ LOCATION_HISTORY : "leaves breadcrumbs"

  DRIVER {
    uuid driver_id PK
    text name
    text status "OFFLINE|AVAILABLE|BUSY"
    geography last_location "Point, 4326 - GiST indexed"
    timestamptz last_seen_at
  }
  ASSIGNMENT {
    uuid assignment_id PK
    char36 order_id UK "one assignment per order (idempotency)"
    uuid driver_id FK
    text status "ASSIGNED|PICKED_UP|DELIVERED|RELEASED"
    timestamptz created_at
  }
  LOCATION_HISTORY {
    bigserial id PK
    uuid driver_id FK
    char36 order_id
    geography pos
    timestamptz recorded_at
  }
```

- `v_driver_load` (view): per-driver active assignments and completed deliveries.
- Nearest-driver selection uses `ORDER BY last_location <-> point` over the GiST index.
- GPS pings are sampled client-side (>=10 s apart) so the table stays small.

## Menu (MongoDB, `menus` database)

```mermaid
erDiagram
  MENU_ITEM }o--|| STOCK : "consumes"

  MENU_ITEM {
    string _id PK "item_margherita ..."
    string restaurantId
    string type "pizza|drink|parcel_service (polymorphic)"
    string name
    int priceMinor
    array modifierGroups "pizzas only"
    array sizes "drinks only"
  }
  STOCK {
    string _id PK "pizza_base ..."
    string restaurantId
    int onHand
    int threshold
  }
```

- One collection, different shapes per `type` - the polymorphic-document pattern;
  schema validation keeps required fields honest.
- Stock decrements happen in the saga with a conditional update
  (`onHand >= qty`), so overselling fails the step instead of going negative.
