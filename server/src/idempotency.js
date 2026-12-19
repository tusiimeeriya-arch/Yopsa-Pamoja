import { badRequest, conflict } from './errors.js';
import { canonical, sha256, str } from './util.js';

export function idempotencyKey(value) {
  return str(value, 'Idempotency key', { min: 8, max: 120 });
}

/** Top-level fields whose value differs between two request payloads (R-OF-3). */
export function changedFields(before, after) {
  const a = before && typeof before === 'object' ? before : {};
  const b = after && typeof after === 'object' ? after : {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => canonical(a[k]) !== canonical(b[k])).sort();
}

/**
 * Run fn once per (user, key). A repeat with the same payload returns the exact
 * stored response, byte for byte; a repeat with a different payload is rejected
 * and names the fields that differ, so the client can show them for review
 * instead of silently overwriting the first entry (R-OF-3).
 */
export async function withIdempotency(client, caller, key, fnName, payload, fn) {
  const k = idempotencyKey(key);
  const hash = sha256(canonical(payload));
  const inserted = await client.query(
    `INSERT INTO idempotency_keys (user_id, key, function, payload_hash, payload)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT (user_id, key) DO NOTHING RETURNING key`,
    [caller.user.id, k, fnName, hash, payload],
  );
  if (!inserted.rowCount) {
    const existing = await client.query('SELECT function, payload_hash, payload, response FROM idempotency_keys WHERE user_id=$1 AND key=$2', [caller.user.id, k]);
    const row = existing.rows[0];
    if (row.payload_hash !== hash || row.function !== fnName) {
      const fields = changedFields(row.payload, payload);
      throw conflict('This idempotency key was already used with different details. Review the conflicting fields, then resend with a new key.', {
        code: 'IDEMPOTENCY_MISMATCH',
        fields: fields.length ? fields : ['function'],
        stored: row.payload || null,
        incoming: payload,
      });
    }
    return row.response || {};
  }
  if (!key || k.length < 8) throw badRequest('A client-generated idempotency key is required.');
  const result = await fn();
  // Return the stored copy, not the in-memory result, so a replay and the
  // original response are serialized from exactly the same document.
  const stored = await client.query(
    'UPDATE idempotency_keys SET response=$3 WHERE user_id=$1 AND key=$2 RETURNING response',
    [caller.user.id, k, result],
  );
  return stored.rows[0].response;
}
