import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  APIConnectionError,
  APIError,
  APITimeoutError,
  AuthenticationError,
  BadRequestError,
  InsufficientCreditsError,
  InternalServerError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
  ValidationError,
  VoiceMintError,
} from '../dist/index.js';
import { json, makeClient } from './helpers.mjs';

const cases = [
  [400, BadRequestError],
  [401, AuthenticationError],
  [402, InsufficientCreditsError],
  [403, PermissionDeniedError],
  [404, NotFoundError],
  [409, APIError],
  [413, APIError],
  [422, ValidationError],
  [429, RateLimitError],
  [500, InternalServerError],
  [503, InternalServerError],
];

for (const [status, Cls] of cases) {
  test(`status ${status} → ${Cls.name}`, async () => {
    const { client } = makeClient([json(status, { detail: 'nope' })], { maxRetries: 0 });
    await assert.rejects(client.request('POST', '/x'), (err) => {
      assert.equal(err.constructor, Cls);
      assert.ok(err instanceof APIError);
      assert.ok(err instanceof VoiceMintError);
      assert.ok(err instanceof Error);
      assert.equal(err.name, Cls.name);
      assert.equal(err.status, status);
      assert.equal(err.message, 'nope');
      assert.deepEqual(err.body, { detail: 'nope' });
      return true;
    });
  });
}

test('402 from agent chat', async () => {
  const { client } = makeClient([json(402, { detail: 'Insufficient credits. Need 3 credits.' })]);
  await assert.rejects(client.agents.chat('a1', 'hi'), (err) => {
    assert.ok(err instanceof InsufficientCreditsError);
    assert.equal(err.message, 'Insufficient credits. Need 3 credits.');
    return true;
  });
});

test('422 validation list becomes a readable message', async () => {
  const detail = [
    { loc: ['body', 'message'], msg: 'Field required', type: 'missing' },
    { loc: ['query', 'limit'], msg: 'Input should be less than or equal to 200', type: 'x' },
  ];
  const { client } = makeClient([json(422, { detail })]);
  await assert.rejects(client.request('POST', '/agents/a1/chat', { json: {} }), (err) => {
    assert.ok(err instanceof ValidationError);
    assert.equal(err.message, 'message: Field required; query.limit: Input should be less than or equal to 200');
    assert.deepEqual(err.body.detail, detail);
    return true;
  });
});

test('object detail uses its error/message field', async () => {
  const { client } = makeClient([json(400, { detail: { error: 'Unsupported language', language: 'xx' } })]);
  await assert.rejects(client.request('POST', '/speech-to-text/transcribe'), {
    name: 'BadRequestError',
    message: 'Unsupported language',
  });
});

test('non-JSON error body', async () => {
  const { client } = makeClient(
    [new Response('Bad Gateway', { status: 502, headers: { 'content-type': 'text/html' } })],
    { maxRetries: 0 },
  );
  await assert.rejects(client.request('POST', '/x'), (err) => {
    assert.ok(err instanceof InternalServerError);
    assert.equal(err.message, 'Bad Gateway');
    assert.equal(err.body, 'Bad Gateway');
    return true;
  });
});

test('429 carries retryAfter and headers', async () => {
  const { client } = makeClient(
    [json(429, { detail: 'Rate limit exceeded for this API key' }, { 'Retry-After': '60' })],
    { maxRetries: 0 },
  );
  await assert.rejects(client.request('GET', '/agents'), (err) => {
    assert.ok(err instanceof RateLimitError);
    assert.equal(err.retryAfter, 60);
    assert.equal(err.headers['retry-after'], '60');
    return true;
  });
});

test('403 for a blocked route', async () => {
  const { client } = makeClient([json(403, { detail: 'This endpoint is not available with an API key' })]);
  await assert.rejects(client.request('POST', '/credits/purchase'), PermissionDeniedError);
});

test('network failure → APIConnectionError', async () => {
  const { client } = makeClient([new TypeError('fetch failed')], { maxRetries: 0 });
  await assert.rejects(client.request('GET', '/agents'), (err) => {
    assert.ok(err instanceof APIConnectionError);
    assert.ok(!(err instanceof APITimeoutError));
    assert.match(err.message, /fetch failed/);
    return true;
  });
});

test('timeout → APITimeoutError', async () => {
  const hang = (_url, init) =>
    new Promise((_resolve, reject) => {
      if (init.signal.aborted) return reject(new DOMException('aborted', 'AbortError'));
      init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
  const { VoiceMint } = await import('../dist/index.js');
  const client = new VoiceMint({ apiKey: 'vm_sk_test_x', fetch: hang, timeoutMs: 20, maxRetries: 0 });
  await assert.rejects(client.request('GET', '/agents'), APITimeoutError);
});

test('caller abort is not retried and not wrapped', async () => {
  const controller = new AbortController();
  let calls = 0;
  const hang = (_url, init) => {
    calls++;
    return new Promise((_resolve, reject) => {
      if (init.signal.aborted) return reject(new DOMException('aborted', 'AbortError'));
      init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
  };
  const { VoiceMint } = await import('../dist/index.js');
  const client = new VoiceMint({ apiKey: 'vm_sk_test_x', fetch: hang, sleep: async () => {} });
  const p = client.request('GET', '/agents', { signal: controller.signal });
  controller.abort();
  await assert.rejects(p, { name: 'AbortError' });
  assert.equal(calls, 1);
});
