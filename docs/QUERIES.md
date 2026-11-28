# Showcase queries

Run all eleven with the stack healthy:

```
node --env-file=.env scripts/queries.mjs
```

Each query prints its SQL/pipeline and live results. What each one demonstrates:

| # | Database | Query | Concept |
|---|----------|-------|---------|
| Q1 | MongoDB | `menu_items.find({ restaurantId })` | Polymorphic documents: pizzas (modifier groups) and drinks (sizes) in one collection |
| Q2 | MongoDB | `$group` by `type`, `$avg` price | Aggregation pipeline |
| Q3 | MongoDB | `stock.find({ $expr: { $lte: ['$onHand', '$threshold'] } })` | `$expr` field-to-field comparison, reorder report |
| Q4 | Postgres (orders) | `order_status_history` timeline | Trigger-populated audit table (`trg_order_status`) |
| Q5 | Postgres (orders) | `v_saga_summary` | View: sagas per state (stuck / cancelled / completed), orchestration health |
| Q6 | Postgres (orders) | `GROUP BY status` + `SUM() OVER (ORDER BY status)` | Window function running total |
| Q7 | MySQL (payments) | `v_ledger_totals` | View: hold/capture/void/refund roll-up per order |
| Q8 | MySQL (payments) | `SUM(CASE WHEN kind ...)` by day | Conditional aggregation over the append-only ledger |
| Q9 | Postgres (dispatch) | `ST_Distance`, `ORDER BY <->` | PostGIS geography: nearest available drivers, GiST index |
| Q10 | Postgres (dispatch) | `v_driver_load` | View: workload per driver from assignment rows |
| Q11 | Postgres + MySQL | app-level join | Polyglot federation: one order's row + its money trail |

## Stored procedure demo (MySQL)

`refund_payment(order_id)` is called by the saga's undo step, but can be run by hand:

```
docker exec -it dbms-cp-mysql-1 mysql -upayment -ppayment_dev_pw payments \
  -e "CALL refund_payment('<order-id>'); SELECT * FROM v_ledger_totals WHERE order_id='<order-id>';"
```

It validates the payment is `CAPTURED`, writes a `REFUND` ledger entry (the
append-only triggers allow INSERTs only), and flips the payment status in the
same transaction. Calling it twice raises a clear error instead of a double refund.

## Trigger demos

- **Append-only ledger (MySQL):** `UPDATE ledger_entry SET amount_minor = 1 ...` or any
  `DELETE` on it is rejected by `ledger_entry_no_update` / `ledger_entry_no_delete`.
- **Status audit (Postgres):** every `orders.status` change lands in
  `order_status_history` via `trg_order_status`; cancel an order and re-run Q4.
