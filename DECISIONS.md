# Decision Log

1. **One language (Node.js) for all services.** A course project gains nothing from
   polyglot services; the DB engines are the point.
2. **Orchestration over choreography.** Four steps plus compensations across three
   engines; one readable state machine beats five implicit event subscriptions.
   Cost: the orchestrator must persist its own state (it does, in Postgres).
3. **Authorize first, capture last.** A voided hold is cheap; a refund is not. The
   brief's original order (charge first) is available behind
   `SAGA_CAPTURE_BEFORE_ASSIGN=1` to demonstrate the refund compensation instead.
4. **HTTP commands, not a broker.** The research flags a broker as optional. The
   outbox pattern is kept where it protects real data (order status events).
5. **MongoDB for menus is the honest fit.** Nested modifier groups (half-pepperoni,
   gluten-free crust) are one document read instead of a 5-table JOIN. The price:
   transactions need a replica set and do not span engines (hence the saga).
6. **Supabase is used as Postgres + Realtime.** The same SQL runs on plain Postgres
   with PostGIS for local dev; Supabase mode adds Realtime Broadcast + RLS policies.
7. **Realtime behind an adapter.** Hosted Supabase is not required to demo: a local
   WebSocket adapter streams GPS with the same per-order channel shape. Stated
   openly: local mode has no auth, Supabase mode enforces RLS.
8. **Money as integers, ledger append-only, card tokens only.** Standard payment
   hygiene; the gateway is a deterministic mock.
9. **In-memory repo stand-ins for tests.** The sandbox CI has no Docker; engine-real
   coverage comes from mongodb-memory-server and compose scripts on a dev machine.
