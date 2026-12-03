import { test } from 'node:test';
import assert from 'node:assert/strict';

import VoiceMintDefault, {
  VoiceMint,
  VoiceMintError,
  DEFAULT_BASE_URL,
  DEV_BASE_URL,
  VERSION,
} from '../dist/index.js';
import { BASE, KEY, json, makeClient, mockFetch, path } from './helpers.mjs';

test('sends Authorization, User-Agent and Accept; no cookie or X-APP-ID', async () => {
  const { client, mock } = makeClient([json(200, { ok: true })]);
  await client.request('GET', '/agents');
  const h = mock.last.headers;
  assert.equal(h.authorization, `Bearer ${KEY}`);
  assert.equal(h['user-agent'], `voicemint-node/${VERSION}`);
  assert.equal(h.accept, 'application/json');
  assert.equal(h['x-app-id'], undefined);
  assert.equal(h.cookie, undefined);
});

test('version is 0.2.0, matches package.json, and default export is the client', async () => {
  assert.equal(VERSION, '0.2.0');
  const { readFile } = await import('node:fs/promises');
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, VERSION);
  assert.equal(VoiceMintDefault, VoiceMint);
});

test('joins base URL and path, keeping a trailing slash on the path', async () => {
  const { client, mock } = makeClient([], { baseUrl: `${BASE}/` });
  await client.request('GET', 'agents');
  assert.equal(mock.last.url.href, `${BASE}/agents`);
  await client.request('POST', '/text-to-speech/', { json: {} });
  assert.equal(mock.last.url.href, `${BASE}/text-to-speech/`);
});

test('default base URL is production; dev constant is exported', () => {
  const saved = process.env.VOICEMINT_BASE_URL;
  delete process.env.VOICEMINT_BASE_URL;
  try {
    const client = new VoiceMint({ apiKey: KEY });
    assert.equal(client.baseUrl, 'https://voicemint-api.alphaaiservice.com/api/v1');
    assert.equal(client.baseUrl, DEFAULT_BASE_URL);
    assert.equal(DEV_BASE_URL, 'https://voicemint-api.alphaaidev.cloud/api/v1');
  } finally {
    if (saved !== undefined) process.env.VOICEMINT_BASE_URL = saved;
  }
});

test('reads VOICEMINT_API_KEY and VOICEMINT_BASE_URL from the environment', async () => {
  const saved = { k: process.env.VOICEMINT_API_KEY, b: process.env.VOICEMINT_BASE_URL };
  process.env.VOICEMINT_API_KEY = 'vm_sk_live_fromenv';
  process.env.VOICEMINT_BASE_URL = 'https://voicemint-api.alphaaidev.cloud/api/v1/';
  try {
    const mock = mockFetch(json(200, {}));
    const client = new VoiceMint({ fetch: mock.fetch });
    assert.equal(client.baseUrl, 'https://voicemint-api.alphaaidev.cloud/api/v1');
    await client.request('GET', '/agents');
    assert.equal(mock.last.headers.authorization, 'Bearer vm_sk_live_fromenv');
    assert.equal(new VoiceMint({ apiKey: 'vm_sk_test_explicit' }).apiKey, 'vm_sk_test_explicit');
  } finally {
    if (saved.k === undefined) delete process.env.VOICEMINT_API_KEY; else process.env.VOICEMINT_API_KEY = saved.k;
    if (saved.b === undefined) delete process.env.VOICEMINT_BASE_URL; else process.env.VOICEMINT_BASE_URL = saved.b;
  }
});

test('missing API key throws', () => {
  const saved = process.env.VOICEMINT_API_KEY;
  delete process.env.VOICEMINT_API_KEY;
  try {
    assert.throws(() => new VoiceMint(), (e) => e instanceof VoiceMintError && /VOICEMINT_API_KEY/.test(e.message));
  } finally {
    if (saved !== undefined) process.env.VOICEMINT_API_KEY = saved;
  }
});

test('request(): json body, params with null/undefined dropped', async () => {
  const { client, mock } = makeClient([json(200, { x: 1 })]);
  const out = await client.request('post', '/music-generation/generate', {
    json: { prompt: 'lofi' },
    params: { a: 1, b: undefined, c: null, d: true },
  });
  assert.deepEqual(out, { x: 1 });
  assert.equal(mock.last.method, 'POST');
  assert.equal(path(mock.last), '/music-generation/generate');
  assert.equal(mock.last.url.search, '?a=1&d=true');
  assert.equal(mock.last.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(mock.last.body), { prompt: 'lofi' });
});

test('request(): multipart with files and form fields', async () => {
  const { client, mock } = makeClient([json(200, {})]);
  await client.request('POST', '/voice-cloning/clone', {
    files: { file: { data: new Uint8Array([82, 73, 70, 70]), filename: 'a.wav' } },
    form: { name: 'Me', skip: undefined },
  });
  const body = mock.last.body;
  assert.ok(body instanceof FormData);
  assert.equal(body.get('name'), 'Me');
  assert.equal(body.has('skip'), false);
  const file = body.get('file');
  assert.equal(file.name, 'a.wav');
  assert.equal(file.type, 'audio/wav');
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), new Uint8Array([82, 73, 70, 70]));
  // fetch sets the multipart boundary; we must not set Content-Type ourselves
  assert.equal(mock.last.headers['content-type'], undefined);
});

test('request(): rejects json together with files', async () => {
  const { client } = makeClient();
  await assert.rejects(
    client.request('POST', '/x', { json: {}, files: { f: new Uint8Array([1]) } }),
    VoiceMintError,
  );
});

test('request(): binary, text, empty and raw responses', async () => {
  const { client } = makeClient([
    new Response(new Uint8Array([0, 1]), { headers: { 'content-type': 'audio/mpeg' } }),
    new Response('hello', { headers: { 'content-type': 'text/plain' } }),
    new Response(null, { status: 204 }),
    json(200, { a: 1 }),
  ]);
  assert.deepEqual(await client.request('GET', '/a'), new Uint8Array([0, 1]));
  assert.equal(await client.request('GET', '/b'), 'hello');
  assert.equal(await client.request('DELETE', '/c'), undefined);
  const raw = await client.request('GET', '/d', { raw: true });
  assert.ok(raw instanceof Response);
  assert.deepEqual(await raw.json(), { a: 1 });
});

test('default and per-request headers', async () => {
  const { client, mock } = makeClient([], { defaultHeaders: { 'X-Trace': 't1' } });
  await client.request('GET', '/agents', { headers: { 'X-Other': 'o' } });
  assert.equal(mock.last.headers['x-trace'], 't1');
  assert.equal(mock.last.headers['x-other'], 'o');
});
