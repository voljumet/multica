CREATE INDEX CONCURRENTLY IF NOT EXISTS device_push_tokens_user_id_idx
    ON device_push_tokens (user_id);
