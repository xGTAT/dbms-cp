# Delivery Network platform implementation

## Scope and product choices
A focused single-kitchen delivery platform, retaining the four-service architecture and three database engines. No invented partner restaurants, ratings, delivery promises, reviews or promotional savings. Existing sample menu remains starter content until the operator replaces it. Customer-facing pages do not contain saga diagnostics or developer controls.

Reference patterns inspected: Swiggy discovery/search and cart customization (https://www.swiggy.com/ and https://mobbin.com/explore/flows/5b80a85e-49f1-4b55-801c-619bdc7e1f8f); Uber order progress and assigned-driver map (https://help.uber.com/en/ubereats/restaurants/article/check-the-status-of-my-order?nodeId=0341399a-092f-4012-b4c6-478b9906700d). Design: quiet ivory, ink, orange, flat wordmark, food imagery, compact cards, responsive navigation, progressive details and reduced-motion support.

## Milestones and acceptance checks

### P0: Plan and audit
Record existing behavior, production risks and preserved functionality. Inspect customer and driver views before replacement. Commit this plan.

### P1: Account and security boundary
- Password accounts using salted scrypt; opaque, expiring server-side sessions stored as token hashes; HttpOnly SameSite cookies; secure cookies in production.
- Order ownership, same-origin checks, bounded request sizes, rate limiting and sanitized errors.
- Internal service shared-token checks, private Docker network and no public database ports in production.
- Customer reads never expose card tokens, other users or raw saga logs.
- Tests for authentication, cross-account reads, validation and production fail-closed configuration.

### P2: Customer commerce and fulfillment
- Search, category filters, favorites, modifiers, quantity-controlled persistent cart, checkout with saved address and explicit coordinates.
- Server validates menu membership and prices; checkout keys prevent duplicate orders and reject changed payload replay.
- Cash-on-delivery orders are distinct from the legacy test gateway. No real-card capture claims.
- Order history, repeat order, customer progress and protected assigned-driver details.
- Operator workflow for preparation, pickup, delivery and payment collection; validated transitions, inventory consumption and driver release. Operator token is configured privately, never bundled.
- Preserve crash-resumable stock/dispatch saga and ledger test mode. Improve replay and stuck-state handling found in audit.

### P3: Polished responsive interface and maps
- Customer: menu, cart/checkout, sign-in/register, profile, history, order tracking.
- Operator: protected order board, fulfillment controls and driver GPS capture without synthetic movement.
- Google Maps key via runtime env configuration only; graceful map fallback with coordinates when unavailable, no invented driver position or ETA.
- Clear loading/empty/error states, focus handling, labels, keyboard operation, toasts and measured transitions. No developer badges or exposed diagnostic text.
- Inspect actual desktop and mobile pixels for every view; browser exercise account, cart, checkout, history and fulfillment.

### P4: Deployment, regression and handoff
- Production compose with mandatory credentials, persistent volumes, healthchecks and restart policy, TLS proxy example, backups/migration instructions and readiness checks.
- Correct local startup and non-destructive seed behavior. Existing data must not be wiped to upgrade.
- Expand CI with real MySQL/Postgres/PostGIS adapter checks where infrastructure supports it.
- Run lint, full suite, UI flows, dependency audit and secret scan; fix failures, then commit/push each milestone.
- Record exactly what ran locally/CI versus what needs operator infrastructure. No claim of public deployment without a real deployment.

## Launch gates outside code
A real kitchen/catalog and driver roster; verified operator access and credentials; production domain/TLS and backups; billed and domain-restricted Google Maps key (demo key is testing-only); privacy/legal/business policies; merchant gateway if online payments are required. No paid infrastructure is provisioned without approval.
