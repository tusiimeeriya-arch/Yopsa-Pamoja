import { q } from './db.js';

/**
 * Provider-neutral messaging.
 *
 * Three adapters:
 *   stub  records the message in outbound_messages and delivers nothing. A
 *         guarded action then fails closed with a clear message (see auth.js).
 *   http  POSTs JSON {to, from, text, channel} to SMS_HTTP_URL with an optional
 *         bearer token. Any HTTP API provider or SMTP-to-HTTP relay fits.
 *   africastalking  POSTs the documented form-encoded body to Africa's Talking
 *                   /version1/messaging, on the sandbox host when
 *                   SMS_AT_USERNAME is exactly "sandbox" and on the live host
 *                   otherwise.
 *
 * The message body (which may contain a one-time code) is stored in
 * outbound_messages for delivery evidence but is never written to the process
 * log. Logs carry ids and metadata only.
 */
export const PROVIDER = process.env.SMS_PROVIDER || 'stub';
// Providers that hand the message to a network API. Anything else (the stub)
// only records it.
const DELIVERS = PROVIDER === 'http' || PROVIDER === 'africastalking';
const HTTP_URL = process.env.SMS_HTTP_URL || '';
const HTTP_TOKEN = process.env.SMS_HTTP_TOKEN || '';
const HTTP_FROM = process.env.SMS_HTTP_FROM || 'Pamoja';

// Africa's Talking endpoints, from the official developer documentation
// (developers.africastalking.com/docs/sms): live
// https://api.africastalking.com/version1/messaging, sandbox
// https://api.sandbox.africastalking.com/version1/messaging. The application
// username "sandbox" is what selects the sandbox host; every other username is
// a live application.
export const AT_LIVE_BASE_URL = 'https://api.africastalking.com';
export const AT_SANDBOX_BASE_URL = 'https://api.sandbox.africastalking.com';
export const AT_MESSAGING_PATH = '/version1/messaging';

export function atBaseUrl(username) {
  return username === 'sandbox' ? AT_SANDBOX_BASE_URL : AT_LIVE_BASE_URL;
}

function atConfig() {
  return {
    username: process.env.SMS_AT_USERNAME || '',
    apiKey: process.env.SMS_AT_API_KEY || '',
    from: process.env.SMS_AT_FROM || '',
  };
}

/**
 * The exact request Africa's Talking documents for sending one SMS. Throws
 * before any network or database work when a credential is missing, so a
 * misconfigured provider fails closed instead of recording a phantom message.
 * There is no default for any of the values.
 */
export function buildAtRequest({ username, apiKey, from, to, text }) {
  if (!username) throw new Error('SMS_PROVIDER=africastalking but SMS_AT_USERNAME is not set');
  if (!apiKey) throw new Error('SMS_PROVIDER=africastalking but SMS_AT_API_KEY is not set');
  const form = new URLSearchParams({ username, to: String(to), message: String(text) });
  if (from) form.set('from', String(from));
  return {
    url: atBaseUrl(username) + AT_MESSAGING_PATH,
    init: {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
        apiKey,
      },
      body: form.toString(),
    },
  };
}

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

export async function deliverAfricaTalking({ recipient, body }) {
  const request = buildAtRequest({ ...atConfig(), to: recipient, text: body });
  const res = await fetch(request.url, { ...request.init, signal: AbortSignal.timeout(10000) });
  let payload = null;
  try { payload = await res.json(); } catch { /* the provider answered with a non-JSON body */ }
  const data = payload?.SMSMessageData;
  const recipientResult = data?.Recipients?.[0];
  // Africa's Talking reports an accepted recipient with statusCode 100
  // (Processed), 101 (Sent) or 102 (Queued), as a number or a string. A
  // response without a recipient means the provider rejected the whole
  // request, so it is a failure too.
  const code = Number(recipientResult?.statusCode);
  const accepted = Number.isInteger(code) && code >= 100 && code <= 102;
  if (!res.ok || !accepted) {
    const detail = recipientResult
      ? ` (${recipientResult.status || 'unknown'}, code ${recipientResult.statusCode})`
      : data?.Message ? ` (${data.Message})` : '';
    throw new Error(`provider responded ${res.status}${detail}`);
  }
}

export async function sendMessage({ channel = 'sms', recipient, body, userId = null }) {
  if (!['sms', 'whatsapp'].includes(channel)) throw new Error(`Unsupported channel: ${channel}`);
  // A missing Africa's Talking credential is a configuration error, not a
  // delivery attempt: refuse it before a row is written.
  if (PROVIDER === 'africastalking') buildAtRequest({ ...atConfig(), to: recipient, text: body });
  const status = PROVIDER === 'stub' ? 'stub-recorded' : 'queued';
  const r = await q(
    `INSERT INTO outbound_messages (channel, recipient, body, provider, status)
     VALUES ($1,$2,$3,$4,$5) RETURNING id, created_at`,
    [channel, String(recipient || '').slice(0, 200), String(body).slice(0, 1000), PROVIDER, status],
  );
  const messageId = r.rows[0].id;

  if (DELIVERS) {
    try {
      if (PROVIDER === 'http') await deliverHttp({ channel, recipient, body });
      else await deliverAfricaTalking({ recipient, body });
      await q("UPDATE outbound_messages SET status='sent' WHERE id=$1", [messageId]);
    } catch (err) {
      await q("UPDATE outbound_messages SET status='failed' WHERE id=$1", [messageId]);
      console.error(JSON.stringify({ level: 'error', message: 'outbound delivery failed', channel, provider: PROVIDER, messageId, userId, error: err.message }));
      throw err;
    }
  }

  console.log(JSON.stringify({ level: 'info', message: 'outbound message recorded', channel, provider: PROVIDER, messageId, userId }));
  return { id: messageId, channel, provider: PROVIDER, status: DELIVERS ? 'sent' : 'stub-recorded' };
}

export async function sendSms(recipient, body) {
  return sendMessage({ channel: 'sms', recipient, body });
}
