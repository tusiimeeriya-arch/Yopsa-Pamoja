# Test report — Yopsa Pamoja, PR #27

Test-only work on branch `resume-tests` (PR #27), head
`4449c6cd2a1ab82735ae19e2eea1e95d166cf775`. Every number below is raw output
from a command run in this session; anything not run is marked NOT VERIFIED HERE
with the command to run.

The stack used here: `postgres:16-alpine` plus `node:22`, the repository mounted
at `/workspace`, migrations `0001`–`0007` applied as the owner, the
`pamoja_app` role password set, `npm run seed`, then `node src/index.js` on port
8080. Commands are listed in `docs/TEST_INVENTORY.md`.

## Totals (re-run at head `4449c6c`)

| Suite | Command | Result |
|---|---|---|
| Unit tests | `node --test server/test/password.test.js server/test/notify.test.js server/test/argon-pool.test.js` | `# tests 20 / # pass 20 / # fail 0` |
| In-app system checks | `node server/scripts/system-checks.mjs` | `50 passed, 0 failed, 50 total (tag SELFTEST-1797321379698)`; `launch gate: PASS (14 money and access checks)` |
| Negative tests | `node server/scripts/negative-tests.mjs` | `18 passed, 0 failed`; demo rows unchanged |
| Workflow tests | `node server/scripts/workflow-tests.mjs` | `5 passed, 0 failed`; demo rows unchanged |
| Database proofs (`pamoja_app`) | `psql -U pamoja_app … -f scripts/db-proof.sql` | 10 expected `ERROR` refusals |
| Owner-trigger proof (`pamoja`) | `psql -U pamoja … -f scripts/db-proof-owner-trigger.sql` | UPDATE, DELETE and TRUNCATE all refused |
| Function inventory gate | `node scripts/function-inventory.mjs --check` | `routes 126 (untested 92), screens 16 (no e2e 6), jobs 2 (no run test 1)`; `no new untested items (99 known gap(s), 0 now tested)`; exit 0 |
| Known-defect reporter | `node server/scripts/known-defects.mjs` | `no tests listed; nothing to report.` (list is empty) |

**93 tests passed, 0 failed, 0 known-defect** across the four executable suites
(20 + 50 + 18 + 5), plus the two database proofs and the inventory gate.

### Raw output, key lines

```
# tests 20 / # pass 20 / # fail 0
50 passed, 0 failed, 50 total (tag SELFTEST-1797321379698)
launch gate: PASS (14 money and access checks)
18 passed, 0 failed
demo_groups 5 -> 5, demo_payment_entries 19 -> 19, demo_receipts 4 -> 4,
demo_loans 14 -> 14, demo_roles 13 -> 13, audit_rows 43 -> 53
5 passed, 0 failed
demo rows unchanged; audit_rows 53 -> 66

role pamoja_app | is_superuser f | bypasses_rls f
31: ERROR:  allocation of 30000 would make the total 110000 exceed the receipt of 100000
47: ERROR:  payment entry … is locked: amount, member, category and date cannot be edited; request a correction
51: ERROR:  payment entry … is locked and cannot be deleted; record a correction instead
55: ERROR:  payment entry … cannot move from locked to cancelled
65/69/73: ERROR:  permission denied for table audit_logs
110: ERROR:  is_demo is immutable after insert; only the seed or system path may set it
114/118: ERROR:  permission denied for table users

role pamoja | can_update t
ERROR:  audit_logs is append-only: UPDATE is not permitted    (l.10)
ERROR:  audit_logs is append-only: DELETE is not permitted    (l.13)
ERROR:  audit_logs is append-only: TRUNCATE is not permitted  (l.16)

routes 126 (untested 92), screens 16 (no e2e 6), jobs 2 (no run test 1)
function inventory: no new untested items (99 known gap(s), 0 now tested)
```

## Known-defects job (new in this pass)

The brief requires the tests listed in `docs/known-defects.json` to run in a
separate CI job that reports without blocking. That job did not exist; it does
now.

- `server/scripts/known-defects.mjs` reads `docs/known-defects.json`, groups the
  entries by suite (`system`, `negative`, `workflow`), runs each suite once,
  prints which listed ids are still failing, and **always exits 0**.
- `.github/workflows/verify.yml` gains a `known-defects` job
  (`continue-on-error: true`) with the same PostgreSQL/API setup.
- Verified in four states:

| State | Output | Exit |
|---|---|---|
| empty list | `known-defects: no tests listed; nothing to report.` | 0 |
| listed suite passes | `negative: suite passes — 1 known defect(s): NEG:18` | 0 |
| listed suite fails (`MIN_SYSTEM_CHECKS=999`) | `system: suite fails — 1 known defect(s): CHK:attendance_formula` … `1 still failing` | **0** |
| unknown suite name | `X:1 names unknown suite "nosuch" (known: system, negative, workflow)` | 0 |

Workflow YAML parsed after the edit: `jobs: ['verify', 'inventory',
'known-defects', 'clock']`, `known-defects: continue-on-error = True`, 8 steps,
service `postgres`.

## Per-area status

| # | Area | Status | Evidence |
|---|---|---|---|
| 1 | Function inventory | **PARTIAL** | generator + baseline ratchet + CI job exist and pass; 92 routes, 6 screens and 1 job still have no test |
| 2 | Endpoint tests | **PARTIAL** | 18 cross-cutting negative tests pass; no generated per-route role matrix |
| 3 | Rule tests | **PARTIAL** | 50 in-app checks pass; remaining gaps listed in `docs/RESUME_STATE.md` |
| 4 | End-to-end browser tests | **NOT STARTED** | no committed suite: `git ls-files` finds no `acceptance`/`e2e`/`playwright`/`cypress` file, tracked or in history; no such dependency; `docs/MANUAL_TESTS.md:3` states there is no browser test; `docs/evidence/` does not exist. A one-role manual walkthrough was recorded in Pass 13 and was **not** re-run here |
| 5 | Journeys and launch gate | **PARTIAL** | launch gate runs and passes (14 checks); the 12-step acceptance script does not exist |
| 6 | Non-functional | **NOT STARTED** | no k6, accessibility scan or restore drill run |
| 7 | Robustness | **PARTIAL** | clock proof and schema diff exist and run in CI; not run in this sandbox |
| 8 | CI | **DONE** | floors `MIN_SYSTEM_CHECKS: '50'`, `MIN_NEGATIVE_TESTS: '18'`, `MIN_WORKFLOW_TESTS: '4'`, `LAUNCH_GATE: '1'`; `inventory` and the new `known-defects` jobs; 21 checks green on `4449c6c` |
| 9 | Report | this file | |

## Defects

| Id | Severity | What | Status |
|---|---|---|---|
| D-001 | HIGH (test harness) | `server/scripts/workflow-tests.mjs` exited 0 with no output when its owner connection failed | FIXED (test harness), recorded in `docs/DEFECTS.md` |
| D-002 | LOW (test documentation) | six run-command paths in `docs/TEST_INVENTORY.md` did not resolve in the checkout | FIXED (documentation) |

**No application defect was found in the suites that ran.** No CRITICAL defect.
`docs/known-defects.json` is empty, which is consistent with every suite passing.

## Traceability

`docs/REQUIREMENTS_TRACEABILITY.md` and `docs/requirements.json` remain the
matrix: 136 requirements, 86 COMPLETE AND TESTED, 21 COMPLETE NOT YET TESTED,
22 PARTIAL, 5 MISSING, 2 DECISION NEEDED. This pass added no test that proves a
previously unproven requirement, so no status changed. The gaps that block a
status change are the 92 untested routes, the 6 screens with no end-to-end step
and the ranking snapshot job, all listed in `docs/FUNCTION_INVENTORY.md`.

## NOT VERIFIED HERE

| What | Command | Needs |
|---|---|---|
| Old-schema upgrade | `ADMIN_DATABASE_URL=<owner-url> sh scripts/schema-diff.sh` | `psql`, `pg_dump` and `node` in one shell |
| Clock proof | `SEED_ANCHOR_DAYS_AGO=31 sh scripts/clock-proof.sh` (and `CLOCK_FORWARD_DAYS=31`) | `faketime`; forward mode also PostgreSQL under libfaketime |
| Go backend tests | `docker run --rm -v "$PWD/backend:/app" -w /app golang:1.26 go test -race ./...` | Go toolchain, network |
| Flutter client tests | `flutter test` in `app/` | Flutter SDK |
| Browser end-to-end | none exists | a Playwright suite must be written (area 4) |
| Load test | none exists | k6 (area 6) |
| Accessibility scan | none exists | a scanner such as axe (area 6) |
| Restore drill | `sh scripts/restore-drill.sh` | object storage credentials and a disposable database |
| The `known-defects` CI job on GitHub | — | runs on the next push; only its YAML and its runner were exercised here |
