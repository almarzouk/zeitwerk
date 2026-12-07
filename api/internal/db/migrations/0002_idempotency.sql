-- Stored responses for writes sent with an Idempotency-Key header.
-- Keyed by user, so one user's key can never replay another user's response.
CREATE TABLE idempotency_keys (
    user_id     uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    key         text        NOT NULL CHECK (length(key) BETWEEN 1 AND 128),
    method      text        NOT NULL,
    path        text        NOT NULL,
    body_hash   bytea       NOT NULL,
    status      int,                      -- NULL while the first request is in flight
    content_type text,
    response    bytea,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key)
);
CREATE INDEX idempotency_keys_created_idx ON idempotency_keys (created_at);
