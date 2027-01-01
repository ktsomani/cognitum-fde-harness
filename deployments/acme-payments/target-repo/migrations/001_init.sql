CREATE TABLE users (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL UNIQUE,
  ssn         TEXT,
  last_seen   BIGINT NOT NULL,
  deleted_at  BIGINT
);

CREATE TABLE payments (
  id           TEXT PRIMARY KEY,
  merchant_id  TEXT NOT NULL,
  amount_minor BIGINT NOT NULL,
  currency     TEXT NOT NULL,
  status       TEXT NOT NULL
);

CREATE TABLE refunds (
  id              TEXT PRIMARY KEY,
  payment_id      TEXT NOT NULL REFERENCES payments (id),
  amount_minor    BIGINT NOT NULL,
  idempotency_key TEXT UNIQUE
);

CREATE TABLE orders (
  id              TEXT PRIMARY KEY,
  payment_id      TEXT NOT NULL REFERENCES payments (id),
  idempotency_key TEXT UNIQUE
);

CREATE TABLE billing_ledger (
  id           TEXT PRIMARY KEY,
  payment_id   TEXT NOT NULL REFERENCES payments (id),
  amount_minor BIGINT NOT NULL,
  recorded_at  BIGINT NOT NULL
);
