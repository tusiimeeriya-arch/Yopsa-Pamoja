-- 0005_workflow_gaps.sql — closes the P-B workflow gaps from the concept
-- traceability matrix (docs/REQUIREMENTS_TRACEABILITY.md):
--   R-ME-1  a meeting records its own secretary and chairperson
--   R-WF-6  comments can be attached to a specific meeting
--   R-LN-4  authorised-signatory evidence is attached and required at submit
--   R-LN-9  a loan application has a responsible owner
--   R-LN-11 affordability is assessed on record before approval
--   R-OF-3  a conflicting retry reports which fields conflict

-- R-ME-1: the meeting's own officers, not only the group's current leadership.
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS secretary_person_id uuid REFERENCES persons(id);
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS chairperson_person_id uuid REFERENCES persons(id);

-- R-WF-6: a comment may belong to a meeting as well as to a group.
ALTER TABLE comments ADD COLUMN IF NOT EXISTS meeting_id uuid REFERENCES meetings(id);
CREATE INDEX IF NOT EXISTS idx_comments_meeting ON comments(meeting_id);

-- R-LN-4: the authorised signatories' evidence is its own document.
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS signatory_evidence_ref text;

-- R-LN-9: one named owner is responsible for moving the application forward.
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS responsible_user_id uuid REFERENCES users(id);

-- R-LN-11: affordability is a recorded assessment, not an opinion.
-- attendance alone is never a reason to lend (docs/ASSUMPTIONS.md A-043).
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS monthly_income bigint;
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS monthly_obligations bigint;
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS affordability_assessed_by uuid REFERENCES users(id);
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS affordability_assessed_at timestamptz;
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS affordability_note text;

ALTER TABLE loan_applications DROP CONSTRAINT IF EXISTS loan_monthly_income_check;
ALTER TABLE loan_applications ADD CONSTRAINT loan_monthly_income_check
  CHECK (monthly_income IS NULL OR monthly_income >= 0);
ALTER TABLE loan_applications DROP CONSTRAINT IF EXISTS loan_monthly_obligations_check;
ALTER TABLE loan_applications ADD CONSTRAINT loan_monthly_obligations_check
  CHECK (monthly_obligations IS NULL OR monthly_obligations >= 0);

-- R-OF-3: keep the request payload so a conflicting retry can show which
-- fields differ instead of only saying that something differs.
ALTER TABLE idempotency_keys ADD COLUMN IF NOT EXISTS payload jsonb;
