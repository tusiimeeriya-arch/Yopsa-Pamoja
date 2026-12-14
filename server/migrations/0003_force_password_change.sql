-- 0003_force_password_change.sql — accounts created or reset out of band must
-- choose their own password at first sign-in. Forward-only: existing rows keep
-- the default (false) and the application clears it after a successful change.
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;
