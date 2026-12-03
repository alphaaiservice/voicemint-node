/**
 * Agents: `/agents` (backend/app/api/endpoints/agents/agents.py). Bodies
 * follow AgentCreate / AgentUpdate / ChatRequest in
 * backend/app/services/agents/schemas.py.
 */
import type {
  Agent,
  AgentCreate,
  AgentList,
  AgentUpdate,
  ChatResponse,
  Deleted,
  ItemList,
} from '../types.js';
import { Resource, compact, seg } from './base.js';

export interface ListAgentsParams {
  skip?: number;
  /** 1-200, default 50 */
  limit?: number;
  /** Name search */
  q?: string;
}

export class Agents extends Resource {
  /** `GET /agents` → `{ items, total }`. */
  list(params: ListAgentsParams = {}): Promise<AgentList> {
    return this.client.request('GET', '/agents', {
      params: { skip: params.skip ?? 0, limit: params.limit ?? 50, q: params.q },
    });
  }

  /** `GET /agents/{agentId}`. */
  get(agentId: string): Promise<Agent> {
    return this.client.request('GET', `/agents/${seg(agentId)}`);
  }

  /** `POST /agents`. Only `name` is required. */
  create(body: AgentCreate): Promise<Agent> {
    return this.client.request('POST', '/agents', { json: compact(body) });
  }

  /** `PATCH /agents/{agentId}` — only the fields given are changed. */
  update(agentId: string, body: AgentUpdate): Promise<Agent> {
    return this.client.request('PATCH', `/agents/${seg(agentId)}`, { json: compact(body) });
  }

  /** `DELETE /agents/{agentId}` → `{ deleted: true }`. */
  delete(agentId: string): Promise<Deleted> {
    return this.client.request('DELETE', `/agents/${seg(agentId)}`);
  }

  /**
   * `POST /agents/{agentId}/chat` → `{ session_id, reply, sources }`.
   * Costs credits per message. Pass the returned `session_id` back to
   * continue the conversation.
   */
  chat(agentId: string, message: string, sessionId?: string | null): Promise<ChatResponse> {
    const json: Record<string, string> = { message };
    if (sessionId) json.session_id = sessionId;
    return this.client.request('POST', `/agents/${seg(agentId)}/chat`, { json });
  }

  /** `GET /agents/{agentId}/sessions` → `{ items }`. */
  sessions(agentId: string): Promise<ItemList> {
    return this.client.request('GET', `/agents/${seg(agentId)}/sessions`);
  }

  /** `GET /agents/sessions/{sessionId}/messages` → `{ items }`. */
  sessionMessages(sessionId: string): Promise<ItemList> {
    return this.client.request('GET', `/agents/sessions/${seg(sessionId)}/messages`);
  }

  /** `GET /agents/models` — the LLM catalogue valid for `llm`. */
  models(): Promise<ItemList> {
    return this.client.request('GET', '/agents/models');
  }
}
