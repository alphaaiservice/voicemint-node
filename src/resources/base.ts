import type { VoiceMint } from '../client.js';

/** One escaped URL path segment. */
export function seg(value: string): string {
  if (value === undefined || value === null || String(value) === '') {
    throw new TypeError('An id argument must not be empty');
  }
  return encodeURIComponent(String(value));
}

/** Drop `undefined` values so optional fields are simply not sent. */
export function compact<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v;
  return out as Partial<T>;
}

export abstract class Resource {
  constructor(protected readonly client: VoiceMint) {}
}
