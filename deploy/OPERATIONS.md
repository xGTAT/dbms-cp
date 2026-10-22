# Operations and release gates

## Deploy
1. Back up existing data. Test restoration to an isolated environment.
2. Create `.env.production` from `.env.example`. Set DOMAIN to your owned DNS name,
   MYSQL_ROOT_PASSWORD, MYSQL_PASSWORD, PGPASSWORD, and two different random service
   and operator tokens of at least 32 characters. Do not send these through chat.
3. Set real kitchen/catalog/stock/drivers, pickup coordinates and delivery radius.
   Never describe the bundled starter catalog or example driver as live inventory.
4. Point domain DNS at the host. Allow ports 80 and 443. Caddy obtains/renews TLS.
5. `docker compose --env-file .env.production -f docker-compose.prod.yml config --quiet`
6. `docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build`
7. Inspect `docker compose ... ps`, logs, `/ready`, registration, checkout, fulfillment,
   GPS privacy and failure compensation. Run a restore drill before public access.

The production profile is standalone, not an overlay. It does not publish database,
menu, payment or dispatch ports. Keep host/firewall access restricted. The TLS proxy
is the only path to the order service; TRUST_PROXY is enabled only in this profile.

## Existing data
Do not remove volumes to upgrade. The platform table/index is additive at startup.
Mongo startup removes the legacy reservation TTL index because deleting reservation
rows without releasing counters leaks stock. Reservations are consumed at preparation
and released on failed sagas. Investigate old leaked reservation counters manually
against an export before making any corrective change.

## Configure a real catalog and driver roster
The menu_items and stock collections belong only to the menu service. Each item uses
restaurantId `rest_42` unless configured otherwise, integer paise, the pricing shape
in `services/menu/src/seed-data.js`, and stable IDs. A seed never overwrites them.
Driver records belong to dispatch Postgres: name, status AVAILABLE/OFFLINE, valid
last_location geography and last_seen_at. Do not expose database tooling publicly.
The current workspace is a fulfillment tool, not a catalog administration product.

## Backups and restore
Use private encrypted backups on a schedule appropriate to order loss tolerance:
- PostgreSQL: `pg_dump -Fc` for both orders and dispatch. Restore using `pg_restore`
  into an isolated database before replacing production.
- MySQL: `mysqldump --single-transaction payments` while retaining append-only ledger.
- MongoDB: `mongodump` with the replica-set URI. Preserve menu, stock, reservations and
  summaries together; don't restore one collection independently of its counters.
- Caddy certificate volumes and populated environment/secrets are also needed.
Never put backups, keys or customer exports in git. Define retention and deletion
policy with the business; account/address/order data is personal information.

## Monitoring and recovery
`/health` is liveness; `/ready` verifies datastore and upstream reachability.
After a process crash the persisted saga log resumes unfinished orders. A stuck
compensation stays PENDING with an internal failure reason rather than falsely saying
all cleanup completed. Alert on nonterminal orders older than a few minutes and
inspect database saga/outbox logs privately. Do not expose those logs to customers.
Use one order-service replica until worker leases/distributed scheduling are added.

## Rollback
Revert application code, rebuild containers without deleting volumes, and verify
schema compatibility in staging first. Avoid rollback after accepting data a previous
version cannot understand. Export current data before any schema edit.

## Secrets
Never commit real .env files. Maps JS keys are website-restricted public client
credentials, not server secrets. Operator/service/DB keys are private. Rotate a shared
operator key when staff change. The workspace does not persist it in localStorage.

## Acceptance before public launch
- Current CI jobs green, including real database adapters and browser tests.
- Docker build/startup and upgrade tested on the deployment host.
- Real kitchen inventory/driver availability and cash operating procedure confirmed.
- Domain TLS and secure session cookies checked from a real external browser.
- Maps key works on the exact deployed referrer, or intentional keyless operation.
- Backups restored, alerts routed, privacy and business terms supplied.
- Per-person staff roles/password reset/payment integration added if required by launch.
