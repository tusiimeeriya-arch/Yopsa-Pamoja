#!/usr/bin/env node
/**
 * Function inventory for the Node application in `server/` and the client in
 * `web/`.
 *
 *   node scripts/function-inventory.mjs           # write docs/FUNCTION_INVENTORY.md
 *   node scripts/function-inventory.mjs --check   # exit 1 if anything has no test
 *
 * It reads the source, never a hand-written list:
 *   - API routes: `router.<method>('<path>')` in server/src/routes/*.js and
 *     `app.<method>('<path>')` in server/src/index.js
 *   - client screens: `<Route path="…">` in web/src/App.jsx
 *   - scheduled jobs: `recordRun('<job>'` in server/src/scheduler.js
 *   - database triggers and policies: CREATE TRIGGER / CREATE POLICY in
 *     server/src/schema.sql
 *   - adapters: modules under server/src whose name marks an external boundary
 *
 * "Has a test" means the route path, screen path or job name appears as a
 * literal in one of the test assets below. That is a coverage signal, not a
 * proof of behaviour: a route named in a test may still be tested for only one
 * case. The matrix in docs/TEST_REPORT.md carries the behaviour verdicts.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const lines = (p) => read(p).split('\n');

const ROUTE_DIR = 'server/src/routes';
const routeFiles = readdirSync(path.join(root, ROUTE_DIR)).filter((f) => f.endsWith('.js')).sort();

// Test assets searched for a literal reference.
const TEST_ASSETS = [
  'server/scripts/negative-tests.mjs',
  'server/scripts/workflow-tests.mjs',
  'server/src/services/checks.js',
  'server/test/password.test.js',
  'server/test/notify.test.js',
  'server/test/argon-pool.test.js',
  'docs/MANUAL_TESTS.md',
].filter((p) => existsSync(path.join(root, p)));

const testText = TEST_ASSETS.map((p) => read(p)).join('\n');

function block(lines, startIndex) {
  // The route handler runs until the next `router.` declaration or 80 lines.
  const out = [];
  for (let i = startIndex; i < lines.length && out.length < 80; i += 1) {
    if (i > startIndex && /^\s*(router|app)\.(get|post|patch|put|delete)\(/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.join('\n');
}

function rolesIn(text) {
  const found = new Set();
  for (const m of text.matchAll(/hasRole\(caller,\s*\[([^\]]*)\]/g)) {
    for (const r of m[1].matchAll(/'([a-z_]+)'/g)) found.add(r[1]);
  }
  for (const m of text.matchAll(/requireRole\(caller,\s*\[([^\]]*)\]/g)) {
    for (const r of m[1].matchAll(/'([a-z_]+)'/g)) found.add(r[1]);
  }
  if (/isAdmin\(caller\)/.test(text)) found.add('it_admin|management');
  return [...found].sort();
}

const routes = [];
for (const file of routeFiles) {
  const ls = lines(path.join(ROUTE_DIR, file));
  ls.forEach((line, i) => {
    const m = line.match(/router\.(get|post|patch|put|delete)\('([^']+)'/);
    if (!m) return;
    const text = block(ls, i);
    routes.push({
      method: m[1].toUpperCase(),
      path: m[2],
      source: `${ROUTE_DIR}/${file}:${i + 1}`,
      roles: rolesIn(text),
      idempotency: /idempotencyKey|withIdempotency/.test(text) ? 'body idempotencyKey' : '—',
      otp: /x-pamoja-otp|otpGuard|requireOtp|consumeOtp/.test(text) ? 'one-time code' : '—',
    });
  });
}
const indexLines = lines('server/src/index.js');
indexLines.forEach((line, i) => {
  const m = line.match(/app\.(get|post|patch|put|delete)\('([^']+)'/);
  if (!m) return;
  const text = block(indexLines, i);
  routes.push({
    method: m[1].toUpperCase(),
    path: m[2],
    source: `server/src/index.js:${i + 1}`,
    roles: rolesIn(text),
    idempotency: '—',
    otp: /x-pamoja-otp|requireOtp|consumeOtp/.test(text) ? 'one-time code' : '—',
  });
});

const screens = [];
const appLines = lines('web/src/App.jsx');
appLines.forEach((line, i) => {
  const m = line.match(/<Route path="([^"]+)"/);
  if (m) screens.push({ path: m[1], source: `web/src/App.jsx:${i + 1}` });
});

const jobs = [];
lines('server/src/scheduler.js').forEach((line, i) => {
  const m = line.match(/recordRun\('([^']+)'/);
  if (m) jobs.push({ name: m[1], source: `server/src/scheduler.js:${i + 1}` });
});

const triggers = [];
const policies = [];
lines('server/src/schema.sql').forEach((line, i) => {
  const t = line.match(/CREATE TRIGGER\s+([a-z_0-9]+)/i);
  if (t) triggers.push({ name: t[1], source: `server/src/schema.sql:${i + 1}` });
  const p = line.match(/CREATE POLICY\s+([a-z_0-9]+)\s+ON\s+([a-z_0-9]+)/i);
  if (p) policies.push({ name: p[1], table: p[2], source: `server/src/schema.sql:${i + 1}` });
});

const ADAPTERS = [
  { name: 'SMS provider', file: 'server/src/notify.js' },
  { name: 'Core-ledger adapter', file: 'server/src/ledger.js' },
  { name: 'File uploads', file: 'server/src/files.js' },
];
const adapters = ADAPTERS.filter((a) => existsSync(path.join(root, a.file)));

const covered = (needle) => testText.includes(needle);
// A roles cell can hold `it_admin|management` (from isAdmin); an unescaped pipe
// ends the markdown table cell and shifts every column after it.
const cell = (value) => String(value).replace(/\|/g, '\\|');
const routeUncovered = routes.filter((r) => !covered(r.path));
const screenUncovered = screens.filter((s) => s.path !== '*' && !covered(s.path));
const jobUncovered = jobs.filter((j) => !covered(j.name));

const md = [];
md.push('# Function inventory — Yopsa Pamoja');
md.push('');
md.push('Generated by `scripts/function-inventory.mjs` from the source. Do not edit by hand.');
md.push('');
md.push(`Totals: **${routes.length} API routes**, **${screens.length} client routes** (including the not-found catch-all), **${jobs.length} scheduled jobs**, **${triggers.length} triggers**, **${policies.length} policies**, **${adapters.length} adapters** in this file.`);
md.push('');
md.push('> Triggers and policies are counted from `server/src/schema.sql`, which is generated from `server/migrations/*.sql`. The live database reports more (27 policies at the time of writing) because migrations create some outside the snapshot file; `scripts/schema-diff.sh` checks the live count.');
md.push('');
md.push('## API routes');
md.push('');
md.push('| Method | Path | Source | Roles named in the route | Idempotency | One-time code | Tested |');
md.push('|---|---|---|---|---|---|---|');
for (const r of routes) {
  md.push(`| ${r.method} | \`${r.path}\` | ${r.source} | ${cell(r.roles.join(', ') || 'service-enforced')} | ${r.idempotency} | ${r.otp} | ${covered(r.path) ? 'referenced' : 'NO TEST'} |`);
}
md.push('');
md.push('## Client screens');
md.push('');
md.push('| Route | Source | End-to-end step |');
md.push('|---|---|---|');
for (const s of screens) {
  md.push(`| \`${s.path}\` | ${s.source} | ${s.path !== '*' && covered(s.path) ? 'referenced in docs/MANUAL_TESTS.md' : 'NO E2E STEP'} |`);
}
md.push('');
md.push('## Scheduled jobs');
md.push('');
md.push('| Job | Source | Run test |');
md.push('|---|---|---|');
for (const j of jobs) {
  md.push(`| ${j.name} | ${j.source} | ${covered(j.name) ? 'referenced' : 'NO RUN TEST'} |`);
}
md.push('');
md.push('## Database triggers');
md.push('');
md.push(triggers.map((t) => `- \`${t.name}\` (${t.source})`).join('\n'));
md.push('');
md.push('## Database policies');
md.push('');
md.push(policies.map((p) => `- \`${p.name}\` on \`${p.table}\` (${p.source})`).join('\n'));
md.push('');
md.push('## Adapters');
md.push('');
md.push('| Boundary | File |');
md.push('|---|---|');
for (const a of adapters) md.push(`| ${a.name} | ${a.file} |`);
md.push('');
md.push('## Coverage');
md.push('');
md.push(`- Routes with no literal reference in a test asset: **${routeUncovered.length}** of ${routes.length}.`);
md.push(`- Screens with no end-to-end step: **${screenUncovered.length}** of ${screens.length - 1}.`);
md.push(`- Jobs with no run test: **${jobUncovered.length}** of ${jobs.length}.`);
md.push('');
if (routeUncovered.length) {
  md.push('Routes with no test reference:');
  md.push('');
  for (const r of routeUncovered) md.push(`- ${r.method} \`${r.path}\` (${r.source})`);
  md.push('');
}
if (screenUncovered.length) {
  md.push('Screens with no end-to-end step:');
  md.push('');
  for (const s of screenUncovered) md.push(`- \`${s.path}\` (${s.source})`);
  md.push('');
}
if (jobUncovered.length) {
  md.push('Jobs with no run test:');
  md.push('');
  for (const j of jobUncovered) md.push(`- ${j.name} (${j.source})`);
  md.push('');
}
md.push('A "referenced" mark only proves the path appears in a test asset. It does not prove the happy path, the denials or the replay cases; see `docs/TEST_REPORT.md`.');

writeFileSync(path.join(root, 'docs/FUNCTION_INVENTORY.md'), `${md.join('\n')}\n`);

// The coverage check is a ratchet, not a demand for instant full coverage:
// docs/function-inventory-baseline.json records the gaps that already exist,
// so --check fails only when a route, screen or job is added without a test.
// Closing a gap never fails; the next --update-baseline prunes the entry.
const BASELINE = 'docs/function-inventory-baseline.json';
const untestedKeys = [
  ...routeUncovered.map((r) => `${r.method} ${r.path}`),
  ...screenUncovered.map((s) => `screen ${s.path}`),
  ...jobUncovered.map((j) => `job ${j.name}`),
].sort();
const readBaseline = () => {
  try {
    return new Set(JSON.parse(read(BASELINE)).untested);
  } catch {
    return new Set();
  }
};

if (process.argv.includes('--update-baseline')) {
  writeFileSync(
    path.join(root, BASELINE),
    `${JSON.stringify(
      {
        note: 'Known gaps at the time this baseline was recorded. --check fails when an item without a test is not listed here. Regenerate with: node scripts/function-inventory.mjs --update-baseline',
        untested: untestedKeys,
      },
      null,
      2,
    )}\n`,
  );
  console.log(`wrote ${BASELINE}: ${untestedKeys.length} known gap(s)`);
} else if (process.argv.includes('--check')) {
  const baseline = readBaseline();
  const added = untestedKeys.filter((k) => !baseline.has(k));
  const closed = [...baseline].filter((k) => !untestedKeys.includes(k));
  console.log(`routes ${routes.length} (untested ${routeUncovered.length}), screens ${screens.length - 1} (no e2e ${screenUncovered.length}), jobs ${jobs.length} (no run test ${jobUncovered.length})`);
  if (added.length) {
    console.error(`function inventory: ${added.length} item(s) have no test and are not in the baseline:`);
    for (const key of added) console.error(`  - ${key}`);
    console.error('Name the item in a test, or record it as known debt with `node scripts/function-inventory.mjs --update-baseline` and commit the baseline.');
    process.exitCode = 1;
  } else {
    console.log(`function inventory: no new untested items (${baseline.size} known gap(s), ${closed.length} now tested)`);
  }
} else {
  console.log(`wrote docs/FUNCTION_INVENTORY.md: ${routes.length} routes, ${screens.length} client routes, ${jobs.length} jobs, ${triggers.length} triggers, ${policies.length} policies, ${adapters.length} adapters`);
}
