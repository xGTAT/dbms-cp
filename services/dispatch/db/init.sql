-- Dispatch service schema (Postgres 16 + PostGIS; also runs on hosted Supabase).
CREATE DATABASE dispatch;
\c dispatch

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS driver (
  driver_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('OFFLINE','AVAILABLE','BUSY')) DEFAULT 'OFFLINE',
  last_location geography(Point, 4326),
  last_seen_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS driver_loc_gix ON driver USING gist (last_location);

CREATE TABLE IF NOT EXISTS assignment (
  assignment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id      CHAR(36) NOT NULL UNIQUE,     -- idempotency: one assignment per order
  driver_id     UUID NOT NULL REFERENCES driver(driver_id),
  status        TEXT NOT NULL CHECK (status IN ('ASSIGNED','PICKED_UP','DELIVERED','RELEASED')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sampled breadcrumbs only: every GPS ping must NOT become a DB write.
CREATE TABLE IF NOT EXISTS location_history (
  id          BIGSERIAL PRIMARY KEY,
  driver_id   UUID NOT NULL REFERENCES driver(driver_id),
  order_id    CHAR(36),
  pos         geography(Point, 4326) NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Coursework object: driver workload view.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_driver_load AS
SELECT d.driver_id,
       d.name,
       d.status,
       count(a.assignment_id) FILTER (WHERE a.status = 'ASSIGNED') AS active_assignments,
       count(a.assignment_id) AS total_assignments,
       max(a.created_at) AS last_assignment_at
FROM driver d
LEFT JOIN assignment a ON a.driver_id = d.driver_id
GROUP BY d.driver_id, d.name, d.status;
