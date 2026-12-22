# VoiceMint Node.js SDK

Official TypeScript/JavaScript client for the VoiceMint public API, covering
every app in the product: **Voice Lab** (text to speech, speech to text,
voice cloning, voice changer and effects, voice isolation, translation and
dubbing, audio tools), **Music** (tracks and songs), **Video**, **Image**,
**Meet** and **Agents** (agents, knowledge bases, phone calls and numbers,
campaigns, live-voice tokens) — and any other endpoint through
`client.request(...)`. [API-COVERAGE.md](API-COVERAGE.md) lists every
endpoint a key can call and the method that wraps it. Also ships the
`voicemint` command-line tool.

- Node 18+, **zero runtime dependencies** (uses the global `fetch`)
- ESM with bundled TypeScript types
- Typed errors, automatic retries on rate limits and transient failures

## Install

```bash
npm install @voicemint/sdk
```

The package is [`@voicemint/sdk` on npm](https://www.npmjs.com/package/@voicemint/sdk).
To build a tarball from source instead:

```bash
git clone https://github.com/alphaaiservice/voicemint-node.git
cd voicemint-node
npm ci               # also builds dist/
npm pack             # -> voicemint-sdk-<version>.tgz
npm install /path/to/voicemint-sdk-<version>.tgz   # in your project
```

## Authentication

Create a secret key in the VoiceMint web app: **Settings → Developers → create
an app → New secret key**. It looks like `vm_sk_live_…` (or `vm_sk_test_…`)
and is shown once.

```bash
export VOICEMINT_API_KEY=vm_sk_live_...
```

```ts
import { VoiceMint } from '@voicemint/sdk';

const client = new VoiceMint();                              // reads VOICEMINT_API_KEY
const client2 = new VoiceMint({ apiKey: 'vm_sk_live_...' });
```

Requests run as the key's owner: the same agents, files, history and credits
as in the web app, limited to the products the key was given
(`agents`, `meet`, `media`, read-only or read/write).

> **Keep the key on your server.** A secret key can spend your credits. Never
> put it in a browser bundle, a mobile app, or a public repository. Call
> VoiceMint from your backend and pass only results to your front end. If a
> key leaks, revoke it under Settings → Developers; it stops working at once.

### Options

| option | default | |
|---|---|---|
| `apiKey` | `process.env.VOICEMINT_API_KEY` | secret key |
| `baseUrl` | `process.env.VOICEMINT_BASE_URL` or `https://api.voicemint.io/api/v1` | override for a test environment |
| `timeoutMs` | `60000` | per attempt, body included |
| `maxRetries` | `2` | see [Retries](#retries) |
| `defaultHeaders` | — | extra headers on every request |
| `fetch` | global `fetch` | custom fetch (proxies, tests) |

Every request sends `Authorization: Bearer <key>` and
`User-Agent: voicemint-node/<version>`.

## Examples

Response objects keep the API's field names (`session_id`, `total_available`…).

### Chat with an agent

```ts
const first = await client.agents.chat('AGENT_ID', 'Hi! What are your opening hours?');
console.log(first.reply);     // the agent's answer
console.log(first.sources);   // knowledge-base passages it used

// continue the same conversation
const next = await client.agents.chat('AGENT_ID', 'And on Sundays?', first.session_id);
```

Manage agents:

```ts
const agent = await client.agents.create({
  name: 'Support bot',
  instructions: 'You answer customer questions briefly.',
  llm: { provider: 'openai', model: 'gpt-6.1-terra', temperature: 0.3 },
  knowledge_base_ids: ['KB_ID'],
  status: 'active',
});
await client.agents.models();                                // valid llm provider/model ids
await client.agents.update(agent.id, { greeting: 'Hello! How can I help?' });
const page = await client.agents.list({ limit: 20, q: 'support' });  // { items, total }
await client.agents.sessions(agent.id);                      // { items }
await client.agents.sessionMessages('SESSION_ID');           // { items }
await client.agents.delete(agent.id);
```

### Upload a file to a knowledge base

```ts
const kb = await client.knowledge.create('Product docs');
const source = await client.knowledge.uploadFile(kb.id, './handbook.pdf'); // path, Buffer, Blob/File
console.log(source.status); // "processing" — ingestion runs in the background

await client.knowledge.addText(kb.id, 'FAQ', 'Refunds within 30 days.');
await client.knowledge.addUrl(kb.id, 'https://example.com/pricing');
const { items: sources } = await client.knowledge.sources(kb.id);  // poll until "ready"
const { items: hits } = await client.knowledge.search(kb.id, 'refund policy', 3);
```

Files are limited to 25 MB. Pass `{ filename, contentType }` as the third
argument when uploading raw bytes.

### Text to speech, saved to a file

```ts
import { writeFile } from 'node:fs/promises';

const speech = await client.textToSpeech.create('Thanks for calling VoiceMint!', {
  voice: 'alloy',      // OpenAI voice; or provider: 'gemini', voice: 'Kore'
  format: 'mp3',       // mp3 | wav | ogg
  speed: 1.0,
});
await writeFile('greeting.mp3', speech.audio);
console.log(speech.contentType, speech.audio.byteLength);
```

`create` resolves to `{ audio: Uint8Array, contentType, audioUrl, duration,
historyEntryId }`; `audioUrl`/`historyEntryId` are set when
`saveToHistory: true`.

### Speech to text

```ts
const result = await client.speechToText.transcribe('./call.mp3', { language: 'en' });
console.log(result.text, result.confidence);
```

### Credits

```ts
const { total_available } = await client.credits.balance();
```

### Phone calls

> Placing calls needs at least one phone number on the account and
> `agents.write`. Methods and options marked † are **available after the
> phone release** (MR !116 / !118 / !121): older servers ignore them.

```ts
const placed = await client.calls.create({
  agent_id: 'AGENT_ID',
  to: '+919876543210',               // E.164
  from_number_id: 'NUMBER_ID',       // optional: default number otherwise
  variables: { name: 'Asha', order_id: 'A-77' },  // † fills {name}, {order_id} in the prompt
});
const call = await client.calls.wait(placed.call_id, { timeoutMs: 10 * 60_000 });
console.log(call.status, call.duration_sec, call.transcript);

await client.calls.get('CALL_ID');
await client.calls.list({ agent_id: 'AGENT_ID', status: 'ended', date_from: '2026-12-01' });
```

`calls.wait` polls `GET /agents/calls/{id}` (every 3 s by default) until the
status is `ended`, `failed`, `busy`, `no_answer` or `canceled`, and throws
`WaitTimeoutError` (with `.last`) when it runs out of time. Calls are
rate-limited per account (429 → `RateLimitError`, retried automatically).

### Phone numbers

```ts
await client.telephony.providers();         // { items: [{ id, can_search, can_buy, … }], purchase_enabled }
await client.numbers.list();                // your numbers
const found = await client.numbers.search({ country: 'US', kind: 'Local', contains: '415', provider: 'twilio' });
const num = await client.numbers.buy({ number: '+14155550100', provider: 'twilio', agent_id: 'AGENT_ID' });
await client.numbers.assign(num.id, 'OTHER_AGENT_ID');   // or null to unassign
await client.numbers.release(num.id);
```

`search` and `buy` answer 403 unless number purchase is enabled for the
platform (`purchase_enabled`). Buying spends real money on the platform's
provider account.

### Campaigns

```ts
const campaign = await client.campaigns.create('contacts.csv', {   // path, Blob, bytes or { data, filename }
  name: 'Renewals',
  agent_id: 'AGENT_ID',
  concurrency: 3,
  window: { timezone: 'Asia/Kolkata', start: '10:00', end: '18:00', days: [0, 1, 2, 3, 4] },
  retry: { max_attempts: 2, delay_minutes: 30 },
});
await client.campaigns.action(campaign.id, 'start');   // start | pause | resume | cancel
await client.campaigns.get(campaign.id);
await client.campaigns.list({ status: 'running' });
await client.campaigns.contacts(campaign.id, { status: 'failed' });
```

`campaigns.preview(file)` validates a CSV without saving it. CSV columns
become `{variables}` in the agent's prompt.

### Live voice tokens (for browsers and the widget)

A browser must never see your secret key. Your server mints a single-use,
60-second live-session token and hands it to the page — this is the token
endpoint the [`@voicemint/widget`](../widget/README.md) calls:

```ts
// e.g. an Express route
app.post('/voicemint-token', async (req, res) => {
  const session = await client.liveSessions.create(req.body.agent_id, {
    variables: { name: req.user.firstName },   // †
  });
  res.json(session);   // { ws_url, token, expires_at, expires_in, subprotocol }
});
```

Check that the signed-in user may talk to that agent before minting.

### Voice Lab: cloned voices

```ts
import { writeFile } from 'node:fs/promises';

const voice = await client.voices.clone('my-voice.wav', { name: 'Asha', description: 'warm, Hindi' });
const speech = await client.voices.speak(voice.voice_id, 'Namaste! Welcome back.');
await writeFile('asha.mp3', speech.audio);

await client.voices.list({ status: 'completed' });
await client.voices.catalog(); // premade voices by category
```

### Voice Lab: translation and dubbing

```ts
const { translated_text } = await client.translation.text('Your order has shipped', 'hi');

const dubbed = await client.translation.audio('support-call.mp3', 'es', { source_language: 'en' });
await writeFile('support-call.es.mp3', dubbed.audio);

const job = await client.translation.createAudioJob('lecture.mp3', 'ta');
await client.translation.waitJob(job.job_id); // polls with backoff
const result = await client.translation.jobResult(job.job_id);

const wav = await client.translation.dub('promo.mp3', 'hi', 'en');
```

### Voice Lab: voice changer, isolation and audio tools

```ts
const robot = await client.audio.applyEffects('me.wav', ['robot', { type: 'pitch_shift', parameters: { semitones: 4 } }]);
await writeFile('me.robot.wav', robot.audio);

const iso = await client.audio.isolate('song.mp3', 'vocals'); // vocals | instrumental | karaoke | stems | drums_bass
const done = await client.audio.waitJob(iso.jobId);
for (const track of done.result.tracks) {
  const t = await client.audio.downloadTrack(iso.jobId, track.id);
  await writeFile(`${track.id}.wav`, t.audio);
}

const mp3 = await client.audio.convert('take.wav', 'mp3');
const info = await client.audio.info('take.wav');
```

### Music

```ts
const track = await client.music.generate('ambient', { duration_seconds: 30, mood: 'relaxed' });
await client.jobs.download(track.audio_url, 'ambient.wav');

let song = await client.music.songs.create('a monsoon love song', { language: 'Hindi', genre: 'Bollywood' });
song = await client.music.songs.wait(song.id); // renders take a few minutes
await client.jobs.download(song.audio_url!, 'monsoon.mp3');

await client.music.generateLyria('lofi beats for studying', { variant: 'clip' });
```

### Video and Image

Generations run in the background: start one, then `jobs.wait` and
`jobs.download` (signed storage links are fetched without your key).

```ts
const job = await client.video.generate('a paper boat sailing down a rainy street', { duration: 5, aspect_ratio: '9:16' });
const video = await client.jobs.wait(job.generation_id, { timeoutMs: 900_000 });
await client.jobs.download(video.output_url!, 'boat.mp4');

const img = await client.image.generate('a fox in a misty forest, watercolour', { width: 1024, height: 1024 });
const image = await client.jobs.wait(img.generation_id);
await client.jobs.download(image.output_url!, 'fox.png');

await client.image.edit('upscale_2x', { generation_id: img.generation_id });
const asset = await client.image.upload('logo.png');
await client.image.edit('remove_bg', { asset_id: asset.id });
```

`jobs.wait` rejects with `JobFailedError` when a job fails or is cancelled
and `WaitTimeoutError` when it takes longer than `timeoutMs` (the job keeps
running). Video dubbing projects live under `client.video.dubbing`
(`createProject`, `upload`, `dub`, `download`).

### Meet

Needs a key with `meet` permissions.

```ts
const personas = await client.meet.personas({ search: 'doctor' });
const expert = await client.meet.experts.create({
  category_id: 'health', character_id: '<persona id>', name: 'Dr Rao', expertise: 'Nutrition',
});
const meet = await client.meet.experts.startSession(expert.id);
await client.meet.meets.addSource(meet.id, { url: 'https://example.com/diet-guide' });
const token = await client.meet.meets.createLiveSession(meet.id); // hand this to the browser
```

## Command line

Installing the package also installs the `voicemint` command (reads
`VOICEMINT_API_KEY`). In a project where `@voicemint/sdk` is installed, run it
with `npx voicemint`:

```bash
npx voicemint agents list
npx voicemint tts "Hello from VoiceMint" --voice alloy --out hello.mp3
npx voicemint stt meeting.wav --language en
npx voicemint image generate "a fox in a misty forest" --out fox.png   # waits, then downloads
npx voicemint video generate "a paper boat in the rain" --wait --json
npx voicemint music song "a monsoon love song" --out monsoon.mp3
npx voicemint calls place --agent <agent_id> --to +919876543210 --var name=Asha
npx voicemint campaigns start <campaign_id>
npx voicemint --help
```

Without installing, run it straight from npm with `npx @voicemint/sdk <command>`
(the package has a single `voicemint` bin, so npx runs it), e.g.
`npx @voicemint/sdk agents list`, or install it globally with
`npm install -g @voicemint/sdk` and run `voicemint`.

Placing a call and starting, resuming or cancelling a campaign print a
preview and ask first (`--yes` skips the question; without a terminal the
command stops with exit code 3). `--json` prints the raw response. Exit
codes: 0 ok, 1 API error, 2 usage, 3 not confirmed.

### Any other endpoint

Everything in the API reference is reachable with `request`:

```ts
await client.request('GET', '/text-to-speech/history', { params: { limit: 10 } });
await client.request('POST', '/some/endpoint', { json: { /* ... */ } });
await client.request('POST', '/some/upload', {
  files: { file: { data: bytes, filename: 'a.wav' } },
  form: { name: 'x' },
});
```

It resolves to parsed JSON, a `Uint8Array` for binary bodies, a string for
text, `undefined` for an empty body, or the `Response` with `raw: true`.
Pass `signal` to cancel.

## Errors

Every API error is an `APIError` with `status`, `message` (from the
response's `detail`), `body` (the parsed response) and `headers`.

| status | class |
|---|---|
| 400 | `BadRequestError` |
| 401 | `AuthenticationError` — missing, wrong, revoked or expired key |
| 402 | `InsufficientCreditsError` |
| 403 | `PermissionDeniedError` — route not available to keys, outside the key's permissions, or owner inactive |
| 404 | `NotFoundError` |
| 422 | `ValidationError` — `message` lists the failing fields |
| 429 | `RateLimitError` — `retryAfter` seconds |
| 5xx | `InternalServerError` |
| other | `APIError` |
| no response | `APIConnectionError`, `APITimeoutError` |

All extend `VoiceMintError` (which extends `Error`).

```ts
import { APIError, InsufficientCreditsError, RateLimitError } from '@voicemint/sdk';

try {
  await client.agents.chat(agentId, 'Hi');
} catch (err) {
  if (err instanceof InsufficientCreditsError) notifyBilling();
  else if (err instanceof RateLimitError) scheduleRetry(err.retryAfter);
  else if (err instanceof APIError) console.error(`VoiceMint ${err.status}: ${err.message}`);
  else throw err;
}
```

Keys can never reach `/admin`, `/applications`, `/users`, `/auth`, `/debug`,
`/subscriptions`, and can only read `/credits` (403).

## Retries

- **429**: retried for every method, after the server's `Retry-After`
  (capped at 60 s). The limit is checked before the endpoint runs, so a
  retried POST is never applied twice.
- **5xx and connection errors/timeouts**: retried only for idempotent
  methods (`GET`, `HEAD`, `PUT`, `DELETE`) with exponential backoff and
  jitter (0.5 s, 1 s, 2 s … up to 8 s).
- **POST and PATCH are never retried on 5xx or connection errors**: the
  request may already have run (and spent credits).

`maxRetries: 2` (default) means up to 3 attempts; `maxRetries: 0` disables
retries.

## Development

```bash
npm ci
npm run build
npm test            # node:test against dist/ with a mocked fetch
npm run typecheck   # src + examples
```

See `examples/quickstart.mjs` for an end-to-end script.

## License

MIT, see [LICENSE](LICENSE). Security issues: see [SECURITY.md](SECURITY.md).
