-- Refresh grace: when two requests redeem the same refresh token at once, the second is let through for a
-- few seconds, as long as the session the first one made is still alive. replaced_by points at that session.
--
-- A nullable column: no meaningful lock, safe while the API is serving, and the old code ignores it.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS replaced_by uuid REFERENCES sessions(id) ON DELETE SET NULL;
