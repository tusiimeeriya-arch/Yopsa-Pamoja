#!/usr/bin/env node
// Non-blocking reporter for the tests listed in docs/known-defects.json.
//
// The main `verify` job owns the blocking verdict. This runner exists so a test
// that asserts correct behaviour but fails because the application is wrong can
// stay in the code and be reported separately (see docs/DEFECTS.md). It always
// exits 0; a failing suite is reported, never swallowed.
//
// Each entry names the suite that contains it:
//   { "id": "NEG:19", "suite": "negative", "requirement": "R-PY-5", "defect": "D-002" }
// A test may leave the list only when it passes.

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)); // server/scripts
const serverDir = resolve(here, '..');
const repoRoot = resolve(serverDir, '..');
const listPath = resolve(repoRoot, 'docs/known-defects.json');

const SUITES = {
  system: 'scripts/system-checks.mjs',
  negative: 'scripts/negative-tests.mjs',
  workflow: 'scripts/workflow-tests.mjs',
};

const { tests = [] } = JSON.parse(readFileSync(listPath, 'utf8'));

if (tests.length === 0) {
  console.log('known-defects: no tests listed; nothing to report.');
  process.exit(0);
}

const bySuite = new Map();
for (const test of tests) {
  if (!SUITES[test.suite]) {
    console.error(`known-defects: ${test.id} names unknown suite "${test.suite}" (known: ${Object.keys(SUITES).join(', ')})`);
    continue;
  }
  bySuite.set(test.suite, [...(bySuite.get(test.suite) ?? []), test]);
}

let stillFailing = 0;

for (const [suite, entries] of bySuite) {
  const run = spawnSync(process.execPath, [SUITES[suite]], {
    cwd: serverDir,
    encoding: 'utf8',
    env: process.env,
  });
  const passed = run.status === 0;
  if (!passed) stillFailing += entries.length;

  console.log(`\n${suite}: ${passed ? 'suite passes' : 'suite fails'} — ${entries.length} known defect(s): ${entries.map((e) => e.id).join(', ')}`);
  if (!passed) {
    const failures = `${run.stdout ?? ''}\n${run.stderr ?? ''}`
      .split('\n')
      .filter((line) => /^\s*(FAIL|not ok)/.test(line))
      .slice(0, 20);
    if (failures.length) console.log(failures.join('\n'));
  }
}

console.log(`\nknown-defects: ${tests.length} listed, ${stillFailing} still failing. This job does not block the main job.`);
process.exit(0);
