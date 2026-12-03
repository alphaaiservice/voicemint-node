/**
 * Credits: `GET /credits/balance` (backend/app/api/endpoints/credits.py
 * `get_credit_balance`; CreditBalanceResponse in backend/app/schemas/credits.py).
 * A key can only read `/credits`.
 */
import type { CreditBalance } from '../types.js';
import { Resource } from './base.js';

export class Credits extends Resource {
  /** Credits left on the key owner's account (`total_available`). */
  balance(): Promise<CreditBalance> {
    return this.client.request('GET', '/credits/balance');
  }
}
