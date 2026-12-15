# Defects found by the test-only session

This session does not change application behaviour. It records what the tests
find. A defect is fixed here only when it blocks running the tests; each such
fix is marked **FIXED (test harness)** and never weakens an assertion.

## D-001 — the workflow suite exits 0 and prints nothing when its owner connection fails

- **Requirement:** none directly; test integrity (CI would treat a broken run as green).
- **Test id:** `server/scripts/workflow-tests.mjs` (whole suite).
- **What the test expects:** when the suite cannot reach the database, it must
  fail loudly and exit non-zero.
- **What happened (raw, before the fix):** with a malformed `ADMIN_DATABASE_URL`
  the command printed nothing at all and returned `EXIT=0`:

  ```
  $ docker compose … exec -T -e ADMIN_DATABASE_URL=<malformed> api node scripts/workflow-tests.mjs
  (no output)
  EXIT=0
  ```

  Cause: `run()` catches the connection failure, then the `finally` block awaits
  a query on a client that never connected. That promise never settles and holds
  no I/O handle, so the event loop drains and the process exits before the
  results are printed. The same malformed URL made `scripts/negative-tests.mjs`
  fail loudly, so only the workflow suite was affected.
- **Fix:** `server/scripts/workflow-tests.mjs` now tracks `ownerConnected`; when
  the connection failed it prints `owner database connection failed; cleanup
  verification skipped`, still prints the `FAIL test harness …` result, and
  exits 1. No assertion was changed.
- **Verified after the fix:**
  - malformed URL → `FAIL test harness password authentication failed for user "pamoja"` … `EXIT=1`
  - real URL → `5 passed, 0 failed` … `EXIT=0`
- **Severity:** HIGH (test integrity: a broken run reported success).
- **Status:** FIXED (test harness).

## D-002 — the test inventory's run commands used paths that do not exist in the checkout

- **Requirement:** none directly; test documentation accuracy.
- **Test id:** `docs/TEST_INVENTORY.md`, section "How to run each asset".
- **What the test expects:** every path a test document names must resolve in the
  repository, so a reader can copy the command.
- **What happened (raw, before the fix):** the Step 0(g) reference check flagged
  six paths that exist only inside the container's `/workspace`, which is the
  `server/` directory, not the repository root:

  ```
  $ grep -ohE '[A-Za-z0-9_./-]+\.(js|mjs|...)' docs/RESUME_STATE.md docs/TEST_INVENTORY.md \
    | sort -u | while read f; do [ -e "$f" ] || echo "MISSING: $f"; done
  MISSING: scripts/negative-tests.mjs
  MISSING: scripts/system-checks.mjs
  MISSING: scripts/workflow-tests.mjs
  MISSING: test/argon-pool.test.js
  MISSING: test/notify.test.js
  MISSING: test/password.test.js
  ```

  The files exist as `server/scripts/…` and `server/test/…`.
- **Fix:** the run table and asset 4 now use repository-relative paths and state
  that the test container mounts the whole repository at `/workspace`. The
  commands were re-run in that form (`node --test server/test/…` → `# tests 20 /
  # pass 20 / # fail 0`; `node server/scripts/system-checks.mjs` → `50 passed, 0
  failed`). No assertion changed.
- **Verified after the fix:** the same self-check prints no `MISSING` line.
- **Severity:** LOW (documentation only; no test was weakened or hidden).
- **Status:** FIXED (test documentation).

## Application defects

None recorded yet. The suites that ran in this session are green (see
`docs/TEST_INVENTORY.md`); areas that have not been built or run yet may add
defects here.
