import test from 'node:test';
import assert from 'node:assert/strict';

// notify.js reads the provider configuration once, at import time, so set the
// Africa's Talking values before importing it. Each test file runs in its own
// process, so this does not affect the other suites.
process.env.SMS_PROVIDER = 'africastalking';
process.env.SMS_AT_USERNAME = 'pamoja-app';
process.env.SMS_AT_API_KEY = 'test-api-key-do-not-log';
process.env.SMS_HTTP_FROM = 'PAMOJA';

const { deliverAfricasTalking } = await import('../src/notify.js');

const AT_ENDPOINT = 'https://api.africastalking.com/version1/messaging';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function stubFetch(impl) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return impl(url, options);
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

test('africastalking sends the form-encoded request the provider expects', async () => {
  const fetchStub = stubFetch(() => jsonResponse({
    SMSMessageData: { Message: 'Sent to 1/1', Recipients: [{ statusCode: 101, number: '+256700000000', status: 'Success', messageId: 'ATXid_1' }] },
  }));
  try {
    await deliverAfricasTalking({ channel: 'sms', recipient: '+256700000000', body: 'code 123456' });
  } finally {
    fetchStub.restore();
  }

  assert.equal(fetchStub.calls.length, 1);
  const { url, options } = fetchStub.calls[0];
  assert.equal(url, AT_ENDPOINT);
  assert.equal(options.method, 'POST');
  assert.equal(options.headers.apiKey, 'test-api-key-do-not-log');
  assert.equal(options.headers['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(options.headers.accept, 'application/json');
  const form = new URLSearchParams(options.body);
  assert.equal(form.get('username'), 'pamoja-app');
  assert.equal(form.get('to'), '+256700000000');
  assert.equal(form.get('message'), 'code 123456');
  assert.equal(form.get('from'), 'PAMOJA');
});

test('africastalking treats a per-recipient rejection as a delivery failure', async () => {
  const fetchStub = stubFetch(() => jsonResponse({
    SMSMessageData: { Recipients: [{ statusCode: 403, status: 'InvalidPhoneNumber' }] },
  }));
  try {
    await assert.rejects(
      () => deliverAfricasTalking({ channel: 'sms', recipient: '+256700000000', body: 'code 123456' }),
      /status 403/,
    );
  } finally {
    fetchStub.restore();
  }
});

test('africastalking treats an HTTP error as a delivery failure without leaking the key', async () => {
  const fetchStub = stubFetch(() => new Response('unauthorized', { status: 401 }));
  try {
    await assert.rejects(
      () => deliverAfricasTalking({ channel: 'sms', recipient: '+256700000000', body: 'code 123456' }),
      (err) => {
        assert.match(err.message, /401/);
        assert.doesNotMatch(err.message, /test-api-key-do-not-log/);
        return true;
      },
    );
  } finally {
    fetchStub.restore();
  }
});
