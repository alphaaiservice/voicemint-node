/**
 * Live-session tokens: `POST /agents/{agentId}/live-sessions`
 * (backend/app/api/endpoints/agents/live.py `create_live_session`, minted by
 * backend/app/core/api_key_ws.py `mint_for_request`).
 *
 * Your server calls this with its secret key and hands the result to a
 * browser or mobile app (for example the `@voicemint/widget`'s token
 * endpoint), which opens `WS ws_url` with the single-use, 60-second token.
 * The secret key never leaves your server.
 */
import type { LiveSessionToken } from '../types.js';
import { Resource, seg } from './base.js';

export interface CreateLiveSessionParams {
  /**
   * Values for `{name}` placeholders in the agent's instructions and
   * greeting for this session. Available after the phone release (MR !116 /
   * !118 / !121); older servers ignore them.
   */
  variables?: Record<string, string | number | boolean | null> | null;
}

export class LiveSessions extends Resource {
  /**
   * `POST /agents/{agentId}/live-sessions` (201) → `{ ws_url, token,
   * expires_at, expires_in, subprotocol }`. Needs `agents.write`.
   */
  create(agentId: string, params: CreateLiveSessionParams = {}): Promise<LiveSessionToken> {
    const variables = params.variables;
    return this.client.request('POST', `/agents/${seg(agentId)}/live-sessions`, {
      json: variables && Object.keys(variables).length ? { variables } : undefined,
    });
  }
}
