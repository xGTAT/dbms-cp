-- Payment service schema (MySQL 8, InnoDB). Money is integer minor units.
-- The ledger is append-only: never UPDATE or DELETE ledger_entry rows.
CREATE TABLE IF NOT EXISTS payment (
  payment_id     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id       CHAR(36) NOT NULL,
  customer_id    VARCHAR(64) NOT NULL,
  amount_minor   BIGINT UNSIGNED NOT NULL,
  currency       CHAR(3) NOT NULL DEFAULT 'INR',
  status         ENUM('AUTHORIZED','CAPTURED','VOIDED','REFUNDED','FAILED') NOT NULL,
  gateway_ref    VARCHAR(100),
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_payment_order (order_id)      -- idempotency: one payment per order
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ledger_entry (
  entry_id     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  payment_id   BIGINT UNSIGNED NOT NULL,
  kind         ENUM('AUTH','CAPTURE','VOID','REFUND') NOT NULL,
  amount_minor BIGINT UNSIGNED NOT NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (payment_id) REFERENCES payment(payment_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS processed_command (
  idempotency_key VARCHAR(100) PRIMARY KEY,     -- <orderId>:<STEP>:<DO|UNDO>
  processed_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
