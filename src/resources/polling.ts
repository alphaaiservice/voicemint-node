/** Polling with backoff, shared by every `wait` helper, and file downloads. */
import type { VoiceMint } from '../client.js';
import { NotFoundError, VoiceMintError } from '../errors.js';
import { WaitTimeoutError } from './calls.js';

/** Give up after 10 minutes; poll after 2 s, then 1.5x longer, at most 15 s apart. */
export const DEFAULT_JOB_TIMEOUT_MS = 600_000;
export const DEFAULT_JOB_INTERVAL_MS = 2_000;
export const DEFAULT_JOB_MAX_INTERVAL_MS = 15_000;
const BACKOFF = 1.5;

export interface JobWaitOptions {
  /** Give up after this long (default 10 minutes). The job keeps running. */
  timeoutMs?: number;
  /** First delay between polls (default 2 s); each next one is 1.5x longer. */
  intervalMs?: number;
  /** Longest delay between polls (default 15 s). */
  maxIntervalMs?: number;
}

/** A job finished, but not successfully (`failed` / `cancelled`). */
export class JobFailedError extends VoiceMintError {
  /** The last status record the API returned. */
  readonly job: unknown;

  constructor(message: string, job: unknown) {
    super(message);
    this.job = job;
  }
}

export function statusOf(record: unknown): string {
  if (record && typeof record === 'object' && 'status' in record) {
    return String((record as { status: unknown }).status ?? '').toLowerCase();
  }
  return '';
}

export interface PollSpec<T> {
  fetch: () => Promise<T>;
  label: string;
  done?: string[];
  failed?: string[];
  tolerateNotFound?: boolean;
}

/**
 * Call `fetch` until the record's `status` is in `done` (resolved) or
 * `failed` (JobFailedError). Throws WaitTimeoutError after `timeoutMs`; it
 * counts the time slept as well as the clock, so a faked sleep ends too.
 */
export async function poll<T>(client: VoiceMint, spec: PollSpec<T>, options: JobWaitOptions = {}): Promise<T> {
  const done = new Set((spec.done ?? ['completed']).map((s) => s.toLowerCase()));
  const failed = new Set((spec.failed ?? ['failed', 'cancelled', 'canceled']).map((s) => s.toLowerCase()));
  const timeoutMs = options.timeoutMs ?? DEFAULT_JOB_TIMEOUT_MS;
  let delay = Math.max(0, options.intervalMs ?? DEFAULT_JOB_INTERVAL_MS);
  const maxDelay = Math.max(delay, options.maxIntervalMs ?? DEFAULT_JOB_MAX_INTERVAL_MS);
  const deadline = Date.now() + timeoutMs;
  let waited = 0;
  let last: T | undefined;
  for (;;) {
    let record: T | undefined;
    try {
      record = await spec.fetch();
    } catch (err) {
      if (!(spec.tolerateNotFound && err instanceof NotFoundError)) throw err;
    }
    if (record !== undefined) {
      last = record;
      const state = statusOf(record);
      if (done.has(state)) return record;
      if (failed.has(state)) {
        const r = record as Record<string, unknown>;
        const detail = r.error ?? r.error_message ?? r.message ?? '';
        throw new JobFailedError(`${spec.label} ${state}${detail ? `: ${String(detail)}` : ''}`, record);
      }
    }
    if (waited + delay > timeoutMs || Date.now() + delay > deadline) {
      throw new WaitTimeoutError(
        `${spec.label} did not finish within ${timeoutMs / 1000} s (last status: ${statusOf(last) || 'unknown'})`,
        last ?? null,
      );
    }
    await client.sleepFor(delay);
    waited += delay;
    delay = Math.min(delay * BACKOFF, maxDelay);
  }
}

const API_PREFIX = '/api/v1/';

/**
 * GET `url` and resolve to its bytes: an API path (`/api/v1/...` or
 * `/music/...`) or a URL on the API's own host is fetched with the key; any
 * other absolute URL (a signed storage link) WITHOUT it.
 */
export async function download(client: VoiceMint, url: string): Promise<Uint8Array> {
  if (!url) throw new TypeError('download needs a URL');
  let path = url;
  if (/^https?:\/\//.test(url)) {
    if (new URL(url).origin !== new URL(client.baseUrl).origin) return client.fetchExternal(url);
  } else if (url.startsWith(API_PREFIX)) {
    path = url.slice(API_PREFIX.length - 1);
  }
  const { body } = await client.send('GET', path, { headers: { Accept: '*/*' } });
  if (body instanceof Uint8Array) return body;
  if (body === undefined) return new Uint8Array(0);
  if (typeof body === 'string') return new TextEncoder().encode(body);
  return new TextEncoder().encode(JSON.stringify(body));
}
