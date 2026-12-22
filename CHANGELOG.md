# Changelog — @voicemint/sdk

## 0.3.3 — 2026-12-22

- README: install with `npm install @voicemint/sdk` from npm, and the `npx`
  forms of the CLI. The previous README said the package was not on npm yet.
  No code changes.

## 0.3.2 — 2026-12-06

- Published from GitHub Actions through npm trusted publishing (OIDC), with
  provenance; no stored npm token. No code changes.

## 0.3.1

- The default base URL is now `https://api.voicemint.io/api/v1`, the
  VoiceMint developer API address. The previous default,
  `https://voicemint-api.alphaaiservice.com/api/v1`, still works: it serves
  the same API, so nothing breaks if you pinned it with `baseUrl` or
  `VOICEMINT_BASE_URL`.

## 0.3.0

The SDK moved to its own repository (github.com/alphaaiservice/voicemint-node)
and is MIT licensed.

Added — every app in the product, not only Agents (see API-COVERAGE.md for
each endpoint):

- `voices`: `list`, `get`, `clone`, `delete`, `speak`, `catalog`.
- `translation`: `text`, `audio`, `detectLanguage`, `languages`,
  `createAudioJob`, `getJob`, `jobResult`, `listJobs`, `deleteJob`,
  `waitJob`, `dub`.
- `audio`: `isolate`, `getJob`, `cancelJob`, `waitJob`, `downloadTrack`,
  `isolationPresets`, `effects`, `applyEffects` (voice changer), `process`,
  `convert`, `info`, `formats`.
- `music`: `generate`, `generateLyria`, `history`, `getHistoryEntry`,
  `deleteHistoryEntry`; `music.songs`: `create`, `list`, `get`, `delete`,
  `job`, `wait`.
- `video`: `generate`, `models`, `createExtended`, `extendedStatus`;
  `video.dubbing`: `createProject`, `listProjects`, `getProject`,
  `deleteProject`, `upload`, `dub`, `download`.
- `image`: `generate`, `edit` (image tools), `upload`, `models`.
- `jobs`: `get`, `status`, `list`, `cancel`, `retry`, `delete`, `wait`
  (backoff + timeout), `download` (sends the key only to the API host).
- `meet`: `personas`, `categories`; `meet.experts`: `list`, `get`,
  `create`, `update`, `delete`, `startSession`, `sessions`; `meet.meets`:
  `list`, `create`, `get`, `update`, `delete`, `end`, `claims`,
  `addSource`, `removeSource`, `setQuestions`, `createLiveSession`.
- `JobFailedError`, `JobWaitOptions`; `AudioResult.headers` (every
  response header); `ISOLATION_PRESETS`, `IMAGE_TOOLS`.
- The `voicemint` CLI (`bin`), ported from the monorepo's
  feat/sdk-mcp-cli branch without its MCP server (MCP is a separate
  package): agents, calls, campaigns and credits commands as before, plus
  tts, stt, voices, translate, isolate, music, image, video, jobs and meet.
- CI on Node 18, 20 and 22 (typecheck, test, build, pack).

Also in this release: `campaigns.createFromContacts` (JSON contacts with per-contact
variables / language / timezone), `campaigns.addContacts` (append), both
with `{ idempotencyKey }`; `campaigns.abResults`, `campaigns.promote`; the
`skip-next` campaign action.

## 0.2.0

Added (backwards compatible):

- `calls.create`, `calls.get`, `calls.list`, `calls.wait` — single outbound
  phone calls (`/agents/calls`). `wait` polls until a terminal status and
  throws `WaitTimeoutError`. `TERMINAL_CALL_STATUSES` is exported.
- `numbers.list`, `numbers.search`, `numbers.buy`, `numbers.assign`,
  `numbers.release` and `telephony.providers` (`/agents/numbers`,
  `/agents/telephony/providers`).
- `campaigns.create` (CSV + settings), `campaigns.preview`, `campaigns.get`,
  `campaigns.list`, `campaigns.action` (`start` | `pause` | `resume` |
  `cancel`), `campaigns.contacts`, `campaigns.delete`.
- `liveSessions.create(agentId, { variables })` — mints the single-use
  live-voice token a browser (or `@voicemint/widget`) needs.
- Types for calls, numbers, providers, campaigns and live-session tokens.

Server availability: everything above is served by `main` today except the
`variables` option of `calls.create` and `liveSessions.create`, which needs
the phone release (MR !116 / !118 / !121); older servers ignore it.

Retry rules are unchanged: POSTs (placing a call, buying a number, creating
a campaign, minting a token) are retried only on 429.

## 0.1.0

First release: agents, knowledge bases, text to speech, speech to text,
credits, generic `request`, typed errors and retries.
