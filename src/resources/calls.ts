/**
 * Phone calls: `/agents/calls` (backend/app/api/endpoints/agents/calls.py).
 *
 * `create` places one outbound call through voice-runtime
 * (backend/app/services/agents/outbound_calls.py `place_call`): owner and
 * number checks, a per-owner rate limit (429) and a credit reservation. Call
 * records are written by voice-runtime as the call progresses; read them
 * with `get` / `list`, or `wait` for the outcome.
 */
import { VoiceMintError } from '../errors.js';
import type { Call, CallCreated, CallList, CallStatus } from '../types.js';
import { Resource, compact, seg } from './base.js';

/** Statuses after which a call record no longer changes (calls.py `CallStatus`). */
export const TERMINAL_CALL_STATUSES: ReadonlySet<string> = new Set<CallStatus>([
  'ended',
  'failed',
  'busy',
  'no_answer',
  'canceled',
]);

export interface CreateCallParams {
  /** The agent that talks. */
  agent_id: string;
  /** E.164 with the country code, e.g. `+919876543210`. */
  to: string;
  /** One of your numbers (`numbers.list()`); omitted = your default number. */
  from_number_id?: string | null;
  /** Default `service`. */
  purpose?: 'service' | 'transactional' | 'promotional';
  /**
   * Values for `{name}` placeholders in the agent's instructions and greeting
   * (at most 30; names are letters, digits and `_`). Available after the
   * phone release (MR !116 / !118); ignored by older servers.
   */
  variables?: Record<string, string | number | boolean | null> | null;
}

export interface ListCallsParams {
  agent_id?: string;
  direction?: 'inbound' | 'outbound';
  status?: CallStatus;
  campaign_id?: string;
  /** Inclusive IST date, `YYYY-MM-DD`. */
  date_from?: string;
  /** Inclusive IST date, `YYYY-MM-DD`. */
  date_to?: string;
  skip?: number;
  /** 1-200, default 50 */
  limit?: number;
}

export interface WaitOptions {
  /** Give up after this long (default 10 minutes). */
  timeoutMs?: number;
  /** Time between polls (default 3 s). */
  intervalMs?: number;
}

/** `calls.wait` gave up before the call reached a terminal status. */
export class WaitTimeoutError extends VoiceMintError {
  /** The last record read. */
  readonly last: unknown;

  constructor(message: string, last: unknown) {
    super(message);
    this.last = last;
  }
}

export class Calls extends Resource {
  /**
   * `POST /agents/calls` → `{ call_id, status, agent_id, to_number,
   * from_number, credits_reserved }` (201). calls.py `place_call` /
   * outbound_calls.py `place_call`. Not retried on 5xx: the call may
   * already be ringing.
   */
  create(params: CreateCallParams): Promise<CallCreated> {
    const json = compact({
      agent_id: params.agent_id,
      to: params.to,
      from_number_id: params.from_number_id ?? undefined,
      purpose: params.purpose,
      variables: params.variables ?? undefined,
    });
    return this.client.request('POST', '/agents/calls', { json });
  }

  /** `GET /agents/calls/{callId}` — calls.py `get_call` (404 when not yours). */
  get(callId: string): Promise<Call> {
    return this.client.request('GET', `/agents/calls/${seg(callId)}`);
  }

  /** `GET /agents/calls` → `{ items, total }`, newest first — calls.py `list_calls`. */
  list(params: ListCallsParams = {}): Promise<CallList> {
    return this.client.request('GET', '/agents/calls', {
      params: { ...params, skip: params.skip ?? 0, limit: params.limit ?? 50 },
    });
  }

  /**
   * Poll `get` until the call is `ended`, `failed`, `busy`, `no_answer` or
   * `canceled`, and resolve to that record. Throws `WaitTimeoutError` after
   * `timeoutMs`. A call that is not in the log yet (404 right after
   * `create`) is polled again.
   */
  async wait(callId: string, options: WaitOptions = {}): Promise<Call> {
    const timeoutMs = options.timeoutMs ?? 600_000;
    const intervalMs = Math.max(0, options.intervalMs ?? 3_000);
    const deadline = Date.now() + timeoutMs;
    let waited = 0;
    let last: Call | undefined;
    for (;;) {
      try {
        last = await this.get(callId);
        if (last && TERMINAL_CALL_STATUSES.has(String(last.status))) return last;
      } catch (err) {
        if (!(err && typeof err === 'object' && (err as { status?: number }).status === 404)) throw err;
      }
      if (waited + intervalMs > timeoutMs || Date.now() + intervalMs > deadline) {
        throw new WaitTimeoutError(
          `Call ${callId} did not finish within ${Math.round(timeoutMs / 1000)} s (last status: ${last?.status ?? 'unknown'})`,
          last,
        );
      }
      await this.client.sleepFor(intervalMs);
      waited += intervalMs;
    }
  }
}
