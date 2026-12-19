# Resume state — PR #27, test-only session (Pass 14)

Written in the second test-only session on PR #27. Everything below was opened
or run in this session; every result is raw output from a command run here.

## Step 0 — the branch, the PR and the repository

- The session started on `testing-pr-27`, which was **identical to
  `origin/main`** (`git rev-list --left-right --count origin/main...HEAD` →
  `0 0`). PR #27's work was **not** in the working tree.
- `git merge --no-edit origin/resume-tests` fast-forwarded it to PR #27's head.
  After the merge: head `4449c6cd2a1ab82735ae19e2eea1e95d166cf775`, `0` behind /
  `9` ahead of `origin/main`, `git status` clean, no conflicts.
- PR #27 (`resume-tests` → `main`): **42 files, +5157 / −111**, state `OPEN`,
  `MERGEABLE`, no review threads and no review bodies. 21 checks on the head
  commit, all `SUCCESS` (`get_pr_status`, observed `2026-12-15T07:54:14Z`).
- Nine commits, from `0aaa1b5` "docs(compliance): add Pass 1 requirements
  traceability matrix" to `4449c6c` "Update test documentation and reports".

### What the PR changes, file by file

- **Traceability:** `docs/REQUIREMENTS_TRACEABILITY.md` (+365) and
  `docs/requirements.json` (+1611) map 136 requirements to implementations and
  test ids; `docs/PROGRESS.md` (+186) logs the passes; `docs/ASSUMPTIONS.md`
  (+3), `docs/OWNER_ACCESS.md` (+1), `docs/RUN_WINDOWS.md` (+6/−2).
- **Database:** `server/migrations/0004_money_controls.sql`,
  `server/migrations/0005_workflow_gaps.sql`,
  `server/migrations/0006_meeting_officers_backfill.sql`,
  `server/migrations/0007_meeting_officers_fallback.sql`, and
  `server/src/schema.sql` (+136).
- **Money and workflow services:** `server/src/services/loans.js` (+174),
  `server/src/services/payments.js` (+58),
  `server/src/services/dashboard.js` (+79/−32),
  `server/src/services/escalation.js` (+22), `server/src/idempotency.js`
  (+22/−6), `server/src/config.js`, `server/src/seed.js`, and the routes
  `server/src/routes/loans.js` (+14), `server/src/routes/meetings.js` (+42),
  `server/src/routes/payments.js` (+9), `server/src/routes/support.js` (+14),
  `server/src/routes/dashboard.js` (+2/−2).
- **Tests:** `server/src/services/checks.js` (+597/−10),
  `server/scripts/negative-tests.mjs` (+39/−2),
  `server/scripts/system-checks.mjs` (+23/−1), and the new
  `server/scripts/workflow-tests.mjs` (+350).
- **CI:** `.github/workflows/verify.yml` (+32/−3) raises the floors and enables
  the launch gate.
- **Web:** small display changes in `web/src/pages/{Dashboard,Home,LoanDetail,Loans,MeetingDetail,Payments}.jsx`.

## How the suites were run in this session

A throwaway stack in `/tmp` (not committed): `postgres:16-alpine` plus
`node:22`, the repository mounted at `/workspace`, migrations `0001`–`0007`
applied as the owner, `ALTER ROLE pamoja_app`, `npm run seed`, then
`node server/src/index.js` on port 8080. Commands are the ones in
`docs/TEST_INVENTORY.md`.

## Raw results at head `4449c6c`

```
node --test server/test/password.test.js server/test/notify.test.js server/test/argon-pool.test.js
# tests 20 / # pass 20 / # fail 0

node server/scripts/system-checks.mjs
50 passed, 0 failed, 50 total (tag SELFTEST-1797321379698)
launch gate: PASS (14 money and access checks)

node server/scripts/negative-tests.mjs
18 passed, 0 failed
demo_groups 5 -> 5, demo_payment_entries 19 -> 19, demo_receipts 4 -> 4,
demo_loans 14 -> 14, demo_roles 13 -> 13, audit_rows 43 -> 53

node server/scripts/workflow-tests.mjs
5 passed, 0 failed
demo rows unchanged; audit_rows 53 -> 66

psql -U pamoja_app < scripts/db-proof.sql
10 ERROR refusals: allocation cap (l.31), locked update (47), locked delete (51),
locked -> cancelled (55), audit_logs privileges (65, 69, 73), is_demo (110),
users DELETE (114), users TRUNCATE (118)

psql -U pamoja < scripts/db-proof-owner-trigger.sql
role pamoja | can_update t
ERROR: audit_logs is append-only: UPDATE is not permitted   (l.10)
ERROR: audit_logs is append-only: DELETE is not permitted   (l.13)
ERROR: audit_logs is append-only: TRUNCATE is not permitted (l.16)

node scripts/function-inventory.mjs --check
routes 126 (untested 92), screens 16 (no e2e 6), jobs 2 (no run test 1)
function inventory: no new untested items (99 known gap(s), 0 now tested)   EXIT=0
```

## The nine areas

| # | Area | Status | Evidence |
|---|---|---|---|
| 1 | Function inventory | **PARTIAL** — generator, baseline ratchet and CI job done; 92 routes still have no test | `scripts/function-inventory.mjs`, `docs/FUNCTION_INVENTORY.md`, `docs/function-inventory-baseline.json`; `--check` exits 0 only because the 99 existing gaps are baselined |
| 2 | Endpoint tests | **PARTIAL** — 18 cross-cutting negative tests pass; no generated per-route role matrix | `server/scripts/negative-tests.mjs`; role matrix in `docs/RBAC.md` is generated from the Go `backend/internal/rbac/matrix.yaml`, not from the Node routes |
| 3 | Rule tests | **PARTIAL** — 50 in-app checks pass; specific gaps remain (below) | `server/src/services/checks.js`, `server/scripts/system-checks.mjs` |
| 4 | End-to-end browser tests | **NOT STARTED** — no committed browser suite, no `docs/evidence/` | `git ls-files` finds no `acceptance`/`e2e`/`playwright`/`cypress` file, tracked or in history; no such dependency in `server/package.json` or `web/package.json`; `docs/MANUAL_TESTS.md:3` says "There is no browser test in the repository" |
| 5 | Journeys and launch gate | **PARTIAL** — launch gate implemented and green (14 checks); the 12-step acceptance script does not exist | `server/scripts/system-checks.mjs` (`launch gate: PASS`); no acceptance script in `git ls-files` or `git log --diff-filter=DR` |
| 6 | Non-functional | **NOT STARTED** | no k6, accessibility scan or restore drill run; `scripts/restore-drill.sh` exists but was not run here |
| 7 | Robustness | **PARTIAL** — clock proof and schema diff exist and run in CI; not run in this sandbox | `.github/workflows/verify.yml` `clock` job (anchor/forward × 1/31/100 days) |
| 8 | CI | **DONE** — floors 50/18/4, `LAUNCH_GATE=1`, `inventory` job, and the new non-blocking `known-defects` job | `.github/workflows/verify.yml`; YAML parsed: jobs `verify, inventory, known-defects, clock` |
| 9 | Report | this file plus `docs/TEST_REPORT.md` | |

## What this session changed

1. **`server/scripts/known-defects.mjs` (new).** Non-blocking reporter for
   `docs/known-defects.json`: groups entries by suite (`system`, `negative`,
   `workflow`), runs each suite, prints which listed ids still fail, and always
   exits 0. Verified in four states: empty list → `no tests listed`; passing
   suite → `suite passes — 1 known defect(s)`; failing suite
   (`MIN_SYSTEM_CHECKS=999`) → `suite fails … 1 still failing` with
   `RUNNER_EXIT=0`; unknown suite name → named on stderr, `RUNNER_EXIT=0`.
2. **`.github/workflows/verify.yml`** — new `known-defects` job
   (`continue-on-error: true`) with the same PostgreSQL/API setup, running that
   script. This is the job the brief requires and it did not exist before.
3. **`docs/TEST_INVENTORY.md`** — run commands changed from container-relative
   to repository-relative paths (D-002), workflow suite line count corrected to
   350, `server/test/password.test.js:16` description corrected to the assertion actually on
   that line, and the new `known-defects` job documented.
4. **`docs/DEFECTS.md`** — D-002 recorded.

No application code, business rule, brand, security rule or assertion was
changed. No test was deleted, skipped or weakened.

## What to do next, in order

1. **Area 2** — extend `server/scripts/negative-tests.mjs` with a per-route
   role matrix generated from `server/src/routes/*.js`, printing per-route
   pass/fail totals. Take the roles from `docs/RBAC.md` (ten roles, not nine).
2. **Area 3** — add the remaining rule tests to `server/src/services/checks.js`:
   lateness-policy versioning, concurrent allocations, dashboard tie-break
   stability across repeated runs, snapshot reproducibility, an unapproved
   ranking policy activated by its author, and the reason kept on removed
   content.
3. **Area 4** — commit a Playwright suite for each role at 360 px and desktop,
   saving screenshots to `docs/evidence/` (that directory does not exist yet).
4. **Areas 5–7** — the 12-step acceptance script, k6/accessibility/restore
   drill, and a clock/schema re-run.
5. **Area 9** — regenerate `docs/TEST_REPORT.md` from those results.

## Surprises and inconsistencies

- **The session branch did not contain PR #27.** It was identical to `main`;
  the PR work had to be merged in. Check `git rev-list --left-right --count
  origin/main...HEAD` before trusting any result.
- **The brief's counts are stale:** 50 system checks (not 35), 18 negative tests
  (not 13), 20 unit tests (not 4), 5 workflow tests (new).
- **Ten roles, not nine.** `docs/RBAC.md` lists member, secretary, treasurer,
  chairperson, field_officer, verifier, credit_approver, management, auditor and
  it_admin. The nine-role wording in the brief matches neither the document nor
  the API.
- **`docs/RBAC.md` documents the Go engine.** It is generated from
  `backend/internal/rbac/matrix.yaml`; the running API is the Node app in
  `server/` with its own `server/src/authz.js`. The matrix is intent, not the
  enforced code path.
- **The repository holds two stacks.** `backend/` (Go, 41 `.go` files) and
  `app/` (Flutter) are separate from the live `server/` (Node/Express) and
  `web/` (React/Vite). The brief describes the Node/React pair; the Go and
  Flutter trees are not exercised by any suite run here.
- **The function inventory counts 16 screens**, while `docs/PROGRESS.md` Pass 13
  says 17 client routes. The inventory is generated from source and is the
  authoritative count.
- **`docs/evidence/` does not exist**, so no area-4 screenshot can be referenced
  until a browser suite writes one.
