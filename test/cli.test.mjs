// The `voicemint` CLI, against a fetch double (no MCP: it calls the SDK directly).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { main, USAGE } from '../dist/cli.js';
import { json, jsonBody, makeClient, path } from './helpers.mjs';

async function cli(replies, argv, answer = null) {
  const { client, mock } = makeClient(replies);
  let out = '';
  let err = '';
  const asked = [];
  const code = await main(argv, {
    client,
    prompt: async (q) => {
      asked.push(q);
      return answer;
    },
    stdout: { write: (s) => (out += s) },
    stderr: { write: (s) => (err += s) },
  });
  return { code, out, err, asked, mock };
}

async function tmp(name, data) {
  const dir = await mkdtemp(join(tmpdir(), 'vm-cli-'));
  const file = join(dir, name);
  if (data !== undefined) await writeFile(file, typeof data === 'string' || data instanceof Uint8Array ? data : JSON.stringify(data));
  return file;
}

test('help, version, unknown command and bad usage', async () => {
  let r = await cli([], []);
  assert.equal(r.code, 2);
  assert.ok(r.err.includes('Usage: voicemint'));
  r = await cli([], ['--help']);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('voicemint tts <text>') && r.out.includes('voicemint video generate'));
  r = await cli([], ['--version']);
  assert.match(r.out, /^voicemint \d+\.\d+\.\d+/);
  r = await cli([], ['frobnicate']);
  assert.equal(r.code, 2);
  r = await cli([], ['agents', 'get']);
  assert.equal(r.code, 2);
  assert.ok(r.err.includes('usage: voicemint agents get <agent_id>'));
  r = await cli([], ['agents', 'list', '--limit', 'ten']);
  assert.equal(r.code, 2);
  assert.ok(!USAGE.includes('mcp'));
});

test('agents list: human and --json', async () => {
  const replies = [json(200, { items: [{ id: 'a1', name: 'EMI bot', status: 'live' }], total: 1 })];
  let r = await cli(replies, ['agents', 'list', '--limit', '5']);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('a1  EMI bot  live') && r.out.includes('(1 shown of 1)'));
  assert.equal(r.mock.last.url.searchParams.get('limit'), '5');
  r = await cli(replies, ['--json', 'agents', 'list']);
  assert.equal(JSON.parse(r.out).total, 1);
});

test('agents create --file', async () => {
  const file = await tmp('agent.json', { name: 'Bot', greeting: 'Hi' });
  const r = await cli([json(201, { id: 'a2', name: 'Bot' })], ['agents', 'create', '--file', file, '--json']);
  assert.equal(r.code, 0);
  assert.equal(JSON.parse(r.out).id, 'a2');
  assert.deepEqual(jsonBody(r.mock.last), { name: 'Bot', greeting: 'Hi' });
});

function routed(routes) {
  return (call) => {
    const key = `${call.method} ${path(call)}`;
    const hit = routes[key];
    if (!hit) return json(404, { detail: `no route ${key}` });
    return Array.isArray(hit) ? json(hit[0], hit[1]) : json(200, hit);
  };
}

const CALL_ROUTES = {
  'GET /agents/a1': { id: 'a1', name: 'EMI bot' },
  'GET /credits/balance': { total_available: 900 },
  'POST /agents/calls': [201, { call_id: 'c9', status: 'ringing' }],
};

test('calls place previews, asks, and runs on yes', async () => {
  const r = await cli([routed(CALL_ROUTES)], ['calls', 'place', '--agent', 'a1', '--to', '+919876543210', '--var', 'name=Asha'], 'y');
  assert.equal(r.code, 0);
  assert.equal(r.asked.length, 1);
  assert.ok(r.err.includes("agent 'EMI bot'") && r.err.includes('"credits_available": 900'));
  assert.deepEqual(jsonBody(r.mock.last), { agent_id: 'a1', to: '+919876543210', variables: { name: 'Asha' } });
  assert.ok(r.out.includes('c9'));
});

test('calls place: no answer, "n", and --yes', async () => {
  let r = await cli([routed(CALL_ROUTES)], ['calls', 'place', '--agent', 'a1', '--to', '+1'], null);
  assert.equal(r.code, 3);
  assert.ok(r.err.includes('pass --yes'));
  assert.ok(!r.mock.calls.some((c) => c.method === 'POST'));
  r = await cli([routed(CALL_ROUTES)], ['calls', 'place', '--agent', 'a1', '--to', '+1'], 'n');
  assert.equal(r.code, 3);
  r = await cli([routed(CALL_ROUTES)], ['calls', 'place', '--agent', 'a1', '--to', '+1', '--yes']);
  assert.equal(r.code, 0);
  assert.equal(r.asked.length, 0);
  assert.equal(r.mock.last.method, 'POST');
  r = await cli([routed(CALL_ROUTES)], ['calls', 'place', '--agent', 'a1']);
  assert.equal(r.code, 2);
});

test('campaigns: create from file, start asks, pause does not', async () => {
  const file = await tmp('c.json', { name: 'Dec', agent_id: 'a1', contacts: [{ phone: '+919876543210' }] });
  let r = await cli([json(201, { id: 'k1', status: 'draft' })], ['campaigns', 'create', '--file', file, '--idempotency-key', 'k-1']);
  assert.equal(r.code, 0);
  assert.equal(path(r.mock.last), '/agents/campaigns/json');
  assert.equal(r.mock.last.headers['idempotency-key'], 'k-1');
  assert.deepEqual(jsonBody(r.mock.last), { name: 'Dec', agent_id: 'a1', contacts: [{ phone: '+919876543210' }] });
  const routes = routed({
    'GET /agents/campaigns/k1': { id: 'k1', name: 'Dec', status: 'draft' },
    'POST /agents/campaigns/k1/start': { id: 'k1', status: 'running' },
    'POST /agents/campaigns/k1/pause': { id: 'k1', status: 'paused' },
  });
  r = await cli([routes], ['campaigns', 'start', 'k1'], 'yes');
  assert.equal(r.code, 0);
  assert.ok(r.err.includes("Start campaign 'Dec' (draft)?"));
  assert.equal(path(r.mock.last), '/agents/campaigns/k1/start');
  r = await cli([routes], ['campaigns', 'pause', 'k1']);
  assert.equal(r.code, 0);
  assert.equal(r.asked.length, 0);
});

test('API errors exit 1 (and print JSON with --json)', async () => {
  const r = await cli([json(404, { detail: 'Agent not found' })], ['agents', 'get', 'nope', '--json']);
  assert.equal(r.code, 1);
  assert.equal(JSON.parse(r.out).error.status, 404);
  assert.ok(r.err.includes('API error 404'));
});

test('tts writes the audio to --out', async () => {
  const target = await tmp('hi.mp3');
  const r = await cli(
    [new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'audio/mpeg' } })],
    ['tts', 'Hello there', '--voice', 'alloy', '--out', target, '--json'],
  );
  assert.equal(r.code, 0);
  assert.deepEqual([...(await readFile(target))], [1, 2, 3]);
  assert.deepEqual(jsonBody(r.mock.last), { text: 'Hello there', voice: 'alloy', format: 'mp3' });
  assert.equal(JSON.parse(r.out).bytes, 3);
  const missing = await cli([], ['tts', 'Hello']);
  assert.equal(missing.code, 2);
});

test('stt, translate, voices, isolate', async () => {
  const audio = await tmp('a.wav', new Uint8Array([1, 2]));
  let r = await cli([json(200, { text: 'hello' })], ['stt', audio, '--language', 'en', '--json']);
  assert.equal(JSON.parse(r.out).text, 'hello');
  assert.equal(path(r.mock.last), '/speech-to-text/transcribe');
  r = await cli([json(200, { translated_text: 'नमस्ते' })], ['translate', 'Hello', '--to', 'hi']);
  assert.equal(r.code, 0);
  assert.deepEqual(jsonBody(r.mock.last), { text: 'Hello', target_language: 'hi' });
  r = await cli([json(200, { voice_id: 'v1' })], ['voices', 'clone', audio, '--name', 'Asha']);
  assert.equal(r.code, 0);
  assert.equal(r.mock.last.body.get('voice_name'), 'Asha');
  r = await cli([json(200, { jobId: 'j1', status: 'pending' }), json(200, { jobId: 'j1', status: 'completed' })], ['isolate', audio, '--wait', '--json']);
  assert.equal(JSON.parse(r.out).status, 'completed');
  assert.equal(path(r.mock.last), '/audio-processing/jobs/j1');
  r = await cli([], ['stt', '/no/such/file.wav']);
  assert.equal(r.code, 2);
});

test('image generate --out waits and downloads without the key', async () => {
  const target = await tmp('fox.png');
  const r = await cli(
    [
      json(200, { generation_id: 'g1', status: 'pending' }),
      json(200, { generation_id: 'g1', status: 'processing' }),
      json(200, { generation_id: 'g1', status: 'completed', output_url: 'https://storage.example/fox.png' }),
      new Response(new Uint8Array([9, 9]), { headers: { 'content-type': 'image/png' } }),
    ],
    ['image', 'generate', 'a fox', '--width', '512', '--out', target, '--json'],
  );
  assert.equal(r.code, 0);
  assert.deepEqual([...(await readFile(target))], [9, 9]);
  assert.equal(r.mock.last.headers.authorization, undefined);
  assert.deepEqual(jsonBody(r.mock.calls[0]), { prompt: 'a fox', width: 512 });
});

test('video generate without --wait returns the job; jobs wait/status', async () => {
  let r = await cli([json(200, { generation_id: 'g2', status: 'pending' })], ['video', 'generate', 'a cat', '--duration', '8', '--json']);
  assert.equal(JSON.parse(r.out).generation_id, 'g2');
  assert.equal(r.mock.calls.length, 1);
  r = await cli([json(200, { status: 'completed', output_url: 'x' })], ['jobs', 'wait', 'g2', '--json']);
  assert.equal(JSON.parse(r.out).status, 'completed');
  r = await cli([json(200, { status: 'failed', error_message: 'nsfw' })], ['jobs', 'wait', 'g2']);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes('nsfw'));
  r = await cli([json(200, { status: 'processing' })], ['jobs', 'status', 'g2', '--json']);
  assert.equal(JSON.parse(r.out).status, 'processing');
});

test('music generate/song and meet commands', async () => {
  let r = await cli([json(200, { track_id: 't1', audio_url: '/music-generation/tracks/t1/download' })], ['music', 'generate', 'ambient', '--duration', '20', '--json']);
  assert.deepEqual(jsonBody(r.mock.last), { style: 'ambient', duration_seconds: 20 });
  r = await cli([json(200, { id: 7, status: 'generating_music', music_job_id: 'mj1' })], ['music', 'song', 'rain', '--json']);
  assert.equal(JSON.parse(r.out).id, 7);
  r = await cli([json(200, { experts: [{ id: 'e1', name: 'Dr A' }] })], ['meet', 'experts', 'list']);
  assert.ok(r.out.includes('e1  Dr A'));
  r = await cli([json(201, { token: 'tok', expires_in: 60 })], ['meet', 'live-session', '5', '--json']);
  assert.equal(path(r.mock.last), '/meet/meets/5/live-sessions');
});

test('credits', async () => {
  const r = await cli([json(200, { total_available: 42 })], ['credits', '--json']);
  assert.equal(JSON.parse(r.out).total_available, 42);
});
