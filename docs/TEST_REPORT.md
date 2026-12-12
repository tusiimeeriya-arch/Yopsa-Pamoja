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

## Re-run after the harness fix

The preview sandbox's database log carried `ERROR` blocks and one
`password authentication failed for user "pamoja"` after the first pass. Both
were explained and re-checked, not assumed:

- The `ERROR` blocks were the negative suites doing their job (locked payment
  entry, allocation cap, audit privileges, `is_demo` immutability) on runs made
  before `server/scripts/quiet-session.mjs` was wired into the suites. The
  suites now run their session on the application role with server-side error
  logging off, so the refusals still fail the check but no longer fill the log.
- The authentication failure came from a connection URL whose password had been
  copied out of redacted compose output. It was a command mistake, not a
  configuration defect.

Full re-run through the environment runner
(`sh "$BASE44_CONFIG_ROOT/run-checks.sh" all`), exit 0:

| Suite | Result |
|---|---|
| Unit tests | `# tests 20 / # pass 20 / # fail 0` |
| System checks | `50 passed, 0 failed, 50 total (tag SELFTEST-1797037956227)` |
| Negative tests | `18 passed, 0 failed`; demo rows unchanged |
| Workflow tests | `5 passed, 0 failed`; demo rows unchanged |
| Application-role proof | `pamoja_app \| is_superuser f \| bypasses_rls f`; 10 expected refusals |
| Owner-trigger proof | UPDATE / DELETE / TRUNCATE all refused |

`docker compose logs db` held no `ERROR` and no `FATAL` line for that run.

## Browser walkthrough (area 4)

Run in the live preview against the seeded demo data, signing in through the
app's own form as `admin@yopsa.demo` (a seeded demo account, no fixture data
written). Every route below was opened and its own content waited for, not read
from the page left behind:

| Route | Expected content | Result |
|---|---|---|
| `/` | Home dashboard, "Hello, Amina" | PASS |
| `/groups` | Groups | PASS |
| `/meetings` | Meetings | PASS |
| `/payments` | Payments and reconciliation | PASS |
| `/loans` | Group loans | PASS |
| `/dashboard` | Dashboard | PASS |
| `/ranking` | Operational ranking | PASS |
| `/learning` | Learning library | PASS |
| `/disputes` | Disputes | PASS |
| `/tasks` | Tasks and notifications | PASS |
| `/admin` | Administration | PASS |

No route showed the not-found page and the run recorded zero console errors.
This is a walkthrough, not a committed suite: there is still no browser test in
the repository, so nothing here runs in CI (area 4 remains PARTIAL). Two screens
initially appeared to reuse the previous screen's heading; re-checking with a
wait for each screen's own text showed both render correctly, so that was the
probe reading stale DOM, not a defect.

## Per-area status

| # | Area | Status | Evidence / command |
|---|---|---|---|
| 1 | Function inventory | PARTIAL — generator done, coverage gaps measured and ratcheted | `scripts/function-inventory.mjs`, `docs/FUNCTION_INVENTORY.md`, `docs/function-inventory-baseline.json`; `--check` fails on new untested items, the 99 known gaps are baselined |
| 2 | Endpoint tests | PARTIAL | 18 cross-cutting negative tests pass; no generated per-route role matrix |
| 3 | Rule tests | PARTIAL | 50 in-app checks pass; the gaps are listed in `docs/RESUME_STATE.md` |
| 4 | End-to-end browser tests | PARTIAL — every screen walked in the running app, no committed browser suite | signed in as `admin@yopsa.demo` through the app's own form, then `/`, `/groups`, `/meetings`, `/payments`, `/loans`, `/dashboard`, `/ranking`, `/learning`, `/disputes`, `/tasks`, `/admin` each rendered its own heading and no not-found page; zero console errors. See "Browser walkthrough" below |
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
