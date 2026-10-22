# Conventions

- JavaScript ESM (`"type": "module"`), Node.js >= 20. No build step, no TypeScript.
- One service = one folder under `services/`, each with `src/`, `db/`, `test/`.
- Each service exposes two repository implementations behind the same contract:
  the real engine (`repo.mysql.js`, `repo.mongo.js`, `repo.pg.js`) and an in-memory
  stand-in (`repo.memory.js`) used by tests and offline demos. Contracts live in the
  real implementation's JSDoc.
- Money is integer minor units (`amount_minor`, paise for INR). Never floats.
- Idempotency: every cross-service command carries header `Idempotency-Key`
  formatted `<orderId>:<STEP>:<DO|UNDO>`. Services store processed keys and no-op on
  repeats.
- Errors: JSON body `{ "error": "SNAKE_CODE", "message": "human readable" }` with a
  fitting HTTP status. Known business codes: `OUT_OF_STOCK`, `PAYMENT_DECLINED`,
  `NO_DRIVER`, `NOT_FOUND`, `CONFLICT`, `BAD_REQUEST`.
- Saga step names are SNAKE_CASE verbs: `RESERVE_STOCK`, `AUTHORIZE_PAYMENT`,
  `ASSIGN_DRIVER`, `CAPTURE_PAYMENT`, `CONFIRM_ORDER`.
- Commit format: `M<n>: <what changed>` for milestones, `fix:`, `test:`, `docs:`
  otherwise. One milestone per commit.
- Tests: vitest. `*.unit.test.js` = no I/O, `*.int.test.js` = real engine (MongoDB
  in-memory replica set) or real HTTP between services.
- Ports: order 3000, menu 3001, payment 3002, dispatch 3003.
- Secrets only via env vars; `.env` never committed (`.env.example` documents keys).
