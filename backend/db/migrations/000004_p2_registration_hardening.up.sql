-- 000004_p2_registration_hardening: tighten the SD-06 reviewer guard.
--
-- 000003 accepted an activation whenever `reviewed_by` differed from
-- `created_by`. That trusted a column the caller writes: a caller in scope of
-- the group could activate it with `reviewed_by` NULL, or with any third party's
-- id, while the transaction actor was still the creator. The guard now requires
-- a recorded reviewer who is the authenticated actor, and who is not the creator.
--
-- Idempotent: replaces the function definition only. Never edit an applied
-- migration; add a new one.

BEGIN;

CREATE OR REPLACE FUNCTION pamoja.groups_guard_transition() RETURNS trigger
LANGUAGE plpgsql AS
$$
BEGIN
    IF NEW.registration_status IS DISTINCT FROM OLD.registration_status THEN
        IF NOT (
            (OLD.registration_status = 'draft' AND NEW.registration_status = 'submitted')
            OR (OLD.registration_status = 'submitted' AND NEW.registration_status = 'under_review')
            OR (OLD.registration_status = 'under_review'
                AND NEW.registration_status IN ('active', 'returned', 'rejected'))
            OR (OLD.registration_status = 'returned' AND NEW.registration_status = 'submitted')
            OR (OLD.registration_status = 'active' AND NEW.registration_status = 'suspended')
            OR (OLD.registration_status = 'suspended' AND NEW.registration_status = 'active')
            OR (OLD.registration_status IN ('active', 'suspended')
                AND NEW.registration_status = 'closed')
        ) THEN
            RAISE EXCEPTION 'invalid group transition % -> %',
                OLD.registration_status, NEW.registration_status
                USING ERRCODE = 'check_violation';
        END IF;

        IF NEW.registration_status = 'active' THEN
            IF NEW.reviewed_by IS NULL THEN
                RAISE EXCEPTION 'SD-06: activation requires a recorded reviewer'
                    USING ERRCODE = 'check_violation';
            END IF;
            IF NEW.reviewed_by = NEW.created_by THEN
                RAISE EXCEPTION 'SD-06: a group is activated only by a reviewer other than its creator'
                    USING ERRCODE = 'check_violation';
            END IF;
            -- The actor is the transaction-local id the server sets from the
            -- authenticated session (db.WithActor), never a request field, so a
            -- caller cannot name somebody else as the reviewer.
            IF NEW.reviewed_by IS DISTINCT FROM pamoja.current_actor() THEN
                RAISE EXCEPTION 'SD-06: the recorded reviewer must be the authenticated actor'
                    USING ERRCODE = 'check_violation';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END
$$;

INSERT INTO public.schema_migrations (version, dirty)
VALUES (4, false)
ON CONFLICT (version) DO NOTHING;

COMMIT;
