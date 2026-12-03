import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  APIConnectionError,
  InternalServerError,
  MAX_RETRY_AFTER_SECONDS,
  NotFoundError,
  RateLimitError,
} from '../dist/index.js';
import { json, makeClient } from './helpers.mjs';

const ok = () => json(200, { ok: true });
const err = (status, headers = {}) => () => json(status, { detail: `error ${status}` }, headers);

for (const method of ['GET', 'HEAD', 'PUT', 'DELETE']) {
  test(`5xx is retried for ${method} with growing backoff`, async () => {
    const { client, mock, sleeps } = makeClient([err(503), err(500), ok]);
    await client.request(method, '/agents');
    assert.equal(mock.calls.length, 3);
    assert.equal(sleeps.length, 2);
    assert.ok(sleeps[0] > 0 && sleeps[0] < sleeps[1] && sleeps[1] <= 8000 * 1.25);
  });
}

for (const method of ['POST', 'PATCH']) {
  test(`5xx is never retried for ${method}`, async () => {
    const { client, mock, sleeps } = makeClient([err(500), ok]);
    await assert.rejects(client.request(method, '/agents/a1/chat', { json: { message: 'hi' } }), InternalServerError);
    assert.equal(mock.calls.length, 1);
    assert.deepEqual(sleeps, []);
  });
}

test('agents.chat 5xx is not retried', async () => {
  const { client, mock } = makeClient([err(503), ok]);
  await assert.rejects(client.agents.chat('a1', 'hi'), InternalServerError);
  assert.equal(mock.calls.length, 1);
});

test('gives up after maxRetries', async () => {
  const { client, mock, sleeps } = makeClient([err(502)], { maxRetries: 2 });
  await assert.rejects(client.request('GET', '/agents'), InternalServerError);
  assert.equal(mock.calls.length, 3);
  assert.equal(sleeps.length, 2);
});

test('maxRetries: 0 disables retries', async () => {
  const { client, mock } = makeClient([err(503), ok], { maxRetries: 0 });
  await assert.rejects(client.request('GET', '/agents'), InternalServerError);
  assert.equal(mock.calls.length, 1);
});

test('429 honours Retry-After, even for POST, resending the same body', async () => {
  const { client, mock, sleeps } = makeClient([err(429, { 'Retry-After': '7' }), ok]);
  assert.deepEqual(await client.request('POST', '/agents/a1/chat', { json: { message: 'hi' } }), { ok: true });
  assert.equal(mock.calls.length, 2);
  assert.deepEqual(sleeps, [7000]);
  assert.equal(mock.calls[0].body, mock.calls[1].body);
});

test('429 Retry-After is capped', async () => {
  const { client, sleeps } = makeClient([err(429, { 'Retry-After': '3600' }), ok]);
  await client.request('GET', '/agents');
  assert.deepEqual(sleeps, [MAX_RETRY_AFTER_SECONDS * 1000]);
});

test('429 without Retry-After falls back to backoff', async () => {
  const { client, sleeps } = makeClient([err(429), ok]);
  await client.request('GET', '/agents');
  assert.equal(sleeps.length, 1);
  assert.ok(sleeps[0] > 0 && sleeps[0] <= 1000);
});

test('429 with an HTTP-date Retry-After in the past retries now', async () => {
  const { client, sleeps } = makeClient([err(429, { 'Retry-After': 'Wed, 21 Oct 2015 07:28:00 GMT' }), ok]);
  await client.request('GET', '/agents');
  assert.deepEqual(sleeps, [0]);
});

test('429 exhausted → RateLimitError', async () => {
  const { client, mock } = makeClient([err(429, { 'Retry-After': '1' })]);
  await assert.rejects(client.request('POST', '/agents/a1/chat', { json: { message: 'hi' } }), (e) => {
    assert.ok(e instanceof RateLimitError);
    assert.equal(e.retryAfter, 1);
    return true;
  });
  assert.equal(mock.calls.length, 3);
});

test('other 4xx are not retried', async () => {
  const { client, mock } = makeClient([err(404), ok]);
  await assert.rejects(client.request('GET', '/agents/missing'), NotFoundError);
  assert.equal(mock.calls.length, 1);
});

test('connection errors are retried for GET', async () => {
  const { client, mock, sleeps } = makeClient([new TypeError('fetch failed'), ok]);
  assert.deepEqual(await client.request('GET', '/agents'), { ok: true });
  assert.equal(mock.calls.length, 2);
  assert.equal(sleeps.length, 1);
});

test('connection errors are not retried for POST', async () => {
  const { client, mock } = makeClient([new TypeError('fetch failed'), ok]);
  await assert.rejects(client.request('POST', '/agents', { json: { name: 'x' } }), APIConnectionError);
  assert.equal(mock.calls.length, 1);
});

test('multipart upload is resent after a 429', async () => {
  const { client, mock } = makeClient([err(429, { 'Retry-After': '0' }), () => json(202, { id: 's1' })]);
  await client.knowledge.uploadFile('kb1', new TextEncoder().encode('hello knowledge'), { filename: 'a.txt' });
  assert.equal(mock.calls.length, 2);
  const file = mock.calls[1].body.get('file');
  assert.equal(await file.text(), 'hello knowledge');
});
