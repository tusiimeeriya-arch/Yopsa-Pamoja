# Yopsa Pamoja — Concept Compliance Traceability Matrix

**Pass 1 of 4 — analysis only; no application code was changed in that pass.**
**Pass 2 closed the P-A money/access gaps: R-MD-4, R-PY-8, R-PY-9, R-LN-5,
R-LN-6, R-LN-7, R-LN-8 and R-LA-11 moved to COMPLETE AND TESTED.**
**Pass 3 closed the P-B workflow gaps: R-WF-6, R-WF-13, R-WF-16, R-ME-1, R-LN-4,
R-LN-9, R-LN-11, R-LN-12 and R-OF-3 moved to COMPLETE AND TESTED.
Pass 4 (this revision) closed the P-C report rows R-DB-3, R-DB-4, R-DB-5, R-DB-7,
R-DB-8, R-DB-11 and R-DB-12, and narrowed R-DB-1, R-DB-6 and R-DB-10 to their
remaining limits.
The statuses and counts below reflect all four; rows not yet revisited still carry
their Pass 1 judgement: 66 COMPLETE AND TESTED, 41 COMPLETE NOT YET TESTED,
22 PARTIAL, 5 MISSING, 2 DECISION NEEDED.**

| | |
|---|---|
| Concept document | Yopsa Pamoja Concept Document v1.0, 31 October 2026 |
| Repository | Node/Express API (`server/`), React/Vite client (`web/`), PostgreSQL with row-level security |
| Branch | `compliance-testing-pass` |
| Matrix date | 2026-12-11 |
| Machine-readable copy | [`docs/requirements.json`](requirements.json) |

## Scope

**In scope:** product identity; concept sections 1–9; the ongoing-operation, ownership and handover parts of section 15; the launch acceptance and success measures of section 16.

**Out of scope (business content, not built):** sections 10–14 — market comparison, budget, monetisation, fintech strategy. Subscriptions, Group Plus/Pro pricing, wallets, payment initiation, public leaderboards, automated credit scoring, full SACCO accounting and advanced investment accounting stay deferred (recorded at R-MD-10).

**Pilot delivery:** the document permits a responsive web application for the pilot instead of a native Android app. The web/PWA approach is what exists and is recorded in [`docs/ASSUMPTIONS.md`](ASSUMPTIONS.md); this matrix treats it as the approved pilot form.

## How status was judged

Every row was judged from the code **and** from suites actually run in this environment on 2026-12-11, against a database rebuilt from `server/src/schema.sql` and seeded with `server/src/seed.js`.

Raw evidence (key lines):

```
# in-app system checks (server/scripts/system-checks.mjs, run as the app role)
# Pass 3 re-run with the launch gate on:
46 passed, 0 failed, 46 total (tag SELFTEST-1797033581276)
launch gate: PASS (14 money and access checks)

# negative tests (server/scripts/negative-tests.mjs, real HTTP as seeded users)
18 passed, 0 failed
demo_groups 5 -> 5   demo_payment_entries 19 -> 19   demo_receipts 4 -> 4
demo_loans 14 -> 14  demo_roles 13 -> 13            audit_rows 24 -> 32

# server unit tests
# tests 20 / # pass 20 / # fail 0

# schema built from server/src/schema.sql
pg_trigger (non-internal) = 15
```

**Environment note.** The sandbox database had been created from an older schema: only 5 of the 15 triggers existed, so `hard_delete_guard` and `is_demo_immutable` failed on the first run (`33 passed, 2 failed, 35 total`). The database was rebuilt from the repository's current `server/src/schema.sql` and re-seeded (all rows were demo rows: `non_demo=0` for users, groups and persons). Both checks then passed. No application code was changed.

Test-id vocabulary used below:

| Id | Meaning |
|---|---|
| `CHK:<id>` | In-app system check in `server/src/services/checks.js` (46 checks) |
| `NEG:<n> <name>` | Negative test in `server/scripts/negative-tests.mjs` (18 tests, run order) |
| `UNIT:<file>` | `node --test` unit test in `server/test/` (20 tests) |
| `CI:<job>` | Job in `.github/workflows/verify.yml` |

**Status words.** COMPLETE AND TESTED (a named automated test proves it) · COMPLETE, NOT YET TESTED (code exists, no automated test proves it) · PARTIAL (part missing) · MISSING · OUT OF SCOPE · DECISION NEEDED (a policy value management must approve).

## Count per status

| Status | Count |
|---|---|
| COMPLETE AND TESTED | 66 |
| COMPLETE, NOT YET TESTED | 41 |
| PARTIAL | 22 |
| MISSING | 5 |
| DECISION NEEDED | 2 |
| **Total** | **136** |

By priority: P-A 48 · P-B 39 · P-C 41 · P-D 8.

## The matrix

| REQ | Requirement | Status | Where implemented | Test that proves it |
|---|---|---|---|---|
| R-ID-1 | Name Yopsa Pamoja, tagline 'Stronger groups. Informed decisions.', Yopsa logo and blue-and-green identity a… | PARTIAL | web/src/styles/tokens.css (blue #215DA5 / green #55AF50); web/src/Splash.jsx:7-10; web/… | none |
| R-ID-2 | Members and leaders use the app; management uses the back office; one controlled backend. | PARTIAL | server/ (single Node API) serves web/src (member/leader/officer screens) and web/src/pa… | CHK:cross_branch; NEG:3 Kampala officer opening an Mbarara group |
| R-ID-3 | Entered amounts stay distinguishable from verified funds received and from amounts posted to loan accounts;… | COMPLETE AND TESTED | payment_entries / receipts / allocations / ledger_postings (server/src/schema.sql:245,2… | CHK:dashboard_totals (flows submitted/verified/posted = 8/3/1); CHK:payment_controls |
| R-ID-4 | Human accountability is always visible: who recorded, verified or approved an action. | COMPLETE AND TESTED | audit_logs (append-only hash chain, server/src/audit.js); corrections store requested_b… | CHK:audit_chain; CHK:correction_separation; NEG:14 Staff user creation ... password in audit: 0 |
| R-GT-1 | Group types: VSLA, Investment club, Association, Cooperative, SACCO. | COMPLETE, NOT YET TESTED | group_type_configs seeded with all five (server/src/seed.js:30-36); groups.type FK (sch… | none |
| R-GT-2 | Configurable group rules per type: contributions, social funds, attendance, internal lending, savings cycle… | PARTIAL | group_type_configs.categories/flags (schema.sql:51-56); payment categories savings/shar… | none |
| R-GT-3 | A category label does not prove legal registration or authorise any activity. | COMPLETE, NOT YET TESTED | web/src/pages/Groups.jsx:55 disclaimer; groups.registration_evidence_status kept separa… | none |
| R-GT-4 | Yopsa loans to a group and the group's internal loans to members are separately identified and never double… | COMPLETE AND TESTED | member_loans table (schema.sql:634-650); server/src/services/memberLoans.js; dashboard … | CHK:member_loans_separate |
| R-RB-1 | The nine user roles exist with the stated purposes: Member, Secretary, Treasurer, Chairperson, field office… | COMPLETE, NOT YET TESTED | server/src/authz.js:5 (ten role names); docs/RBAC.md role table; nav per role (authz.js… | none |
| R-RB-2 | Roles are scoped by legal entity, branch AND group. | PARTIAL | role_assignments.scope_type Org\|Branch\|Group (schema.sql:86-95); covers() in server/src… | CHK:cross_branch; CHK:cross_group; NEG:2 Treasurer of Group A recording in Group B; NEG:3 Kampala officer opening an Mbarara group |
| R-RB-3 | Combined roles never allow verifying one's own submission or approving one's own application. | COMPLETE AND TESTED | server/src/services/payments.js (self/recorder checks), loans.js:97-108, payments.js:29… | CHK:self_verification; CHK:verifier_recorded; CHK:correction_separation; CHK:disburser_separation; NEG:7 Treasurer verifying their own submission; NEG:8 Approver approving their own application |
| R-RB-4 | IT administrators have no automatic financial approval rights. | COMPLETE AND TESTED | it_admin has no verify/approve/disburse grants (server/src/authz.js; docs/RBAC.md). | CHK:it_admin_limits; NEG:4 IT Admin verifying and approving |
| R-RB-5 | Assisted-service route for members without smartphones, with the acting person recorded. | COMPLETE, NOT YET TESTED | server/src/routes/meetings.js:118-136 (assisted check-in + confirmation method); server… | none |
| R-RB-6 | Individual accounts, strong authentication, least privilege. | COMPLETE AND TESTED | Argon2id + TOTP/OTP + rotating sessions (server/src/auth.js); pamoja_app least-privileg… | CHK:password_hash_params; NEG:15 Staff first sign-in must change the password; CI:verify Database proofs as pamoja_app; UNIT:password.test.js |
| R-WF-1 | Group set-up: assigned officer registers group, selects type, confirms branch, verifies membership, records… | COMPLETE, NOT YET TESTED | server/src/routes/groups.js (create, members, leadership, documents); web/src/pages/Gro… | NEG:12 Registration review separation (partial) |
| R-WF-2 | Upload agreed rules and essential evidence. | COMPLETE AND TESTED | POST /groups/:id/documents; server/src/files.js (type sniffing, 5 MB cap, signed URLs). | CHK:upload_content |
| R-WF-3 | Check duplicate people and existing obligations. | COMPLETE, NOT YET TESTED | app_person_lookup SECURITY DEFINER + DUPLICATE_MEMBER 409 with obligations (server/src/… | none |
| R-WF-4 | Activate only after the required review. | COMPLETE AND TESTED | server/src/routes/groups.js:242-272 (review, activate); creator cannot review. | NEG:12 Registration review separation (activate before approval: 400) |
| R-WF-5 | Meeting: secretary opens, members check in or are recorded with assistance, final register confirmed. | COMPLETE, NOT YET TESTED | server/src/routes/meetings.js:99-160; web/src/pages/MeetingDetail.jsx. | none |
| R-WF-6 | Capture minutes, resolutions, actions and comments. | COMPLETE AND TESTED | meetings.js records minutes, resolutions and action items; comments now carry `meeting_id` (migration 0005), so a comment attaches to one meeting of the group. GET /meetings/:id returns the meeting's comments and the meeting screen posts them. | CHK:meeting_officers_and_comments; NEG:17 A meeting comment cannot be attached to another group's meeting |
| R-WF-7 | Meeting photos only where consent and platform rules permit; photos never automatically prove attendance. | COMPLETE, NOT YET TESTED | photos.enabled default false (server/src/config.js:26); meetings.js:254-267 requires co… | none |
| R-WF-8 | Payments: treasurer records each payment and category; system totals entries into a group submission. | COMPLETE AND TESTED | recordPaymentEntry + submitGroup (server/src/services/payments.js:13-85). | CHK:payment_controls |
| R-WF-9 | A Yopsa representative independently checks actual funds, matches references and confirms allocation. | COMPLETE AND TESTED | recordReceipt (verifier, unique source_ref, mandatory evidence_ref), verifySubmission, … | CHK:payment_shortage; CHK:self_verification; CHK:verifier_recorded; CHK:allocation_cap; NEG:5 Forged ids and amounts |
| R-WF-10 | Discrepancies remain visible and assigned for resolution. | COMPLETE, NOT YET TESTED | submission status 'difference' + open task/notification (payments.js:117-146). | none |
| R-WF-11 | Members see whether their entry is pending, verified or disputed. | COMPLETE, NOT YET TESTED | GET /payments/me + memberPaymentView chips (server/src/services/payments.js:315-330); P… | none |
| R-WF-12 | Loan: authorised leader starts the group application, attaches the borrowing resolution, supplies terms, pu… | COMPLETE AND TESTED | POST /loans -> createLoanApplication (server/src/services/loans.js:37-66); authorisedRe… | CHK:loan_controls (treasurer who is not a leader rejected); NEG:8 Approver approving their own application |
| R-WF-13 | Yopsa appraises, routes through Operations and delegated approval, and records an offer. | COMPLETE AND TESTED | TRANSITIONS (loans.js): appraisal, mandatory Operations review, delegated approval by amount (approvalPlan reads loans.approval_authority), offer and acceptance; the offer records offered_at. | CHK:loan_offer_routing; CHK:disbursement_ops; NEG:9 Disbursing without Operations review |
| R-WF-14 | Only confirmed disbursement creates a disbursed-loan event in management reporting. | COMPLETE AND TESTED | recordDisbursement (loans.js:143-168); dashboard loans advanced reads disbursements only. | CHK:disbursement_ops; CHK:dashboard_totals; CHK:member_loans_separate |
| R-WF-15 | Between meetings: members access learning materials and reminders. | COMPLETE, NOT YET TESTED | learning_items/progress + notifications (server/src/routes/support.js, me.js); Learning… | none |
| R-WF-16 | Officers follow up missed attendance, arrears, unresolved disputes and outstanding information. | COMPLETE AND TESTED | escalation.js sweep creates owned, dated, deduplicated follow-ups for missed meetings, arrears, stale disputes and outstanding loan information. | CHK:escalation_followups |
| R-WF-17 | Leaders review group activity and application progress. | COMPLETE, NOT YET TESTED | GroupDetail.jsx tabs (members, meetings, payments, loans, documents); LoanDetail.jsx st… | none |
| R-WF-18 | Every alert or follow-up has an action owner and a deadline. | COMPLETE, NOT YET TESTED | tasks table requires owner and due date (schema.sql); POST /tasks validation (support.j… | none |
| R-WF-19 | Branch managers review their portfolios; head office compares authorised branches and group types, drills i… | PARTIAL | dashboard branch/type filters + ranking components; GET /admin/exceptions (admin-only). | CHK:dashboard_totals |
| R-WF-20 | Monthly reports use consistent cut-off dates and show whether figures are reconciled to the approved ledger. | PARTIAL | dashboard meta.cutoff + reconciliationStatus (server/src/services/dashboard.js:68). | none |
| R-MD-1 | Registration: group types, member roster, demographics, leadership appointments, consent, documents, branch… | COMPLETE, NOT YET TESTED | server/src/routes/groups.js; persons/memberships/leaderships/file_objects tables. | none |
| R-MD-2 | Meetings: schedule, attendance, percentages, minutes, comments, actions, policy-permitted images. | COMPLETE, NOT YET TESTED | server/src/routes/meetings.js; server/src/services/attendance.js. | none |
| R-MD-3 | Payments: individual entries, categories, locked submissions, received funds, reconciliation, verification,… | COMPLETE AND TESTED | server/src/services/payments.js; server/src/services/cash.js; web/src/pages/Payments.jsx. | CHK:payment_controls; CHK:payment_shortage; CHK:correction_separation; CHK:cash_three_steps |
| R-MD-4 | Group borrowing: application, resolution, appraisal, Operations review, approval, offer, confirmed disburse… | COMPLETE AND TESTED | server/src/services/loans.js (borrower type + liability structure, recorded borrower verification, approval plan from `loans.approval_authority`); server/src/routes/loans.js. | CHK:loan_controls; CHK:loan_approval_authority; CHK:loan_borrower_structure; CHK:disbursement_ops; CHK:disburser_separation; NEG:8; NEG:9 |
| R-MD-5 | Learning: videos, PDFs and short lessons, basic search, assignments, completion history. | COMPLETE, NOT YET TESTED | learning_items/assignments/progress (schema.sql:440-471); server/src/routes/support.js;… | none |
| R-MD-6 | Dashboards: group and member totals, demographics, disbursement, outstanding balances, arrears, performance… | PARTIAL | server/src/services/dashboard.js; web/src/pages/Dashboard.jsx. | CHK:dashboard_totals |
| R-MD-7 | Back office: queues, scoped permissions, disputes, reports, audit trail, configuration, integration excepti… | PARTIAL | web/src/pages/Admin.jsx; server/src/routes/admin.js; payments queues route. | NEG:4 IT Admin verifying and approving; NEG:14 Staff user creation is IT Admin only |
| R-MD-8 | Notifications: meeting and payment status, information requests, responsible follow-up. | COMPLETE, NOT YET TESTED | notifications + outbound_messages tables; notify.js; GET /notifications. | UNIT:notify.test.js (provider only) |
| R-MD-9 | Loan terms follow approved products; group-loan terms are never inferred from Biashara pricing. | COMPLETE, NOT YET TESTED | loans.product_limits versioned config (server/src/config.js:11-17) enforced in loans.js… | CHK:loan_controls (over-limit rejected) |
| R-MD-10 | Deferred items are NOT built: automated numerical credit scoring, public leaderboards, general wallet, full… | COMPLETE, NOT YET TESTED | Verified absent by search of server/src and web/src: no scoring, wallet, marketplace, q… | none |
| R-AC-1 | Simple language, clear status text, readable controls, usable on low-cost Android phones and limited connec… | PARTIAL | responsive layout (web/src/styles/responsive.css), status chips, 360 px support. | none |
| R-AC-2 | Member interfaces simple; back office exposes control detail. | COMPLETE, NOT YET TESTED | member Home/Payments/Learning vs Admin.jsx. | none |
| R-AT-1 | Individual attendance % = attended / eligible expected x 100; excludes cancelled meetings and meetings befo… | COMPLETE AND TESTED | server/src/services/attendance.js:28-72. | CHK:attendance_formula; CHK:attendance_zero; CHK:attendance_integrity |
| R-AT-2 | Lateness and excused absence follow a versioned policy. | DECISION NEEDED | attendance.late_counts_as_present / excused_counts_as_present in policy_configs (server… | none |
| R-AT-3 | Group attendance uses total attended opportunities / total expected opportunities, never the average of ind… | COMPLETE AND TESTED | server/src/services/attendance.js:41,57-64. | CHK:attendance_group |
| R-AT-4 | Disputes and amendments record original value, reason, reviewer, time. | COMPLETE, NOT YET TESTED | disputes, corrections, meeting_amendments tables (schema.sql:219-231,335-348,409-425). | CHK:correction_separation (corrections only) |
| R-ME-1 | Meeting stores date, location, secretary, chairperson, attendance, minutes, resolutions, action owners. | COMPLETE AND TESTED | meetings stores date, location, secretary_person_id, chairperson_person_id (defaulting to the group leadership on the meeting date), attendance, minutes, resolutions and action owners. | CHK:attendance_integrity; CHK:meeting_officers_and_comments |
| R-ME-2 | Each photo or document has meeting reference, uploader, access scope, timestamp. | COMPLETE, NOT YET TESTED | meeting_documents + file_objects (schema.sql:209-243); signed per-user file URLs. | CHK:upload_content (type only) |
| R-ME-3 | Closed minutes and registers are amended only through a controlled process. | COMPLETE, NOT YET TESTED | meetings.js:151-156 block; amendment request/approve flow (:207-264); DB guard. | none |
| R-ME-4 | No continuous location tracking and no facial recognition by default. | COMPLETE, NOT YET TESTED | location is typed text; Permissions-Policy geolocation=(), camera=() (server/src/index.… | none |
| R-LE-1 | Lessons cover financial literacy, business cash flow, borrowing responsibilities, group governance, recordk… | COMPLETE, NOT YET TESTED | category enum (server/src/routes/support.js:36). | none |
| R-LE-2 | Each lesson records content owner, language, version, review date. | COMPLETE, NOT YET TESTED | learning_items (schema.sql:440-451); Learning.jsx:48. | none |
| R-LE-3 | Opened or downloaded is separate from completed. | COMPLETE, NOT YET TESTED | learning_progress opened_at/completed_at/status (schema.sql:463-471); support.js:52-68. | none |
| R-LE-4 | Learning completion never erases arrears or automatically increases lending eligibility. | COMPLETE, NOT YET TESTED | No code path joins learning progress to arrears, ranking or loan eligibility. | none |
| R-CM-1 | Group-visible and restricted comments. | COMPLETE, NOT YET TESTED | comments.visibility (schema.sql:434); support.js:72-97. | none |
| R-CM-2 | Confidential dispute route for incorrect attendance or payments. | COMPLETE, NOT YET TESTED | POST /disputes restricted to own records; GET /disputes filtered (support.js:115-175); … | none |
| R-CM-3 | Moderation and escalation rules for inappropriate content and complaints; reasons retained when content is … | COMPLETE, NOT YET TESTED | support.js:100-113 (status removed + moderation_reason + moderated_by); escalation.js. | none |
| R-PY-1 | Three separate records: collected from member, received by Yopsa, allocated and posted. | COMPLETE AND TESTED | payment_entries / receipts / allocations / ledger_postings; server/src/services/payment… | CHK:dashboard_totals; CHK:payment_controls |
| R-PY-2 | A treasurer holding cash has not created a Yopsa receipt; pending entries never reduce the authoritative lo… | COMPLETE AND TESTED | recordReceipt requires verifier role (payments.js:87-108); balances only move on postTo… | CHK:pending_balance; CHK:cash_three_steps |
| R-PY-3 | Workflow: draft entries, locked group submission, independent review, verified or returned, ledger posting … | COMPLETE AND TESTED | payments.js:13-85,110-138,220-264; routes/payments.js. | CHK:payment_controls; CHK:self_verification; CHK:verifier_recorded; NEG:7 Treasurer verifying their own submission |
| R-PY-4 | Stored fields: payment type, member, amount, collection date, receipt date, source reference, destination. | COMPLETE, NOT YET TESTED | payment_entries (member, amount, collection_date, category); receipts (amount, receipt_… | CHK:payment_controls (unique reference + evidence) |
| R-PY-5 | One receipt supports multiple allocations; total allocations never exceed confirmed funds. | COMPLETE AND TESTED | allocateReceipt + enforce_allocation_cap trigger. | CHK:allocation_cap; CHK:allocation_cap_db; NEG:5 Forged ids and amounts |
| R-PY-6 | Shortage example: 10 x UGX 20,000 submitted, UGX 180,000 received shows a UGX 20,000 difference, blocks ful… | COMPLETE AND TESTED | verifySubmission difference + resolveDifference receipt/partial modes (payments.js:117-… | CHK:payment_shortage |
| R-PY-7 | Separate loan repayments, savings, shares, fines, subscriptions, other contributions; internal group money … | COMPLETE AND TESTED | category enum validated on entries and allocations; member_loans kept separate. | CHK:member_loans_separate; CHK:payment_controls |
| R-PY-8 | Receipts checked against independent source evidence; a screenshot alone is not enough. | COMPLETE AND TESTED | recordReceipt (server/src/services/payments.js) requires a unique sourceRef, an evidenceRef and an evidence_type; a screenshot-only receipt is stored `pending_source_check` and never counts towards verification; a confirming receipt records source_verified_by/at. Receipts form offers the evidence type and warns on screenshot. | CHK:receipt_source_evidence; CHK:payment_controls |
| R-PY-9 | No duplicates or repeated posting on device retry or repeated provider message. | COMPLETE AND TESTED | withIdempotency on every payment write; posted submissions cannot be re-posted; provider_events stores an inbound bank/mobile-money message once, keyed on (provider, provider_message_id) — POST /api/payments/provider-events returns the original event on redelivery. | CHK:idempotency; CHK:provider_message_dedup; NEG:6 Replayed request |
| R-PY-10 | Submitted and verified entries are locked; corrections use linked versions, reversals or adjustments with i… | COMPLETE AND TESTED | payment_entry_guard trigger; requestCorrection/approveCorrection (payments.js:269-308). | CHK:locked_entry_db; CHK:correction_separation |
| R-PY-11 | Verification succeeds but posting fails: Posting pending and a Finance exception. | COMPLETE AND TESTED | postToLedger catch path (payments.js:238-264). | CHK:posting_failure |
| R-PY-12 | Controlled cash receipt, handover and deposit reconciliation for authorised collectors. | COMPLETE AND TESTED | server/src/services/cash.js; cash_reconciliation_guard trigger. | CHK:cash_three_steps; CHK:cash_readonly_management |
| R-PY-13 | Audit evidence: creator, verifier, approver, timestamps, original and corrected values, reasons, source ref… | COMPLETE AND TESTED | audit_logs + corrections before/after + receipts source_ref/evidence_ref. | CHK:audit_chain; CHK:correction_separation |
| R-PY-14 | Every report distinguishes submitted, verified and posted values. | COMPLETE AND TESTED | dashboard flows card (dashboard.js:38-49). | CHK:dashboard_totals (flows 8/3/1) |
| R-PY-15 | No direct database editing to hide discrepancies (database controls enforce this). | COMPLETE AND TESTED | pamoja_app privileges, RLS, append-only audit and money triggers (schema.sql:980-1010). | CHK:audit_append_only_db; CHK:locked_entry_db; CI:verify Database proofs as pamoja_app |
| R-LN-1 | 'Apply for a Yopsa group loan' exists in the group workspace, available to an authorised representative onl… | COMPLETE AND TESTED | POST /loans + authorisedRep (loans.js:30,37); Loans.jsx 'Apply for a group loan'; Group… | CHK:loan_controls |
| R-LN-2 | Internal member-loan requests are a separate workflow. | COMPLETE AND TESTED | member_loans table + services/memberLoans.js + /member-loans routes. | CHK:member_loans_separate |
| R-LN-3 | Application captures product, amount, purpose, term, repayment source, existing debts, cash flow, member al… | COMPLETE, NOT YET TESTED | loan_applications columns (schema.sql:350-373); Loans.jsx form. | none |
| R-LN-4 | Attach group borrowing resolution, evidence of required quorum, authorised signatories. | COMPLETE AND TESTED | resolution_ref and quorum_evidence_ref at creation; signatory_evidence_ref (migration 0005) is required at submit, alongside the uploaded documents. | CHK:loan_signatory_evidence; NEG:18 Submitting without the authorised signatories evidence |
| R-LN-5 | The agreement identifies the actual borrower and liability structure; no assumed collective guarantee. | COMPLETE AND TESTED | loan_applications.borrower_type ('group'/'member'/'joint'), borrower_person_id and liability_structure (migration 0004, server/src/services/loans.js); the application is refused without a stated liability structure, a named member borrower must be an active member, and the structure is shown on the loan screen. | CHK:loan_borrower_structure |
| R-LN-6 | Chain: group authorisation, officer appraisal, mandatory Operations review, delegated approval or committee… | COMPLETE AND TESTED | TRANSITIONS (loans.js) with mandatory Operations review; delegated approval and committee decisions come from `loans.approval_authority` (approvalPlan): one credit approver to the credit limit, two distinct credit approvers to the committee limit, plus a management co-approval above it. Each approval records its actor role and no one approves twice. | CHK:loan_approval_authority; CHK:disbursement_ops; CHK:disburser_separation; NEG:9 |
| R-LN-7 | Borrower verification, no self-approval, guarantor check for loans above UGX 500,000. | COMPLETE AND TESTED | loans.js: officer appraisal records borrower_verified_by/at/ref; approval is refused until that verification exists; self-approval and Operations-reviewer/approver separation; guarantor threshold from `loans.guarantor_threshold_ugx`. | CHK:loan_borrower_structure; CHK:loan_controls (noGuarantor); NEG:8 Approver approving their own application |
| R-LN-8 | Product limits and approval authorities are current, configurable and approved. | COMPLETE AND TESTED | loans.product_limits versioned and enforced; loans.approval_authority is now read on every approval and enforced (loans.js approvalPlan), and a material change voids earlier approvals. The values themselves are still proposed for management sign-off (A-011, A-012). | CHK:loan_approval_authority; CHK:loan_controls (over-limit) |
| R-LN-9 | Shows application status, responsible owner, pending requirements, decision history. | COMPLETE AND TESTED | status tracker, approval_steps trail, responsible_user_id (set at creation and again at appraisal) and a computed pending-requirements list shown on the loan screen. | CHK:loan_offer_routing (named owner and pending list) |
| R-LN-10 | Material changes after approval require re-approval; approval is not disbursement. | COMPLETE AND TESTED | changeLoanMaterial (loans.js:176-196); separate disbursements. | CHK:loan_controls (reapproval); CHK:disbursement_ops |
| R-LN-11 | Repeat applications consider existing obligations and affordability; attendance alone does not justify lendin… | COMPLETE AND TESTED | the appraisal records monthly income, existing obligations and the affordability assessment; approval is refused without it, and obligations plus the instalment must stay within loans.affordability_ratio (A-043). Attendance alone never qualifies. | CHK:loan_affordability |
| R-LN-12 | Transparent performance profile: verified repayment behaviour, attendance, completed cycles, arrears, dispute… | COMPLETE AND TESTED | performanceProfile (group) and individualProfile (named borrower: attendance, membership, applications, completed cycles, open disputes), both shown on the loan decision screen. | CHK:borrower_individual_profile |
| R-LN-13 | No numerical credit score. | COMPLETE, NOT YET TESTED | No score in loan code; ranking score never imported by loans.js; labels state 'not a cr… | none |
| R-DB-1 | Total groups: distinct at cut-off with status breakdown, active shown clearly. | PARTIAL | dashboard.js filters()/GROUP_WHERE: groups count only when created on or before the cut-off; `cards.groups.active` and statusBreakdown. | CHK:dashboard_reports (cut-off excludes a group created later; active count) |
| R-DB-2 | Total members: distinct active people; memberships reported separately. | COMPLETE AND TESTED | dashboard.js:23-26,71 (COUNT(DISTINCT person_id) vs memberships). | CHK:dashboard_totals (people 63/63, memberships 63/63) |
| R-DB-3 | Female and male members self-reported, plus other and not stated; totals reconcile. | COMPLETE AND TESTED | dashboard.js gender breakdown over active memberships at the cut-off; `persons.gender` defaults to NotStated and the member add/edit routes accept Female, Male, Other and NotStated (groups.js). | CHK:dashboard_reports (all four categories reported, summing to the people total and matching the member drill-down row for row) |
| R-DB-4 | Loans advanced count: distinct loans actually disbursed in period. | COMPLETE AND TESTED | dashboard.js loansAdvanced: COUNT(DISTINCT loan_id) over disbursements between `from` and the cut-off, with the product filter. | CHK:dashboard_reports (one loan with two tranches counts once; a tranche outside the period is excluded) |
| R-DB-5 | Loans advanced value: confirmed principal disbursed, each tranche once. | COMPLETE AND TESTED | dashboard.js loansAdvanced: per-loan tranche total in the period, summed as LEAST(approved amount, tranche total). | CHK:dashboard_reports (tranches 100000 + 160000 on a 150000 loan report 150000) |
| R-DB-6 | Outstanding principal from the approved ledger at the as-of date. | PARTIAL | `cards.outstandingAtCutoff`: the ledger schedule's unpaid installments due on or before the cut-off; `outstandingPrincipal` remains the current ledger principal. | CHK:dashboard_reports (80000 at today, 0 eleven days earlier) |
| R-DB-7 | Total payable: principal plus recognised unpaid interest or profit and fees, shown separately. | COMPLETE AND TESTED | dashboard.js `totalPayable`: principal, interest and fees from the ledger adapter's own columns, summed on the card and on the drill-down. | CHK:dashboard_reports (150000 principal + 15000 interest + 5000 fees = 170000, separately and in total, on the card and its drill-down) |
| R-DB-8 | Arrears and collections: due vs posted, verified receipts, unallocated funds, posting failures. | COMPLETE AND TESTED | dashboard.js `arrears`: due and overdue from the ledger schedule, receipts and allocations from the receipt rows, posting failures from open finance exceptions, flows submitted/verified/posted from the submission and posting rows. | CHK:dashboard_reports (due/overdue, verified receipts and unallocated funds recomputed from the receipt and allocation rows, posting failures matched to open exceptions, verified count above posted) |
| R-DB-9 | Top ten groups: eligible borrowing groups under the approved policy with component explanations. | COMPLETE AND TESTED | dashboard.js:64-66,81; Ranking.jsx components and exclusion reasons. | CHK:dashboard_totals (top <= 10, exclusions) |
| R-DB-10 | Filters: entity, branch, district, group type, officer, product, reporting period. | PARTIAL | dashboard.js filters(): branchId, groupType, officerId, district (branch), product (loan cards) and from/to, applied to the group, member, loan, flow, receipt and arrears cards; `meta.districts`/`meta.products` feed the screen. | CHK:dashboard_reports (district 2/0, product 1/0, period bound) |
| R-DB-11 | Last refresh, financial cut-off and reconciliation status shown. | COMPLETE AND TESTED | dashboard.js `meta`: `lastRefreshed`, `cutoff` and a `reconciliationStatus` that follows the open exceptions; Dashboard.jsx shows them in the page head. | CHK:dashboard_reports (refresh time inside the request, cut-off echoed for today and an earlier date, status `attention` with an open exception and `reconciled` on a branch with none) |
| R-DB-12 | Every card drills down to matching detail and exports. | COMPLETE AND TESTED | dashboard.js drilldown() covers groups, members, loansAdvanced, flows, arrears, outstandingPrincipal, totalPayable and topTen; the audited CSV export writes the same rows behind the step-up prompt, and Dashboard.jsx opens and exports every card. | CHK:dashboard_reports (all eight drill-downs return their rows) |
| R-DB-13 | Historical branch and membership dates preserved. | PARTIAL | memberships join_date/leave_date end-dating; groups.branch_id is current only. | CHK:hard_delete_guard (memberships) |
| R-RK-1 | Trailing 90-day window; adequate loan and meeting history required. | COMPLETE, NOT YET TESTED | ranking.window_days 90; min loans/meetings (ranking.js:57-67). | none |
| R-RK-2 | Weights: on-time repayment 50, arrears control 25, attendance 15, complete meeting records 10; management a… | DECISION NEEDED | ranking.weights defaults; ranking_policy_versions propose/approve by a different manager. | none |
| R-RK-3 | Exclude groups with loans more than 30 days overdue; flag restructures and material disputes. | COMPLETE AND TESTED | ranking.js:66,77. | CHK:dashboard_totals (31d excluded, 30d not) |
| R-RK-4 | Rank only eligible groups; fewer than ten if fewer qualify. | COMPLETE AND TESTED | ranking.js:87 eligibleCount + slice(0,10). | CHK:dashboard_totals (top <= 10) |
| R-RK-5 | Policy version and inputs retained; tie-breaks explained; historical snapshots preserved. | PARTIAL | ranking_policy_versions, ranking_snapshots, tie_break stored. | none |
| R-RK-6 | Labelled an internal operational ranking, not a credit score, public endorsement or automatic loan approval. | COMPLETE, NOT YET TESTED | ranking.js:91 label; Dashboard/Ranking copy. | none |
| R-AR-1 | Member and leadership client, officer interface and browser back office on one backend. | PARTIAL | One Node API (server/) serving web/src for all surfaces. | none |
| R-AR-2 | Pamoja owns meeting and operational records; the ledger owns contractual schedules, posted balances and acc… | PARTIAL | server/src/ledger.js (mock adapter only); docs/ADR/0008-ledger-adapter.md. | CHK:posting_failure; CHK:pending_balance |
| R-OF-1 | Draft attendance, comments and payment entries offline with clear pending status and later synchronisation. | COMPLETE, NOT YET TESTED | web/src/drafts.js (localStorage + idempotency key + pending); service worker caches she… | none |
| R-OF-2 | Final verification, approvals and posting require the server. | COMPLETE, NOT YET TESTED | Sensitive routes require server session + step-up + OTP; UI blocks them offline. | none |
| R-OF-3 | Conflicting edits are reviewed, not overwritten. | COMPLETE AND TESTED | an idempotency key reused with a different payload is refused with the conflicting field names (idempotency.js changedFields), and the draft review shows them. | CHK:idempotency; NEG:6 Replayed request |
| R-OF-4 | Sensitive device storage encrypted; shared phones protected. | PARTIAL | Drafts in localStorage (not encrypted); clear on sign-out; short idle timeout; session … | NEG:15 |
| R-IG-1 | Notices explain use, access, retention, corrections and sharing. | COMPLETE, NOT YET TESTED | web/src/pages/Privacy.jsx; docs/DATA_PROTECTION.md. | none |
| R-IG-2 | Collect only what is necessary; never sell personal data; no default external access to borrower records. | COMPLETE AND TESTED | RLS, field masking, same-origin only, no CORS. | NEG:1 Member reading another member's payments; CHK:cross_group; CI:verify Database proofs as pamoja_app |
| R-IG-3 | Yopsa owns or has documented rights to code, configuration and data (export capability). | PARTIAL | Audited CSV exports for dashboard cards; auditor export grant; docs/OWNER_ACCESS.md. | none |
| R-SC-1 | Private attachment storage, encrypted transport, monitored logs, tested backups. | COMPLETE, NOT YET TESTED | Signed short-lived file URLs (files.js); Caddy TLS in prod compose; structured logs; sc… | CHK:upload_content |
| R-SC-2 | Recovery targets configurable, starting at no more than 24 hours data loss and 8 hours recovery, with a res… | PARTIAL | backup.rpo_hours/rto_hours (A-007); scripts/restore-drill.sh. | none |
| R-OP-1 | Monitoring of availability, crashes, queues, security, failed posting and backup results. | PARTIAL | scripts/monitor.sh (disk, certificate, failed jobs, audit chain, backup age); job_runs … | none |
| R-OP-2 | Handover documents: build instructions, architecture, integration mappings, migrations, backup procedures, … | COMPLETE, NOT YET TESTED | docs/ARCHITECTURE.md, ERD.md, STATE_MACHINES.md, DEPLOYMENT.md, migrations, OWNER_ACCES… | none |
| R-OP-3 | Google Play policy register covering group lending and meeting photos (documented decision; no assumptions … | MISSING | None: docs/STORE_POLICY_REGISTER.md does not exist. | none |
| R-OP-4 | Role-based user guides and training material using the Yopsa identity. | MISSING | None: docs/USER_GUIDES/ does not exist. | none |
| R-LA-1 | Tested access separation. | COMPLETE AND TESTED | authz + RLS. | CHK:cross_branch; CHK:cross_group; CHK:cross_group_treasurer; CHK:cross_group_secretary; NEG:1; NEG:2; NEG:3 |
| R-LA-2 | No self-verification. | COMPLETE AND TESTED | payments/loans separation checks. | CHK:self_verification; CHK:verifier_recorded; NEG:7; NEG:8 |
| R-LA-3 | Correct attendance. | COMPLETE AND TESTED | services/attendance.js. | CHK:attendance_formula; CHK:attendance_zero; CHK:attendance_group; CHK:attendance_integrity |
| R-LA-4 | No duplicate posting. | COMPLETE AND TESTED | withIdempotency + posted-state guard. | CHK:idempotency; NEG:6 Replayed request |
| R-LA-5 | Clear discrepancy handling. | COMPLETE AND TESTED | difference status, resolve modes, Finance exceptions, disputes. | CHK:payment_shortage; CHK:posting_failure |
| R-LA-6 | Mandatory Operations review. | COMPLETE AND TESTED | loans.js mandatory review gate. | CHK:disbursement_ops; NEG:9 Disbursing without Operations review |
| R-LA-7 | Reconciled dashboard metrics. | PARTIAL | dashboard.js. | CHK:dashboard_totals |
| R-LA-8 | Explainable ranking. | COMPLETE AND TESTED | ranking.js components + policy version. | CHK:dashboard_totals (31 vs 30, top <= 10) |
| R-LA-9 | Successful restore. | PARTIAL | scripts/restore-drill.sh with LIVE_COMPARE modes. | none |
| R-LA-10 | Usable weak-network workflows. | MISSING | Offline drafts exist, but no throttled-network run. | none |
| R-LA-11 | A data leak, duplicate financial event or materially wrong balance blocks launch (an automated launch-gate … | COMPLETE AND TESTED | LAUNCH_GATE=1 in `server/scripts/system-checks.mjs` (set in `.github/workflows/verify.yml`): 14 named money and access checks must PASS, not merely exist; the run fails otherwise. Proven to fail with an unmet id (`launch gate failed: not_a_check`, exit 1). | CI:verify In-app system checks (launch gate: PASS); local gate proof |
| R-SM-1 | Success measures available as an admin report: active groups by recent confirmed activity, recorded meeting… | MISSING | None. Closest: /admin/verifier-coverage and dashboard cards. | none |
| R-SM-2 | A launch acceptance checklist screen or document with sign-off fields (sponsor, Operations, Finance, Risk a… | MISSING | None: no screen, table or document with sign-off fields. | none |

## Every row that is not COMPLETE AND TESTED

Grouped by priority: P-A money and access control, P-B workflows, P-C reports and UI, P-D documents.

### PARTIAL (22)

**P-A — money and access control**

- **R-RB-2** Roles are scoped by legal entity, branch AND group. — _what is missing / next step:_ Branch and group scopes are enforced and tested. There is no legal-entity dimension: the model assumes a single entity (docs/ASSUMPTIONS.md A-001).
_Closed in Pass 2 (now COMPLETE AND TESTED): R-MD-4, R-PY-8, R-PY-9, R-LN-6, R-LN-7, R-LN-8._
_Closed in Pass 3 (now COMPLETE AND TESTED): R-WF-6, R-WF-13, R-WF-16, R-ME-1, R-LN-4, R-LN-9, R-LN-11, R-LN-12, R-OF-3._
_Closed in Pass 4 (now COMPLETE AND TESTED): R-DB-3, R-DB-4, R-DB-5, R-DB-7, R-DB-8, R-DB-11, R-DB-12. The interest and fees R-DB-7 proves are the ledger adapter's own recognised columns; a real Alogsys adapter is still R-AR-2._
- **R-AR-1** Member and leadership client, officer interface and browser back office on one backend. — _what is missing / next step:_ A second Go backend (backend/) and a Flutter client (app/) remain in the repository, unwired to the running stack.
- **R-AR-2** Pamoja owns meeting and operational records; the ledger owns contractual schedules, posted balances and accounting; ledger adapter with a documented real-interface skeleton and no assumed Alogsys availability. — _what is missing / next step:_ Only a mock adapter exists; no documented Alogsys interface skeleton beyond the adapter boundary.
- **R-OF-4** Sensitive device storage encrypted; shared phones protected. — _what is missing / next step:_ Shared-phone controls exist, but device storage is plain localStorage.
- **R-SC-2** Recovery targets configurable, starting at no more than 24 hours data loss and 8 hours recovery, with a restore drill. — _what is missing / next step:_ Targets are DECISION NEEDED (A-007). The drill has not been run against real object storage in this environment.
- **R-LA-9** Successful restore. — _what is missing / next step:_ Not run in this environment; no CI job. Needs real object storage and the offline age key.

**P-B — workflows**

- **R-ID-2** Members and leaders use the app; management uses the back office; one controlled backend. — _what is missing / next step:_ One running backend, but the repo also carries a second, unwired implementation (backend/ Go API + app/ Flutter client). Two backends in one repository is a control risk for 'one controlled backend'.

**P-C — reports and UI**

- **R-GT-2** Configurable group rules per type: contributions, social funds, attendance, internal lending, savings cycles, share-out; capital contributions, investment resolutions and register, distributions; subscriptions, welfare, committees, meetings, authorised borrowing; member shares, activities, governance, group obligations; SACCO shares/savings and records linked to approved systems. — _what is missing / next step:_ Categories and flags exist but there is no admin route to edit them per type, and there are no records for investment register, distributions, share-out, committees, welfare contributions or member shares as distinct entities.
- **R-WF-19** Branch managers review their portfolios; head office compares authorised branches and group types, drills into exceptions and reviews the top-ten with supporting evidence. — _what is missing / next step:_ Exceptions list is IT-admin only and there is no head-office comparison/top-ten evidence report.
- **R-WF-20** Monthly reports use consistent cut-off dates and show whether figures are reconciled to the approved ledger. — _what is missing / next step:_ The from/to filters are not applied to the card queries, so the cut-off is cosmetic for most figures.
- **R-MD-6** Dashboards: group and member totals, demographics, disbursement, outstanding balances, arrears, performance profiles. — _what is missing / next step:_ Cards exist; the remaining cut-off and filter gaps are tracked at R-DB-1, R-DB-6 and R-DB-10.
- **R-MD-7** Back office: queues, scoped permissions, disputes, reports, audit trail, configuration, integration exceptions. — _what is missing / next step:_ No reports module; integration exceptions are listed for IT admin only.
- **R-AC-1** Simple language, clear status text, readable controls, usable on low-cost Android phones and limited connectivity. — _what is missing / next step:_ No weak-network or low-cost-device run; layout checked manually only.
- **R-DB-1** Total groups: distinct at cut-off with status breakdown, active shown clearly. — _what is missing / next step:_ Cut-off and the active count are applied; the status breakdown is the current status because no group-status history is stored.
- **R-DB-6** Outstanding principal from the approved ledger at the as-of date. — _what is missing / next step:_ The as-of figure comes from the mock ledger schedule, which stores one installment amount per due date without a principal/interest split; the real ledger adapter is R-AR-2.
- **R-DB-10** Filters: entity, branch, district, group type, officer, product, reporting period. — _what is missing / next step:_ Entity filter missing because the platform has no legal-entity model yet (A-001).
- **R-DB-13** Historical branch and membership dates preserved. — _what is missing / next step:_ No branch-history table or branch-change function.
- **R-RK-5** Policy version and inputs retained; tie-breaks explained; historical snapshots preserved. — _what is missing / next step:_ Tie-break reasoning is not shown to the user.
- **R-LA-7** Reconciled dashboard metrics. — _what is missing / next step:_ The checks reconcile people/memberships, top-ten, exclusion rules, distinct loans with the period bound, the cut-off, the as-of outstanding and every drill-down; card totals are not yet cross-checked against an independent ledger extract.

**P-D — documents**

- **R-ID-1** Name Yopsa Pamoja, tagline 'Stronger groups. Informed decisions.', Yopsa logo and blue-and-green identity across the system, user guides and communications. — _what is missing / next step:_ Identity is in the app. No user guides (docs/USER_GUIDES absent) and no communications templates, so the 'guides and communications' half is missing.
- **R-IG-3** Yopsa owns or has documented rights to code, configuration and data (export capability). — _what is missing / next step:_ No full-database or per-group data export for ownership/handover.
- **R-OP-1** Monitoring of availability, crashes, queues, security, failed posting and backup results. — _what is missing / next step:_ No crash/availability alerting wired; monitor is syntax-checked only.

### MISSING (5)

**P-A — money and access control**

_Closed in Pass 2 (now COMPLETE AND TESTED): R-LN-5, R-LA-11. No MISSING row remains in P-A._

**P-B — workflows**

- **R-LA-10** Usable weak-network workflows.

**P-C — reports and UI**

- **R-SM-1** Success measures available as an admin report: active groups by recent confirmed activity, recorded meetings, verified payment turnaround, unresolved differences, posting errors, application cycle time, complaints, report completeness; cost per active group as a manually entered input.

**P-D — documents**

- **R-OP-3** Google Play policy register covering group lending and meeting photos (documented decision; no assumptions of exemption).
- **R-OP-4** Role-based user guides and training material using the Yopsa identity.
- **R-SM-2** A launch acceptance checklist screen or document with sign-off fields (sponsor, Operations, Finance, Risk and Compliance, IT lead) that is not editable by non-admins.

### COMPLETE, NOT YET TESTED (41)

**P-A — money and access control**

- **R-RB-1** The nine user roles exist with the stated purposes: Member, Secretary, Treasurer, Chairperson, field officer, Verifier and Finance, Operations and credit approvers, Management/Risk/auditors, IT administrators. — _what is missing / next step:_ Ten implemented roles map onto the document nine groups. Enforcement is tested piecemeal (CHK:it_admin_limits, CHK:cross_branch), but no automated per-role screen/action matrix exists yet (Pass 3).
- **R-MD-9** Loan terms follow approved products; group-loan terms are never inferred from Biashara pricing. — _what is missing / next step:_ Limits are DECISION NEEDED (A-011).
- **R-PY-4** Stored fields: payment type, member, amount, collection date, receipt date, source reference, destination. — _what is missing / next step:_ Payment type is stored as 'category'.
- **R-LN-13** No numerical credit score.
- **R-OF-2** Final verification, approvals and posting require the server. — _what is missing / next step:_ Server-side separation is tested (NEG:7/8/9); the offline UI block itself has no automated test.
- **R-SC-1** Private attachment storage, encrypted transport, monitored logs, tested backups. — _what is missing / next step:_ Backup tested only through the local drill described in docs/PROGRESS.md, not in this run or in CI.

**P-B — workflows**

- **R-RB-5** Assisted-service route for members without smartphones, with the acting person recorded. — _what is missing / next step:_ Implemented and audited; no automated test.
- **R-WF-1** Group set-up: assigned officer registers group, selects type, confirms branch, verifies membership, records leadership authority. — _what is missing / next step:_ The full set-up path (register -> members -> leadership -> submit) has no single automated test.
- **R-WF-3** Check duplicate people and existing obligations. — _what is missing / next step:_ No automated duplicate test.
- **R-WF-5** Meeting: secretary opens, members check in or are recorded with assistance, final register confirmed. — _what is missing / next step:_ Route flow (open, check-in, confirm register, close) is implemented; only the DB integrity constraints are covered by CHK:attendance_integrity.
- **R-WF-7** Meeting photos only where consent and platform rules permit; photos never automatically prove attendance. — _what is missing / next step:_ Policy default is DECISION NEEDED (A-005).
- **R-WF-10** Discrepancies remain visible and assigned for resolution. — _what is missing / next step:_ difference status + open task/notification implemented; CHK:payment_shortage proves the difference is visible and blocks, but not the assigned owner/deadline.
- **R-WF-11** Members see whether their entry is pending, verified or disputed.
- **R-WF-15** Between meetings: members access learning materials and reminders. — _what is missing / next step:_ Reminders are recorded notifications; SMS delivery is a stub (DECISION NEEDED A-021).
- **R-WF-18** Every alert or follow-up has an action owner and a deadline. — _what is missing / next step:_ No automated test yet that a task without owner/deadline is rejected and escalation is idempotent.
- **R-MD-1** Registration: group types, member roster, demographics, leadership appointments, consent, documents, branch assignment.
- **R-MD-2** Meetings: schedule, attendance, percentages, minutes, comments, actions, policy-permitted images. — _what is missing / next step:_ Attendance maths is tested (CHK:attendance_formula/zero/group); the full meeting module and meeting-scoped comments are not.
- **R-AT-4** Disputes and amendments record original value, reason, reviewer, time. — _what is missing / next step:_ No automated test for dispute/amendment field retention.
- **R-ME-2** Each photo or document has meeting reference, uploader, access scope, timestamp.
- **R-ME-3** Closed minutes and registers are amended only through a controlled process.
- **R-ME-4** No continuous location tracking and no facial recognition by default.
- **R-CM-2** Confidential dispute route for incorrect attendance or payments. — _what is missing / next step:_ No negative test that another member cannot read a dispute.
- **R-CM-3** Moderation and escalation rules for inappropriate content and complaints; reasons retained when content is removed.
- **R-LN-3** Application captures product, amount, purpose, term, repayment source, existing debts, cash flow, member allocation, proposed security and guarantees.
- **R-OF-1** Draft attendance, comments and payment entries offline with clear pending status and later synchronisation. — _what is missing / next step:_ No offline end-to-end test.

**P-C — reports and UI**

- **R-GT-1** Group types: VSLA, Investment club, Association, Cooperative, SACCO. — _what is missing / next step:_ No automated test asserts all five types exist and are usable.
- **R-GT-3** A category label does not prove legal registration or authorise any activity. — _what is missing / next step:_ Copy only; no automated assertion.
- **R-WF-17** Leaders review group activity and application progress.
- **R-MD-5** Learning: videos, PDFs and short lessons, basic search, assignments, completion history.
- **R-MD-8** Notifications: meeting and payment status, information requests, responsible follow-up. — _what is missing / next step:_ In-app notifications exist; delivery provider is a stub (DECISION NEEDED A-021).
- **R-MD-10** Deferred items are NOT built: automated numerical credit scoring, public leaderboards, general wallet, full SACCO accounting, advanced investment accounting, other-organisation apps, marketplace, quizzes, streaming, personalisation. — _what is missing / next step:_ No automated guard prevents a deferred feature from being added later.
- **R-AC-2** Member interfaces simple; back office exposes control detail.
- **R-LE-1** Lessons cover financial literacy, business cash flow, borrowing responsibilities, group governance, recordkeeping, fraud prevention.
- **R-LE-2** Each lesson records content owner, language, version, review date.
- **R-LE-3** Opened or downloaded is separate from completed.
- **R-LE-4** Learning completion never erases arrears or automatically increases lending eligibility. — _what is missing / next step:_ Holds by isolation; no test asserts it.
- **R-CM-1** Group-visible and restricted comments.
- **R-RK-1** Trailing 90-day window; adequate loan and meeting history required. — _what is missing / next step:_ Minimum history values are DECISION NEEDED (A-013).
- **R-RK-6** Labelled an internal operational ranking, not a credit score, public endorsement or automatic loan approval.

**P-D — documents**

- **R-IG-1** Notices explain use, access, retention, corrections and sharing. — _what is missing / next step:_ Retention periods are DECISION NEEDED (A-006).
- **R-OP-2** Handover documents: build instructions, architecture, integration mappings, migrations, backup procedures, release records; no reliance on one developer's account. — _what is missing / next step:_ No formal release-record document; ownership of accounts is a deployment action.

### DECISION NEEDED (2)

**P-B — workflows**

- **R-AT-2** Lateness and excused absence follow a versioned policy. — _what is missing / next step:_ Defaults proposed in docs/ASSUMPTIONS.md A-002/A-003; management must approve. No automated test of switching the policy.

**P-C — reports and UI**

- **R-RK-2** Weights: on-time repayment 50, arrears control 25, attendance 15, complete meeting records 10; management approval before configuration. — _what is missing / next step:_ Weights are proposed, not approved (A-013). No automated test of the approve-before-activate rule.

## DECISION NEEDED — policy values management must approve

Every value below is versioned configuration with a safe default in `server/src/config.js` / `policy_configs`; none was invented.

| Configuration key | Current default | Owner | Assumption | Requirements affected |
|---|---|---|---|---|
| `attendance.late_counts_as_present / excused_counts_as_present` | true / false | Management | A-002, A-003 | R-AT-2 |
| `photos.enabled` | false | Management + DPO | A-005 | R-WF-7 |
| `retention.*` | financial/audit 7y, disputes 3y, learning 2y, sessions 90d, logs 90d | Management + legal | A-006 | R-IG-1 |
| `backup.rpo_hours / rto_hours` | 24 h / 8 h | Management | A-007 | R-SC-2, R-LA-9 |
| `loans.guarantor_threshold_ugx` | 500,000 | Management | A-010 | R-LN-7 |
| `loans.product_limits` | per-type placeholder bands | Management | A-011 | R-LN-8, R-MD-9 |
| `loans.approval_authority` | credit_approver <= 5M; committee <= 20M; two approvers above | Management | A-012 | R-LN-8 |
| `ranking.window_days / min_loans / min_meetings / weights / tie_break` | 90 / 1 / 4 / 50-25-15-10 | Management | A-013 | R-RK-1, R-RK-2 |
| `notifications.sms_provider` | stub adapter | IT + Management | A-021 | R-MD-8, R-WF-15 |

## Repository observations from this pass

1. **Two backends, two clients.** The running product is `server/` (Node) + `web/` (React). The repository also contains `backend/` (a Go API with its own RBAC matrix) and `app/` (a Flutter client shell). Neither is wired into the compose stack or CI. This is recorded against R-ID-2 and R-AR-1 because "one controlled backend" is a document requirement.
2. **`docs/RBAC.md` is generated from `backend/internal/rbac/matrix.yaml`**, i.e. from the Go skeleton, not from `server/src/authz.js`, which is what actually authorises requests. The two role lists happen to agree today; the document is not generated from the live authorisation code.
3. **Policy authority is defined but not enforced for loans.** _Closed in Pass 2:_ `loans.approval_authority` is now read on every approval and enforced (see R-LN-8).
4. **Dashboard period filters are cosmetic.** `from`/`to` are accepted and echoed but not applied to the card queries (`server/src/services/dashboard.js`).
5. **Documents that do not exist:** `docs/STORE_POLICY_REGISTER.md` (R-OP-3), `docs/USER_GUIDES/` (R-OP-4), and any launch-acceptance checklist (R-SM-2). The automated launch gate now exists (R-LA-11, Pass 2); the success-measures report (R-SM-1) and launch-acceptance checklist (R-SM-2) are still missing.

## What Pass 1 deliberately did not do

No feature code was written, no test was added, changed or skipped, and no policy value was chosen. Pass 2 closes the PARTIAL and MISSING rows in priority order; Pass 3 proves every function with automated tests; Pass 4 writes the management report.
