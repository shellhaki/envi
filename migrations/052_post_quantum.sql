-- Post-quantum keys (X-Wing) for people, agents and data keys. Adds columns only: nothing changes until
-- server/scripts/post-quantum.ts --start. Safe to run while the API is live, and more than once.
ALTER TABLE user_keys ADD COLUMN IF NOT EXISTS private_by_previous bytea;
ALTER TABLE encryption_state ADD COLUMN IF NOT EXISTS post_quantum boolean NOT NULL DEFAULT false;
ALTER TABLE environments ADD COLUMN IF NOT EXISTS pq_key_version integer NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS kv_pq_key_version integer NOT NULL DEFAULT 0;
