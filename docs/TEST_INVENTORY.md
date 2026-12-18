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
- `docs/MANUAL_TESTS.md` — manual UI scripts. Line 3 now points at the one
  browser test that exists: `web/e2e/new-account.spec.js` (Playwright,
  `cd web && npm run test:e2e`).
- `docs/REQUIREMENTS_TRACEABILITY.md` and `docs/requirements.json` — 136
  requirements; current statuses: 86 `COMPLETE AND TESTED`, 21 `COMPLETE, NOT
  YET TESTED`, 22 `PARTIAL`, 5 `MISSING`, 2 `DECISION NEEDED`.

## Untested API routes — the 92 tracked for the next session

Counted at head `125606c` with `node scripts/function-inventory.mjs`: **126 API
routes, 92 with no literal reference in a test asset**. The generated full table
lives in `docs/FUNCTION_INVENTORY.md`; the gate is
`node scripts/function-inventory.mjs --check`, which compares the current tree
against `docs/function-inventory-baseline.json` (99 recorded gaps = 92 routes +
6 screens + 1 job).

### What the 92 counts, and what it does not

The inventory marks a route *tested* when its path appears as a literal string in
one of seven assets: `server/scripts/negative-tests.mjs`,
`server/scripts/workflow-tests.mjs`, `server/src/services/checks.js`, the three
`server/test/*.test.js` files and `docs/MANUAL_TESTS.md`. That is a **naming
signal, not proof of behaviour**: a route named there may still be tested for one
case only.

The same seven assets were searched again with each `:param` treated as a `${…}`
interpolation, to separate the two kinds of gap:

- **21 of the 92 are already called by a test script** — the URL is built from a
  template literal, so the literal path never appears and the gate flags them.
  They have request-level coverage but no assertion tied to the route. Naming the
  path in the test closes the gate entry for free, but **it does not test the
  route**; the bar below still applies.
- **71 appear in no asset at all** — no request and no assertion anywhere.

The `Guard` column is the inventory's own heuristic: it only recognises
`hasRole(…)`, `requireRole(…)` and `isAdmin(…)` in the first 80 lines of a
handler. `service-enforced` therefore means **the guard is written another way**
(`adminOnly`, `requireOrgAdmin`, `requireStepUp`, `guardOtp`, or inside the
service) and must be read from the source line before writing the test; it does
not mean the route is unguarded. `admin.js` is the clearest case: all 16 of its
untested routes report `service-enforced`, yet every one is guarded — fourteen
call `adminOnly`/`requireOrgAdmin`, and `POST /admin/policies` and
`POST /admin/exceptions/:id/resolve` throw unless `hasRole` allows the caller.

The inventory's one-time-code column has the same blind spot: it looks for
`x-pamoja-otp`, `otpGuard`, `requireOtp` and `consumeOtp`, and misses
`guardOtp`, which is the helper the handlers actually call (for example
`POST /admin/policies`). Treat every control column as a hint and read the
handler before writing the test.

The generated file escapes a `|` inside a roles cell, so a list such as
`it_admin|management` (from `isAdmin`) no longer splits the table: the raw text
reads `it_admin\|management` and the rendered table shows `it_admin|management`,
with the same seven columns on every row.

### Order to take them

| Tier | Why it comes first | Modules (untested routes) |
|---|---|---|
| 1 | Money moves or loan state changes | `payments.js` (15), `loans.js` (8) |
| 2 | Authority, sessions and audit | `admin.js` (16), `auth.js` (4), `index.js` (5) |
| 3 | Who belongs to a group, and who can read an uploaded file | `groups.js` (12) |
| 4 | Workflow state machines | `meetings.js` (13), `support.js` (8) |
| 5 | Read-only surfaces — lowest risk, cheapest to finish | `dashboard.js` (6), `me.js` (5) |

Within `admin.js`, the informational endpoints (`/admin/build-progress`,
`/admin/assumptions`, `/admin/security`, `/admin/demo-guide`, `/admin/jobs`,
`GET /admin/policies`, `/admin/verifier-coverage`) account for seven of the
sixteen and can be cleared in one pass.

### `server/src/routes/payments.js` — 15 routes · tier 1 (money and ledger)

| Method | Path | Source | Guard (inventory) | Called by a script |
|---|---|---|---|---|
| GET | `/payments/submissions/:id` | server/src/routes/payments.js:71 | auditor, chairperson, field_officer, it_admin, management, treasurer, verifier | — |
| POST | `/payments/provider-events` | server/src/routes/payments.js:95 | service-enforced | — |
| POST | `/payments/submissions/:id/verify` | server/src/routes/payments.js:101 | service-enforced | yes |
| POST | `/payments/submissions/:id/resolve` | server/src/routes/payments.js:108 | service-enforced | — |
| POST | `/payments/submissions/:id/post` | server/src/routes/payments.js:121 | service-enforced | — |
| POST | `/payments/corrections` | server/src/routes/payments.js:128 | service-enforced | — |
| POST | `/payments/corrections/:id/approve` | server/src/routes/payments.js:134 | service-enforced | — |
| GET | `/payments/corrections` | server/src/routes/payments.js:141 | service-enforced | — |
| GET | `/payments/queues` | server/src/routes/payments.js:150 | verifier | — |
| GET | `/payments/ledger` | server/src/routes/payments.js:163 | auditor, chairperson, field_officer, it_admin, management, treasurer, verifier | — |
| GET | `/payments/me` | server/src/routes/payments.js:175 | service-enforced | — |
| GET | `/payments/cash` | server/src/routes/payments.js:183 | service-enforced | — |
| POST | `/payments/cash/:receiptId/handover` | server/src/routes/payments.js:188 | service-enforced | — |
| POST | `/payments/cash/:receiptId/receive` | server/src/routes/payments.js:193 | service-enforced | — |
| POST | `/payments/cash/:receiptId/deposit` | server/src/routes/payments.js:198 | service-enforced | — |

### `server/src/routes/loans.js` — 8 routes · tier 1 (loan state and disbursement)

| Method | Path | Source | Guard (inventory) | Called by a script |
|---|---|---|---|---|
| GET | `/loans/:id` | server/src/routes/loans.js:33 | chairperson, credit_approver, field_officer, verifier | — |
| POST | `/loans/:id/transition` | server/src/routes/loans.js:70 | service-enforced | yes |
| POST | `/loans/:id/disburse` | server/src/routes/loans.js:77 | service-enforced | yes |
| PATCH | `/loans/:id` | server/src/routes/loans.js:84 | chairperson, credit_approver, field_officer, verifier | — |
| GET | `/groups/:id/performance` | server/src/routes/loans.js:90 | service-enforced | — |
| GET | `/member-loans` | server/src/routes/loans.js:99 | service-enforced | — |
| POST | `/member-loans` | server/src/routes/loans.js:104 | service-enforced | — |
| POST | `/member-loans/:id/settle` | server/src/routes/loans.js:109 | service-enforced | — |

### `server/src/routes/admin.js` — 16 routes · tier 2 (authority, audit, operations)

| Method | Path | Source | Guard (inventory) | Called by a script |
|---|---|---|---|---|
| POST | `/admin/role-assignments/:id/approve` | server/src/routes/admin.js:60 | service-enforced | yes |
| POST | `/admin/role-assignments/:id/revoke` | server/src/routes/admin.js:76 | service-enforced | — |
| GET | `/admin/verifier-coverage` | server/src/routes/admin.js:151 | service-enforced | — |
| GET | `/admin/audit` | server/src/routes/admin.js:168 | service-enforced | — |
| GET | `/admin/audit/integrity` | server/src/routes/admin.js:179 | service-enforced | — |
| POST | `/admin/system-checks` | server/src/routes/admin.js:190 | service-enforced | — |
| GET | `/admin/build-progress` | server/src/routes/admin.js:198 | service-enforced | — |
| GET | `/admin/assumptions` | server/src/routes/admin.js:204 | service-enforced | — |
| GET | `/admin/security` | server/src/routes/admin.js:210 | service-enforced | — |
| GET | `/admin/demo-guide` | server/src/routes/admin.js:216 | service-enforced | — |
| POST | `/admin/purge-demo` | server/src/routes/admin.js:232 | service-enforced | — |
| GET | `/admin/policies` | server/src/routes/admin.js:253 | management | — |
| POST | `/admin/policies` | server/src/routes/admin.js:260 | management | — |
| GET | `/admin/jobs` | server/src/routes/admin.js:279 | service-enforced | — |
| GET | `/admin/exceptions` | server/src/routes/admin.js:292 | service-enforced | — |
| POST | `/admin/exceptions/:id/resolve` | server/src/routes/admin.js:299 | it_admin, management, verifier | — |

### `server/src/routes/auth.js` — 4 routes · tier 2 (sessions and password reset)

| Method | Path | Source | Guard (inventory) | Called by a script |
|---|---|---|---|---|
| POST | `/logout` | server/src/routes/auth.js:14 | service-enforced | — |
| POST | `/password-reset` | server/src/routes/auth.js:48 | service-enforced | — |
| GET | `/sessions` | server/src/routes/auth.js:52 | service-enforced | — |
| POST | `/sessions/:id/revoke` | server/src/routes/auth.js:61 | service-enforced | — |

### `server/src/index.js` — 5 routes · tier 2 (app-level and `/api` auth aliases)

| Method | Path | Source | Guard (inventory) | Called by a script |
|---|---|---|---|---|
| GET | `/api/health` | server/src/index.js:56 | service-enforced | — |
| GET | `/api/ready` | server/src/index.js:63 | service-enforced | — |
| GET | `/api/public/config` | server/src/index.js:73 | service-enforced | — |
| POST | `/api/auth/login` | server/src/index.js:77 | service-enforced | yes |
| POST | `/api/auth/password-reset` | server/src/index.js:83 | service-enforced | — |

### `server/src/routes/groups.js` — 12 routes · tier 3 (membership, leadership, files)

| Method | Path | Source | Guard (inventory) | Called by a script |
|---|---|---|---|---|
| GET | `/groups/:id` | server/src/routes/groups.js:79 | auditor, chairperson, field_officer, it_admin, management, secretary, treasurer, verifier | yes |
| POST | `/groups/:id/members` | server/src/routes/groups.js:117 | service-enforced | yes |
| POST | `/groups/:id/members/:membershipId/end` | server/src/routes/groups.js:165 | service-enforced | — |
| POST | `/groups/:id/members/:membershipId/update` | server/src/routes/groups.js:181 | service-enforced | — |
| POST | `/groups/:id/leadership` | server/src/routes/groups.js:207 | service-enforced | — |
| POST | `/groups/:id/submit` | server/src/routes/groups.js:230 | service-enforced | — |
| POST | `/groups/:id/review` | server/src/routes/groups.js:242 | field_officer, management | yes |
| POST | `/groups/:id/activate` | server/src/routes/groups.js:261 | field_officer, it_admin, management | yes |
| POST | `/groups/:id/documents` | server/src/routes/groups.js:274 | service-enforced | — |
| GET | `/files/:id` | server/src/routes/groups.js:294 | service-enforced | — |
| GET | `/branches` | server/src/routes/groups.js:321 | service-enforced | — |
| GET | `/directory/users` | server/src/routes/groups.js:326 | credit_approver, field_officer, it_admin, management, verifier | — |

### `server/src/routes/meetings.js` — 13 routes · tier 4 (meeting workflow)

| Method | Path | Source | Guard (inventory) | Called by a script |
|---|---|---|---|---|
| GET | `/meetings/:id` | server/src/routes/meetings.js:100 | auditor, chairperson, field_officer, it_admin, management | yes |
| POST | `/meetings/:id/open` | server/src/routes/meetings.js:138 | service-enforced | yes |
| POST | `/meetings/:id/check-in` | server/src/routes/meetings.js:150 | field_officer | yes |
| POST | `/meetings/:id/confirm-register` | server/src/routes/meetings.js:180 | service-enforced | yes |
| POST | `/meetings/:id/close` | server/src/routes/meetings.js:192 | service-enforced | yes |
| POST | `/meetings/:id/cancel` | server/src/routes/meetings.js:204 | chairperson, field_officer | — |
| POST | `/meetings/:id/minutes` | server/src/routes/meetings.js:217 | service-enforced | yes |
| POST | `/meetings/:id/resolutions` | server/src/routes/meetings.js:233 | service-enforced | — |
| POST | `/meetings/:id/action-items` | server/src/routes/meetings.js:246 | chairperson, field_officer | — |
| POST | `/meetings/:id/amendments` | server/src/routes/meetings.js:268 | chairperson, field_officer | yes |
| POST | `/meetings/:id/amendments/:amendmentId/approve` | server/src/routes/meetings.js:292 | field_officer | yes |
| POST | `/meetings/:id/documents` | server/src/routes/meetings.js:319 | service-enforced | yes |
| GET | `/groups/:id/attendance` | server/src/routes/meetings.js:340 | auditor, chairperson, field_officer, it_admin, management, secretary, treasurer, verifier | — |

### `server/src/routes/support.js` — 8 routes · tier 4 (learning, disputes, tasks)

| Method | Path | Source | Guard (inventory) | Called by a script |
|---|---|---|---|---|
| POST | `/learning/:id/assign` | server/src/routes/support.js:41 | management | yes |
| POST | `/learning/:id/progress` | server/src/routes/support.js:52 | service-enforced | yes |
| POST | `/comments/:id/moderate` | server/src/routes/support.js:110 | field_officer, it_admin, management | — |
| POST | `/disputes/:id/resolve` | server/src/routes/support.js:172 | field_officer, it_admin, management, verifier | yes |
| GET | `/tasks` | server/src/routes/support.js:188 | credit_approver, field_officer, it_admin, management, verifier | — |
| POST | `/tasks` | server/src/routes/support.js:198 | credit_approver, field_officer, it_admin, management, verifier | — |
| POST | `/tasks/:id/complete` | server/src/routes/support.js:213 | it_admin, management | — |
| POST | `/jobs/escalate` | server/src/routes/support.js:222 | it_admin, management | — |

### `server/src/routes/dashboard.js` — 6 routes · tier 5 (read-only reporting)

| Method | Path | Source | Guard (inventory) | Called by a script |
|---|---|---|---|---|
| GET | `/dashboard/drill` | server/src/routes/dashboard.js:21 | auditor, credit_approver, field_officer, it_admin, management, verifier | — |
| GET | `/dashboard/export` | server/src/routes/dashboard.js:28 | auditor, credit_approver, field_officer, it_admin, management, verifier | — |
| POST | `/ranking/snapshot` | server/src/routes/dashboard.js:50 | credit_approver, it_admin, management | — |
| GET | `/ranking/policies` | server/src/routes/dashboard.js:59 | auditor, credit_approver, it_admin, management | — |
| POST | `/ranking/policies` | server/src/routes/dashboard.js:66 | auditor, credit_approver, it_admin, management | — |
| POST | `/ranking/policies/:id/approve` | server/src/routes/dashboard.js:81 | management | — |

### `server/src/routes/me.js` — 5 routes · tier 5 (member self-service)

| Method | Path | Source | Guard (inventory) | Called by a script |
|---|---|---|---|---|
| GET | `/attendance-records` | server/src/routes/me.js:46 | service-enforced | — |
| GET | `/next-meeting` | server/src/routes/me.js:58 | service-enforced | — |
| GET | `/home` | server/src/routes/me.js:71 | chairperson, credit_approver, field_officer, secretary, treasurer, verifier | — |
| GET | `/notifications` | server/src/routes/me.js:128 | service-enforced | — |
| POST | `/notifications/:id/read` | server/src/routes/me.js:134 | service-enforced | — |


### Quick win — the 21 a script already calls

These are worth naming in the test that already calls them, so the gate stops
reporting them; each still needs its assertions before it counts as tested.

- `/admin/role-assignments/:id/approve` — called as `/admin/role-assignments/${created.body.assignment.id}/approve`
- `/groups/:id` — called as `/groups/${g3.id}`
- `/groups/:id/members` — called as `/groups/${g1.id}/members`
- `/groups/:id/review` — called as `/groups/${own}/review`
- `/groups/:id/activate` — called as `/groups/${early}/activate`
- `/loans/:id/transition` — called as `/loans/${reviewLoan.id}/transition`
- `/loans/:id/disburse` — called as `/loans/${loanId}/disburse`
- `/meetings/:id` — called as `/meetings/${meetingId}`
- `/meetings/:id/open` — called as `/meetings/${meetingId}/open`
- `/meetings/:id/check-in` — called as `/meetings/${meetingId}/check-in`
- `/meetings/:id/confirm-register` — called as `/meetings/${meetingId}/confirm-register`
- `/meetings/:id/close` — called as `/meetings/${meetingId}/close`
- `/meetings/:id/minutes` — called as `/meetings/${meetingId}/minutes`
- `/meetings/:id/amendments` — called as `/meetings/${meetingId}/amendments`
- `/meetings/:id/amendments/:amendmentId/approve` — called as `/meetings/${meetingId}/amendments/${amendmentId}/approve`
- `/meetings/:id/documents` — called as `/meetings/${meetingId}/documents`
- `/payments/submissions/:id/verify` — called as `/payments/submissions/${sub1.id}/verify`
- `/learning/:id/assign` — called as `/learning/${itemId}/assign`
- `/learning/:id/progress` — called as `/learning/${itemId}/progress`
- `/disputes/:id/resolve` — called as `/disputes/${disputeId}/resolve`
- `/api/auth/login` — called as `${BASE}/auth/login`

### Bar for closing an entry

A route leaves `docs/function-inventory-baseline.json` only when the test naming
it also asserts:

1. **The happy path as an allowed role**, with the state read back (a `2xx` is
   not evidence that the row changed).
2. **One denial**: wrong role → `403`, unauthenticated → `401`, plus `409`/`400`
   for a locked, duplicate or invalid transition where the route has one.
3. **The replay case** where the route takes `idempotencyKey`: the same key
   returns an identical body, a changed payload returns `409`.
4. **Cleanup**: fixtures deleted by the id the API returned, and the demo-row
   safety snapshot unchanged (`server/scripts/negative-tests.mjs:534`).

Then prune the baseline and commit it:

```sh
node scripts/function-inventory.mjs --check           # the closed entry is gone from the report
node scripts/function-inventory.mjs --update-baseline  # rewrites docs/function-inventory-baseline.json
```

Run both from the repository root — the directory that contains `server/` and
`scripts/` — with Node available. In the test container this session used, that
root is mounted at `/repo` and `/workspace` is `server/`, so `cd /repo` first;
`--check` only reads, and `--update-baseline` writes
`docs/function-inventory-baseline.json` under that root.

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
- Browser end-to-end tests — one exists: `web/e2e/new-account.spec.js` drives the
  new-account flow in Chromium with `cd web && npm run test:e2e` against a
  running web client and API (ran here, see `docs/PROGRESS.md`). Every other
  screen is still manual. The function inventory does not scan `web/e2e`, so
  those runs do not count towards the 92 untested routes.
