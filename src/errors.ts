/** Errors thrown by the VoiceMint SDK. */

export class VoiceMintError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

export interface APIErrorInit {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

/**
 * The API answered with an error status. `status` is the HTTP status,
 * `message` the readable text from the response's `detail`, `body` the parsed
 * JSON (or the raw text) and `headers` the response headers (lower-case keys).
 */
export class APIError extends VoiceMintError {
  readonly status: number;
  readonly body: unknown;
  readonly headers: Record<string, string>;

  constructor(message: string, init: APIErrorInit) {
    super(message);
    this.status = init.status;
    this.body = init.body;
    this.headers = init.headers ?? {};
  }
}

/** 400 — the request was understood but rejected. */
export class BadRequestError extends APIError {}
/** 401 — missing, wrong, revoked or expired API key. */
export class AuthenticationError extends APIError {}
/** 402 — the key owner's account does not have enough credits. */
export class InsufficientCreditsError extends APIError {}
/** 403 — route not available to keys, outside the key's permissions, or owner inactive. */
export class PermissionDeniedError extends APIError {}
/** 404 — the resource does not exist or is not yours. */
export class NotFoundError extends APIError {}
/** 422 — the request failed validation. */
export class ValidationError extends APIError {}
/** 5xx — the server failed. Idempotent requests are retried automatically. */
export class InternalServerError extends APIError {}

/** 429 — over the key's per-minute limit. `retryAfter` is in seconds. */
export class RateLimitError extends APIError {
  readonly retryAfter: number | null;

  constructor(message: string, init: APIErrorInit & { retryAfter?: number | null }) {
    super(message, init);
    this.retryAfter = init.retryAfter ?? null;
  }
}

/** The request never got an HTTP answer (DNS, refused connection, reset...). */
export class APIConnectionError extends VoiceMintError {}
/** The request timed out. */
export class APITimeoutError extends APIConnectionError {}

const BY_STATUS: Record<number, new (message: string, init: APIErrorInit) => APIError> = {
  400: BadRequestError,
  401: AuthenticationError,
  402: InsufficientCreditsError,
  403: PermissionDeniedError,
  404: NotFoundError,
  422: ValidationError,
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Readable text from FastAPI's `detail` (string, validation list or object). */
export function messageFromDetail(detail: unknown): string {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (isRecord(item) && 'msg' in item) {
          const loc = Array.isArray(item.loc) ? item.loc.filter((x) => x !== 'body').join('.') : '';
          return loc ? `${loc}: ${String(item.msg)}` : String(item.msg);
        }
        return typeof item === 'string' ? item : JSON.stringify(item);
      })
      .join('; ');
  }
  if (isRecord(detail)) {
    for (const key of ['message', 'error']) {
      if (typeof detail[key] === 'string') return detail[key] as string;
    }
  }
  return JSON.stringify(detail);
}

/** `Retry-After` in seconds: a number or an HTTP date. */
export function parseRetryAfter(value: string | null | undefined, now: number = Date.now()): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  const seconds = Number(trimmed);
  if (trimmed !== '' && Number.isFinite(seconds)) return Math.max(seconds, 0);
  const when = Date.parse(trimmed);
  if (Number.isNaN(when)) return null;
  return Math.max((when - now) / 1000, 0);
}

export function makeStatusError(status: number, body: unknown, headers: Record<string, string>): APIError {
  let message: string;
  if (isRecord(body) && 'detail' in body) {
    message = messageFromDetail(body.detail);
  } else if (typeof body === 'string' && body.trim()) {
    message = body.trim().slice(0, 500);
  } else {
    message = `HTTP ${status}`;
  }
  if (status === 429) {
    return new RateLimitError(message, {
      status,
      body,
      headers,
      retryAfter: parseRetryAfter(headers['retry-after']),
    });
  }
  const Cls = BY_STATUS[status] ?? (status >= 500 ? InternalServerError : APIError);
  return new Cls(message, { status, body, headers });
}
