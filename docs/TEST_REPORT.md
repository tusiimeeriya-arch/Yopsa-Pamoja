# Test report — Yopsa Pamoja, PR #27

Status of the test-only session on branch `resume-tests`
(commit `0e32df5fc21d0d4bd427f09b4fe894e9d0f1a3b9` plus this session's commits).
Every number below is raw output from a command run in the sandbox; anything not
run is marked NOT VERIFIED HERE with its command.

## Totals

| Suite | Command | Result |
|---|---|---|
| Unit tests | `node --test test/password.test.js test/notify.test.js test/argon-pool.test.js` | `# tests 20 / # pass 20 / # fail 0` |
| In-app system checks | `node scripts/system-checks.mjs` | `50 passed, 0 failed, 50 total` |
| Negative tests | `node scripts/negative-tests.mjs` | `18 passed, 0 failed`; demo rows unchanged |
| Workflow tests | `node scripts/workflow-tests.mjs` | `5 passed, 0 failed`; demo rows unchanged |
| Database proofs (`pamoja_app`) | `psql -U pamoja_app … < scripts/db-proof.sql` | 10 expected `ERROR` refusals; `is_superuser f`, `bypasses_rls f` |
| Owner-trigger proof (`pamoja`) | `psql -U pamoja … < scripts/db-proof-owner-trigger.sql` | UPDATE / DELETE / TRUNCATE all refused |
| Function inventory | `node scripts/function-inventory.mjs --check` | 126 routes / 17 screens / 2 jobs; **92 routes, 6 screens, 1 job with no test**, recorded in `docs/function-inventory-baseline.json` → exit 0; a new untested item → exit 1 |

Passed 93 (20 + 50 + 18 + 5), failed 0, known-defect 0 among the suites that ran.

## Per-area status

| # | Area | Status | Evidence / command |
|---|---|---|---|
| 1 | Function inventory | PARTIAL — generator done, coverage gaps measured and ratcheted | `scripts/function-inventory.mjs`, `docs/FUNCTION_INVENTORY.md`, `docs/function-inventory-baseline.json`; `--check` fails on new untested items, the 99 known gaps are baselined |
| 2 | Endpoint tests | PARTIAL | 18 cross-cutting negative tests pass; no generated per-route role matrix |
| 3 | Rule tests | PARTIAL | 50 in-app checks pass; the gaps are listed in `docs/RESUME_STATE.md` |
| 4 | End-to-end browser tests | NOT STARTED | no browser test exists (`docs/MANUAL_TESTS.md:3`) |
| 5 | Journeys and launch gate | PARTIAL | launch gate implemented in `server/scripts/system-checks.mjs` and enabled in CI; 12-step acceptance script NOT FOUND |
| 6 | Non-functional | NOT STARTED | k6, accessibility and restore drill not run; commands in `docs/TEST_INVENTORY.md` |
| 7 | Robustness | PARTIAL | clock proof and schema diff exist and run in CI; not run here |
| 8 | CI | DONE for existing suites, new inventory job added | `.github/workflows/verify.yml` floors 50 / 18 / 4 and `LAUNCH_GATE=1`; the new `inventory` job will fail until areas 2–4 close the gaps |
| 9 | Report | this file | |

## Defects

- **D-001 (HIGH, test harness, fixed):** the workflow suite exited 0 with no
  output when its owner connection failed. See `docs/DEFECTS.md`.
- No application defects recorded; no CRITICAL defect found in the suites that ran.

## Traceability

`docs/REQUIREMENTS_TRACEABILITY.md` and `docs/requirements.json` remain the
matrix (136 requirements: 86 COMPLETE AND TESTED, 21 COMPLETE NOT YET TESTED,
22 PARTIAL, 5 MISSING, 2 DECISION NEEDED). This session did not change any
status, because it added no test that proves a previously unproven requirement.
The coverage gaps that block a status change are the 92 untested routes, the 6
screens with no end-to-end step and the ranking snapshot job, all listed in
`docs/FUNCTION_INVENTORY.md`.

## NOT VERIFIED HERE

| What | Command | Needs |
|---|---|---|
| Old-schema upgrade | `ADMIN_DATABASE_URL=<owner-url> sh scripts/schema-diff.sh` | psql + pg_dump + node in one shell |
| Clock proof | `ADMIN_DATABASE_URL=… DATABASE_URL=… APP_DB_PASSWORD=… SEED_ANCHOR_DAYS_AGO=31 sh scripts/clock-proof.sh` | faketime; forward mode also a PostgreSQL under libfaketime |
| Go backend tests | `docker run --rm -v "$PWD/backend:/app" -w /app golang:1.26 go test -race ./...` | Go toolchain, network |
| Flutter client tests | `flutter test` in `app/` | Flutter SDK |
| Browser end-to-end | none exists | a browser suite must be written (area 4) |
| Load test | none exists | k6 (area 6) |
