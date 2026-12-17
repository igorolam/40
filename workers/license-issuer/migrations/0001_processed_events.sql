-- FD-6 / M5-D4: zero-PII idempotency ledger. ONLY a hash of the provider event id, the tier and a timestamp.
-- No email, no name, no token, no amount, no raw payload. Additive-only migrations (ADR-002 applies to D1 too).
CREATE TABLE IF NOT EXISTS processed_events (
  event_id_hash TEXT PRIMARY KEY NOT NULL CHECK (length(event_id_hash) = 64),
  tier TEXT NOT NULL CHECK (tier IN ('paid', 'open_door')),
  created_at TEXT NOT NULL
);
