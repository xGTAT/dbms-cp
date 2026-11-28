-- Order service schema: orders, saga state, saga step log, outbox.
CREATE DATABASE orders;
\c orders

CREATE TABLE IF NOT EXISTS orders (
  order_id       CHAR(36) PRIMARY KEY,
  customer_id    VARCHAR(64) NOT NULL,
  restaurant_id  VARCHAR(64) NOT NULL,
  items          JSONB NOT NULL,
  amount_minor   BIGINT,
  currency       CHAR(3) NOT NULL DEFAULT 'INR',
  status         TEXT NOT NULL CHECK (status IN ('PENDING','CONFIRMED','CANCELLED','DELIVERED')),
  failure_reason TEXT,
  card_token     TEXT,               -- gateway token only, never PAN
  pickup         JSONB,
  dropoff        JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS saga_instance (
  saga_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id       CHAR(36) NOT NULL UNIQUE,
  state          TEXT NOT NULL CHECK (state IN
                 ('STARTED','STOCK_RESERVED','PAYMENT_AUTHORIZED','DRIVER_ASSIGNED',
                  'PAYMENT_CAPTURED','CONFIRMED','COMPLETED','COMPENSATING','CANCELLED')),
  failure_reason TEXT,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS saga_step_log (
  id          BIGSERIAL PRIMARY KEY,
  saga_id     UUID REFERENCES saga_instance(saga_id),
  order_id    CHAR(36) NOT NULL,
  step        TEXT NOT NULL,
  direction   TEXT NOT NULL CHECK (direction IN ('DO','UNDO')),
  status      TEXT NOT NULL CHECK (status IN ('SENT','OK','FAILED')),
  attempt     INT NOT NULL DEFAULT 1,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Transactional outbox: status events are written in the SAME transaction as
-- the order status update. A relay would publish these to a broker; in this
-- build the orchestrator calls services directly, so the outbox is the
-- durable audit trail a broker upgrade would consume.
CREATE TABLE IF NOT EXISTS outbox (
  id           BIGSERIAL PRIMARY KEY,
  topic        TEXT NOT NULL,          -- e.g. order.confirmed
  payload      JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);

-- ---------------------------------------------------------------------------
-- Coursework objects: status-history trigger + saga reporting view.
-- ---------------------------------------------------------------------------

-- Every order status transition, recorded by trigger (audit trail).
CREATE TABLE IF NOT EXISTS order_status_history (
  id          BIGSERIAL PRIMARY KEY,
  order_id    CHAR(36) NOT NULL,
  old_status  TEXT,
  new_status  TEXT NOT NULL,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION log_order_status() RETURNS trigger AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO order_status_history (order_id, old_status, new_status)
    VALUES (OLD.order_id, OLD.status, NEW.status);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_order_status ON orders;
CREATE TRIGGER trg_order_status AFTER UPDATE ON orders
FOR EACH ROW EXECUTE FUNCTION log_order_status();

-- Saga states at a glance (how many stuck / cancelled / completed).
CREATE OR REPLACE VIEW v_saga_summary AS
SELECT s.state,
       count(*) AS sagas,
       count(*) FILTER (WHERE o.status = 'DELIVERED') AS delivered_orders,
       max(s.updated_at) AS last_transition
FROM saga_instance s
LEFT JOIN orders o ON o.order_id = s.order_id
GROUP BY s.state;
