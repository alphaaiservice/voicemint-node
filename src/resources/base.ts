import type { VoiceMint } from '../client.js';
import { toFilePart, type FileInput, type FileOptions } from '../uploads.js';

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

/** @internal One file part plus text fields, as a FormData (booleans as true/false, objects as JSON). */
export async function multipart(
  field: string,
  file: FileInput,
  options: FileOptions,
  defaultName: string,
  fields: Record<string, unknown> = {},
): Promise<FormData> {
  const part = await toFilePart(file, options, defaultName);
  const form = textForm(fields);
  form.append(field, part.blob, part.filename);
  return form;
}

/** @internal Text form fields (undefined/null dropped; objects as JSON). */
export function textForm(fields: Record<string, unknown>): FormData {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null) continue;
    form.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  return form;
}

/** @internal Query/JSON values with undefined dropped, typed for `params`. */
export function query(obj: Record<string, string | number | boolean | null | undefined>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null) out[k] = v;
  return out;
}
