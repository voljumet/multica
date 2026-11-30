CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS device_push_tokens_token_idx
    ON device_push_tokens (token);
