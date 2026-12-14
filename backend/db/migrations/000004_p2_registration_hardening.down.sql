-- Reverse of 000004: restore the 000003 trigger definition. Safe: it only
-- replaces the function, it does not touch group rows.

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

        IF NEW.registration_status = 'active'
            AND NEW.reviewed_by IS NOT NULL
            AND NEW.reviewed_by = NEW.created_by THEN
            RAISE EXCEPTION 'SD-06: a group is activated only by a reviewer other than its creator'
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END
$$;

DELETE FROM public.schema_migrations WHERE version = 4;

COMMIT;
