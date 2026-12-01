import test from 'node:test';
import assert from 'node:assert/strict';
import { atBaseUrl, buildAtRequest, AT_LIVE_BASE_URL, AT_SANDBOX_BASE_URL } from '../src/notify.js';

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
