# Resume state — PR #27 test-only session

Branch `resume-tests`, head `0e32df5fc21d0d4bd427f09b4fe894e9d0f1a3b9`
("Expand test coverage and address payment workflow gaps"), 6 commits ahead of
`origin/main`, **0 behind**, `git status` clean. No merge with main was needed
and there were no conflicts.

## What PR #27 changes

The PR is an implementation + traceability PR, not a test-only one. File by file
(`gh pr diff 27 --name-only`):

- **Traceability and docs:** `docs/REQUIREMENTS_TRACEABILITY.md` (+365) and
  `docs/requirements.json` (+1611) add a 136-requirement matrix;
  `docs/PROGRESS.md` (+168) logs the passes; `docs/ASSUMPTIONS.md`,
  `docs/OWNER_ACCESS.md`, `docs/RUN_WINDOWS.md` get small updates.
- **Migrations:** `server/migrations/0004_money_controls.sql`,
  `server/migrations/0005_workflow_gaps.sql`,
  `server/migrations/0006_meeting_officers_backfill.sql`,
  `server/migrations/0007_meeting_officers_fallback.sql`; `server/src/schema.sql` (+136).
- **Money and workflow services:** `server/src/services/loans.js` (+174),
  `server/src/services/payments.js` (+58), `server/src/services/dashboard.js` (+79/−32), `server/src/services/escalation.js`,
  `server/src/idempotency.js`, `server/src/routes/{loans,meetings,payments,support,dashboard}.js`,
  `server/src/config.js`, `server/src/seed.js`.
- **Tests:** `server/src/services/checks.js` (+597) grows the in-app checks;
  `server/scripts/negative-tests.mjs` (+39) and `server/scripts/system-checks.mjs`
  (+23) extend the existing suites; `server/scripts/workflow-tests.mjs` (+341) is
  a new HTTP workflow suite.
- **CI:** `.github/workflows/verify.yml` (+13/−3) raises the floors and enables
  the launch gate.
- **Web:** `web/src/pages/{Dashboard,Home,LoanDetail,Loans,MeetingDetail,Payments}.jsx`
  small display changes.

CI on `0e32df5`: every check `SUCCESS` (backend, database/system/negative/workflow,
security, contract, client, scripts, and the six clock-proof matrix jobs).

## The nine areas

| # | Area | Status | Evidence |
|---|---|---|---|
| 1 | Function inventory | NOT STARTED | No `scripts/function-inventory` (searched `ls scripts`, `git ls-files`), no `docs/FUNCTION_INVENTORY.md`. Counted here by hand: 121 `router.*` routes in `server/src/routes/*.js`, 5 `app.*` routes in `server/src/index.js`, 17 page files in `web/src/pages/`, 2 scheduler jobs (`server/src/scheduler.js`), 15 triggers and 4 policies in `server/src/schema.sql` (the live database reports more, see below). |
| 2 | Endpoint tests | PARTIAL | `server/scripts/negative-tests.mjs` 18/18 pass covers cross-group, cross-branch, two wrong roles per money action, forged ids/amounts, replay, missing OTP, no hard delete. No generated route × role matrix exists; `docs/RBAC.md` is generated from the Go matrix (`backend/internal/rbac/matrix.yaml`), not from the Node routes. |
| 3 | Rule tests | PARTIAL | 50 in-app checks pass, including attendance 6/8 = 75 %, group 60 % vs average 37.5 %, UGX 20,000 payment difference, allocation cap at service and database, locked rows, correction separation, loan controls/authority/structure/affordability/offer routing, dashboard totals and reports, escalation ownership and dedup. Gaps I have not seen a test for: lateness-policy versioning, concurrent allocations, dashboard tie-break stability and snapshot reproducibility, an unapproved ranking policy activated by its author, restore of removed content's reason. |
| 4 | End-to-end browser tests | NOT STARTED | `docs/MANUAL_TESTS.md:3` states there is no browser test in the repository. No Playwright/`e2e` file exists. |
| 5 | Journeys and launch gate | PARTIAL | The launch gate exists: `server/scripts/system-checks.mjs` requires 14 named money/access checks when `LAUNCH_GATE=1`, and `.github/workflows/verify.yml` sets it. The 12-step acceptance script is NOT FOUND as a file; `docs/TEST_PLAN.md` only describes it. |
| 6 | Non-functional | NOT STARTED in this session | CI runs npm audit, gitleaks, gosec, govulncheck, trivy. No k6 load test, no accessibility scan, no restore drill run here. `docs/PROGRESS.md` records an earlier 20-concurrent-login measurement; I did not re-run it. |
| 7 | Robustness | PARTIAL | `.github/workflows/verify.yml` runs `scripts/clock-proof.sh` at 1/31/100 days in anchor and forward mode (green on CI). `scripts/schema-diff.sh` exists and CI runs it. Neither ran in this sandbox (no `psql`+`node` in one image, no `faketime`). |
| 8 | CI | DONE (existing) | `.github/workflows/verify.yml` floors `MIN_SYSTEM_CHECKS: '50'`, `MIN_NEGATIVE_TESTS: '18'`, `MIN_WORKFLOW_TESTS: '4'`, `LAUNCH_GATE: '1'`; all jobs green on `0e32df5`. It does not yet run a route-coverage test (area 1) or a known-defects job. |
| 9 | Report | NOT STARTED | No `docs/TEST_REPORT.md`. |

## Raw results from this session

```
# the three files in server/test/
# tests 20 / # pass 20 / # fail 0

# scripts/system-checks.mjs
50 passed, 0 failed, 50 total (tag SELFTEST-1797036727728)

# scripts/negative-tests.mjs
18 passed, 0 failed
demo_groups 5 -> 5, demo_payment_entries 19 -> 19, demo_receipts 4 -> 4,
demo_loans 14 -> 14, demo_roles 13 -> 13, audit_rows 86 -> 96

# scripts/workflow-tests.mjs
5 passed, 0 failed
demo rows unchanged; audit_rows 96 -> 109

# scripts/db-proof.sql as pamoja_app
role pamoja_app | is_superuser f | bypasses_rls f
10 ERROR refusals, all expected (allocation cap, locked update/delete/status,
audit privileges, is_demo immutability, users DELETE/TRUNCATE)

# scripts/db-proof-owner-trigger.sql as owner
audit_logs is append-only: UPDATE / DELETE / TRUNCATE all refused
```

## What I will do next, in order

1. Area 1 — write `scripts/function-inventory.mjs` (to be created), generate
   `docs/FUNCTION_INVENTORY.md`, and add a coverage test that fails when a route,
   screen or job has no test; wire it into `.github/workflows/verify.yml`.
2. Area 2 — extend the existing negative suite (not a parallel file) with a
   per-route role matrix derived from the real routes and print per-route totals.
3. Area 3 — add the missing rule tests listed above to `server/src/services/checks.js`.
4. Areas 4–7 and 9 — browser suite, non-functional, robustness and the report.

## Surprises and inconsistencies

- The counts in the brief are stale: 50 system checks (not 35), 18 negative tests
  (not 13), 20 unit tests (not 4).
- The 55-step acceptance script and `scripts/function-inventory` do not exist.
- `docs/RBAC.md` is generated from the **Go** matrix and documents 10 roles; the
  running API is the **Node** app in `server/`, and the brief says nine roles.
  Both the count and the engine differ from the brief.
- `server/scripts/workflow-tests.mjs` exits silently with status 0 when the owner
  database connection fails: `run()` catches the failure, then the `finally`
  block awaits a query on the never-connected client, the event loop drains and
  the process exits before printing anything. I hit this with a malformed
  `ADMIN_DATABASE_URL`; it makes a broken run look like a clean one. Recorded in
  `docs/DEFECTS.md` (test-harness defect, fixed).
- `docs/PROGRESS.md` last records 50 checks / 18 negative tests, consistent with
  the code; the brief's 35 / 13 come from an earlier pass.
