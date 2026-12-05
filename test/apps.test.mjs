// Voice Lab, Music, Video, Image, Meet and jobs (0.3.0): every method against a fetch double.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { JobFailedError, NotFoundError, PermissionDeniedError, WaitTimeoutError } from '../dist/index.js';
import { json, jsonBody, makeClient, path } from './helpers.mjs';

const AUDIO = new Uint8Array([73, 68, 51, 1, 2, 3]);
const audio = (headers = {}) => new Response(AUDIO, { status: 200, headers: { 'content-type': 'audio/mpeg', ...headers } });
const J = (body = { ok: true }) => () => json(200, body);
const A = () => audio();
const at = (call) => [call.method, path(call)];

// [name, call, method, path, reply] — one row per SDK method.
const ROWS = [
  // voices
  ['voices.list', (c) => c.voices.list({ status: 'completed' }), 'GET', '/voice-cloning/voices', J([])],
  ['voices.get', (c) => c.voices.get('v1'), 'GET', '/voice-cloning/voice/v1', J({ id: 'v1' })],
  ['voices.clone', (c) => c.voices.clone(new Uint8Array([1]), { name: 'Asha' }), 'POST', '/voice-cloning/clone', J()],
  ['voices.delete', (c) => c.voices.delete('v1'), 'DELETE', '/voice-cloning/voice/v1', J()],
  ['voices.speak', (c) => c.voices.speak('v1', 'Hi'), 'POST', '/voice-cloning/generate', A],
  ['voices.catalog', (c) => c.voices.catalog(), 'GET', '/voice-profiles/catalog', J()],
  // translation + dubbing
  ['translation.text', (c) => c.translation.text('Hi', 'hi'), 'POST', '/translation/translate-text', J()],
  ['translation.audio', (c) => c.translation.audio(new Uint8Array(2048), 'hi'), 'POST', '/translation/translate-audio', A],
  ['translation.detectLanguage', (c) => c.translation.detectLanguage('Bonjour'), 'POST', '/translation/detect-language', J()],
  ['translation.languages', (c) => c.translation.languages(), 'GET', '/translation/languages', J()],
  ['translation.createAudioJob', (c) => c.translation.createAudioJob(new Uint8Array([1]), 'hi'), 'POST', '/translation/translate-audio-job', J({ job_id: 't1' })],
  ['translation.getJob', (c) => c.translation.getJob('t1'), 'GET', '/translation/job/t1/status', J()],
  ['translation.jobResult', (c) => c.translation.jobResult('t1'), 'GET', '/translation/job/t1/result', J()],
  ['translation.listJobs', (c) => c.translation.listJobs({ limit: 5 }), 'GET', '/translation/jobs', J([])],
  ['translation.deleteJob', (c) => c.translation.deleteJob('t1'), 'DELETE', '/translation/job/t1', J()],
  ['translation.waitJob', (c) => c.translation.waitJob('t1'), 'GET', '/translation/job/t1/status', J({ job_id: 't1', status: 'completed' })],
  ['translation.dub', (c) => c.translation.dub(new Uint8Array([1]), 'hi', 'en'), 'POST', '/dubbing/dub', A],
  // audio
  ['audio.isolate', (c) => c.audio.isolate(new Uint8Array([1]), 'vocals', { filename: 'a.wav' }), 'POST', '/audio-processing/isolate', J({ jobId: 'j1' })],
  ['audio.getJob', (c) => c.audio.getJob('j1'), 'GET', '/audio-processing/jobs/j1', J()],
  ['audio.cancelJob', (c) => c.audio.cancelJob('j1'), 'DELETE', '/audio-processing/jobs/j1', J()],
  ['audio.waitJob', (c) => c.audio.waitJob('j1'), 'GET', '/audio-processing/jobs/j1', J({ jobId: 'j1', status: 'completed' })],
  ['audio.downloadTrack', (c) => c.audio.downloadTrack('j1', 'vocals'), 'GET', '/audio-processing/jobs/j1/tracks/vocals', A],
  ['audio.isolationPresets', (c) => c.audio.isolationPresets(), 'GET', '/audio-processing/isolation-presets', J()],
  ['audio.effects', (c) => c.audio.effects(), 'GET', '/voice-effects/effects', J()],
  ['audio.applyEffects', (c) => c.audio.applyEffects(new Uint8Array([1]), ['robot']), 'POST', '/voice-effects/apply', A],
  ['audio.process', (c) => c.audio.process(new Uint8Array([1]), { normalize: true }), 'POST', '/audio-processing/process', A],
  ['audio.convert', (c) => c.audio.convert(new Uint8Array([1]), 'mp3'), 'POST', '/audio-processing/convert', A],
  ['audio.info', (c) => c.audio.info(new Uint8Array([1])), 'POST', '/audio-processing/info', J()],
  ['audio.formats', (c) => c.audio.formats(), 'GET', '/audio-processing/formats', J()],
  // music
  ['music.generate', (c) => c.music.generate('ambient'), 'POST', '/music-generation/generate', J()],
  ['music.generateLyria', (c) => c.music.generateLyria('lofi'), 'POST', '/music/lyria3/generate', J()],
  ['music.history', (c) => c.music.history({ limit: 3 }), 'GET', '/music-generation/music-history', J()],
  ['music.getHistoryEntry', (c) => c.music.getHistoryEntry('h1'), 'GET', '/music-generation/music-history/h1', J()],
  ['music.deleteHistoryEntry', (c) => c.music.deleteHistoryEntry('h1'), 'DELETE', '/music-generation/music-history/h1', J()],
  ['music.songs.create', (c) => c.music.songs.create('a monsoon song'), 'POST', '/music/songs', J()],
  ['music.songs.list', (c) => c.music.songs.list({ limit: 2 }), 'GET', '/music/songs', J([])],
  ['music.songs.get', (c) => c.music.songs.get(7), 'GET', '/music/songs/7', J({ id: 7 })],
  ['music.songs.delete', (c) => c.music.songs.delete(7), 'DELETE', '/music/songs/7', J()],
  ['music.songs.job', (c) => c.music.songs.job(7, 'mj1'), 'GET', '/music/songs/7/jobs/mj1', J()],
  ['music.songs.wait', (c) => c.music.songs.wait(7, { jobId: 'mj1' }), 'GET', '/music/songs/7', J({ id: 7, status: 'completed' })],
  // video
  ['video.generate', (c) => c.video.generate('a cat'), 'POST', '/generate/video', J({ generation_id: 'g1' })],
  ['video.models', (c) => c.video.models(), 'GET', '/ai-models/video', J()],
  ['video.createExtended', (c) => c.video.createExtended('a trip'), 'POST', '/generate/extended/video', J()],
  ['video.extendedStatus', (c) => c.video.extendedStatus('w1'), 'GET', '/generate/extended/w1/status', J()],
  ['video.dubbing.createProject', (c) => c.video.dubbing.createProject('Promo'), 'POST', '/video-dubbing/projects', J()],
  ['video.dubbing.listProjects', (c) => c.video.dubbing.listProjects(), 'GET', '/video-dubbing/projects', J([])],
  ['video.dubbing.getProject', (c) => c.video.dubbing.getProject('p1'), 'GET', '/video-dubbing/projects/p1', J()],
  ['video.dubbing.deleteProject', (c) => c.video.dubbing.deleteProject('p1'), 'DELETE', '/video-dubbing/projects/p1', J()],
  ['video.dubbing.upload', (c) => c.video.dubbing.upload('p1', new Uint8Array([1])), 'POST', '/video-dubbing/projects/p1/upload', J()],
  ['video.dubbing.dub', (c) => c.video.dubbing.dub('p1', 'hi'), 'POST', '/video-dubbing/projects/p1/dub', J()],
  ['video.dubbing.download', (c) => c.video.dubbing.download('p1', 'hi'), 'GET', '/video-dubbing/projects/p1/download/hi', A],
  // image
  ['image.generate', (c) => c.image.generate('a fox'), 'POST', '/generate/image', J({ generation_id: 'g2' })],
  ['image.edit', (c) => c.image.edit('remove_bg', { asset_id: 'as1' }), 'POST', '/generate/image-tool', J()],
  ['image.upload', (c) => c.image.upload(new Uint8Array([1])), 'POST', '/assets/upload', J({ id: 'as1' })],
  ['image.models', (c) => c.image.models(), 'GET', '/ai-models/image', J()],
  // jobs
  ['jobs.get', (c) => c.jobs.get('g1'), 'GET', '/generate/g1', J()],
  ['jobs.status', (c) => c.jobs.status('g1'), 'GET', '/generate/g1/status', J()],
  ['jobs.list', (c) => c.jobs.list({ generation_type: 'video' }), 'GET', '/generate/', J()],
  ['jobs.cancel', (c) => c.jobs.cancel('g1'), 'POST', '/generate/g1/cancel', J()],
  ['jobs.retry', (c) => c.jobs.retry('g1'), 'POST', '/generate/g1/retry', J()],
  ['jobs.delete', (c) => c.jobs.delete('g1'), 'DELETE', '/generate/g1', J()],
  ['jobs.wait', (c) => c.jobs.wait('g1'), 'GET', '/generate/g1/status', J({ generation_id: 'g1', status: 'completed' })],
  ['jobs.download', (c) => c.jobs.download('/api/v1/files/audio/s1'), 'GET', '/files/audio/s1', A],
  // meet
  ['meet.personas', (c) => c.meet.personas({ search: 'doc' }), 'GET', '/meet/personas', J()],
  ['meet.categories', (c) => c.meet.categories(), 'GET', '/meet/categories', J()],
  ['meet.experts.list', (c) => c.meet.experts.list(), 'GET', '/meet/experts', J()],
  ['meet.experts.get', (c) => c.meet.experts.get('e1'), 'GET', '/meet/experts/e1', J()],
  ['meet.experts.create', (c) => c.meet.experts.create({ category_id: 'c1', character_id: 'ch1', name: 'Dr A', expertise: 'Cardiology' }), 'POST', '/meet/experts', J()],
  ['meet.experts.update', (c) => c.meet.experts.update('e1', { name: 'Dr B' }), 'PUT', '/meet/experts/e1', J()],
  ['meet.experts.delete', (c) => c.meet.experts.delete('e1'), 'DELETE', '/meet/experts/e1', J()],
  ['meet.experts.startSession', (c) => c.meet.experts.startSession('e1'), 'POST', '/meet/experts/e1/sessions', J({ id: 5 })],
  ['meet.experts.sessions', (c) => c.meet.experts.sessions('e1'), 'GET', '/meet/experts/e1/sessions', J()],
  ['meet.meets.list', (c) => c.meet.meets.list(), 'GET', '/meet/meets', J()],
  ['meet.meets.create', (c) => c.meet.meets.create('ch1', { topic: 'Diet' }), 'POST', '/meet/meets', J()],
  ['meet.meets.get', (c) => c.meet.meets.get(5), 'GET', '/meet/meets/5', J()],
  ['meet.meets.update', (c) => c.meet.meets.update(5, { title: 'T' }), 'PUT', '/meet/meets/5', J()],
  ['meet.meets.delete', (c) => c.meet.meets.delete(5), 'DELETE', '/meet/meets/5', J()],
  ['meet.meets.end', (c) => c.meet.meets.end(5), 'POST', '/meet/meets/5/end', J()],
  ['meet.meets.claims', (c) => c.meet.meets.claims(5), 'GET', '/meet/meets/5/claims', J()],
  ['meet.meets.addSource', (c) => c.meet.meets.addSource(5, { url: 'https://example.com' }), 'POST', '/meet/meets/5/sources', J()],
  ['meet.meets.removeSource', (c) => c.meet.meets.removeSource(5, 'src_1'), 'DELETE', '/meet/meets/5/sources/src_1', J()],
  ['meet.meets.setQuestions', (c) => c.meet.meets.setQuestions(5, ['Why?']), 'PUT', '/meet/meets/5/questions', J()],
  ['meet.meets.createLiveSession', (c) => c.meet.meets.createLiveSession(5), 'POST', '/meet/meets/5/live-sessions', J({ token: 't' })],
];

for (const [name, call, method, expected, reply] of ROWS) {
  test(`route: ${name}`, async () => {
    const { client, mock } = makeClient([reply]);
    await call(client);
    assert.deepEqual(at(mock.last), [method, expected]);
    assert.match(mock.last.headers.authorization, /^Bearer vm_sk_/);
  });
}

test('the route table covers every public method', () => {
  const { client } = makeClient();
  const found = new Set();
  const walk = (prefix, res) => {
    let proto = Object.getPrototypeOf(res);
    while (proto && proto !== Object.prototype) {
      for (const key of Object.getOwnPropertyNames(proto)) {
        if (key !== 'constructor' && typeof res[key] === 'function') found.add(`${prefix}.${key}`);
      }
      proto = Object.getPrototypeOf(proto);
    }
    for (const [key, value] of Object.entries(res)) {
      if (key !== 'client' && value && typeof value === 'object' && 'client' in value) walk(`${prefix}.${key}`, value);
    }
  };
  for (const attr of ['voices', 'translation', 'audio', 'music', 'video', 'image', 'jobs', 'meet']) walk(attr, client[attr]);
  assert.deepEqual([...found].sort(), ROWS.map((r) => r[0]).sort());
});

// ── request bodies ────────────────────────────────────────────────────────

const fields = (form) => Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string'));

test('voices.clone sends multipart with the file and fields', async () => {
  const { client, mock } = makeClient([json(200, { voice_id: 'v9' })]);
  const out = await client.voices.clone(new Uint8Array([82, 73]), {
    name: 'Asha', description: 'warm', metadata: { lang: 'hi' }, filename: 'asha.wav',
  });
  assert.equal(out.voice_id, 'v9');
  const form = mock.last.body;
  assert.ok(form instanceof FormData);
  assert.deepEqual(fields(form), { voice_name: 'Asha', description: 'warm', metadata: '{"lang":"hi"}' });
  assert.equal(form.get('file').name, 'asha.wav');
});

test('voices.speak resolves to audio', async () => {
  const { client, mock } = makeClient([audio()]);
  const out = await client.voices.speak('v1', 'Namaste', { speed: 1.2 });
  assert.deepEqual(out.audio, AUDIO);
  assert.deepEqual(jsonBody(mock.last), { text: 'Namaste', voice_clone_id: 'v1', speed: 1.2 });
});

test('translation: text body, audio/dub query params', async () => {
  const { client, mock } = makeClient([json(200, { translated_text: 'x' }), audio(), audio()]);
  await client.translation.text('Hello', 'hi', { glossary: { VoiceMint: 'VoiceMint' } });
  assert.deepEqual(jsonBody(mock.last), { text: 'Hello', target_language: 'hi', glossary: { VoiceMint: 'VoiceMint' } });
  await client.translation.audio(new Uint8Array(2048), 'hi', { source_language: 'en', preserve_voice: true, filename: 'in.mp3' });
  assert.deepEqual(Object.fromEntries(mock.last.url.searchParams), { target_language: 'hi', source_language: 'en', preserve_voice: 'true' });
  assert.equal(mock.last.body.get('file').name, 'in.mp3');
  await client.translation.dub(new Uint8Array([1]), 'hi', 'en', { voice: 'nova' });
  assert.deepEqual(Object.fromEntries(mock.last.url.searchParams), { source_language: 'en', target_language: 'hi', voice: 'nova' });
});

test('translation.waitJob polls with backoff', async () => {
  const { client, mock, sleeps } = makeClient([
    json(200, { job_id: 't1', status: 'processing' }),
    json(200, { job_id: 't1', status: 'completed' }),
  ]);
  const job = await client.translation.waitJob('t1');
  assert.equal(job.status, 'completed');
  assert.equal(mock.calls.length, 2);
  assert.deepEqual(sleeps, [2000]);
});

test('audio.isolate form and applyEffects effect list', async () => {
  const { client, mock } = makeClient([json(200, { jobId: 'j1' }), audio({ 'x-history-id': 'h1' })]);
  await client.audio.isolate(new Uint8Array([1]), 'karaoke', { options: { quality: 'high' }, title: 'Song', filename: 's.mp3' });
  assert.deepEqual(fields(mock.last.body), { preset: 'karaoke', options: '{"quality":"high"}', title: 'Song' });
  const out = await client.audio.applyEffects(new Uint8Array([1]), ['robot', { type: 'pitch_shift', parameters: { semitones: 3 } }], { save_to_history: false });
  assert.equal(out.headers['x-history-id'], 'h1');
  assert.deepEqual(JSON.parse(mock.last.body.get('effects')), [
    { type: 'robot', parameters: {} },
    { type: 'pitch_shift', parameters: { semitones: 3 } },
  ]);
  assert.equal(mock.last.body.get('save_to_history'), 'false');
});

test('audio.process / convert send JSON options', async () => {
  const { client, mock } = makeClient([audio()]);
  await client.audio.process(new Uint8Array([1]), { normalize: true, format: 'mp3' }, { filename: 'v.wav' });
  assert.deepEqual(JSON.parse(mock.last.body.get('processing_options')), { normalize: true, format: 'mp3' });
  await client.audio.convert(new Uint8Array([1]), 'flac', { options: { sample_rate: 44100 } });
  assert.deepEqual(fields(mock.last.body), { output_format: 'flac', options: '{"sample_rate":44100}' });
});

test('audio.waitJob throws JobFailedError on failure', async () => {
  const { client } = makeClient([json(200, { jobId: 'j1', status: 'failed', message: 'bad audio' })]);
  await assert.rejects(client.audio.waitJob('j1'), (err) => err instanceof JobFailedError && /bad audio/.test(err.message) && err.job.status === 'failed');
});

test('music.generate JSON and generateLyria form', async () => {
  const { client, mock } = makeClient([json(200, { track_id: 't1' })]);
  await client.music.generate('jazz', { duration_seconds: 20, mood: 'relaxed', instruments: ['piano'] });
  assert.deepEqual(jsonBody(mock.last), { style: 'jazz', duration_seconds: 20, mood: 'relaxed', instruments: ['piano'] });
  await client.music.generateLyria('lofi beats', { variant: 'pro', instrumental_only: true });
  assert.deepEqual(fields(mock.last.body), { prompt: 'lofi beats', variant: 'pro', instrumental_only: 'true' });
});

test('music.songs.wait reads the job id then polls', async () => {
  const { client, mock, sleeps } = makeClient([
    json(200, { id: 7, status: 'generating_music', music_job_id: 'mj1' }),
    json(200, { status: 'processing', audio_url: null }),
    json(200, { status: 'completed', audio_url: 'https://cdn.example/s.mp3' }),
    json(200, { id: 7, status: 'completed' }),
  ]);
  const song = await client.music.songs.wait(7);
  assert.equal(song.status, 'completed');
  assert.deepEqual(mock.calls.map(path), ['/music/songs/7', '/music/songs/7/jobs/mj1', '/music/songs/7/jobs/mj1', '/music/songs/7']);
  assert.deepEqual(sleeps, [5000]);
});

test('video / image bodies and image.edit validation', async () => {
  const { client, mock } = makeClient([json(200, { generation_id: 'g1', status: 'pending' })]);
  await client.video.generate('a cat surfing', { duration: 8, aspect_ratio: '9:16', enhance_prompt: true });
  assert.deepEqual(jsonBody(mock.last), { prompt: 'a cat surfing', duration: 8, aspect_ratio: '9:16', enhance_prompt: true });
  await client.image.generate('a fox', { width: 512, height: 768, num_outputs: 2 });
  assert.deepEqual(jsonBody(mock.last), { prompt: 'a fox', width: 512, height: 768, num_outputs: 2 });
  await client.image.edit('upscale_2x', { generation_id: 'g1', parameters: { face: true } });
  assert.deepEqual(jsonBody(mock.last), { tool: 'upscale_2x', generation_id: 'g1', parameters: { face: true } });
  const before = mock.calls.length;
  await assert.rejects(client.image.edit('remove_bg', {}), TypeError);
  await assert.rejects(client.image.edit('remove_bg', { generation_id: 'g', asset_id: 'a' }), TypeError);
  assert.equal(mock.calls.length, before);
});

test('video.dubbing forms', async () => {
  const { client, mock } = makeClient([json(200, { id: 'p1' })]);
  await client.video.dubbing.createProject('Promo');
  assert.deepEqual(fields(mock.last.body), { title: 'Promo' });
  await client.video.dubbing.dub('p1', 'ta', { voice_id: 'alloy' });
  assert.deepEqual(fields(mock.last.body), { target_language: 'ta', voice_id: 'alloy' });
});

test('jobs.wait backs off, then resolves', async () => {
  const { client, sleeps } = makeClient([
    json(200, { status: 'pending' }),
    json(200, { status: 'processing', progress: 40 }),
    json(200, { status: 'processing', progress: 80 }),
    json(200, { status: 'processing', progress: 90 }),
    json(200, { status: 'completed', output_url: 'https://cdn.example/v.mp4' }),
  ]);
  const out = await client.jobs.wait('g1', { intervalMs: 2000, maxIntervalMs: 4000 });
  assert.match(out.output_url, /v\.mp4$/);
  assert.deepEqual(sleeps, [2000, 3000, 4000, 4000]);
});

test('jobs.wait times out, fails, and passes 404 through', async () => {
  let { client, sleeps } = makeClient([json(200, { status: 'processing' })]);
  await assert.rejects(client.jobs.wait('g1', { timeoutMs: 10_000, intervalMs: 2000, maxIntervalMs: 4000 }), (err) => err instanceof WaitTimeoutError && err.last.status === 'processing');
  assert.ok(sleeps.reduce((a, b) => a + b, 0) <= 10_000);
  for (const state of ['failed', 'cancelled']) {
    ({ client } = makeClient([json(200, { status: state, error_message: 'nsfw' })]));
    await assert.rejects(client.jobs.wait('g1'), JobFailedError);
  }
  ({ client } = makeClient([json(404, { detail: 'Generation not found' })]));
  await assert.rejects(client.jobs.wait('nope'), NotFoundError);
});

test('jobs.download: storage links without the key, API links with it', async () => {
  const { client, mock } = makeClient([
    new Response(new Uint8Array([77, 80, 52]), { status: 200, headers: { 'content-type': 'video/mp4' } }),
    audio(),
    audio(),
    json(403, { detail: 'expired' }),
  ]);
  const dir = await mkdtemp(join(tmpdir(), 'vm-dl-'));
  const target = join(dir, 'v.mp4');
  const bytes = await client.jobs.download('https://storage.example/bucket/v.mp4?sig=1', target);
  assert.deepEqual([...bytes], [77, 80, 52]);
  assert.deepEqual([...(await readFile(target))], [77, 80, 52]);
  assert.equal(mock.last.url.href, 'https://storage.example/bucket/v.mp4?sig=1');
  assert.equal(mock.last.headers.authorization, undefined);
  await client.jobs.download('https://api.example.test/api/v1/music-generation/tracks/t1/download');
  assert.match(mock.last.headers.authorization, /^Bearer /);
  await client.jobs.download('/music-generation/tracks/t1/download');
  assert.equal(path(mock.last), '/music-generation/tracks/t1/download');
  await assert.rejects(client.jobs.download('https://storage.example/x'), PermissionDeniedError);
});

test('meet bodies', async () => {
  const { client, mock } = makeClient([json(200, { id: 5 })]);
  await client.meet.meets.create('ch1', { topic: 'Diet', target_minutes: 10 });
  assert.deepEqual(jsonBody(mock.last), { character_id: 'ch1', topic: 'Diet', target_minutes: 10 });
  await client.meet.meets.setQuestions(5, ['Why?', { id: 'q2', text: 'How?' }]);
  assert.deepEqual(jsonBody(mock.last), { questions: [{ text: 'Why?' }, { id: 'q2', text: 'How?' }] });
  await client.meet.meets.addSource(5, { url: 'https://example.com/a' });
  assert.deepEqual(jsonBody(mock.last), { kind: 'url', url: 'https://example.com/a' });
  await client.meet.meets.addSource(5, { file: new Uint8Array([37]), filename: 'notes.pdf' });
  assert.equal(mock.last.body.get('file').name, 'notes.pdf');
  await assert.rejects(client.meet.meets.addSource(5, {}), TypeError);
});
