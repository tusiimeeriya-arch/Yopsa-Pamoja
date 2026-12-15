# Test inventory — Yopsa Pamoja

Written in the test-only session on branch `resume-tests` (PR #27), commit
`0e32df5fc21d0d4bd427f09b4fe894e9d0f1a3b9`. Every row below was opened and
read in this session, and every result is raw output from a command run here
(the sandbox stack from the environment configuration: `db` PostgreSQL 16, `api`
Node 22 running `server/`, `web` Vite on host port 3000).

## How to run each asset

The stack is started once:

```sh
docker compose --project-name app --project-directory "$BASE44_PROJECT_ROOT" \
  -f "$COMPOSE_FILE" up -d --build
```

Then, with `$C` standing for that same `docker compose …` prefix:

Every path below is **repository-relative** and every command is run from the
repository root, so each path can be checked with `[ -e <path> ]` in the
checkout. The test container mounts the whole repository at `/workspace`
(`docker compose … exec -w /workspace`), which is what makes the `server/…`
prefixes below resolve.

| Asset | Command (from the repository root) |
|---|---|
| Unit tests | `node --test server/test/password.test.js server/test/notify.test.js server/test/argon-pool.test.js` |
| In-app system checks (CLI) | `node server/scripts/system-checks.mjs` (needs `ADMIN_DATABASE_URL`) |
| Negative tests | `node server/scripts/negative-tests.mjs` (needs `ADMIN_DATABASE_URL`, `API_BASE`) |
| Workflow tests | `node server/scripts/workflow-tests.mjs` (needs `ADMIN_DATABASE_URL`, `API_BASE`) |
| Known-defect reporter | `node server/scripts/known-defects.mjs` (needs `ADMIN_DATABASE_URL`, `API_BASE`) |
| Database proofs (application role) | `psql -U pamoja_app -d pamoja -v ON_ERROR_STOP=0 -f scripts/db-proof.sql` |
| Owner-trigger proof | `psql -U pamoja -d pamoja -v ON_ERROR_STOP=0 -f scripts/db-proof-owner-trigger.sql` |
| Function inventory gate | `node scripts/function-inventory.mjs --check` |

`<owner-url>` is `postgres://pamoja:<POSTGRES_PASSWORD>@db:5432/pamoja`; the
password is the local development default in the compose file, not a secret.
`$COMPOSE_FILE` is the environment's compose file for this stack.

### Running them in the Base44 preview sandbox

The environment repository ships a runner that builds the owner URL inside the
API container, so no credential has to be typed or copied:

```sh
sh "$BASE44_CONFIG_ROOT/run-checks.sh" all      # unit, system, negative, workflow, proofs
sh "$BASE44_CONFIG_ROOT/run-checks.sh" proofs   # one suite
```

Do not paste a connection URL copied from compose output or from this table's
placeholders: the password in it reads as asterisks, and a copied placeholder
makes PostgreSQL log `password authentication failed for user "pamoja"` and
`expected SASL response, got message type 88`. That failure is a credential
mistake in the command, not an application fault.

Both check suites and both proof runs turn server-side error logging off for
their own session (`server/scripts/quiet-session.mjs`,
`PGOPTIONS="-c log_min_messages=fatal"`), so a clean run leaves no `ERROR` lines
in `docker compose logs db` even though the proofs print refusals to psql. An
`ERROR` line in the database log therefore means a run made before that was in
place, or a real fault.

This section previously gave container-relative paths (`/workspace` was the
`server/` directory), so six of them did not resolve in the checkout. The
commands above are now repository-relative and were re-run that way; see
D-002 in `docs/DEFECTS.md`.

## Assets

### 1. `server/scripts/system-checks.mjs` (CLI runner) and `server/src/services/checks.js` (the checks)

- **Path:** `server/scripts/system-checks.mjs` (4 011 bytes), `server/src/services/checks.js` (1 267 lines).
- **Run:** command above. The runner selects an active `it_admin`/`management`
  user, runs `runSystemChecks({ user })` inside the request context, prints one
  line per check, and applies the CI floor `MIN_SYSTEM_CHECKS` (default 50) plus
  the launch gate list `LAUNCH_GATE` when `LAUNCH_GATE=1`.
- **Asserts (representative lines):**
  - `server/src/services/checks.js:124` — `results.push(a.percent === 75 ? pass('attendance_formula', 'Attendance 6 of 8 = 75%', …`
  - `server/src/services/checks.js:127` — group percentage uses opportunities, not the average: `att.group.percent === 60 && avg !== att.group.percent`
  - `server/src/services/checks.js:146` — `vr.status === 'difference' && vr.difference === -20000`
  - `server/src/services/checks.js:167` — self-verification blocked
  - `server/src/services/checks.js:276` — database trigger rejects an allocation above the receipt
  - `server/src/services/checks.js:307` — locked entry cannot be updated or deleted at database level
  - `server/src/services/checks.js:1189` — audit hash chain integrity
- **Fixtures / state:** creates its own groups, persons, meetings, submissions,
  receipts and loans through the application role inside a self-test tag, then
  removes them; protected identity rows are removed with the owner role. Ends
  with a `cleanup` check (`server/src/services/checks.js:1263`).
- **Covers:** the `CHK:` ids referenced from `server/src/data/buildProgress.js`
  and `docs/REQUIREMENTS_TRACEABILITY.md` (61 distinct `CHK:/NEG:/DB:/JOB:` ids
  in the traceability document).
- **Result here:** `50 passed, 0 failed, 50 total (tag SELFTEST-1797036727728)`.

### 2. `server/scripts/negative-tests.mjs`

- **Path:** `server/scripts/negative-tests.mjs` (546 lines).
- **Run:** command above.
- **Asserts (representative lines):**
  - `:121` test 1 — a member cannot read another member's or another group's payments
  - `:180` test 6 — replay with the same key returns the identical body; a changed payload is `409`
  - `:200` test 7 — a treasurer cannot verify their own submission
  - `:227` test 9 — disbursement without Operations review is refused
  - `:342` test 14 — staff-user creation is IT Admin only, needs step-up, never records the password
  - `:469` test 18 — a loan cannot be submitted without authorised-signatories evidence
- **Fixtures / state:** fixtures are created directly by the owner role and
  deleted by the id the API returned; a before/after snapshot
  (`SAFETY_QUERY`) proves demo rows are unchanged and the audit log only grows.
- **Covers:** `NEG:1`–`NEG:18` as cited in `server/src/data/buildProgress.js`.
- **Result here:** `18 passed, 0 failed`; safety `demo_groups 5 -> 5`,
  `demo_payment_entries 19 -> 19`, `demo_receipts 4 -> 4`, `demo_loans 14 -> 14`,
  `demo_roles 13 -> 13`, `audit_rows 86 -> 96`.

### 3. `server/scripts/workflow-tests.mjs`

- **Path:** `server/scripts/workflow-tests.mjs` (350 lines).
- **Run:** command above.
- **Asserts (representative lines):**
  - `:86` flow 1 — meeting register, assisted check-in, photo consent, approved amendment (cites R-WF-5, R-RB-5, R-WF-7, R-ME-3, R-AT-4)
  - `:166` flow 2 — duplicate person reported with existing obligations (R-WF-3)
  - `:195` flow 3 — dispute confidential to member and reviewer, keeps original value (R-CM-2, R-AT-4, R-WF-11)
  - `:237` flow 4 — learning owner/language/version/review date; opened ≠ completed; completion clears no arrears (R-MD-5, R-LE-2…4, R-WF-15)
  - plus a `Test data cleaned up` assertion in the `finally` block
- **Fixtures / state:** owner-created demo person and learning item, API-created
  meetings/disputes/learning rows, all deleted by their own ids; same before/after
  safety snapshot.
- **Covers:** the requirement ids quoted in the flow comments above.
- **Result here:** `5 passed, 0 failed`; safety snapshot unchanged
  (`audit_rows 96 -> 109`).

### 4. Unit tests — the three files in `server/test/`

- **Paths:** `server/test/password.test.js` (3 tests), `server/test/notify.test.js`
  (16 tests), `server/test/argon-pool.test.js` (1 test).
- **Run:** `node --test server/test/password.test.js server/test/notify.test.js server/test/argon-pool.test.js`.
- **Asserts (representative):** `server/test/password.test.js:16`
  `assert.ok(stored.startsWith(ARGON2_PREFIX), stored)` — a stored hash carries
  the Argon2id prefix; `server/test/password.test.js:26` a legacy scrypt hash
  upgrades once on a successful login; `server/test/notify.test.js:48` a missing
  credential refuses the send; `server/test/argon-pool.test.js:16` a CLI process
  that hashes once exits on its own.
- **Fixtures:** none; pure functions and one child process.
- **Result here:** `# tests 20 / # pass 20 / # fail 0`.

### 5. `scripts/db-proof.sql`

- **Path:** `scripts/db-proof.sql` (123 lines).
- **Run:** command above, as `pamoja_app` (not owner, not superuser).
- **Asserts:** allocation cap trigger (`:19` refusal), locked entry update/delete
  (`:34`, `:39`, `:44`), audit table privileges (`:58`, `:62`, `:66`), `is_demo`
  immutability (`:125`), `DELETE`/`TRUNCATE` privilege on `users` (`:130`, `:134`).
  Each attempt sits behind a `SAVEPOINT`; fixtures are rolled back.
- **Result here:** `role pamoja_app | is_superuser f | bypasses_rls f`; 10
  `ERROR:` refusals, all the expected ones, exit 0.

### 6. `scripts/db-proof-owner-trigger.sql`

- **Path:** `scripts/db-proof-owner-trigger.sql` (724 bytes).
- **Run:** command above, as owner `pamoja` (which *does* hold UPDATE).
- **Asserts:** the append-only trigger stops `UPDATE`, `DELETE` and `TRUNCATE`
  even for the owner.
- **Result here:** `ERROR: audit_logs is append-only: UPDATE is not permitted`,
  same for `DELETE` and `TRUNCATE`, `== done ==`.

### 7. `.github/workflows/verify.yml` and `.github/workflows/ci.yml`

- **`.github/workflows/verify.yml`** runs, against a PostgreSQL 16 service: migrations, schema
  snapshot check, seed, API start, database proofs, system checks, negative
  tests, workflow tests, old-schema upgrade (`scripts/schema-diff.sh`), npm
  audit and gitleaks. Count floors in `env:`: `MIN_SYSTEM_CHECKS: '50'`,
  `MIN_NEGATIVE_TESTS: '18'`, `MIN_WORKFLOW_TESTS: '4'`, `LAUNCH_GATE: '1'`.
  A second job matrix runs `scripts/clock-proof.sh` for `anchor` and `forward`
  at 1, 31 and 100 days. The `inventory` job runs
  `node scripts/function-inventory.mjs` and `--check`.
- **`.github/workflows/verify.yml`, job `known-defects`** (added in Pass 14,
  `continue-on-error: true`): the same PostgreSQL/API setup, then
  `node server/scripts/known-defects.mjs`. The runner reads
  `docs/known-defects.json`, groups the entries by suite (`system`, `negative`,
  `workflow`), runs each named suite and prints which listed ids are still
  failing. It always exits 0, so a listed defect is reported without blocking
  the `verify` job. Verified here in four states: empty list → `no tests
  listed`; passing suite → `suite passes — 1 known defect(s)`; failing suite
  (`MIN_SYSTEM_CHECKS=999`) → `suite fails … 1 still failing` with
  `RUNNER_EXIT=0`; unknown suite name → named on stderr, still `RUNNER_EXIT=0`.
- **`.github/workflows/ci.yml`** runs the Go backend (`gofmt`, `go vet`, `golangci-lint`,
  `go test -race`, coverage gate), security scans, OpenAPI lint, Flutter
  `analyze`/`test`, and shellcheck.
- **Result on the PR head (GitHub, read this session):** every check on commit
  `0e32df5` is `SUCCESS`.

### 8. Documentation assets

- `docs/TEST_PLAN.md` — test catalogue and gates (read; it names `T-*` ids and
  states the p95 < 500 ms k6 target).
- `docs/MANUAL_TESTS.md` — manual UI scripts; line 3 states there is no browser
  test in the repository.
- `docs/REQUIREMENTS_TRACEABILITY.md` and `docs/requirements.json` — 136
  requirements; current statuses: 86 `COMPLETE AND TESTED`, 21 `COMPLETE, NOT
  YET TESTED`, 22 `PARTIAL`, 5 `MISSING`, 2 `DECISION NEEDED`.

## Conventions

- **Check ids** are snake_case strings passed to `pass(id, name, detail)` /
  `fail(id, name, detail)` in `server/src/services/checks.js` (helpers at
  `:35`–`:39`). Evidence references in `server/src/data/buildProgress.js:8`–`:11`
  are `CHK:<id>`, `NEG:<n>`, `DB:<n>` and `JOB`.
- **Test data** is tagged: `const TAG = 'NEG-' + Date.now()` in
  `server/scripts/negative-tests.mjs:22`, `'WF-' + Date.now()` in
  `server/scripts/workflow-tests.mjs:20`. Cleanup deletes by the id the API
  returned, never by a broad filter (`server/scripts/negative-tests.mjs:490` skips
  an entry with a missing id).
- **Safety snapshot:** `SAFETY_QUERY` in `server/scripts/negative-tests.mjs:27`
  and `server/scripts/workflow-tests.mjs:25` counts demo rows before and after;
  the run fails if a demo count changes (`server/scripts/negative-tests.mjs:534`).
- **Sessions:** `login(email)` posts to `/auth/login` with the
  `x-pamoja-client: web` CSRF header and keeps the first `Set-Cookie` value
  (`server/scripts/negative-tests.mjs:43`–`:53`). The API accepts a same-origin cookie plus that
  header.
- **One-time codes:** `client.otp(purpose)` posts `/auth/otp/request` and reads
  `body.devCode`, which exists only because `OTP_ON_SCREEN=1` in development
  (`server/scripts/negative-tests.mjs:78`–`:83`).
- **Idempotency:** the client sends `idempotencyKey` in the JSON body; the replay
  assertion compares the whole response text byte-for-byte
  (`server/scripts/negative-tests.mjs:192`).
- **Roles in tests:** real seeded demo accounts (`member@yopsa.demo`,
  `treasurer@yopsa.demo`, …) log in through HTTP; temporary grants are inserted
  by the owner role and deleted by their own id (`server/scripts/negative-tests.mjs:203`).
- **Seed:** `server/src/seed.js` writes `isDemo` rows and refuses to run when
  `NODE_ENV`/`APP_ENV` is `production` (documented in `docs/RUN_WINDOWS.md` §6).

## Discrepancies with earlier session reports

| Earlier report | What is in the repository now |
|---|---|
| 35 in-app system checks | 50 (`MIN_SYSTEM_CHECKS: '50'`; run above) |
| 13 negative tests | 18 (`MIN_NEGATIVE_TESTS: '18'`; run above) |
| 4 unit tests | 20 (`# tests 20`) |
| a 55-step acceptance script | NOT FOUND. Searched `git ls-files | grep -iE 'acceptance'` (no match) and `git log --diff-filter=DR --name-only` (no deleted/renamed match). `docs/TEST_PLAN.md` describes the acceptance script; there is no executable file. |
| `scripts/function-inventory` | NOT FOUND (searched `ls scripts`, `git ls-files | grep function`). To be created in area 1. |
| `docs/FUNCTION_INVENTORY.md`, `docs/TEST_REPORT.md`, `docs/DEFECTS.md`, `docs/known-defects.json`, `docs/RESUME_STATE.md` | NOT FOUND in `ls docs`; created by this session (the last one is this Step 0). |
| "nine roles" | `docs/RBAC.md` defines **ten** roles (member, secretary, treasurer, chairperson, field_officer, verifier, credit_approver, management, auditor, it_admin). The nine-role wording in the brief does not match the matrix. |
| `docs/RBAC.md` describes a Go authorisation engine | It is generated from `backend/internal/rbac/matrix.yaml` by `make rbac-doc`; the running Node API has its own `server/src/authz.js`. The matrix is documentation of intent, not the Node code path. |

## Not verified in this environment

- `scripts/schema-diff.sh` — needs `psql`, `pg_dump` and `node` in one shell;
  the `db` image has no Node and the `api` image has no `pg_dump`.
  Command for CI or a workstation: `ADMIN_DATABASE_URL=<owner-url> sh scripts/schema-diff.sh`.
- `scripts/clock-proof.sh` — needs `faketime` and (forward mode) a PostgreSQL
  started under libfaketime. Command: `ADMIN_DATABASE_URL=<owner-url>
  DATABASE_URL=<app-url> APP_DB_PASSWORD=<app-pw> SEED_ANCHOR_DAYS_AGO=31 sh scripts/clock-proof.sh`
  (or `CLOCK_FORWARD_DAYS=31`).
- Go backend tests (`backend/`) — no Go toolchain in the sandbox. Command:
  `docker run --rm -v "$PWD/backend:/app" -w /app golang:1.26 go test -race ./...`
  (needs network to pull the image).
- Flutter client tests (`app/`) — no Flutter SDK. Command: `flutter test` in `app/`.
- Browser end-to-end tests — none exist in the repository (`docs/MANUAL_TESTS.md:3`).
