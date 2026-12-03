/**
 * Phone numbers and telephony providers: `/agents/numbers`,
 * `/agents/telephony/providers` (backend/app/api/endpoints/agents/calls.py).
 *
 * Listing reads your numbers directly; search, buy, assign and release are
 * proxied to voice-runtime, which owns the provider side. Searching and
 * buying answer 403 unless number purchase is enabled for the platform
 * (`purchase_enabled`), 409 when the provider cannot do it through its API,
 * 422 for an unknown or unconfigured provider, 503 before phone numbers are
 * set up.
 */
import type {
  AvailableNumbers,
  NumberList,
  PhoneNumber,
  ProviderList,
  ReleasedNumber,
} from '../types.js';
import { Resource, seg } from './base.js';

export interface SearchNumbersParams {
  /** ISO 3166 alpha-2, default `US`. */
  country?: string;
  /** Default `Local`. */
  kind?: 'Local' | 'TollFree' | 'Mobile';
  /** Digits the number must contain. */
  contains?: string;
  area_code?: string;
  /** An id from `telephony.providers()` with `can_search`; omitted = the configured one. */
  provider?: string;
}

export interface BuyNumberParams {
  /** E.164, as returned by `search`. */
  number: string;
  /** An id from `telephony.providers()` with `can_buy`; omitted = the one that can sell. */
  provider?: string;
  /** Route the number's calls to this agent straight away. */
  agent_id?: string;
  friendly_name?: string;
}

export class Numbers extends Resource {
  /** `GET /agents/numbers` → `{ items, purchase_enabled }` — calls.py `list_numbers`. */
  list(): Promise<NumberList> {
    return this.client.request('GET', '/agents/numbers');
  }

  /** `GET /agents/numbers/available` — calls.py `available_numbers` (voice-runtime returns up to 20). */
  search(params: SearchNumbersParams = {}): Promise<AvailableNumbers> {
    return this.client.request('GET', '/agents/numbers/available', {
      params: {
        country: params.country ?? 'US',
        kind: params.kind ?? 'Local',
        contains: params.contains,
        area_code: params.area_code,
        provider: params.provider,
      },
    });
  }

  /**
   * `POST /agents/numbers` (201) — calls.py `buy_number`. Spends real money
   * on the platform's provider account; never retried on 5xx.
   */
  buy(params: BuyNumberParams): Promise<PhoneNumber> {
    const json: Record<string, string> = { number: params.number };
    if (params.provider) json.provider = params.provider;
    if (params.agent_id) json.agent_id = params.agent_id;
    if (params.friendly_name) json.friendly_name = params.friendly_name;
    return this.client.request('POST', '/agents/numbers', { json });
  }

  /**
   * `PATCH /agents/numbers/{numberId}` `{ agent_id }` — calls.py
   * `assign_number`. Pass `null` to unassign (inbound calls then go nowhere).
   */
  assign(numberId: string, agentId: string | null): Promise<PhoneNumber> {
    return this.client.request('PATCH', `/agents/numbers/${seg(numberId)}`, {
      json: { agent_id: agentId ?? null },
    });
  }

  /**
   * `DELETE /agents/numbers/{numberId}` — calls.py `release_number`. Routing
   * stops at once; `released_at_provider` says whether the provider released
   * it too (otherwise remove it on the provider account by hand).
   */
  release(numberId: string): Promise<ReleasedNumber> {
    return this.client.request('DELETE', `/agents/numbers/${seg(numberId)}`);
  }
}

export class Telephony extends Resource {
  /**
   * `GET /agents/telephony/providers` → `{ items, purchase_enabled }` —
   * calls.py `list_providers`. Each item says what the provider can do here
   * (`can_search`, `can_buy`, `can_release`, `can_call`, `note`).
   */
  providers(): Promise<ProviderList> {
    return this.client.request('GET', '/agents/telephony/providers');
  }
}
