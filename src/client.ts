import {
  APIConnectionError,
  APIError,
  APITimeoutError,
  RateLimitError,
  VoiceMintError,
  makeStatusError,
} from './errors.js';
import { Agents } from './resources/agents.js';
import { Calls } from './resources/calls.js';
import { Campaigns } from './resources/campaigns.js';
import { Credits } from './resources/credits.js';
import { Knowledge } from './resources/knowledge.js';
import { LiveSessions } from './resources/liveSessions.js';
import { Numbers, Telephony } from './resources/numbers.js';
import { SpeechToText, TextToSpeech } from './resources/speech.js';
import { Audio } from './resources/audio.js';
import { Image, Jobs, Video } from './resources/media.js';
import { Meet } from './resources/meet.js';
import { Music } from './resources/music.js';
import { Translation } from './resources/translation.js';
import { Voices } from './resources/voices.js';
import { toFilePart, type FileInput } from './uploads.js';
import { VERSION } from './version.js';

export const DEFAULT_BASE_URL = 'https://voicemint-api.alphaaiservice.com/api/v1';
export const DEV_BASE_URL = 'https://voicemint-api.alphaaidev.cloud/api/v1';
export const DEFAULT_TIMEOUT_MS = 60_000;
export const DEFAULT_MAX_RETRIES = 2;
/** Longest we wait on a 429's Retry-After before trying again (seconds). */
export const MAX_RETRY_AFTER_SECONDS = 60;
const INITIAL_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 8_000;

const IDEMPOTENT = new Set(['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS']);

export const USER_AGENT = `voicemint-node/${VERSION}`;

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface ClientOptions {
  /** Secret key (`vm_sk_live_…` / `vm_sk_test_…`). Defaults to `process.env.VOICEMINT_API_KEY`. */
  apiKey?: string;
  /** Defaults to `process.env.VOICEMINT_BASE_URL`, then production. */
  baseUrl?: string;
  /** Per-attempt timeout. Default 60 000 ms. */
  timeoutMs?: number;
  /** Retries after the first attempt. Default 2. */
  maxRetries?: number;
  /** Extra headers on every request. */
  defaultHeaders?: Record<string, string>;
  /** Custom fetch (proxies, tests). Defaults to the global fetch. */
  fetch?: FetchLike;
  /** Custom sleep used between retries (tests). */
  sleep?: (ms: number) => Promise<void>;
}

export type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  /** Sent as a JSON body. */
  json?: unknown;
  /** Query string; `null`/`undefined` values are dropped. */
  params?: Record<string, QueryValue>;
  /** Multipart file parts, by field name. */
  files?: Record<string, FileInput>;
  /** Multipart form fields (sent with `files`, or alone as multipart). Pass a FormData to take full control. */
  form?: Record<string, QueryValue> | FormData;
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Return the fetch `Response` instead of the parsed body. */
  raw?: boolean;
}

function env(name: string): string | undefined {
  return typeof process !== 'undefined' ? process.env?.[name] : undefined;
}

function headersToRecord(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class VoiceMint {
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly maxRetries: number;

  readonly agents: Agents;
  readonly knowledge: Knowledge;
  readonly textToSpeech: TextToSpeech;
  readonly speechToText: SpeechToText;
  readonly credits: Credits;
  readonly calls: Calls;
  readonly numbers: Numbers;
  readonly telephony: Telephony;
  readonly campaigns: Campaigns;
  readonly liveSessions: LiveSessions;
  /** Voice Lab: cloned voices and the voice catalogue. */
  readonly voices: Voices;
  /** Voice Lab: text / audio translation and dubbing. */
  readonly translation: Translation;
  /** Voice Lab: isolation, voice effects, audio processing. */
  readonly audio: Audio;
  /** Music: instrumental tracks, Lyria 3, songs. */
  readonly music: Music;
  /** Video: generation, long videos, video dubbing. */
  readonly video: Video;
  /** Image: generation and image tools. */
  readonly image: Image;
  /** Video / image generation jobs: status, wait, download. */
  readonly jobs: Jobs;
  /** Meet: experts, meets, live-session tokens. */
  readonly meet: Meet;

  private readonly defaultHeaders: Record<string, string>;
  private readonly fetchImpl: FetchLike;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: ClientOptions = {}) {
    const apiKey = options.apiKey ?? env('VOICEMINT_API_KEY');
    if (!apiKey) {
      throw new VoiceMintError(
        'No API key. Pass { apiKey } or set the VOICEMINT_API_KEY environment variable.',
      );
    }
    this.apiKey = apiKey;
    this.baseUrl = (options.baseUrl ?? env('VOICEMINT_BASE_URL') ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = Math.max(0, Math.floor(options.maxRetries ?? DEFAULT_MAX_RETRIES));
    this.defaultHeaders = { ...(options.defaultHeaders ?? {}) };
    const f = options.fetch ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
    if (!f) throw new VoiceMintError('No global fetch available: use Node 18+ or pass { fetch }.');
    this.fetchImpl = f as FetchLike;
    this.sleep = options.sleep ?? defaultSleep;

    this.agents = new Agents(this);
    this.knowledge = new Knowledge(this);
    this.textToSpeech = new TextToSpeech(this);
    this.speechToText = new SpeechToText(this);
    this.credits = new Credits(this);
    this.calls = new Calls(this);
    this.numbers = new Numbers(this);
    this.telephony = new Telephony(this);
    this.campaigns = new Campaigns(this);
    this.liveSessions = new LiveSessions(this);
    this.voices = new Voices(this);
    this.translation = new Translation(this);
    this.audio = new Audio(this);
    this.music = new Music(this);
    this.video = new Video(this);
    this.image = new Image(this);
    this.jobs = new Jobs(this);
    this.meet = new Meet(this);
  }

  /**
   * @internal GET a URL outside the API (a signed storage link) WITHOUT the
   * API key, with the client's fetch, timeout and error mapping. Used by
   * `jobs.download`.
   */
  async fetchExternal(url: string, options: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Uint8Array> {
    const controller = new AbortController();
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onAbort = () => controller.abort(options.signal?.reason);
    if (options.signal?.aborted) onAbort();
    else options.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method: 'GET',
          headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
          signal: controller.signal,
        });
      } catch (err) {
        if (timedOut) throw new APITimeoutError(`Request timed out after ${timeoutMs} ms`, { cause: err });
        if (options.signal?.aborted) throw err;
        throw this.connectionError(err);
      }
      if (response.status >= 400) {
        throw makeStatusError(response.status, await readBody(response), headersToRecord(response.headers));
      }
      return new Uint8Array(await response.arrayBuffer());
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    }
  }

  /** @internal The client's sleep (overridable in tests), used by pollers such as `calls.wait`. */
  sleepFor(ms: number): Promise<void> {
    return this.sleep(ms);
  }

  /**
   * Call any endpoint of the API. `path` is relative to the base URL
   * (`/agents`, `/credits/balance`). Resolves to the parsed JSON, a
   * `Uint8Array` for binary bodies (audio), a string for text, `undefined`
   * for an empty body — or the `Response` with `raw: true`.
   */
  async request<T = any>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const result = await this.send(method, path, options);
    return (options.raw ? result.response : result.body) as T;
  }

  /**
   * @internal Like `request`, but resolves to the status, headers and parsed
   * body together (used where response headers carry data, e.g. TTS).
   */
  async send(
    method: string,
    path: string,
    options: RequestOptions = {},
  ): Promise<{ status: number; headers: Headers; body: unknown; response: Response }> {
    const verb = method.toUpperCase();
    const url = this.buildUrl(path, options.params);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
      ...this.defaultHeaders,
      ...(options.headers ?? {}),
    };
    const body = await this.buildBody(options, headers);

    for (let attempt = 0; ; attempt++) {
      let result: { response: Response; body: unknown };
      try {
        result = await this.fetchOnce(url, verb, headers, body, options);
      } catch (err) {
        if (options.signal?.aborted) throw err;
        const delay = this.connectionRetryDelay(verb, attempt);
        if (delay === null) throw this.connectionError(err);
        await this.sleep(delay);
        continue;
      }

      const { response } = result;
      if (response.status < 400) {
        return { status: response.status, headers: response.headers, body: result.body, response };
      }
      const error = makeStatusError(response.status, result.body, headersToRecord(response.headers));
      const delay = this.statusRetryDelay(verb, attempt, error);
      if (delay === null) throw error;
      await this.sleep(delay);
    }
  }

  // -- internals -----------------------------------------------------------

  private buildUrl(path: string, params?: Record<string, QueryValue>): string {
    const base = /^https?:\/\//.test(path) ? path : `${this.baseUrl}/${path.replace(/^\/+/, '')}`;
    if (!params) return base;
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) qs.append(k, String(v));
    }
    const s = qs.toString();
    return s ? `${base}${base.includes('?') ? '&' : '?'}${s}` : base;
  }

  private async buildBody(options: RequestOptions, headers: Record<string, string>): Promise<RequestInit['body']> {
    if (options.files || options.form) {
      if (options.json !== undefined) throw new VoiceMintError('Send either json or files/form, not both.');
      const form = options.form instanceof FormData ? options.form : new FormData();
      if (!(options.form instanceof FormData) && options.form) {
        for (const [k, v] of Object.entries(options.form)) {
          if (v !== undefined && v !== null) form.append(k, String(v));
        }
      }
      for (const [field, file] of Object.entries(options.files ?? {})) {
        const part = await toFilePart(file);
        form.append(field, part.blob, part.filename);
      }
      // fetch sets the multipart boundary itself.
      return form;
    }
    if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      return JSON.stringify(options.json);
    }
    return undefined;
  }

  private async fetchOnce(
    url: string,
    method: string,
    headers: Record<string, string>,
    body: RequestInit['body'],
    options: RequestOptions,
  ): Promise<{ response: Response; body: unknown }> {
    // The timeout covers the whole attempt, body included (except a raw
    // success response, which the caller reads).
    const controller = new AbortController();
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onAbort = () => controller.abort(options.signal?.reason);
    if (options.signal?.aborted) onAbort();
    else options.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const response = await this.fetchImpl(url, { method, headers, body, signal: controller.signal });
      if (options.raw && response.status < 400) return { response, body: undefined };
      return { response, body: await readBody(response) };
    } catch (err) {
      if (timedOut) throw new APITimeoutError(`Request timed out after ${timeoutMs} ms`, { cause: err });
      throw err;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    }
  }

  private backoff(attempt: number): number {
    const delay = Math.min(INITIAL_BACKOFF_MS * 2 ** attempt, MAX_BACKOFF_MS);
    return delay * (0.75 + Math.random() * 0.5);
  }

  /**
   * 429 is retried for every method (the limit is checked before the
   * endpoint runs, so nothing happened). 5xx only for idempotent methods: a
   * POST may already have done its work, and spent credits, before failing.
   */
  private statusRetryDelay(method: string, attempt: number, error: APIError): number | null {
    if (attempt >= this.maxRetries) return null;
    if (error instanceof RateLimitError) {
      const seconds = error.retryAfter ?? this.backoff(attempt) / 1000;
      return Math.min(seconds, MAX_RETRY_AFTER_SECONDS) * 1000;
    }
    if (error.status >= 500 && IDEMPOTENT.has(method)) return this.backoff(attempt);
    return null;
  }

  private connectionRetryDelay(method: string, attempt: number): number | null {
    if (attempt >= this.maxRetries || !IDEMPOTENT.has(method)) return null;
    return this.backoff(attempt);
  }

  private connectionError(err: unknown): APIConnectionError {
    if (err instanceof APIConnectionError) return err;
    const msg = err instanceof Error ? err.message : String(err);
    return new APIConnectionError(`Connection error: ${msg}`, { cause: err });
  }
}

async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204 || response.status === 205) return undefined;
  const ctype = response.headers.get('content-type') ?? '';
  if (ctype.includes('json')) {
    const text = await response.text();
    if (!text) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  if (ctype.startsWith('text/')) {
    const text = await response.text();
    return text === '' ? undefined : text;
  }
  const buf = new Uint8Array(await response.arrayBuffer());
  return buf.byteLength === 0 ? undefined : buf;
}
