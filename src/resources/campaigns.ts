/**
 * Batch call campaigns: `/agents/campaigns`
 * (backend/app/api/endpoints/agents/campaigns.py; settings schema
 * `CampaignSettings` in backend/app/services/agents/campaigns.py).
 *
 * A campaign is created as `draft` from a CSV of contacts plus settings and
 * dials only after `action(id, 'start')`. CSV headers become `{variables}`
 * for the agent's prompt (lower-case letters, digits and `_`).
 */
import type { Campaign, CampaignList, CampaignPreview, CampaignSettings, Deleted, ItemList } from '../types.js';
import type { FileInput, FileOptions } from '../uploads.js';
import { toFilePart } from '../uploads.js';
import { Resource, seg } from './base.js';

export type CampaignAction = 'start' | 'pause' | 'resume' | 'cancel' | 'skip-next';
const ACTIONS: ReadonlySet<string> = new Set<CampaignAction>(['start', 'pause', 'resume', 'cancel', 'skip-next']);

/** A contact for `createFromContacts` / `addContacts`. */
export interface CampaignContactInput {
  /** E.164; a bare number gets `defaultCountry` (default +91). */
  phone: string;
  name?: string;
  /** Fill `{placeholders}` in the agent's prompt (names: letters, digits, `_`). */
  variables?: Record<string, string | number | boolean>;
  /** The contact's call language, e.g. `hi-IN`. */
  language?: string;
  /** The contact's timezone for its calling window, e.g. `Asia/Dubai`. */
  timezone?: string;
}

export interface ContactsOptions {
  defaultCountry?: string;
  /** Makes a retry safe: the same key + body runs once (24 h). */
  idempotencyKey?: string;
}

function contactsBody(contacts: CampaignContactInput[], options: ContactsOptions): Record<string, unknown> {
  return { contacts, ...(options.defaultCountry ? { default_country: options.defaultCountry } : {}) };
}

function keyHeader(options: ContactsOptions): Record<string, string> | undefined {
  return options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : undefined;
}

export interface ListCampaignsParams {
  /** draft | scheduled | running | paused | completed | cancelled */
  status?: string;
  agent_id?: string;
  skip?: number;
  /** 1-200, default 50 */
  limit?: number;
}

export interface ListContactsParams {
  status?: string;
  skip?: number;
  /** 1-500, default 50 */
  limit?: number;
}

async function csvForm(file: FileInput, options: FileOptions): Promise<FormData> {
  const part = await toFilePart(file, options, 'contacts.csv');
  const form = new FormData();
  form.append('file', part.blob, part.filename);
  return form;
}

export class Campaigns extends Resource {
  /**
   * `POST /agents/campaigns` (201), multipart: `file` (the CSV) + `settings`
   * (JSON) — campaigns.py `create_campaign`. `file` is a path, Blob/File,
   * bytes, or `{ data, filename, contentType }`.
   */
  async create(file: FileInput, settings: CampaignSettings, options: FileOptions = {}): Promise<Campaign> {
    const form = await csvForm(file, options);
    form.append('settings', JSON.stringify(settings));
    return this.client.request('POST', '/agents/campaigns', { form });
  }

  /**
   * `POST /agents/campaigns/json` (201) — a draft campaign from JSON contacts;
   * same limits and compliance scrub as a CSV. The answer has `import`
   * (`invalid`, `invalid_count`, `duplicates`).
   */
  createFromContacts(
    settings: CampaignSettings,
    contacts: CampaignContactInput[],
    options: ContactsOptions = {},
  ): Promise<Campaign> {
    return this.client.request('POST', '/agents/campaigns/json', {
      json: { ...settings, ...contactsBody(contacts, options) },
      headers: keyHeader(options),
    });
  }

  /**
   * `POST /agents/campaigns/{id}/contacts` — append to a draft, scheduled,
   * running or paused campaign → `{ added, duplicates, invalid, invalid_count, scrubbed }`.
   */
  addContacts(campaignId: string, contacts: CampaignContactInput[], options: ContactsOptions = {}): Promise<Record<string, unknown>> {
    return this.client.request('POST', `/agents/campaigns/${seg(campaignId)}/contacts`, {
      json: contactsBody(contacts, options),
      headers: keyHeader(options),
    });
  }

  /** `GET /agents/campaigns/{id}/ab` — A/B results per variant, with significance. */
  abResults(campaignId: string): Promise<Record<string, unknown>> {
    return this.client.request('GET', `/agents/campaigns/${seg(campaignId)}/ab`);
  }

  /** `POST /agents/campaigns/{id}/ab/promote` — remaining contacts use `variantId`. */
  promote(campaignId: string, variantId: string): Promise<Campaign> {
    return this.client.request('POST', `/agents/campaigns/${seg(campaignId)}/ab/promote`, {
      json: { variant_id: variantId },
    });
  }

  /** `POST /agents/campaigns/preview` — validate a CSV without saving it (campaigns.py `preview_csv`). */
  async preview(file: FileInput, options: FileOptions = {}): Promise<CampaignPreview> {
    return this.client.request('POST', '/agents/campaigns/preview', { form: await csvForm(file, options) });
  }

  /** `GET /agents/campaigns/{id}` — campaigns.py `get_campaign`. */
  get(campaignId: string): Promise<Campaign> {
    return this.client.request('GET', `/agents/campaigns/${seg(campaignId)}`);
  }

  /** `GET /agents/campaigns` → `{ items, total }` — campaigns.py `list_campaigns`. */
  list(params: ListCampaignsParams = {}): Promise<CampaignList> {
    return this.client.request('GET', '/agents/campaigns', {
      params: { ...params, skip: params.skip ?? 0, limit: params.limit ?? 50 },
    });
  }

  /**
   * `POST /agents/campaigns/{id}/{action}` — campaigns.py `control_campaign`.
   * `start` (from draft), `pause`, `resume`, `cancel`; 409 when the campaign's
   * status does not allow it.
   */
  action(campaignId: string, action: CampaignAction): Promise<Campaign> {
    if (!ACTIONS.has(action)) throw new TypeError(`Unknown campaign action: ${String(action)}`);
    return this.client.request('POST', `/agents/campaigns/${seg(campaignId)}/${action}`);
  }

  /** `GET /agents/campaigns/{id}/contacts` → `{ items, total }` — campaigns.py `list_contacts`. */
  contacts(campaignId: string, params: ListContactsParams = {}): Promise<ItemList & { total: number }> {
    return this.client.request('GET', `/agents/campaigns/${seg(campaignId)}/contacts`, {
      params: { ...params, skip: params.skip ?? 0, limit: params.limit ?? 50 },
    });
  }

  /** `DELETE /agents/campaigns/{id}` — campaigns.py `delete_campaign` (409 while it can still dial). */
  delete(campaignId: string): Promise<Deleted> {
    return this.client.request('DELETE', `/agents/campaigns/${seg(campaignId)}`);
  }
}
