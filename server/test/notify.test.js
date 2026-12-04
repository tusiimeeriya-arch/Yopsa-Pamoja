import test from 'node:test';
import assert from 'node:assert/strict';
import { atBaseUrl, buildAtRequest, deliverAfricaTalking, AT_LIVE_BASE_URL, AT_SANDBOX_BASE_URL } from '../src/notify.js';

// Africa's Talking documents two hosts for the same /version1/messaging
// endpoint: live https://api.africastalking.com and sandbox
// https://api.sandbox.africastalking.com. The application username "sandbox"
// selects the sandbox host; every other username is a live application.

test('SMS_AT_USERNAME "sandbox" uses the sandbox host', () => {
  assert.equal(AT_SANDBOX_BASE_URL, 'https://api.sandbox.africastalking.com');
  assert.equal(atBaseUrl('sandbox'), AT_SANDBOX_BASE_URL);
  const request = buildAtRequest({ username: 'sandbox', apiKey: 'test-key', to: '+256700000000', text: 'Hello' });
  assert.equal(request.url, 'https://api.sandbox.africastalking.com/version1/messaging');
});

test('any other username uses the live host', () => {
  assert.equal(AT_LIVE_BASE_URL, 'https://api.africastalking.com');
  assert.equal(atBaseUrl('pamoja'), AT_LIVE_BASE_URL);
  const request = buildAtRequest({ username: 'pamoja', apiKey: 'test-key', to: '+256700000000', text: 'Hello' });
  assert.equal(request.url, 'https://api.africastalking.com/version1/messaging');
});

test('only the exact username "sandbox" selects the sandbox host', () => {
  for (const username of ['Sandbox', 'SANDBOX', ' sandbox', 'sandbox ', 'sandbox-app', '']) {
    assert.equal(atBaseUrl(username), AT_LIVE_BASE_URL, JSON.stringify(username));
  }
});

test('the request is the documented form-encoded POST', () => {
  const { init } = buildAtRequest({ username: 'sandbox', apiKey: 'test-key', from: 'PAMOJA', to: '+256700000000', text: 'Pamoja test' });
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(init.headers.accept, 'application/json');
  assert.equal(init.headers.apiKey, 'test-key');
  const form = new URLSearchParams(init.body);
  assert.equal(form.get('username'), 'sandbox');
  assert.equal(form.get('to'), '+256700000000');
  assert.equal(form.get('message'), 'Pamoja test');
  assert.equal(form.get('from'), 'PAMOJA');
});

test('no sender id is sent when SMS_AT_FROM is empty', () => {
  const { init } = buildAtRequest({ username: 'sandbox', apiKey: 'test-key', from: '', to: '+256700000000', text: 'x' });
  assert.equal(new URLSearchParams(init.body).has('from'), false);
});

test('a missing credential refuses the send instead of using a default', () => {
  assert.throws(
    () => buildAtRequest({ username: '', apiKey: 'test-key', to: '+256700000000', text: 'x' }),
    /SMS_AT_USERNAME/,
  );
  assert.throws(
    () => buildAtRequest({ username: 'sandbox', apiKey: '', to: '+256700000000', text: 'x' }),
    /SMS_AT_API_KEY/,
  );
});

// Delivery result handling. Africa's Talking answers HTTP 201 with the real
// outcome in SMSMessageData.Recipients[0].statusCode: 100 Processed, 101 Sent
// and 102 Queued are accepted (as a number or a string); anything else, a
// non-ok HTTP status or no recipient at all is a failure. These tests call
// deliverAfricaTalking directly with a stubbed global fetch, so no network or
// database is involved.

process.env.SMS_AT_USERNAME = 'pamoja';
process.env.SMS_AT_API_KEY = 'test-api-key';
process.env.SMS_AT_FROM = 'PAMOJA';

const RECIPIENT = '+256700000000';
const BODY = 'Your Pamoja code is 123456';

function atResponse(payload, status = 201) {
  return new Response(typeof payload === 'string' ? payload : JSON.stringify(payload), { status });
}

function atPayload(recipient, message = 'Success') {
  return { SMSMessageData: { Message: message, Recipients: recipient ? [recipient] : [] } };
}

async function deliver(response) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => response;
  try {
    return await deliverAfricaTalking({ recipient: RECIPIENT, body: BODY });
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function deliveryError(response) {
  try {
    await deliver(response);
  } catch (err) {
    return err;
  }
  assert.fail('expected the delivery to be rejected');
}

test('a numeric statusCode 101 is accepted', async () => {
  await deliver(atResponse(atPayload({ number: RECIPIENT, status: 'Success', statusCode: 101 })));
});

test('a string statusCode "101" is accepted', async () => {
  await deliver(atResponse(atPayload({ number: RECIPIENT, status: 'Success', statusCode: '101' })));
});

test('statusCode 100 (Processed) and 102 (Queued) are accepted', async () => {
  for (const statusCode of [100, 102, '100', '102']) {
    await deliver(atResponse(atPayload({ number: RECIPIENT, status: 'Success', statusCode })));
  }
});

test('HTTP 201 with status "Success" and code 101 is accepted', async () => {
  const response = atResponse(atPayload({ number: RECIPIENT, status: 'Success', statusCode: 101 }), 201);
  await deliver(response);
});

test('an empty or missing Recipients list is a failure that reports Message', async () => {
  const empty = await deliveryError(atResponse(atPayload(null, 'InvalidSenderId')));
  assert.equal(empty.message, 'provider responded 201 (InvalidSenderId)');

  const missing = await deliveryError(atResponse({ SMSMessageData: { Message: 'InvalidSenderId' } }));
  assert.equal(missing.message, 'provider responded 201 (InvalidSenderId)');
});

test('a recipient code other than 100-102 is a failure that reports the code', async () => {
  for (const statusCode of [401, 402, 403, 406, 407, 409, 500, '403']) {
    const err = await deliveryError(atResponse(atPayload({ number: RECIPIENT, status: 'InvalidSenderId', statusCode })));
    assert.match(err.message, new RegExp(`code ${statusCode}`));
  }
  const err = await deliveryError(atResponse(atPayload({ number: RECIPIENT, status: 'InvalidSenderId', statusCode: 403 })));
  assert.equal(err.message, 'provider responded 201 (InvalidSenderId, code 403)');
});

test('a recipient without a status text still reports its code', async () => {
  const err = await deliveryError(atResponse(atPayload({ number: RECIPIENT, statusCode: 406 })));
  assert.equal(err.message, 'provider responded 201 (unknown, code 406)');
});

test('a non-ok HTTP response is a failure even with an accepted code', async () => {
  const err = await deliveryError(atResponse(atPayload({ number: RECIPIENT, status: 'Success', statusCode: 101 }), 401));
  assert.match(err.message, /provider responded 401/);
});

test('a non-JSON body is a failure', async () => {
  const err = await deliveryError(atResponse('<html>gateway error</html>', 500));
  assert.equal(err.message, 'provider responded 500');
});

test('a failure never repeats the body, phone number, API key or username', async () => {
  const err = await deliveryError(atResponse(atPayload({ number: RECIPIENT, status: 'InvalidSenderId', statusCode: 403 })));
  for (const secret of [BODY, RECIPIENT, 'test-api-key', 'pamoja']) {
    assert.equal(err.message.includes(secret), false, `error message must not contain ${secret}`);
  }
});
