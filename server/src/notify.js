import { q } from './db.js';

/**
 * Provider-neutral messaging.
 *
 * Three adapters:
 *   stub            records the message in outbound_messages and delivers
 *                   nothing. A guarded action then fails closed with a clear
 *                   message (see auth.js).
 *   http            POSTs JSON {to, from, text, channel} to SMS_HTTP_URL with
 *                   an optional bearer token. Any HTTP API provider or
 *                   SMTP-to-HTTP relay fits.
 *   africastalking  POSTs the form-encoded request the Africa's Talking SMS API
 *                   expects (username, to, message and an optional from) with
 *                   the application API key in the apiKey header.
 *
 * Any other SMS_PROVIDER value fails closed: sendMessage refuses before it
 * records anything, so a guarded action cannot proceed on a misconfigured
 * provider.
 *
 * The message body (which may contain a one-time code) is stored in
 * outbound_messages for delivery evidence but is never written to the process
 * log. Logs carry ids and metadata only, and provider credentials are never
 * logged.
 */
export const PROVIDER = process.env.SMS_PROVIDER || 'stub';
const KNOWN_PROVIDERS = new Set(['stub', 'http', 'africastalking']);

const HTTP_URL = process.env.SMS_HTTP_URL || '';
const HTTP_TOKEN = process.env.SMS_HTTP_TOKEN || '';
const HTTP_FROM = process.env.SMS_HTTP_FROM || 'Pamoja';

// Africa's Talking: the official live SMS endpoint. Credentials come from the
// application dashboard. The sender id is optional; without it the provider
// uses its default sender, so SMS_HTTP_FROM must not fall back to an
// unregistered name here.
const AT_URL = 'https://api.africastalking.com/version1/messaging';
const AT_USERNAME = process.env.SMS_AT_USERNAME || '';
const AT_API_KEY = process.env.SMS_AT_API_KEY || '';
const AT_FROM = process.env.SMS_HTTP_FROM || '';
// Status codes the SMS API returns for an accepted message: 100 processed,
// 101 sent, 102 queued. Anything else is a per-recipient failure.
const AT_ACCEPTED = new Set([100, 101, 102]);

async function deliverHttp({ channel, recipient, body }) {
  if (!HTTP_URL) throw new Error('SMS_PROVIDER=http but SMS_HTTP_URL is not set');
  const res = await fetch(HTTP_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(HTTP_TOKEN ? { authorization: `Bearer ${HTTP_TOKEN}` } : {}),
    },
    body: JSON.stringify({ to: recipient, from: HTTP_FROM, text: body, channel }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`provider responded ${res.status}`);
}

export async function deliverAfricasTalking({ channel, recipient, body }) {
  if (channel !== 'sms') throw new Error('africastalking delivers SMS only');
  if (!AT_USERNAME) throw new Error('SMS_PROVIDER=africastalking but SMS_AT_USERNAME is not set');
  if (!AT_API_KEY) throw new Error('SMS_PROVIDER=africastalking but SMS_AT_API_KEY is not set');
  const form = new URLSearchParams({
    username: AT_USERNAME,
    to: String(recipient),
    message: String(body),
  });
  if (AT_FROM) form.set('from', AT_FROM);
  const res = await fetch(AT_URL, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded',
      apiKey: AT_API_KEY,
    },
    body: form.toString(),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`provider responded ${res.status}`);
  // A 200 can still carry a per-recipient failure (invalid number, no balance,
  // unregistered sender). Read the status code; never surface the response
  // body, which could echo the message.
  const payload = await res.json().catch(() => null);
  const statusCode = Number(payload?.SMSMessageData?.Recipients?.[0]?.statusCode);
  if (!AT_ACCEPTED.has(statusCode)) {
    throw new Error(`provider rejected the message${Number.isFinite(statusCode) ? ` (status ${statusCode})` : ''}`);
  }
}

export async function sendMessage({ channel = 'sms', recipient, body, userId = null }) {
  if (!['sms', 'whatsapp'].includes(channel)) throw new Error(`Unsupported channel: ${channel}`);
  // Fail closed on an unknown provider: record nothing and deliver nothing.
  if (!KNOWN_PROVIDERS.has(PROVIDER)) throw new Error(`Unsupported SMS provider: ${PROVIDER}`);
  const status = PROVIDER === 'stub' ? 'stub-recorded' : 'queued';
  const r = await q(
    `INSERT INTO outbound_messages (channel, recipient, body, provider, status)
     VALUES ($1,$2,$3,$4,$5) RETURNING id, created_at`,
    [channel, String(recipient || '').slice(0, 200), String(body).slice(0, 1000), PROVIDER, status],
  );
  const messageId = r.rows[0].id;

  if (PROVIDER === 'http' || PROVIDER === 'africastalking') {
    try {
      if (PROVIDER === 'http') await deliverHttp({ channel, recipient, body });
      else await deliverAfricasTalking({ channel, recipient, body });
      await q("UPDATE outbound_messages SET status='sent' WHERE id=$1", [messageId]);
    } catch (err) {
      await q("UPDATE outbound_messages SET status='failed' WHERE id=$1", [messageId]);
      console.error(JSON.stringify({ level: 'error', message: 'outbound delivery failed', channel, provider: PROVIDER, messageId, userId, error: err.message }));
      throw err;
    }
  }

  console.log(JSON.stringify({ level: 'info', message: 'outbound message recorded', channel, provider: PROVIDER, messageId, userId }));
  return { id: messageId, channel, provider: PROVIDER, status: PROVIDER === 'http' || PROVIDER === 'africastalking' ? 'sent' : 'stub-recorded' };
}

export async function sendSms(recipient, body) {
  return sendMessage({ channel: 'sms', recipient, body });
}
