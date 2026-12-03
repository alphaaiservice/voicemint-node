import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BASE, json, jsonBody, makeClient, path } from './helpers.mjs';

const AGENT = { id: 'a1', name: 'Support', owner_id: 'u1' };
const at = (call) => [call.method, path(call)];

// ── agents ────────────────────────────────────────────────────────────────

test('agents.list', async () => {
  const { client, mock } = makeClient([json(200, { items: [AGENT], total: 1 })]);
  const out = await client.agents.list({ limit: 10, q: 'sup' });
  assert.equal(out.total, 1);
  assert.deepEqual(at(mock.last), ['GET', '/agents']);
  assert.deepEqual(Object.fromEntries(mock.last.url.searchParams), { skip: '0', limit: '10', q: 'sup' });
});

test('agents.get', async () => {
  const { client, mock } = makeClient([json(200, AGENT)]);
  assert.equal((await client.agents.get('a1')).name, 'Support');
  assert.deepEqual(at(mock.last), ['GET', '/agents/a1']);
});

test('agents.create sends only given fields', async () => {
  const { client, mock } = makeClient([json(201, AGENT)]);
  await client.agents.create({
    name: 'Support',
    instructions: 'Be kind',
    llm: { provider: 'openai', model: 'gpt-6.1-terra' },
    knowledge_base_ids: ['kb1'],
    greeting: undefined,
  });
  assert.deepEqual(at(mock.last), ['POST', '/agents']);
  assert.deepEqual(jsonBody(mock.last), {
    name: 'Support',
    instructions: 'Be kind',
    llm: { provider: 'openai', model: 'gpt-6.1-terra' },
    knowledge_base_ids: ['kb1'],
  });
});

test('agents.update is a PATCH with a partial body', async () => {
  const { client, mock } = makeClient([json(200, AGENT)]);
  await client.agents.update('a1', { status: 'active', greeting: 'Hi!' });
  assert.deepEqual(at(mock.last), ['PATCH', '/agents/a1']);
  assert.deepEqual(jsonBody(mock.last), { status: 'active', greeting: 'Hi!' });
});

test('agents.delete', async () => {
  const { client, mock } = makeClient([json(200, { deleted: true })]);
  assert.deepEqual(await client.agents.delete('a1'), { deleted: true });
  assert.deepEqual(at(mock.last), ['DELETE', '/agents/a1']);
});

test('agents.chat starts and continues a session', async () => {
  const reply = { session_id: 's1', reply: 'Hello!', sources: [] };
  const { client, mock } = makeClient([json(200, reply)]);
  assert.deepEqual(await client.agents.chat('a1', 'Hi'), reply);
  assert.deepEqual(at(mock.last), ['POST', '/agents/a1/chat']);
  assert.deepEqual(jsonBody(mock.last), { message: 'Hi' });
  await client.agents.chat('a1', 'And then?', 's1');
  assert.deepEqual(jsonBody(mock.last), { message: 'And then?', session_id: 's1' });
});

test('agents.sessions, sessionMessages, models', async () => {
  const { client, mock } = makeClient([json(200, { items: [] })]);
  await client.agents.sessions('a1');
  assert.deepEqual(at(mock.last), ['GET', '/agents/a1/sessions']);
  await client.agents.sessionMessages('s1');
  assert.deepEqual(at(mock.last), ['GET', '/agents/sessions/s1/messages']);
  await client.agents.models();
  assert.deepEqual(at(mock.last), ['GET', '/agents/models']);
});

test('ids are escaped and empty ids rejected', async () => {
  const { client, mock } = makeClient([json(200, AGENT)]);
  await client.agents.get('a/../b');
  assert.equal(mock.last.url.pathname, '/api/v1/agents/a%2F..%2Fb');
  assert.throws(() => client.agents.get(''), TypeError);
});

// ── knowledge ─────────────────────────────────────────────────────────────

test('knowledge list/get/create/delete', async () => {
  const { client, mock } = makeClient([json(200, { items: [] })]);
  await client.knowledge.list();
  assert.deepEqual(at(mock.last), ['GET', '/agents/knowledge']);
  await client.knowledge.get('kb1');
  assert.deepEqual(at(mock.last), ['GET', '/agents/knowledge/kb1']);
  await client.knowledge.create('Docs', 'Product docs');
  assert.deepEqual(at(mock.last), ['POST', '/agents/knowledge']);
  assert.deepEqual(jsonBody(mock.last), { name: 'Docs', description: 'Product docs' });
  await client.knowledge.create('Docs');
  assert.deepEqual(jsonBody(mock.last), { name: 'Docs' });
  await client.knowledge.delete('kb1');
  assert.deepEqual(at(mock.last), ['DELETE', '/agents/knowledge/kb1']);
});

test('knowledge sources: list, addText, addUrl, deleteSource', async () => {
  const { client, mock } = makeClient([json(202, { id: 's1', status: 'processing' })]);
  await client.knowledge.sources('kb1');
  assert.deepEqual(at(mock.last), ['GET', '/agents/knowledge/kb1/sources']);
  await client.knowledge.addText('kb1', 'FAQ', 'Q: ... A: ...');
  assert.deepEqual(at(mock.last), ['POST', '/agents/knowledge/kb1/sources/text']);
  assert.deepEqual(jsonBody(mock.last), { title: 'FAQ', text: 'Q: ... A: ...' });
  await client.knowledge.addUrl('kb1', 'https://example.com/faq');
  assert.deepEqual(at(mock.last), ['POST', '/agents/knowledge/kb1/sources/url']);
  assert.deepEqual(jsonBody(mock.last), { url: 'https://example.com/faq' });
  await client.knowledge.deleteSource('kb1', 's1');
  assert.deepEqual(at(mock.last), ['DELETE', '/agents/knowledge/kb1/sources/s1']);
});

test('knowledge.search', async () => {
  const { client, mock } = makeClient([json(200, { items: [] })]);
  await client.knowledge.search('kb1', 'refund policy', 3);
  assert.deepEqual(at(mock.last), ['POST', '/agents/knowledge/kb1/search']);
  assert.deepEqual(jsonBody(mock.last), { query: 'refund policy', top_k: 3 });
  await client.knowledge.search('kb1', 'x');
  assert.equal(jsonBody(mock.last).top_k, 5);
});

test('knowledge.uploadFile from a path', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vm-sdk-'));
  const file = join(dir, 'handbook.pdf');
  await writeFile(file, '%PDF-1.4 fake');
  const { client, mock } = makeClient([json(202, { id: 's1', status: 'processing' })]);
  const out = await client.knowledge.uploadFile('kb1', file);
  assert.equal(out.status, 'processing');
  assert.deepEqual(at(mock.last), ['POST', '/agents/knowledge/kb1/sources/file']);
  const part = mock.last.body.get('file');
  assert.equal(part.name, 'handbook.pdf');
  assert.equal(part.type, 'application/pdf');
  assert.equal(await part.text(), '%PDF-1.4 fake');
});

test('knowledge.uploadFile from bytes, Blob/File and {data, filename}', async () => {
  const { client, mock } = makeClient([json(202, { id: 's1' })]);
  await client.knowledge.uploadFile('kb1', Buffer.from('plain'), { filename: 'notes.txt' });
  let part = mock.last.body.get('file');
  assert.equal(part.name, 'notes.txt');
  assert.equal(part.type, 'text/plain');
  const FileCtor = globalThis.File ?? (await import('node:buffer')).File; // global from Node 20
  await client.knowledge.uploadFile('kb1', new FileCtor(['a,b'], 'data.csv', { type: 'text/csv' }));
  part = mock.last.body.get('file');
  assert.equal(part.name, 'data.csv');
  assert.equal(part.type, 'text/csv');
  await client.knowledge.uploadFile('kb1', { data: new TextEncoder().encode('# hi'), filename: 'x.md', contentType: 'text/markdown' });
  part = mock.last.body.get('file');
  assert.equal(part.name, 'x.md');
  assert.equal(part.type, 'text/markdown');
});

// ── speech ────────────────────────────────────────────────────────────────

test('textToSpeech.create returns audio bytes and header metadata', async () => {
  const audio = new Response(new TextEncoder().encode('ID3fakeaudio'), {
    headers: {
      'content-type': 'audio/mp3',
      'x-audio-url': 'https://storage.example/a.mp3',
      'x-audio-duration': '1.25',
      'x-history-entry-id': 'h1',
    },
  });
  const { client, mock } = makeClient([audio]);
  const out = await client.textToSpeech.create('Hello', { voice: 'alloy', provider: 'openai', saveToHistory: true });
  assert.deepEqual(at(mock.last), ['POST', '/text-to-speech/']);
  assert.deepEqual(jsonBody(mock.last), {
    text: 'Hello',
    voice: 'alloy',
    format: 'mp3',
    provider: 'openai',
    save_to_history: true,
  });
  assert.ok(out.audio instanceof Uint8Array);
  assert.equal(new TextDecoder().decode(out.audio), 'ID3fakeaudio');
  assert.equal(out.contentType, 'audio/mp3');
  assert.equal(out.audioUrl, 'https://storage.example/a.mp3');
  assert.equal(out.duration, 1.25);
  assert.equal(out.historyEntryId, 'h1');
});

test('textToSpeech.create: empty headers become null', async () => {
  const { client } = makeClient([
    new Response(new Uint8Array([1]), { headers: { 'content-type': 'audio/wav', 'x-audio-url': '', 'x-history-entry-id': '' } }),
  ]);
  const out = await client.textToSpeech.create('Hi', { format: 'wav' });
  assert.equal(out.audioUrl, null);
  assert.equal(out.historyEntryId, null);
  assert.equal(out.duration, null);
});

test('textToSpeech.create: errors are mapped (402)', async () => {
  const { client } = makeClient([json(402, { detail: 'Insufficient credits. Need 2 credits.' })]);
  await assert.rejects(client.textToSpeech.create('Hi'), { name: 'InsufficientCreditsError' });
});

test('speechToText.transcribe sends multipart file + fields', async () => {
  const result = { text: 'hello world', language: 'en', confidence: 0.9 };
  const { client, mock } = makeClient([json(200, result)]);
  const out = await client.speechToText.transcribe(new Uint8Array([1, 2, 3]), {
    filename: 'clip.wav',
    language: 'en',
    includeTimestamps: true,
    saveToHistory: false,
  });
  assert.equal(out.text, 'hello world');
  assert.deepEqual(at(mock.last), ['POST', '/speech-to-text/transcribe']);
  const form = mock.last.body;
  assert.equal(form.get('file').name, 'clip.wav');
  assert.equal(form.get('file').type, 'audio/wav');
  assert.equal(form.get('language'), 'en');
  assert.equal(form.get('include_timestamps'), 'true');
  assert.equal(form.get('save_to_history'), 'false');
  assert.equal(form.has('provider'), false);
});

// ── credits ───────────────────────────────────────────────────────────────

test('credits.balance', async () => {
  const { client, mock } = makeClient([json(200, { total_available: 120 })]);
  assert.equal((await client.credits.balance()).total_available, 120);
  assert.equal(mock.last.method, 'GET');
  assert.equal(mock.last.url.href, `${BASE}/credits/balance`);
});
