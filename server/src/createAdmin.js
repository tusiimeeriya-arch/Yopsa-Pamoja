import process from 'node:process';
import { adminPool } from './owner.js';
import { hashPassword, passwordProblem } from './auth.js';
import { STAFF_ROLES } from './authz.js';

/**
 * Create a staff login out of band (the bootstrap path).
 *
 *   ADMIN_EMAIL=you@yopsa.co.ug ADMIN_PASSWORD='...' npm run create-admin
 *   ADMIN_EMAIL=staff@yopsa.co.ug ADMIN_ROLE=secretary npm run create-admin
 *
 * There is no default account and no default password. ADMIN_ROLE must be one
 * of STAFF_ROLES; anything else is refused. ADMIN_SCOPE_TYPE defaults to Org
 * and ADMIN_SCOPE_ID to "org"; Branch and Group scopes need an id. The password
 * is stored only as an Argon2id hash and the account must change it at first
 * sign-in. The role grant is written to the audit log as a bootstrap event.
 */
const SCOPE_TYPES = ['Org', 'Branch', 'Group'];

async function prompt(question, { hidden = false } = {}) {
  process.stdout.write(question);
  return new Promise((resolve) => {
    let value = '';
    const stdin = process.stdin;
    stdin.resume();
    stdin.setEncoding('utf8');
    if (hidden) stdin.setRawMode?.(true);
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\n' || ch === '\r') {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') { process.stdout.write('\n'); process.exit(130); }
        if (ch === '\u007f') { value = value.slice(0, -1); continue; }
        value += ch;
        if (!hidden) process.stdout.write(ch);
      }
    };
    stdin.on('data', onData);
  });
}

async function main() {
  const email = (process.env.ADMIN_EMAIL || await prompt('Admin email: ')).trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { console.error('A valid email address is required.'); process.exit(1); }
  const name = (process.env.ADMIN_NAME || await prompt('Full name: ')).trim();
  if (name.length < 2) { console.error('A full name is required.'); process.exit(1); }
  const role = (process.env.ADMIN_ROLE || 'it_admin').trim();
  if (!STAFF_ROLES.includes(role)) {
    console.error(`Unknown ADMIN_ROLE "${role}". Allowed: ${STAFF_ROLES.join(', ')}.`);
    process.exit(1);
  }
  const scopeType = (process.env.ADMIN_SCOPE_TYPE || 'Org').trim();
  if (!SCOPE_TYPES.includes(scopeType)) {
    console.error(`Unknown ADMIN_SCOPE_TYPE "${scopeType}". Allowed: ${SCOPE_TYPES.join(', ')}.`);
    process.exit(1);
  }
  const scopeId = scopeType === 'Org' ? 'org' : (process.env.ADMIN_SCOPE_ID || '').trim();
  if (scopeType !== 'Org' && !scopeId) {
    console.error(`ADMIN_SCOPE_ID is required for a ${scopeType} scope.`);
    process.exit(1);
  }
  const password = process.env.ADMIN_PASSWORD || await prompt('Password (min 12 chars, upper, lower, digit, symbol): ', { hidden: true });
  const problem = passwordProblem(password);
  if (problem) {
    console.error(`Password too weak: ${problem}. Use at least 12 characters with upper case, lower case, a digit and a symbol.`);
    process.exit(1);
  }

  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    if (scopeType === 'Branch' && !(await client.query('SELECT 1 FROM org_branches WHERE id=$1', [scopeId])).rowCount) {
      throw new Error(`Branch ${scopeId} was not found.`);
    }
    if (scopeType === 'Group' && !(await client.query('SELECT 1 FROM groups WHERE id=$1', [scopeId])).rowCount) {
      throw new Error(`Group ${scopeId} was not found.`);
    }
    const existing = (await client.query('SELECT id FROM users WHERE lower(email)=$1', [email])).rows[0];
    let userId;
    if (existing) {
      userId = existing.id;
      // A password set out of band is temporary: the person must replace it at
      // first sign-in.
      await client.query('UPDATE users SET password_hash=$2, full_name=$3, status=$4, failed_attempts=0, locked_until=NULL, must_change_password=true WHERE id=$1',
        [userId, await hashPassword(password), name, 'active']);
      console.log(`Updated the password for existing user ${email}.`);
    } else {
      userId = (await client.query(
        'INSERT INTO users (email, password_hash, full_name, status, must_change_password) VALUES ($1,$2,$3,$4,true) RETURNING id',
        [email, await hashPassword(password), name, 'active'],
      )).rows[0].id;
      console.log(`Created user ${email}.`);
    }
    const has = await client.query(
      "SELECT 1 FROM role_assignments WHERE user_id=$1 AND role=$2 AND scope_type=$3 AND scope_id=$4 AND status='active'",
      [userId, role, scopeType, scopeId],
    );
    if (!has.rowCount) {
      await client.query(
        `INSERT INTO role_assignments (user_id, role, scope_type, scope_id, effective_from, status, granted_by, approved_by)
         VALUES ($1,$2,$3,$4,current_date,'active',$1,$1)`,
        [userId, role, scopeType, scopeId],
      );
      console.log(`Granted ${role} (${scopeType}${scopeType === 'Org' ? '' : ' ' + scopeId}).`);
    }
    // Append a bootstrap audit entry (the audit log is append-only and chained).
    await client.query('SELECT pg_advisory_xact_lock(918273)');
    const last = await client.query('SELECT hash FROM audit_logs ORDER BY seq DESC LIMIT 1');
    const prev = last.rows[0]?.hash || 'GENESIS';
    const at = new Date().toISOString();
    const payload = {
      actor_user_id: userId, role, scope_type: scopeType, scope_id: scopeId,
      action: role === 'it_admin' ? 'bootstrap.first_admin' : 'bootstrap.staff_user',
      entity: 'User', entity_id: userId,
      before: null, after: { email, role, scopeType, scopeId, mustChangePassword: true },
      reason: 'Out-of-band staff account bootstrap', channel: 'cli', at,
    };
    const { canonical, sha256 } = await import('./util.js');
    const hash = sha256(prev + '|' + canonical(payload));
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, role, scope_type, scope_id, action, entity, entity_id, before, after, reason, channel, at, prev_hash, hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [payload.actor_user_id, payload.role, payload.scope_type, payload.scope_id, payload.action, payload.entity, payload.entity_id,
        payload.before, payload.after, payload.reason, payload.channel, payload.at, prev, hash],
    );
    await client.query('COMMIT');
    console.log('The account must set a new password at first sign-in.');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await adminPool.end();
  }
}

main();
