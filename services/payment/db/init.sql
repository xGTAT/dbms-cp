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

-- ---------------------------------------------------------------------------
-- Coursework objects: reporting view, append-only enforcement, stored proc.
-- ---------------------------------------------------------------------------

-- Per-order money state, computed from the append-only ledger.
CREATE OR REPLACE VIEW v_ledger_totals AS
SELECT p.order_id,
       p.status,
       p.currency,
       COALESCE(SUM(CASE WHEN l.kind = 'AUTH'    THEN l.amount_minor END), 0) AS authorized_minor,
       COALESCE(SUM(CASE WHEN l.kind = 'CAPTURE' THEN l.amount_minor END), 0) AS captured_minor,
       COALESCE(SUM(CASE WHEN l.kind = 'VOID'    THEN l.amount_minor END), 0) AS voided_minor,
       COALESCE(SUM(CASE WHEN l.kind = 'REFUND'  THEN l.amount_minor END), 0) AS refunded_minor
FROM payment p
LEFT JOIN ledger_entry l ON l.payment_id = p.payment_id
GROUP BY p.payment_id, p.order_id, p.status, p.currency;

-- The ledger is append-only: make UPDATE/DELETE impossible at the engine level.
DROP TRIGGER IF EXISTS ledger_entry_no_update;
DROP TRIGGER IF EXISTS ledger_entry_no_delete;
DELIMITER $$
CREATE TRIGGER ledger_entry_no_update BEFORE UPDATE ON ledger_entry
FOR EACH ROW SIGNAL SQLSTATE '45000'
  SET MESSAGE_TEXT = 'ledger_entry is append-only: corrections are new entries'$$
CREATE TRIGGER ledger_entry_no_delete BEFORE DELETE ON ledger_entry
FOR EACH ROW SIGNAL SQLSTATE '45000'
  SET MESSAGE_TEXT = 'ledger_entry is append-only: corrections are new entries'$$

-- Stored procedure: refund a captured payment as ONE atomic unit of work.
-- Mirrors the application-level refund path; used by evaluators and ops SQL.
CREATE PROCEDURE refund_payment(IN p_order_id CHAR(36))
proc: BEGIN
  DECLARE v_payment_id BIGINT UNSIGNED;
  DECLARE v_amount BIGINT UNSIGNED;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;
  START TRANSACTION;
    SELECT payment_id, amount_minor INTO v_payment_id, v_amount
      FROM payment WHERE order_id = p_order_id AND status = 'CAPTURED' FOR UPDATE;
    IF v_payment_id IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'no captured payment for order';
    END IF;
    UPDATE payment SET status = 'REFUNDED' WHERE payment_id = v_payment_id;
    INSERT INTO ledger_entry (payment_id, kind, amount_minor)
      VALUES (v_payment_id, 'REFUND', v_amount);
  COMMIT;
END$$
DELIMITER ;
