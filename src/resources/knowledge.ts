/**
 * Knowledge bases: `/agents/knowledge` (backend/app/api/endpoints/agents/knowledge.py).
 * Sources are ingested in the background: `add*`/`uploadFile` return the
 * source with `status: "processing"`; poll `sources()` until it is `"ready"`
 * (or `"failed"`, with `error`).
 */
import type { Deleted, ItemList, KbHit, KbSource, KnowledgeBase } from '../types.js';
import type { FileInput, FileOptions } from '../uploads.js';
import { toFilePart } from '../uploads.js';
import { Resource, seg } from './base.js';

const ROOT = '/agents/knowledge';
const kb = (kbId: string) => `${ROOT}/${seg(kbId)}`;

export class Knowledge extends Resource {
  /** `GET /agents/knowledge` → `{ items }`. */
  list(): Promise<ItemList<KnowledgeBase>> {
    return this.client.request('GET', ROOT);
  }

  /** `GET /agents/knowledge/{kbId}`. */
  get(kbId: string): Promise<KnowledgeBase> {
    return this.client.request('GET', kb(kbId));
  }

  /** `POST /agents/knowledge`. */
  create(name: string, description?: string): Promise<KnowledgeBase> {
    const json: Record<string, string> = { name };
    if (description !== undefined) json.description = description;
    return this.client.request('POST', ROOT, { json });
  }

  /** `DELETE /agents/knowledge/{kbId}`. */
  delete(kbId: string): Promise<Deleted> {
    return this.client.request('DELETE', kb(kbId));
  }

  /** `GET /agents/knowledge/{kbId}/sources` → `{ items }`. */
  sources(kbId: string): Promise<ItemList<KbSource>> {
    return this.client.request('GET', `${kb(kbId)}/sources`);
  }

  /** `POST /agents/knowledge/{kbId}/sources/text` (202). */
  addText(kbId: string, title: string, text: string): Promise<KbSource> {
    return this.client.request('POST', `${kb(kbId)}/sources/text`, { json: { title, text } });
  }

  /** `POST /agents/knowledge/{kbId}/sources/url` (202). One page, not a crawl. */
  addUrl(kbId: string, url: string): Promise<KbSource> {
    return this.client.request('POST', `${kb(kbId)}/sources/url`, { json: { url } });
  }

  /**
   * `POST /agents/knowledge/{kbId}/sources/file` — multipart field `file`,
   * max 25 MB. `file` is a path, Blob/File, bytes, or `{ data, filename, contentType }`.
   */
  async uploadFile(kbId: string, file: FileInput, options: FileOptions = {}): Promise<KbSource> {
    const part = await toFilePart(file, options);
    const form = new FormData();
    form.append('file', part.blob, part.filename);
    return this.client.request('POST', `${kb(kbId)}/sources/file`, { form });
  }

  /** `DELETE /agents/knowledge/{kbId}/sources/{sourceId}`. */
  deleteSource(kbId: string, sourceId: string): Promise<Deleted> {
    return this.client.request('DELETE', `${kb(kbId)}/sources/${seg(sourceId)}`);
  }

  /** `POST /agents/knowledge/{kbId}/search` → `{ items }` (topK 1-20, default 5). */
  search(kbId: string, query: string, topK = 5): Promise<ItemList<KbHit>> {
    return this.client.request('POST', `${kb(kbId)}/search`, { json: { query, top_k: topK } });
  }
}
