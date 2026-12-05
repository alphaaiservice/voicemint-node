/**
 * Meet: experts, voice meets (sessions) and live-session tokens.
 *
 * Experts (`/meet/experts`) pair a voice persona (`character_id`) with an
 * area of expertise; starting a session with one creates a meet. Meets
 * (`/meet/meets`) hold topic, format, sources, questions and claims. Talking
 * happens over a WebSocket: mint a single-use token with
 * `meets.createLiveSession` on your server and hand it to the browser.
 *
 * Needs a key with `meet.read` / `meet.write` (or `all.*`).
 */
import type { VoiceMint } from '../client.js';
import type { LiveSessionToken } from '../types.js';
import type { FileInput, FileOptions } from '../uploads.js';
import { Resource, compact, multipart, query, seg } from './base.js';

export interface CreateExpertParams {
  category_id: string;
  /** A voice persona (`meet.personas()`). */
  character_id: string;
  name: string;
  expertise: string;
  greeting?: string;
}

export interface CreateMeetParams {
  topic?: string;
  /** Server default `interview`. */
  format?: string;
  language?: string;
  /** Server default 12. */
  target_minutes?: number;
  /** Server default `flag`. */
  strictness?: string;
}

export interface UpdateMeetParams {
  title?: string;
  topic?: string;
  description?: string;
  format?: string;
  target_minutes?: number;
  strictness?: string;
}

const id = (v: number | string) => seg(String(v));

/** Experts: a persona with an area of expertise. */
export class Experts extends Resource {
  list(params: { category_id?: string } = {}): Promise<Record<string, any>> {
    return this.client.request('GET', '/meet/experts', { params: query(params) });
  }

  get(expertId: string): Promise<Record<string, any>> {
    return this.client.request('GET', `/meet/experts/${seg(expertId)}`);
  }

  create(params: CreateExpertParams): Promise<Record<string, any>> {
    return this.client.request('POST', '/meet/experts', { json: compact({ ...params }) });
  }

  update(expertId: string, params: Partial<CreateExpertParams>): Promise<Record<string, any>> {
    return this.client.request('PUT', `/meet/experts/${seg(expertId)}`, { json: compact({ ...params }) });
  }

  delete(expertId: string): Promise<Record<string, any>> {
    return this.client.request('DELETE', `/meet/experts/${seg(expertId)}`);
  }

  /** Create a meet with this expert; resolves to the meet. */
  startSession(expertId: string): Promise<Record<string, any>> {
    return this.client.request('POST', `/meet/experts/${seg(expertId)}/sessions`);
  }

  /** Your past sessions with this expert. */
  sessions(expertId: string): Promise<Record<string, any>> {
    return this.client.request('GET', `/meet/experts/${seg(expertId)}/sessions`);
  }
}

/** Meets: one voice session with a persona. */
export class Meets extends Resource {
  list(): Promise<Record<string, any>> {
    return this.client.request('GET', '/meet/meets');
  }

  create(characterId: string, params: CreateMeetParams = {}): Promise<Record<string, any>> {
    return this.client.request('POST', '/meet/meets', { json: compact({ character_id: characterId, ...params }) });
  }

  get(meetId: number | string): Promise<Record<string, any>> {
    return this.client.request('GET', `/meet/meets/${id(meetId)}`);
  }

  update(meetId: number | string, params: UpdateMeetParams): Promise<Record<string, any>> {
    return this.client.request('PUT', `/meet/meets/${id(meetId)}`, { json: compact({ ...params }) });
  }

  delete(meetId: number | string): Promise<Record<string, any>> {
    return this.client.request('DELETE', `/meet/meets/${id(meetId)}`);
  }

  /** Finish the meet. */
  end(meetId: number | string): Promise<Record<string, any>> {
    return this.client.request('POST', `/meet/meets/${id(meetId)}/end`);
  }

  claims(meetId: number | string): Promise<Record<string, any>> {
    return this.client.request('GET', `/meet/meets/${id(meetId)}/claims`);
  }

  /** Attach a URL or a document the persona should answer from (exactly one). */
  async addSource(
    meetId: number | string,
    source: { url: string } | ({ file: FileInput } & FileOptions),
  ): Promise<Record<string, any>> {
    const path = `/meet/meets/${id(meetId)}/sources`;
    if ('url' in source && 'file' in source) throw new TypeError('Pass exactly one of url or file');
    if ('url' in source) return this.client.request('POST', path, { json: { kind: 'url', url: source.url } });
    if (!('file' in source)) throw new TypeError('Pass exactly one of url or file');
    const form = await multipart('file', source.file, source, 'document.pdf');
    return this.client.request('POST', path, { form });
  }

  removeSource(meetId: number | string, sourceId: string): Promise<Record<string, any>> {
    return this.client.request('DELETE', `/meet/meets/${id(meetId)}/sources/${seg(sourceId)}`);
  }

  /** Replace the meet's questions: strings or `{ id?, text }`. */
  setQuestions(meetId: number | string, questions: Array<string | { id?: string; text: string }>): Promise<Record<string, any>> {
    const items = questions.map((q) => (typeof q === 'string' ? { text: q } : q));
    return this.client.request('PUT', `/meet/meets/${id(meetId)}/questions`, { json: { questions: items } });
  }

  /**
   * A single-use token for a browser or app to open the meet's live voice
   * socket without your secret key. Billed per started minute while connected.
   */
  createLiveSession(meetId: number | string): Promise<LiveSessionToken> {
    return this.client.request('POST', `/meet/meets/${id(meetId)}/live-sessions`);
  }
}

/** Meet: `meet.experts`, `meet.meets`, personas and categories. */
export class Meet extends Resource {
  readonly experts: Experts;
  readonly meets: Meets;

  constructor(client: VoiceMint) {
    super(client);
    this.experts = new Experts(client);
    this.meets = new Meets(client);
  }

  /** Voice personas (`character_id` for experts and meets). */
  personas(
    params: { search?: string; category?: string; language?: string; page?: number; page_size?: number } = {},
  ): Promise<Record<string, any>> {
    return this.client.request('GET', '/meet/personas', { params: query(params) });
  }

  categories(): Promise<Record<string, any>> {
    return this.client.request('GET', '/meet/categories');
  }
}
