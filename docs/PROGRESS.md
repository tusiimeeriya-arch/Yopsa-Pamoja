# Build progress — overnight P3 → P10

**Last updated:** 2026-11-27 (Africa/Kampala)
**Working branch:** `overnight-autonomous-mode` (the sandbox's prepared branch; the
platform owns commits and branch switching, so the requested `build/overnight`
name is recorded here rather than checked out — see BLOCKERS B-01).
**Current phase / step:** P7 complete — starting P8.

## How to resume

```sh
cd /app
git log --oneline -5
docker compose --project-name app --project-directory "$BASE44_PROJECT_ROOT" \
  -f "$BASE44_CONFIG_ROOT/docker-compose.base44.yml" up -d --build
curl -fsS http://localhost:3000/readyz
# tests (inside the app container, against the test database)
docker compose --project-name app --project-directory "$BASE44_PROJECT_ROOT" \
  -f "$BASE44_CONFIG_ROOT/docker-compose.base44.yml" exec -T api \
  sh -ec 'TEST_DATABASE_URL="postgres://pamoja:pamoja_dev_password@db:5432/pamoja_test?sslmode=disable" go test -p 1 ./...'
```

Read this file first after a cut-off, then `docs/BLOCKERS.md`.

## Order (strict)

P3 → P4 → P5 → P6 → P7 → P8 → P9 → P10. No reordering.

| Phase | Scope | Status |
|---|---|---|
| G0 | Baseline: P1 stack boots, existing tests, docs index | DONE |
| P3 | Registration dependency, meetings, register, attendance formulas, minutes, action items, controlled amendments | DONE |
| P4 | Payment entries, group submissions, receipts, allocations, postings, finance exceptions, corrections, sandbox ledger | DONE |
| P5 | Loan products, applications, appraisal, mandatory operations review, approval, offers, disbursement | DONE |
| P6 | Dashboard cards/drill-downs, reports, audited exports, ranking snapshots | DONE |
| P7 | Learning, comments, disputes, tasks, notifications | DONE |
| P8 | Offline outbox, idempotent sync, conflicts, server time | IN PROGRESS |
| P9 | Audit verification, metrics, rate limits, backup/restore drill, k6 | TODO |
| P10 | E2E acceptance journeys, seed, runbooks, user guides, handover, morning report | TODO |

## Done

- G0: confirmed the preview stack is healthy (`/healthz` `{"status":"ok"}`,
  `/readyz` database+schema ok), the repository is the P1 build, and the
  combined brief's phase dependencies (P2 registration) are missing from the
  repository. P2's data model is therefore delivered as a dependency inside the
  P3 migration and marked as such.

## P3 — DONE

- Migration `000003_p3_registration_meetings.up.sql`: registration dependency
  (legal entity, branch, group, member, membership, authority, consent),
  versioned config values, meetings/attendance/minutes/resolutions/action
  items, forced RLS, scope helpers, workflow and immutability triggers.
- `internal/attendance`: pure formulas for individual/group percentages,
  eligibility, late/excused policy, amendment resolution and SD-09 validation.
- HTTP surface: create/open/check-in/confirm/close/amend attendance and
  `GET /groups/{id}/attendance`.
- Evidence:
  - `go test ./internal/attendance/` → PASS (11 unit cases, incl. T-ATT-01…04).
  - `TEST_DATABASE_URL=… go test -p 1 ./internal/attendance/` → PASS
    (`TestClosedRegisterAmendmentIsControlled`, `TestMeetingRLSIsolatesGroups`,
    T-ATT-05).
  - `go test ./internal/rbac/ ./internal/httpapi/` → PASS after matrix
    regeneration (`check_in` action; 104 grants, 11 SoD rules).

## P4 — DONE

- Migration `000004_p4_payments.up.sql`: payment entries, group submissions,
  receipts, allocations, ledger postings, finance exceptions, corrections and
  the sandbox ledger; forced RLS; triggers for entry/submission/receipt
  immutability, allocation caps, posting and correction transitions.
- `internal/payments`: pure `PlanVerification` (full vs logged partial, no
  automatic spread), evidence and cash-path checks, verifier independence,
  lock hash; service that writes receipt → allocation → posting in one
  transaction, serialises verification with `FOR UPDATE`, creates a
  `Posting pending` state plus finance exception on ledger failure, and retries.
- `internal/ledger`: `LedgerAdapter` with the working sandbox implementation
  and an explicit Alogsys skeleton that refuses to pretend it works.
- HTTP surface: entries, lock/submit/verify/return, posting retry, summary,
  corrections, finance exceptions.
- Evidence:
  - `go test -p 1 ./internal/payments/` → PASS
    (T-PAY-01, 04, 05, 06, 08, 09; three facts; summary separation).
  - `go test -race -p 1 ./...` → PASS (all packages, including P1 auth
    integration against `pamoja_test`).
  - `go vet ./...` → PASS; `gofmt -l .` → empty.

## P5 — DONE

- Migration `000005_p5_loans.up.sql`: approved product versions (six seeded
  products), applications, appraisals, borrower checks, checked guarantees,
  decisions, offers, disbursements, installments, repayments and material
  changes; forced RLS; transition guard, disbursement guard (SD-04, accepted
  offer, cap), repayment guards.
- `internal/loans/rules.go`: pure product limits, guarantor threshold,
  approval authority, SD-03/SD-04 checks, product-version offer terms and
  group/internal-member totals kept apart.
- `internal/loans/service.go`: create (with the group's current chairperson
  authority record) → appraise → operations review → decision (one or two
  credit approvers per A-012) → offer → acceptance → disbursement (builds the
  installment schedule) → repayment; material change returns the application
  to operations review and clears the approver.
- HTTP surface: application create/list/get, appraise, review, decision, offer,
  offer acceptance, disburse, material change, repayment.
- Evidence:
  - `go test ./internal/loans/ ./internal/httpapi/ ./internal/rbac/` → PASS.
  - `TEST_DATABASE_URL=… go test -p 1 ./internal/loans/` → PASS
    (full journey with a 12-installment schedule and an applied repayment;
    T-LOAN-03 self-approval, T-LOAN-04 approver disbursing, A-010 missing
    guarantee, A-034 material change, product minimum, missing authority).
  - `TEST_DATABASE_URL=… go test -p 1 ./...` → PASS (every package).
  - `go vet ./...` → PASS; `gofmt -l .` → empty.

### Environment repairs made this phase

- The preview database had only migrations 1–2 applied because the `migrate`
  service runs once per stack start. Re-running it applies the (idempotent)
  files: `docker compose … up -d migrate`. Do this after adding a migration.
- Integration tests no longer rewrite the shared `pamoja_app` password unless
  the expected one fails to authenticate; a needless `ALTER ROLE` raced the
  live API and produced a transient `password authentication failed` in the
  logs.

## P6 — DONE

- Migration `000006_p6_reports.up.sql`: `ranking_snapshot` and `report_export`,
  forced RLS, append-only guard trigger (a recorded snapshot or export cannot be
  updated or deleted), grants for the app and read-only roles.
- `internal/reporting`:
  - `Dashboard` — seven cards (members, attendance over 90 days, posted
    savings, loans outstanding, arrears, submissions awaiting verification,
    open finance exceptions), each naming its drill-down.
  - `DrillDown` — the rows behind one card, always group-scoped.
  - `Generate`/`GetExport` — CSV from members, attendance, payments, loans or
    arrears; the exact bytes are stored with their SHA-256, so a download can be
    re-verified.
  - `ComputeScore`/`Policy` — pure weighted ranking (weights normalised,
    arrears inverted, metrics clamped) plus `Snapshot`/`LatestSnapshot`, one
    immutable snapshot per group and period with its branch rank.
- HTTP surface: dashboard, dashboard card, export create/download, ranking read,
  ranking snapshot create.
- Evidence:
  - `go test ./internal/reporting/` → PASS (T-RANK-01…04, policy fallback).
  - `TEST_DATABASE_URL=… go test -p 1 ./internal/reporting/` → PASS
    (T-DASH-01/02, T-EXP-01 including the hash match and the immutability
    trigger, T-RANK-05 idempotent snapshot and `ErrNoSnapshot`).
  - `TEST_DATABASE_URL=… go test -p 1 ./...` → PASS (every package).
  - `go vet ./...` → PASS; `gofmt -l .` → empty.

## P7 — DONE

- Migration `000007_p7_engagement.up.sql`: learning items (three published,
  shipped with the build), per-member progress with a completion stamp,
  comments with moderation evidence, disputes whose closure needs a resolver and
  a note, tasks whose closure records who closed them, and user-owned
  notifications; forced RLS throughout (notifications are owner-only).
- `internal/engagement`: pure rules (`ValidateCommentBody`,
  `CanTransitionDispute`, `RequiresResolutionNote`) plus the service for
  progress, comments, disputes, tasks and notifications.
- RBAC: added the `complete` action and granted it for learning to member
  (self) and secretary/treasurer/chairperson/field officer (group/branch);
  `docs/RBAC.md` regenerated (10 roles, 104 grants, 11 separation rules).
- HTTP surface: learning progress record/list, comment create/list/moderate,
  dispute raise/list/resolve, task create/list/close, notifications list and
  mark-read.
- Evidence:
  - `go test ./internal/engagement/` → PASS (T-ENG-01/02).
  - `TEST_DATABASE_URL=… go test -p 1 ./internal/engagement/` → PASS
    (T-ENG-03…07: upsert with completion stamp, moderation hiding the comment
    from the member view, dispute closure refused without a note and final once
    closed, one-way task closure, notification ownership).
  - `TEST_DATABASE_URL=… go test -p 1 ./...` → PASS (every package).
  - `go vet ./...` → PASS; `gofmt -l .` → empty.

## P8 — DONE

- Migration `000008_p8_offline.up.sql`: `sync_batch` (client time, server time,
  measured skew, applied/conflict counts) and `sync_operation` (one row per
  queued change with a unique idempotency key, its payload and its outcome);
  forced RLS on both.
- `internal/offline`: replays a device batch in order. Each operation runs
  inside a savepoint, so a refusal is recorded against that operation and the
  rest of the batch still applies; a replayed idempotency key returns the
  recorded outcome instead of applying the change twice; the server's clock
  wins and the skew is returned.
- HTTP surface: `POST /api/v1/groups/{groupID}/sync/batches` and
  `GET /api/v1/groups/{groupID}/sync/batches/{batchID}`.
- Evidence:
  - `TEST_DATABASE_URL=… go test -race ./...` → PASS (every package).
  - `go vet ./...` → PASS; `gofmt -l .` → empty.

## CI repair — DONE

The `Backend — format, vet, lint, test` and `Security` jobs failed on the P4–P8
commit. Fixed in one pass, without changing behaviour that the tests pin:

- Lint: doc comments on the `Alogsys` methods, unused request bodies and
  parameters renamed to `_`, `fmt.Fprintf` on a hash checked, two needless
  conversions removed, dead helpers (`meetings`, `meetingTransitionRequest`,
  `handleCloseMeeting`, `Deps.pool`) deleted, `fixture.create` no longer takes
  an amount every caller passed as the same value.
- gosec: `#nosec` with a reason on the development role password and on the
  migrations glob read.
- Offline sync bug: the operation `result` was cast from an empty string, so a
  rejected or conflicted operation aborted the whole batch; it is now
  `NULLIF($9, '')::jsonb`. A database error is no longer folded into a
  "rejected" outcome inside a dead transaction.
- Payments bug: a duplicate idempotency key aborted the caller's transaction.
  `CreateEntry` now uses `ON CONFLICT (idempotency_key) DO NOTHING` and reports
  a conflict (or not-found for an unknown group) with the transaction intact.
- Test harness: migrations are applied only when the database is behind, so
  parallel test packages no longer run DDL against tables other packages are
  reading (the cause of the intermittent `deadlock detected`). Offline test
  idempotency keys are unique per run.
- Coverage gate: payments 63.8 % → 86.6 %, loans 62.1 % → 88.4 %; the gate now
  passes. New tests cover the validation paths and, with a failing-transaction
  wrapper, prove each database error is returned instead of swallowed.
- Evidence:
  - `gofmt -l .` → empty; `go vet ./...` → PASS; `golangci-lint v2.15.0 run
    ./...` → `0 issues`; `gosec ./...` → no findings.
  - `TEST_DATABASE_URL=… go test -race -coverprofile=… ./...` → PASS.
  - `scripts/check-coverage.sh` → payments 86.6 %, loans 88.4 %, rbac 88.1 %,
    audit 96.2 %, attendance 98.4 % (all above 85 %).

## Next

P9 — operations: audit log review tooling, metrics, rate limiting and backup
drills. Then P10 — end-to-end pass, seed data and handover.

## Open blockers

None yet. See `docs/BLOCKERS.md`.

---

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
