-- 0004_money_controls.sql — closes the P-A money/access gaps from the concept
-- traceability matrix (docs/REQUIREMENTS_TRACEABILITY.md):
--   R-LN-5  the agreement records the actual borrower and liability structure
--   R-LN-7  borrower verification is recorded before approval
--   R-LN-6  committee decisions need several approvers, each role recorded
--   R-PY-8  receipt evidence is typed; a screenshot alone never confirms
--   R-PY-9  inbound provider messages are deduplicated by provider message id

-- R-LN-5 / R-LN-7: borrower identity, liability basis and verification.
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS borrower_type text NOT NULL DEFAULT 'group';
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS borrower_person_id uuid REFERENCES persons(id);
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS liability_structure text;
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS borrower_verified_by uuid REFERENCES users(id);
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS borrower_verified_at timestamptz;
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS borrower_verification_ref text;

ALTER TABLE loan_applications DROP CONSTRAINT IF EXISTS loan_borrower_type_check;
ALTER TABLE loan_applications ADD CONSTRAINT loan_borrower_type_check
  CHECK (borrower_type IN ('group', 'member', 'joint'));

-- R-LN-6: record which role gave each approval, so a committee decision can
-- prove it was not one person approving twice.
ALTER TABLE approval_steps ADD COLUMN IF NOT EXISTS actor_role text;

-- R-PY-8: evidence type. A screenshot on its own is not independent source
-- evidence, so a screenshot-only receipt stays unconfirmed.
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS evidence_type text NOT NULL DEFAULT 'other';
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS source_verified_by uuid REFERENCES users(id);
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS source_verified_at timestamptz;

ALTER TABLE receipts DROP CONSTRAINT IF EXISTS receipts_evidence_type_check;
ALTER TABLE receipts ADD CONSTRAINT receipts_evidence_type_check
  CHECK (evidence_type IN ('bank_statement', 'mobile_money_statement', 'provider_receipt', 'deposit_slip', 'screenshot', 'other'));

-- R-PY-9: a repeated provider message (bank or mobile-money notification) is
-- stored once. The unique key is the provider's own message id.
CREATE TABLE IF NOT EXISTS provider_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  provider_message_id text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_message_id)
);
