# Failure-case demo scripts

Each script ends with the database evidence an evaluator can check. Run the
stack and seed first (`docker compose up -d --build`, `node --env-file=.env scripts/seed.mjs`).

## 1. Declined payment -> saga compensates, nothing reserved

1. Build a cart above Rs 5,000 (the mock gateway's charge limit) and place the
   order with the demo card.
2. The order fails: the UI shows the payment was declined and nothing was charged.
   (`LIMIT_EXCEEDED` is the decline code; the gateway also has a `tok_decline`
   token used by service tests.)

Evidence:
- Postgres `orders.status = 'CANCELLED'`, `failure_reason = 'PAYMENT_DECLINED'`.
- `saga_instance.state = 'COMPENSATING' -> 'CANCELLED'`; `saga_step_log` shows the
  stock reservation UNDO (stock is put back).
- MongoDB `stock.onHand` is unchanged after the undo.
- MySQL has no `payment` row for the order (authorization never succeeded).

## 2. Out of stock -> order rejected before payment

1. As Asha (admin), open Admin view and set `pizza_base` stock to `0`.
2. Order any pizza. Checkout fails with an out-of-stock message.

Evidence:
- The saga stops at the stock step: `saga_step_log` shows `RESERVE_STOCK DO FAILED`.
- MySQL has no ledger rows for the order: payment is never attempted when stock fails.
- Restore stock in Admin view (set it back) for the next demo.

## 3. No driver available -> payment voided automatically

1. As Asha, take every driver offline in Admin view.
2. Place a normal order with the demo card. The order fails with
   `failure_reason = 'NO_DRIVER'`.

Evidence:
- MySQL `v_ledger_totals`: the AUTH hold is matched by a VOID entry - the
  customer was never charged.
- `saga_step_log` shows the undo order: driver release skipped (none assigned),
  payment voided, stock restocked.
- MongoDB `stock.onHand` returns to its pre-order value.

## 4. Customer cancel after confirmation -> hold released, stock restocked

1. Place an order normally (drivers back online).
2. From the order tracker, press *Cancel this order* while it is confirmed
   (or as Asha, *Cancel & restock* on the board).

Evidence:
- `order_status_history` (trigger-written) shows `CONFIRMED -> CANCELLED`.
- MySQL ledger shows VOID if the payment was still a hold, REFUND if it had
  been captured - both visible in the tracker's payment details.
- MongoDB `stock.onHand` increases by the order's quantities.

## 5. Append-only ledger and audit triggers

```
docker exec -it dbms-cp-mysql-1 mysql -upayment -ppayment_dev_pw payments \
  -e "UPDATE ledger_entry SET amount_minor = 1 LIMIT 1;"
-- ERROR: ledger is append-only (trigger ledger_entry_no_update)

docker exec -it dbms-cp-postgres-1 psql -U postgres orders \
  -c "SELECT * FROM order_status_history ORDER BY changed_at DESC LIMIT 5;"
-- one row per status change, written by trg_order_status
```

## 6. Saga worker lease

Restart the order service mid-order (`docker compose restart order`). On boot,
`resumeActive` re-runs any unfinished saga; the pg advisory lock (`withSagaLock`)
means a second worker can never double-run the same order's steps. Evidence:
`saga_step_log` has no duplicated successful DO steps per order.
