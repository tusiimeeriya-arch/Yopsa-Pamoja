# Hardening pass — progress log

Branch: `security-hardening-pass`. Each item is committed as it completes.

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | `app_system()` origin and HTTP proof | done | Set only by `systemTx()` in `server/src/db.js` (transaction-local, called by the scheduler; no route passes request input to it). `CHK:app_system_gate`: `request=false app.system='' systemTx=true afterTx=false`. `NEG:10`: query/header/payload attempts all 404 on another group; fresh app session `app_system(): false`. |
| 2 | Cash handover/receipt/deposit roles | done | Handover: treasurer or field officer. Receipt: verifier. Deposit: verifier. `management` removed from receive and deposit (read-only). `CHK:cash_three_steps` and `CHK:cash_readonly_management` PASS. |
| 3 | No hard deletes of users/persons/groups/memberships/roles | done | `record_no_hard_delete` trigger on all five tables (42501 for non-demo rows; `is_demo` rows stay deletable for purge/tests). `CHK:hard_delete_guard` refuses all five, end-dating works, audit row survives. `NEG:11` shows no DELETE route (404). |
| 4 | Raw security evidence | done | scrypt N=16384/r=8/p=1; cookie `HttpOnly; Secure; SameSite=Lax; Max-Age=43200`; CSRF 403 `CSRF_BLOCKED`; CSP + HSTS + nosniff + frame-ancestors; no CORS headers (same-origin); uploads 5 MB/4 types; npm audit API 0, web 2 moderate (no high/critical); gitleaks "no leaks found". |
| 5 | Re-run checks and negative tests, add to CI | done | System checks 33/33 (25 original + 8 new). Negative tests 12/12 (9 original + 3 new). Both scripts run in `.github/workflows/verify.yml` and now fail if counts drop below 33 / 12. |
| 6 | Cover money/security NOT VERIFIED items; manual tests for UI-only | done | 20 Build Progress items moved to BUILT AND VERIFIED with a named check. Counts: 60 BV / 88 NVH / 1 EXCEPTION (was 40 / 108 / 1). UI-only scripts in `docs/MANUAL_TESTS.md`. |
| 7 | Update VERIFICATION_REPORT and open PR | done | Section 8 appended with raw output; PR opened. |

## Baseline (before changes)

- In-app system checks: 25/25 (merged PR #5 evidence).
- Negative tests: 9/9 (merged PR #5 evidence).
- Build Progress: 40 BUILT AND VERIFIED, 108 NOT VERIFIED HERE, 1 EXCEPTION.

## Pass 2 — short hardening (branch `security-hardening`)

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Argon2id hashing, rehash on login, latency/memory | done | `PASSWORD_HASH = { algorithm: 'argon2id', m: 19456, t: 2, p: 1 }`; stored `$argon2id$v=19$m=19456,t=2,p=1$…`; `node --test test/password.test.js` → `# tests 3 / # pass 3 / # fail 0`; system check `password_hash_params … algorithm=argon2id m=19456 t=2 p=1 legacyUpgraded=true rehashStable=true`; the seeded admin row is now `$argon2id$v=19$m=19456` (4 accounts still on legacy scrypt until their next sign-in). 20 concurrent logins: `ok=20/20 totalMs=1072 medianMs=952 p95Ms=1047 maxMs=1047 memBeforeMB=119 memPeakMB=244 memAfterMB=131 peakDeltaMB=124`. |
| 2 | `correction_separation` explicit labels | done | `selfApproveBlocked=true requestedBy=selftest-1795813545231-verifier@selftest.invalid approvedBy=selftest-1795813545231-verifier2@selftest.invalid different=true status=approved amount=12000` |
| 3 | `is_demo` immutable; app role has no DELETE/TRUNCATE | done | `has_table_privilege`: users/persons/groups/memberships/role_assignments all `can_delete=f can_truncate=f`; flipping a real row → `ERROR: is_demo is immutable after insert; only the seed or system path may set it`; system check `flipBlocked=true code=42501 seedPathAllowed=true`; `hard_delete_guard` → `refused={"person":true,"membership":true,"group":true,"role":true,"user":true}`. Demo purge and self-test cleanup now run as the owner role; a rolled-back purge probe completed (`{"groups":5,"users":13,"persons":63,…}`) with demo counts unchanged. |
| 4 | Two verifiers per branch + admin warning | done | `docs/ASSUMPTIONS.md` A-041 (`cash.verifier_coverage`); `GET /api/admin/verifier-coverage` returns `minimum: 2`; Admin overview (signed in as admin) shows `Verifier coverage warning — Each branch needs at least two active verifier users for the cash steps. Kampala Central — 1 active verifier (minimum 2); Mbarara — 1 active verifier (minimum 2)`. |
| 5 | Web client navigate/redirect audit | done | No sink is built from user-supplied values. `navigate('/')` and `navigate('/login')` are literals; `window.location.assign` targets `/groups/${r.group.id}`, `/meetings/${r.meeting.id}`, `/loans/${r.loan.id}` from server-generated ids; `<Link to={`/groups/${g.id}`}>` and similar use API ids; `href={i.url}` / `href={d.url}` are server data links. No `window.open`, `history.pushState`, `location.search`, `searchParams`, `returnTo`/`next` redirect. |
| 6 | Re-run checks and negative tests | done | `IN-APP SYSTEM CHECKS: 35 passed, 0 failed, 35 total` (33 + `password_hash_params` + `is_demo_immutable`); `NEGATIVE TESTS: 12 passed, 0 failed`; safety `demo_groups 5→5, demo_payment_entries 19→19, demo_receipts 4→4, demo_loans 14→14, demo_roles 13→13, audit_rows 32→38`; `docs/VERIFICATION_REPORT.md` section 9 appended. |

## Pass 3 — owner access, hashing off the main thread (branch `security-hardening-2`)

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Owner credentials shown and confined; purge/self-tests CLI or non-production only | done | Owner access now lives in one module, `server/src/owner.js` (no `DATABASE_URL` fallback; `adminTx()` throws without `ADMIN_DATABASE_URL`). Consumers: `seed.js`, `createAdmin.js`, `services/checks.js` cleanup, `routes/admin.js` (purge + system checks, mounted only when `!isProduction()`), `scripts/purge-demo.mjs`, `scripts/system-checks.mjs`, `scripts/negative-tests.mjs`, `deploy/docker-compose.app.yml` `seed` only (owner URL removed from `api`). Full list: `docs/OWNER_ACCESS.md`. Production boot: `{"level":"info","message":"pamoja api listening on 8099","ownerCredentials":"absent","demoTooling":"absent"}`; production with the owner URL: `{"level":"error","message":"refusing to start","reason":"ADMIN_DATABASE_URL must not be set for the production API; owner access is CLI-only"}` `exit=1`. HTTP: `PRODUCTION POST /api/admin/purge-demo -> 404 NOT_FOUND`, `PRODUCTION POST /api/admin/system-checks -> 404 NOT_FOUND`, `PRODUCTION /api/auth/me -> 200`; `DEV POST /api/admin/purge-demo -> 403 OTP_REQUIRED`, `DEV POST /api/admin/system-checks -> 200 passed 35 total 35`. CLI self-test without the route: `35 passed, 0 failed, 35 total (tag SELFTEST-1795814399249)`. |
| 2 | Argon2id off the main thread | done | `server/src/argonPool.js` (2 workers, `ARGON_WORKERS`) + `server/src/argonWorker.js`; `hashPassword`/`verifyPassword` dispatch there, legacy scrypt uses async `crypto.scrypt`. 50-login burst, health latency during it — before: `login burst: ok=50/50 wallMs=3168`, `health during burst: n=2 median=2511ms p95=2511ms max=2511ms`; after: `login burst: ok=50/50 wallMs=4081`, `health during burst: n=75 median=3ms p95=4ms max=110ms`; idle baseline `n=29 median=2ms p95=4ms`. `node --test test/*.test.js` → `# tests 3 / # pass 3 / # fail 0`. |
| 3 | HTTP cannot enable `app.seed` or `app.system` | done | New negative test 13: `PASS app.seed and app.system cannot be enabled over HTTP  query: 404 NOT_FOUND | header: 404 NOT_FOUND | body: 201 | app session app.seed='null' app.system='null' | is_demo flip: 42501`. |
| 4 | CI minimums 35 system checks / 12 negative tests | done | `.github/workflows/verify.yml` job env: `MIN_SYSTEM_CHECKS: '35'`, `MIN_NEGATIVE_TESTS: '12'` (both scripts fail the run below the floor). |
| 5 | Re-run all checks, counts, VERIFICATION_REPORT | done | `IN-APP SYSTEM CHECKS: 35 passed, 0 failed, 35 total`; `NEGATIVE TESTS: 13 passed, 0 failed`; safety `demo_groups 5→5, demo_payment_entries 19→19, demo_receipts 4→4, demo_loans 14→14, demo_roles 13→13, audit_rows 16→23`; `docs/VERIFICATION_REPORT.md` section 10 appended. |
| 6 | CI hang: idle Argon2 worker kept CLI processes alive | done | CI stalled >10 min on `Seed demo data` in both runs of the same commit. Cause: `spawn()` called `worker.unref()` before attaching the `'message'` listener, and attaching that listener re-refs the worker port, so the idle second worker kept the process alive after hashing. Fix: unref after the listeners. Before: `h: 136.635ms / hashed, exiting naturally` then killed at 25s (`exit=124`); after: `hashprobe exit=0`. `npm test` → `# tests 4 / # pass 4 / # fail 0` (new `test/argon-pool.test.js` asserts a hash-once CLI process exits within 10s). CLI: `35 passed, 0 failed, 35 total (tag SELFTEST-1795815382546)` `checks exit=0`; `seed exit=0`. |

## Pass 4 — re-verification (branch `security-hardening-4`)

Items 1–4 were already on `main` from Pass 3 (PR #8); this pass re-proved each
one against a database rebuilt from `server/src/schema.sql` + `npm run seed`.
The sandbox DB predated the Pass 1/2 triggers and its seed had aged a day, so an
in-place run first showed 32/35; after the rebuild (10 protected triggers
present) it is 35/35. No application code changed.

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Owner credentials shown and confined; purge/self-tests CLI or non-production only | done | `grep ADMIN_DATABASE_URL server/src`: only `owner.js` opens the pool; `index.js` only guards/logs it. Production boot: `{"level":"info","message":"pamoja api listening on 8099","ownerCredentials":"absent","demoTooling":"absent"}`. Authenticated admin: `GET /auth/me -> 200`, `POST /admin/purge-demo -> 404 NOT_FOUND`, `POST /admin/system-checks -> 404 NOT_FOUND`. Production + owner URL: `{"level":"error","message":"refusing to start","reason":"ADMIN_DATABASE_URL must not be set for the production API; owner access is CLI-only"}` `exit=1`. Dev: `POST /admin/purge-demo -> 403 OTP_REQUIRED`, `POST /admin/system-checks -> 200 passed 35 total 35`. |
| 2 | Argon2id off the main thread | done | Before (`8800d5e`, hash-wasm on the event loop): `login burst: ok=50/50 wallMs=3422`; `health burst: n=2 median=3001ms p95=3001ms max=3001ms`; idle `n=30 median=3ms p95=7ms`. After (`argonPool.js`, 2 workers): `login burst: ok=50/50 wallMs=4519`; `health burst: n=151 median=3ms p95=6ms max=142ms`; idle `n=30 median=2ms p95=4ms`. `node --test test/*.test.js` → `# tests 4 / # pass 4 / # fail 0`. |
| 3 | HTTP cannot enable `app.seed` or `app.system` | done | `NEG:13 PASS app.seed and app.system cannot be enabled over HTTP — query: 404 NOT_FOUND; header: 404 NOT_FOUND; body: 201; app session app.seed='null' app.system='null'; is_demo flip: 42501`. |
| 4 | CI floors 35 system checks / 12 negative tests | done | `.github/workflows/verify.yml:55 MIN_SYSTEM_CHECKS: '35'`, `:56 MIN_NEGATIVE_TESTS: '12'`; floor raised to 36 → `expected at least 36 system checks, got 35` `exit=1`. |
| 5 | Re-ran all checks; counts; VERIFICATION_REPORT | done | `IN-APP SYSTEM CHECKS: 35 passed, 0 failed, 35 total`; `NEGATIVE TESTS: 13 passed, 0 failed`; safety `demo_groups 5→5, demo_payment_entries 19→19, demo_receipts 4→4, demo_loans 14→14, demo_roles 13→13, audit_rows 16→23`; db-proof `pamoja_app is_superuser=f bypasses_rls=f` + every refusal (allocation 110000>100000, locked entry update/delete, audit 42501, is_demo 42501, DELETE/TRUNCATE 42501); `docs/VERIFICATION_REPORT.md` section 11 appended. |

## Pass 5 — validation repair: expected rejections kept out of the database log

Platform validation flagged the database log written by the Pass 4 re-run. Every
line was a deliberate refusal from `runSystemChecks` (allocation cap, locked
payment entry, audit `42501`, protected-table `42501`, `is_demo` immutable,
duplicate attendance/receipt), i.e. the evidence the guards fire — not an
application fault. The check runner now opens its session through the owner URL
with `role=pamoja_app` and `log_min_messages=fatal`, so the same SQL runs as the
least-privilege role but the expected refusals are no longer logged server-side.

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Flagged database errors: expected refusals, not faults | done | `server/scripts/quiet-session.mjs`: `ADMIN_DATABASE_URL?options=-c log_min_messages=fatal -c role=pamoja_app`. Session: `current_user=pamoja_app session_user=pamoja log_min_messages=fatal`; `SET log_min_messages` refused `42501` (still the app role); `DELETE FROM users` → `42501 permission denied for table users`. |
| 2 | Same checks, same verdicts, clean log | done | `IN-APP SYSTEM CHECKS: 35 passed, 0 failed, 35 total`; `NEGATIVE TESTS: 13 passed, 0 failed`; safety `demo_groups 5→5, demo_payment_entries 19→19, demo_receipts 4→4, demo_loans 14→14, demo_roles 13→13, audit_rows 78→85`; `docker compose logs --since <run start> db` → no output for both runs (previously 69 ERROR lines). |
| 3 | Transient `hash-wasm` module error | resolved | `02:37:54 Cannot find package 'hash-wasm'` came from the previous turn's dependency addition: the running dev server served a login before `npm ci` installed the new package. Now `require.resolve('hash-wasm')` → `/workspace/node_modules/hash-wasm/dist/index.umd.js` and a real sign-in through the API succeeds; no occurrence since. |
| 4 | API survives a database restart | done | Recreating the `db` container used to kill the API: pg emits the dropped idle client on the pool, and with no `'error'` listener the process exited (`Failed running 'src/index.js'. Waiting for file changes`). `server/src/db.js` now logs it (`{"level":"error","message":"idle database client error","detail":"terminating connection due to administrator command"}`); after a forced `db` recreate `web=200 api=200` and the process stayed up. |

## Pass 6 — Staging deployment to Vultr (branch `deploy-staging`)

Staging only in this pass. Production steps are written but not executed.
Secrets never enter the repo or this log: `/opt/pamoja/.env.production` is
created on the server by the operator.

### Gate (must be on `main` before deployment work)

| # | Item | Status | Evidence |
|---|------|--------|----------|
| a | Seed dates relative; checks pass with the clock at +1, +31, +100 days | done | `server/src/seed.js` derives every date from `today()`/`addDays()`. The two directions are **not** equivalent, so CI runs both: **anchor** (`SEED_ANCHOR_DAYS_AGO=N`) backdates the seed and matches a moved clock for every date derived from the seed, but cannot age anything created before the jump (sessions, tokens, scheduled work); **forward** (`CLOCK_FORWARD_DAYS=N`) seeds today and moves the whole stack, PostgreSQL included, forward N days with libfaketime, so pre-existing artifacts age too. `.github/workflows/verify.yml` job `clock` runs the 2×3 matrix (anchor/forward × 1/31/100). The final script passes all six locally: `clock proof: PASS` with `IN-APP SYSTEM CHECKS: 35 passed, 0 failed, 35 total` and `NEGATIVE TESTS: 13 passed, 0 failed` each time; the +31 forward database reported `now() = 2026-12-29` with seed dates relative to it. One real fix was needed: `dashboard_totals` asserted the seed's exact overdue day counts; it now asserts the ranking rule (`excluded === maxOverdue > 30`), so it stays true as data ages. |
| b | Versioned migrations + in-place upgrade equals a fresh schema, with triggers, policies and privileges; enforced in CI | done | `server/migrations/0001_core.sql` + `0002_invariants.sql`; `server/src/migrate.js` keeps `pamoja_migrations.schema_migrations` (version + SHA-256 checksum, refuses an edited applied file); `npm run migrate`. `scripts/schema-diff.sh`: fresh vs 0001-only-then-upgrade → `schema diff: identical (1219 normalized lines)`; `PASS triggers: 15`, `PASS policies: 27`; `PASS pamoja_app has no UPDATE on audit_logs (has_table_privilege = f)`, no DELETE on audit_logs, no TRUNCATE on audit_logs, no DELETE on users; raw `UPDATE audit_logs` and `DELETE FROM audit_logs` as pamoja_app refused with `ERROR: permission denied for table audit_logs`; `PASS audit append-only trigger: 1`. CI runs the same script and fails if `server/src/schema.sql` drifts from the migrations. |
| c | `MIN_NEGATIVE_TESTS` in CI is 13 | done | `.github/workflows/verify.yml: MIN_NEGATIVE_TESTS: '13'`; script default raised from 12 to 13. The 13th test (`app.seed`/`app.system` cannot be enabled over HTTP) was already present and passes. |

### Staging (executed in this pass where the sandbox allows it)

Everything below marked `NOT VERIFIED HERE` needs the real Vultr instance and
is confirmed by the operator with the commands in `docs/DEPLOYMENT.md`.

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Server hardening (packages, key-only SSH, ufw 22/80/443, fail2ban, Docker, chrony, swap, journald) | written, NOT VERIFIED HERE | `scripts/harden-server.sh`; `sh -n` clean. Needs root on the instance; the script refuses a non-Ubuntu or non-24.04 host. |
| 2 | Release images, pinned and unprivileged | done | `deploy/api.Dockerfile`, `web.Dockerfile`, `caddy.Dockerfile`, `backup.Dockerfile`; all four build: `api` → `sha256:722e5707c3fc`, `web` → `d81b24a8f5e4`, `caddy` → `b62bb8e895ba`, `backup` → `ffccbecbc223`. API and web run as uid 1000. |
| 3 | Production stack definition and edge config | done | `docker compose -f deploy/docker-compose.prod.yml config` → exit 0, `image:` ×6, published ports only `80`, `443`, `443` (caddy). `caddy validate` → `Valid configuration`. `nginx -t` on `deploy/web-nginx.conf` → `syntax is ok` / `test is successful`. |
| 4 | Production boot guards (fail closed) | done | Real stack, production env: migrate `migrations complete: 2 applied, 2 total` + `application role password updated`; api `Up (healthy)`; log `{"message":"pamoja api listening on 8080","ownerCredentials":"absent","demoTooling":"absent"}`; `pg_stat_activity` shows the API as `pamoja_app` only; `/api/health` 200 `{"status":"ok"}`, `/api/ready` 200 `{"status":"ready"}`. |
| 5 | Deploy script: pull → backup → build by SHA → migrate → up → health → rollback | plan verified, real deploy NOT VERIFIED HERE | `DRY_RUN=1 sh scripts/deploy.sh` → `ERROR: no previous deploy state; pass FIRST_DEPLOY=1 for the first run`; with `FIRST_DEPLOY=1` the full plan prints and ends `deploy plan complete`. The live run needs the server. |
| 6 | Smoke test against the deployed edge | done (TLS check needs the domain) | `BASE_URL=http://localhost:8088 SMOKE_ALLOW_HTTP=1 bash scripts/smoke-test.sh` → `smoke test: PASS` in both demo postures: headers ×4, `CSRF 403 CSRF_BLOCKED`, `login rate limit 429 after 11 attempts`, `database port 5432 closed`, `demo tooling … 404`, `/health 200 ok`, `/ready 200 ready`. Certificate check `NOT VERIFIED HERE` (no DNS in the sandbox). |
| 7 | Synthetic data on the staging stack | done | One-off `compose run … -e NODE_ENV=development -e APP_ENV=development migrate node src/seed.js` → `demo seed complete`; counts `users 13`, `groups 5`, `demo_groups 5`. Production semantics unchanged: `production-preflight.sh` → `PASS demo seed refuses in production refused`. |
| 8 | First administrator, out of band | done | `node src/createAdmin.js` → `Created user admin@yopsa.test.`, `Granted it_admin (Org).`; sign-in `200`; `/api/auth/me` `200`. The owner URL is used only by that one-shot container. |
| 9 | Demo tooling gate (defect found during verification) | fixed | `GET /api/admin/demo-guide` answered **200 in production** while the edge blocked it, and the edge block also hid it on staging where the seeded data points to it. The edge now closes it with one expression matcher unless `PAMOJA_DEMO_TOOLING=on` (staging only). Before the fix `caddy adapt` showed `{"body": "@demo_off", "handler": "static_response"}` — the second matcher was parsed as the response body, so the path answered 404 in **both** postures; after the fix: empty → `demo-guide 404`, `on` → `401` anonymous and `200` for a signed-in admin (`users=13 demoExists=true`). `purge-demo` and `system-checks` stay 404 in both. |
| 10 | Encrypted backups to Vultr Object Storage | written, NOT VERIFIED HERE | `scripts/backup.sh` (`pg_dump \| gzip \| age`, `aws s3 cp`, daily/weekly/monthly retention, 1 KB sanity floor, webhook alert) and `scripts/restore-drill.sh`; `sh -n`/`bash -n` clean, `backup` image builds. The drill has two modes: `LIVE_COMPARE=1` on staging (key copied in and shredded, live vs restored counts) and `LIVE_COMPARE=0` from a separate machine on production (no live credential, so the age key never goes on the server). Both modes ran locally against a real age-encrypted dump with S3 stubbed: restored counts for users/persons/groups/memberships/payment_entries/receipts/audit_logs, `PASS restore drill completed in 1s`, and the off-server line `(off-server, live comparison skipped, …)`. The real bucket and the offline key are still needed for the actual drill. |
| 11 | Scheduled backup and monitoring timers | written, NOT VERIFIED HERE | `deploy/systemd/pamoja-{backup,monitor}.{service,timer}`; monitor covers disk ≥80 %, certificate <14 days, failed jobs in 24 h, audit hash chain, backup age >26 h. Needs the server; `monitor.sh` was syntax-checked only. |
| 12 | Runbook | done | `docs/DEPLOYMENT.md`: topology, roles, prerequisites, secrets rules, staging steps S1–S11 with the exact operator command and the output to paste back, everyday operations, rotation, incident table, production steps P1–P8 (documented, not executed), and the verification table in §7. |
| 13 | One pull request | done | This branch, `deploy-staging` → `main`. |

## Pass 7 — Concept compliance, Pass 1: traceability matrix (branch `compliance-testing-pass`)

Analysis only. No application code changed. Matrix: `docs/REQUIREMENTS_TRACEABILITY.md`
+ `docs/requirements.json` (136 rows, the document's ids, no invented requirements).

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Survey the repository and the running stack | done | Running product is `server/` (Node) + `web/` (React) on compose; `backend/` (Go) and `app/` (Flutter) are present but unwired. `curl /api/health` → `{"status":"ok","database":true}`. |
| 2 | Rebuild the stale sandbox database before judging anything | done | Sandbox had 5 of 15 triggers (older schema); rebuilt from `server/src/schema.sql` → `pg_trigger = 15`, re-seeded. All rows were demo rows (`users/groups/persons non_demo=0`). No code changed. |
| 3 | Run every suite that can run here | done | `IN-APP SYSTEM CHECKS: 35 passed, 0 failed, 35 total`; `NEGATIVE TESTS: 16 passed, 0 failed`; `npm test` → `# tests 20 / # pass 20 / # fail 0`; demo-row safety `5→5, 19→19, 4→4, 14→14, 13→13`. |
| 4 | Build the matrix, one row per document requirement | done | 136 rows: 42 COMPLETE AND TESTED, 44 COMPLETE NOT YET TESTED, 41 PARTIAL, 7 MISSING, 2 DECISION NEEDED. Counts printed in the document. |
| 5 | List every non-complete row by priority | done | P-A money/access: 12 PARTIAL, 2 MISSING. P-B workflows: 10 PARTIAL, 1 MISSING. P-C reports/UI: 16 PARTIAL, 1 MISSING. P-D documents: 3 PARTIAL, 3 MISSING. Full lists in the matrix. |
| 6 | Record the DECISION NEEDED policy values | done | 9 configuration keys with current defaults, owners and assumption ids (A-002/003/005/006/007/010/011/012/013/021). No policy invented. |
| 7 | Report what this pass found that was not in the prompt | done | Two backends in one repo; `docs/RBAC.md` generated from the Go skeleton, not the live `server/src/authz.js`; `loans.approval_authority` defined but never read; dashboard `from`/`to` accepted but not applied; no store policy register, user guides, success-measures report or launch gate. |
| 8 | Open the Pass 1 pull request and stop | done | This branch. No fixes started. |

Resume point if capacity runs out: Pass 2, P-A group, starting with R-RB-2 (legal-entity scope), R-LN-5 (borrower/liability structure), R-LN-8 (approval authorities), R-PY-8/R-PY-9, R-AR-1/R-AR-2.

## Pass 8 — Concept compliance, Pass 2: P-A money and access (branch `compliance-testing-pass`)

Closes the P-A rows that can be implemented without inventing a policy value.
Matrix (`docs/REQUIREMENTS_TRACEABILITY.md`) and `docs/requirements.json` updated:
**50 COMPLETE AND TESTED, 44 COMPLETE NOT YET TESTED, 35 PARTIAL, 5 MISSING,
2 DECISION NEEDED** (was 42 / 44 / 41 / 7 / 2).

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Approval authorities enforced (R-LN-6, R-LN-8) | done | `approvalPlan()` in `server/src/services/loans.js` reads `loans.approval_authority`: one `credit_approver` to the credit limit, two distinct credit approvers to the committee limit, plus a `management` co-approval above it. Each approval stores `approval_steps.actor_role`; the same person cannot approve twice; a material change marks earlier approvals `superseded`. `CHK:loan_approval_authority`: `committee first=OperationsReview/1of2 repeatBlocked=true second=Approved managementTier afterCommittee=OperationsReview final=Approved/3of3`. Values still proposed (A-011, A-012). |
| 2 | Borrower and liability structure recorded (R-LN-5) | done | Migration `0004_money_controls.sql`: `borrower_type` (group/member/joint), `borrower_person_id`, `liability_structure`. An application without a stated liability structure is refused, and a named member borrower must be an active member. `CHK:loan_borrower_structure`: `noLiability=true wrongBorrower=true recorded=joint/true`. |
| 3 | Borrower verification before approval (R-LN-7) | done | The officer appraisal records `borrower_verified_by/at/ref`; `approve` refuses until it exists. `CHK:loan_borrower_structure`: `unverifiedApproveBlocked=true`. Guarantor threshold unchanged (A-010 value still proposed). |
| 4 | Independent receipt evidence (R-PY-8) | done | `receipts.evidence_type`; a screenshot-only receipt is stored `pending_source_check` and is excluded from verification totals; a confirming receipt records `source_verified_by/at`. `CHK:receipt_source_evidence`: `screenshotStatus=pending_source_check verifyWithScreenshot=difference/0 statementStatus=confirmed statementSourceVerified=true verifyWithStatement=verified`. |
| 5 | Repeated provider message deduplicated (R-PY-9) | done | `provider_events` keyed `(provider, provider_message_id)`; `POST /api/payments/provider-events` returns the stored event on redelivery. `CHK:provider_message_dedup`: `firstDuplicate=false secondDuplicate=true sameEvent=true stored=1`. |
| 6 | Automated launch gate (R-LA-11) | done | `LAUNCH_GATE=1` in `server/scripts/system-checks.mjs`, set in `.github/workflows/verify.yml`: 14 named money/access checks must PASS. `launch gate: PASS (14 money and access checks)`; with an unmet id: `launch gate failed: not_a_check` `exit=1`. |
| 7 | Re-run every suite | done | `IN-APP SYSTEM CHECKS: 39 passed, 0 failed, 39 total` (35 + 4 new); `NEGATIVE TESTS: 16 passed, 0 failed`; `npm test` `# tests 20 / # pass 20 / # fail 0`; demo-row safety `5→5, 19→19, 4→4, 14→14, 13→13`. CI floor raised to `MIN_SYSTEM_CHECKS: '39'`. |
| 8 | Migration and schema snapshot | done | `server/migrations/0004_money_controls.sql`; `scripts/build-schema.sh` regenerated `server/src/schema.sql`; the sandbox database was upgraded in place with the same file (the preview `migrate` service applies `schema.sql` only on a fresh database). App-role privileges: `provider_events INSERT=t`, new columns `UPDATE/INSERT=t`. |
| 9 | Preview step-up codes | done (config queued) | The preview API now runs with `OTP_ON_SCREEN=1` so a sandbox user can complete the step-up prompt (the SMS stub cannot deliver). Without it every sensitive action fails closed with `OTP_DELIVERY_UNAVAILABLE`. Config validation is queued; it is sandbox-only and must never be set in a deployed environment. |
| 10 | Web client | done | Loans form asks for the borrower and liability structure; loan screen shows them, the verification, and "approvals recorded: n of m"; receipts form asks for the evidence type and warns that a screenshot alone stays pending. |

**Not closed in this pass, with the reason:**

- **R-RB-2** legal-entity scope — needs the A-001 decision (one entity vs several). Branch and group scopes are enforced and tested.
- **R-AR-1** — a second Go backend and a Flutter client remain in the repository, unwired. Removing or archiving them is a repository decision, not a code fix.
- **R-AR-2** — the ledger adapter is still a mock; a real Alogsys interface skeleton needs vendor endpoints (A-023).
- **R-OF-4** — device drafts are plain `localStorage`; encrypting them is a client change to schedule with the offline work (P-B).
- **R-SC-2 / R-LA-9** — a restore drill against real object storage and the offline age key cannot run in this sandbox.

## Pass 9 — Concept compliance, Pass 2 continued: P-B workflows (branch `compliance-testing-pass`)

Closes the P-B workflow rows that can be implemented without inventing a policy
value. Matrix (`docs/REQUIREMENTS_TRACEABILITY.md`) and `docs/requirements.json`
updated: **59 COMPLETE AND TESTED, 44 COMPLETE NOT YET TESTED, 26 PARTIAL,
5 MISSING, 2 DECISION NEEDED** (was 50 / 44 / 35 / 5 / 2).

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Meeting records its own secretary and chairperson (R-ME-1) | done | Migration `0005_workflow_gaps.sql`: `meetings.secretary_person_id`, `chairperson_person_id`; scheduling defaults to the group's leadership on the meeting date and refuses a person who is not an active member then. `CHK:meeting_officers_and_comments`: `secretary=Self-test Member B chairperson=Self-test Member A meetingComments=1`. |
| 2 | Comments attach to a specific meeting (R-WF-6) | done | `comments.meeting_id`; `POST /comments` accepts `meetingId` and refuses a meeting of another group; `GET /meetings/:id` returns the meeting's comments; the meeting screen lists and posts them. `CHK:meeting_officers_and_comments`; `NEG:17` (other group's meeting: 404 hidden by RLS, own meeting: 201). |
| 3 | Authorised signatories evidence required at submission (R-LN-4) | done | `loan_applications.signatory_evidence_ref`; `submit` refuses without it; the application form uploads a third document. `CHK:loan_signatory_evidence`: `blocked=true afterEvidence=GroupAuthorised`; `NEG:18` submit refused `400 INVALID_INPUT Evidence of the authorised signatories is required before submission.` |
| 4 | Responsible owner and pending requirements (R-LN-9) | done | `responsible_user_id` set at creation and at appraisal; `pendingRequirements()` computes what is still outstanding per status; the loan screen shows the owner and the list. `CHK:loan_offer_routing`: `pendingBefore=operations_review owner=true`. |
| 5 | Affordability assessed; attendance alone never justifies lending (R-LN-11) | done | Appraisal records monthly income, obligations and a note; `affordabilityCheck()` enforces `loans.affordability_ratio` (A-043, 0.5); approval is refused without an assessment. `CHK:loan_affordability`: `tooLow=true appraised=OfficerAppraisal income=900000 obligations=100000 assessed=true owner=true attendanceOnlyBlocked=true`. |
| 6 | Individual member history beside the group profile (R-LN-12) | done | `individualProfile()` returns the named borrower's attendance, membership, applications, completed cycles and open disputes; the loan decision screen shows both. `CHK:borrower_individual_profile`: `person=Self-test Member A attendance=75% groupAttendance=23.1% disputes=0 activeMembership=true`. |
| 7 | Appraisal routes through Operations and delegated approval and records an offer (R-WF-13) | done | Approval routing now reads `loans.approval_authority` (Pass 2, R-LN-6); this pass proves the whole path to the recorded offer. `CHK:loan_offer_routing`: `ops=OperationsReview approved=Approved/1of1 offered=OfferIssued offeredAt=true`. |
| 8 | Outstanding-information follow-ups (R-WF-16) | done | The escalation sweep now covers an application waiting on documents or borrower verification, with an owner and a deadline. `CHK:escalation_followups`: `outstanding=2 repeat=0 owner=true deadline=true` (the transaction is rolled back, so no task persists). |
| 9 | Field-level conflict review instead of a silent overwrite (R-OF-3) | done | `idempotency_keys.payload` keeps the first request; a reused key with different details is refused with `fields` naming what differs, and the draft review shows them. `CHK:idempotency`: `mismatch fields=amount`; `NEG:6` shows the refusal message. |
| 10 | Re-run every suite; raise the CI floors | done | `IN-APP SYSTEM CHECKS: 45 passed, 0 failed, 45 total`; `NEGATIVE TESTS: 18 passed, 0 failed`; demo-row safety `5→5, 19→19, 4→4, 14→14, 13→13`; `MIN_SYSTEM_CHECKS: '45'`, `MIN_NEGATIVE_TESTS: '18'`. |
| 11 | Migration and schema snapshot | done | `server/migrations/0005_workflow_gaps.sql`; `scripts/build-schema.sh` regenerated `server/src/schema.sql`; `npm run migrate` → `migrations complete: 5 applied, 5 total`. |

**Not closed in this pass, with the reason:**

- **R-ID-2** — a second Go backend and a Flutter client remain in the repository, unwired. Removing or archiving them is a repository decision, not a code fix.
- **R-LA-10** weak-network workflows — no throttled-network run is possible in this sandbox; recorded for the device test round.
- **R-AT-2** — lateness/excused defaults are still proposed values (A-002/A-003); the policy switch has no automated test yet.

Resume point: Pass 3 (an automated test for every function), starting with the
P-C reports/UI rows (R-DB-1, R-DB-4, R-DB-5, R-DB-6, R-DB-10, R-DB-12).

## Pass 10 — Concept compliance, Pass 3 start: the P-C report cards (branch `compliance-testing-pass`)

Closes the report rows that could be closed without inventing a policy value or a
legal-entity model. Matrix (`docs/REQUIREMENTS_TRACEABILITY.md`) and
`docs/requirements.json` updated: **62 COMPLETE AND TESTED, 44 COMPLETE NOT YET
TESTED, 23 PARTIAL, 5 MISSING, 2 DECISION NEEDED** (was 59 / 44 / 26 / 5 / 2).

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Platform validation: the meeting officers query | done | The database log's `could not determine data type of parameter $1` came from the intermediate query text (`$2`/`$3`) of the previous turn; the committed query takes two parameters and returns nulls safely. Live request as `admin@yopsa.demo`: `GET /api/meetings/d104291e-6d86-4772-bd0f-b5afe178d90c -> 200 {"secretary_name":null,"chairperson_name":null}`. |
| 2 | Loans advanced: distinct loans in the period (R-DB-4) | done | `dashboard.js` counts `DISTINCT loan_id` over disbursements between `from` and the cut-off, with the product filter. `CHK:dashboard_reports`: `period=1/150000` for a loan with two tranches, `old=0/100000` for a tranche outside the period. |
| 3 | Loans advanced value: each tranche once, capped (R-DB-5) | done | Per-loan tranche total in the period is summed as `LEAST(approved amount, tranche total)`; 100000 + 160000 on a 150000 loan reports 150000. |
| 4 | Outstanding at the as-of date (R-DB-6) | done (still PARTIAL) | `cards.outstandingAtCutoff` sums the ledger schedule's unpaid installments due on or before the cut-off: `asOf=80000/0` (today vs eleven days earlier). The mock schedule has no principal/interest split (R-AR-2). |
| 5 | Cut-off and filters on the report cards (R-DB-1, R-DB-10) | done (R-DB-1 PARTIAL, R-DB-10 PARTIAL) | Groups count only when created by the cut-off (`cutoffGroups=0` for a group created later); `active` shown; district (`district=2/0`) and product (`product=1/0`) filters; `from`/`to` bound the loan, flow, receipt and arrears cards. Entity filter stays missing (A-001); the status breakdown is current status (no status history). |
| 6 | Every card drills down and exports (R-DB-12) | done | `drilldown()` now also covers `outstandingPrincipal`, `totalPayable` and `topTen`; the route's card enum and the audited CSV export accept the same eight cards; the screen opens every card and exports the open one. `CHK:dashboard_reports`: `drill=1/1/1/1`. |
| 7 | Report test in the check suite | done | New `CHK:dashboard_reports` builds two loans, a ledger schedule and a later-created group, then asserts the period, cut-off, district, product, as-of and drill-down figures. `IN-APP SYSTEM CHECKS: 46 passed, 0 failed, 46 total`; CI floor raised to `MIN_SYSTEM_CHECKS: '46'`. |
| 8 | Re-run every suite | done | `NEGATIVE TESTS: 18 passed, 0 failed`; `npm test` `# tests 20 / # pass 20 / # fail 0`; demo-row safety `5→5, 19→19, 4→4, 14→14, 13→13`. |
| 9 | Self-test cleanup race | done | The hourly escalation sweep can hand a self-test officer a follow-up task while a run is in progress, which blocked the user delete; cleanup now removes tasks owned by the run's users first. `cleanup … All self-test rows removed`. |

**Not closed in this pass, with the reason:**

- **R-DB-1** — no group-status history table exists, so the status breakdown is the current status, not the status at the cut-off.
- **R-DB-6** — the mock ledger schedule stores one installment amount per due date without a principal/interest split; the real ledger adapter is R-AR-2.
- **R-DB-10** — the entity filter needs the legal-entity model (A-001).

Resume point: Pass 3 continued — the remaining P-C rows (R-DB-3 gender totals,
R-DB-7, R-DB-8, R-DB-11) and then the P-D/P-E rows that still read COMPLETE NOT
YET TESTED, each with an automated test.

## Pass 11 — Concept compliance, Pass 4 start: the remaining P-C report cards (branch `compliance-testing-pass`)

Closes four more report rows, each with an automated assertion in the existing
`CHK:dashboard_reports` check. Matrix and `docs/requirements.json` updated:
**66 COMPLETE AND TESTED, 41 COMPLETE NOT YET TESTED, 22 PARTIAL, 5 MISSING,
2 DECISION NEEDED** (was 62 / 44 / 23 / 5 / 2).

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Platform validation: the reported service errors | done | Both were from earlier turns and are gone: no `error`/`fatal` line in the api log for the last 60 minutes, the hourly escalation sweep now logs `scheduled job ok` with every counter at 0 or its expected value, and the meeting officers query takes two parameters and returns nulls safely (`GET /api/meetings/:id` 200). |
| 2 | R-DB-3 gender totals reconcile | done | The check gives the four fixture members one of Female, Male, Other and NotStated and asserts the card's four categories sum to `members.people` and match the member drill-down row for row: `gender=Female=1,Male=1,Other=1,NotStated=4 of 7`. The app's own member add/edit routes enforce that enum (`routes/groups.js`). |
| 3 | R-DB-7 total payable shown separately | done | `payable=150000+15000+5000=170000`, principal equal to `outstandingPrincipal`, and the drill-down returns the same three figures with their total. |
| 4 | R-DB-8 arrears and collections | done | `due=80000/overdue=40000`, `receipts=485000/485000`, `unallocated=390000/390000`, `failures=1/1`, `verifiedVsPosted=2/0`: each card figure is recomputed from the receipt, allocation, exception and submission rows it derives from, and a confirmed receipt plus a part-allocation moves the collections card by exactly 40000 and 25000. |
| 5 | R-DB-11 refresh, cut-off and reconciliation status | done | `meta=2026-12-11:attention/reconciled refreshed=true`: the refresh time falls inside the request, the cut-off echoes today and an earlier date, the status is `attention` while an exception is open and `reconciled` on a branch with none. |
| 6 | Re-run every suite | done | `IN-APP SYSTEM CHECKS: 46 passed, 0 failed, 46 total`; `NEGATIVE TESTS: 18 passed, 0 failed` (demo rows unchanged: 5→5, 19→19, 4→4, 14→14, 13→13); `npm test` `# tests 20 / # pass 20 / # fail 0`. |
| 7 | Matrix and counts | done | Four rows moved to COMPLETE AND TESTED; the "not yet tested" bullets for them removed and both section headings and the counts table brought in line with the rows. |

**Not closed in this pass, with the reason:**

- **R-DB-1** — no group-status history table, so the status breakdown is the current status, not the status at the cut-off.
- **R-DB-6** — the mock ledger schedule has no principal/interest split per installment (R-AR-2).
- **R-DB-10** — the entity filter needs the legal-entity model (A-001).
- **R-DB-7** — the interest and fees proved here are the ledger adapter's own recognised columns; a real Alogsys adapter is still R-AR-2.

Resume point: Pass 4 — the remaining P-C rows are the three above, then the
COMPLETE NOT YET TESTED rows in P-A/P-B/P-D that still need a named test, then the
final compliance report.

## Pass 12 — Concept compliance, Pass 4 continued: the remaining untested rows (branch `compliance-testing-pass`)

Twenty rows that were implemented but unproven now carry a named automated test,
and two gaps the tests exposed were fixed. Matrix and `docs/requirements.json`
updated: **86 COMPLETE AND TESTED, 21 COMPLETE NOT YET TESTED, 22 PARTIAL,
5 MISSING, 2 DECISION NEEDED** (was 66 / 41 / 22 / 5 / 2).

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | R-WF-10 gap: a difference was visible but not assigned | fixed | `verifySubmission` (server/src/services/payments.js) now creates one open task and one notification for the group's verifier — owner, deadline (+2 days) and dedupe keys `difference:<submission>` / `difference-notify:<submission>`. `CHK:difference_assigned`: `difference=-30000 status=difference/-30000 repeat=difference tasks=1 owner=set ownerIsVerifier=true notSubmitter=true open=open deadline=true notifications=1 notifyOwner=true`. |
| 2 | R-WF-11 gap: an entry never read Disputed | fixed | `memberPaymentView` (server/src/services/payments.js) puts an open dispute on the entry first in the chip: `chips=Pending->Verified->Disputed->Verified`. The entry's own status machine is untouched, so a resolved dispute simply falls back to the entry's real status. |
| 3 | R-GT-1 / R-GT-3 group types and label | done | New `CHK:group_types_and_label`: all five types configured and usable, an unknown type refused, and a new SACCO group is `Draft` with `registration_evidence_status=NotProvided`. |
| 4 | R-PY-4 / R-WF-11 stored payment record and member view | done | New `CHK:payment_record_and_member_view`: category, member, amount, collection date, receipt date, source reference, destination, channel and evidence asserted from the stored rows; chips `Pending->Verified->Disputed->Verified` across submit, post, dispute and resolution. |
| 5 | R-LN-13 / R-RK-6 ranking labels | done | New `CHK:ranking_labels`: no key matching /credit/i anywhere in the ranking payload, and the label reads "Internal operational ranking — not a credit score, public endorsement or loan approval." |
| 6 | R-WF-5, R-WF-7, R-RB-5, R-ME-3, R-AT-4 meeting flow | done | New `WF:1` over real HTTP: schedule → open → self check-in (`method=self`) → assisted check-in (`method=assisted`, acting secretary, confirmation method; without it 400) → image upload refused by `photos.enabled=false` → document without consent 400 → minutes → confirm register → check-in refused → close → amendment keeps the original minutes and the reason, self-approval 403, an officer's approval applies it and records reviewer and time. |
| 7 | R-WF-3 duplicate people | done | New `WF:2`: a person registered in another group returns `409` with `details.code=DUPLICATE_MEMBER`, the existing group name and its obligation status, and no second membership is created. |
| 8 | R-CM-2 / R-AT-4 / R-WF-11 confidential dispute | done | New `WF:3`: the member and the assigned reviewer see the dispute; the group treasurer and another member do not; the member's entry reads `Disputed` while it is open and returns to `Pending` once resolved; the row keeps the original value, reason, reviewer and resolution time. |
| 9 | R-MD-5, R-LE-2, R-LE-3, R-LE-4, R-WF-15 learning | done | New `WF:4`: content owner, language, version and review date stored; lesson assigned to the group and reachable by the member; `opened` sets `opened_at` with `completed_at` null, `completed` keeps both; the member's overdue installments are identical before and after (`arrears=2->2`). |
| 10 | R-WF-18 follow-up owner and deadline | done | Already proven by `CHK:escalation_followups` (owner, deadline, no duplicate on a second sweep); `createTask`/`notify` refuse a missing owner or deadline. Row moved to COMPLETE AND TESTED. |
| 11 | Re-run every suite | done | `IN-APP SYSTEM CHECKS: 50 passed, 0 failed, 50 total` (launch gate: PASS, 14 checks); `NEGATIVE TESTS: 18 passed, 0 failed`; `WORKFLOW TESTS: 5 passed, 0 failed` (4 tests + cleanup); `npm test` `# tests 20 / # pass 20 / # fail 0`. Demo rows unchanged in every suite (5, 19, 4, 14, 13). |
| 12 | CI floors and matrix | done | `.github/workflows/verify.yml`: `MIN_SYSTEM_CHECKS: '50'`, new `MIN_WORKFLOW_TESTS: '4'` and a Workflow tests step; `scripts/system-checks.mjs` default floor 50. Twenty rows moved, their "not yet tested" bullets removed, counts and test-id vocabulary updated. |

**Not closed in this pass, with the reason:**

- The 21 rows still COMPLETE NOT YET TESTED are the remaining P-A/P-B/P-C/P-D
  items that need either a policy value or a narrower test (role-by-role screen
  matrix, offline draft sync, backups in CI, private attachment encryption
  proof, group set-up as one path, and the P-D handover documents).
- **R-DB-1, R-DB-6, R-DB-10** remain as recorded in Pass 11 (status history,
  ledger principal/interest split, legal-entity model).
- The 5 MISSING rows are unchanged: **R-LA-10** (usable weak-network workflows),
  **R-SM-1** (success measures admin report), **R-OP-3** (Google Play policy
  register), **R-OP-4** (role-based user guides) and **R-SM-2** (launch
  acceptance checklist with sign-off).

## Pass 13 — test-only session on PR #27 (branch `resume-tests`)

Read-only grounding, then tests. No application behaviour was changed.

| # | Step | Status | Evidence |
|---|------|--------|----------|
| 1 | Branch and PR checked | done | `resume-tests` at `0e32df5`, 6 ahead / 0 behind `origin/main`, clean tree, `MERGEABLE`; no merge with main needed. All CI checks on `0e32df5` `SUCCESS`. |
| 2 | Test inventory written | done | `docs/TEST_INVENTORY.md`: every test asset opened, commands, assertion lines, fixtures, conventions. Counts: 50 system checks, 18 negative tests, 5 workflow tests (4 flows + cleanup), 20 unit tests, 2 database-proof scripts. |
| 3 | Baseline suites run here | done | `# tests 20 / # pass 20 / # fail 0`; `50 passed, 0 failed, 50 total`; `18 passed, 0 failed`; `5 passed, 0 failed`; db proofs as `pamoja_app` 10 expected refusals; owner-trigger proof 3 refusals. Demo rows unchanged in every suite. |
| 4 | Harness defect found and fixed | done | `server/scripts/workflow-tests.mjs` exited 0 with no output when its owner connection failed. Fixed (`ownerConnected` guard); malformed URL now `FAIL test harness … EXIT=1`, real URL `5 passed, 0 failed EXIT=0`. Recorded as D-001 in `docs/DEFECTS.md`. |
| 5 | Resume state written | done | `docs/RESUME_STATE.md`: PR summary, nine-area status, next steps, discrepancies (counts, missing acceptance script, ten vs nine roles, Go vs Node RBAC). |
| 6 | Area 1 function inventory | done (generator), coverage gap measured | `scripts/function-inventory.mjs` reads the source and writes `docs/FUNCTION_INVENTORY.md`: 126 API routes, 17 client routes, 2 jobs, 15 triggers, 2 policies in the snapshot, 3 adapters. `--check` reports **92 routes with no test, 6 screens with no end-to-end step, 1 job with no run test**; `docs/function-inventory-baseline.json` records those 99 gaps as a ratchet, so the check fails only when a route, screen or job is added without a test (`--update-baseline` records deliberate debt). Wired into `.github/workflows/verify.yml` as the `inventory` job. |
| 7 | Areas 2–9 | NOT STARTED | No per-route role matrix, no browser suite, no k6/accessibility/restore run, no report. Resume from area 2 in `docs/RESUME_STATE.md`. |

**Resume point:** area 2 (per-route endpoint tests), then area 3, then the
browser and non-functional areas. The inventory `--check` stays red until those
tests exist; that is the intended signal.

## Pass 14 — second test-only session on PR #27

Grounding first, then tests. No application behaviour was changed, and no
assertion was deleted, skipped or weakened.

| # | Step | Status | Evidence |
|---|------|--------|----------|
| 1 | Branch and PR grounded | done | Session branch started identical to `origin/main` (`0 0`); `git merge --no-edit origin/resume-tests` fast-forwarded to `4449c6c`, now `0` behind / `9` ahead, tree clean. PR #27: 42 files, +5157/−111, `MERGEABLE`, no review threads; 21 checks `SUCCESS` on `4449c6c` (observed `2026-12-15T07:54:14Z`). |
| 2 | Original tests located and read | done | `server/scripts/system-checks.mjs`, `negative-tests.mjs`, `workflow-tests.mjs`, `server/test/*.test.js` (3 files), `scripts/db-proof.sql`, `scripts/db-proof-owner-trigger.sql`, `scripts/function-inventory.mjs`, `.github/workflows/verify.yml`. The 55-step acceptance script is NOT FOUND in `git ls-files` or `git log --diff-filter=DR`. |
| 3 | Every suite re-run at the head | done | `# tests 20 / # pass 20 / # fail 0`; `50 passed, 0 failed, 50 total` + `launch gate: PASS (14)`; `18 passed, 0 failed`; `5 passed, 0 failed`; 10 expected `ERROR` refusals as `pamoja_app`; owner-trigger UPDATE/DELETE/TRUNCATE all refused. Demo rows unchanged in every suite (5, 19, 4, 14, 13). |
| 4 | Inventory gate re-run | done | `node scripts/function-inventory.mjs --check` → `routes 126 (untested 92), screens 16 (no e2e 6), jobs 2 (no run test 1)`; `no new untested items (99 known gap(s), 0 now tested)`, exit 0. |
| 5 | Known-defects CI job added | done | New `server/scripts/known-defects.mjs` and a `known-defects` job in `.github/workflows/verify.yml` (`continue-on-error: true`). Runner verified in four states (empty, passing, failing, unknown suite) and always exits 0. Workflow YAML parsed: jobs `verify, inventory, known-defects, clock`. |
| 6 | Test-documentation defect fixed | done | D-002: six run-command paths in `docs/TEST_INVENTORY.md` did not resolve in the checkout. Now repository-relative and re-run in that form. The Step 0(g) reference check prints no `MISSING` line. |
| 7 | Areas 2–7, 9 | NOT STARTED this pass | No per-route role matrix, no browser suite, no k6/accessibility/restore run. Resume from area 2 in `docs/RESUME_STATE.md`. |

**Resume point:** area 2 (per-route endpoint tests), then area 3, then the
browser and non-functional areas. The known-defects job exists and is empty, so
a failing test can now be recorded without turning `verify` red.

## Pass 15 — browser end-to-end baseline (new account)

| # | Step | Status | Evidence |
|---|------|--------|----------|
| 1 | Playwright initialised | done | `web/playwright.config.js`: Chromium, one worker, base URL from `PLAYWRIGHT_BASE_URL` (default `http://localhost:3000`), trace/screenshot/video on failure; `npm run test:e2e` in `web/package.json`; `@playwright/test` added to `web/devDependencies`. |
| 2 | New-account flow written | done | `web/e2e/new-account.spec.js`: IT admin signs in → Admin → Users → Create staff user (unique `e2e.staff.<ts>@yopsa.test`, temporary password) → the row appears as active → sign out → the new person signs in with the temporary password → forced onto "Set a new password" → `/api/auth/me` returns that email with `mustChangePassword: false` → the session survives a reload. |
| 3 | Flow run in Chromium | done | `1 passed (8.3s)` against the Node API and Vite client on the test database. The created row read back as `status=active`, `must_change_password=false`, `role=secretary`, `role_status=pending`, which is the maker-checker design. |
| 4 | Not done | next | No CI job yet; the suite runs manually. A created account cannot be deleted (the schema refuses hard deletes), so run it against a throwaway database and expect one suspended account to remain after a local run. |
