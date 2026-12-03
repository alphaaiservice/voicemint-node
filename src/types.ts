/**
 * Request and response shapes, mirroring the backend's pydantic models
 * (field names stay snake_case, exactly as the API sends them):
 *
 * - Agent, AgentCreate, AgentUpdate, LlmConfig, VoiceConfig, ToolConfig,
 *   ChatResponse: backend/app/services/agents/schemas.py
 * - KnowledgeBase, KbSource, KbHit: backend/app/services/agents/knowledge/schemas.py
 * - CreditBalance: backend/app/schemas/credits.py (CreditBalanceResponse)
 * - Transcription: backend/app/schemas/speech_to_text.py (TranscriptionResult)
 */

export type LlmProvider = 'gemini' | 'openai' | 'anthropic' | 'groq';

export interface LlmConfig {
  provider?: LlmProvider | (string & {});
  model?: string;
  /** 0.0 - 1.0 */
  temperature?: number;
}

export interface VoiceConfig {
  character_id?: string | null;
  provider?: 'gemini' | 'openai';
  voice_name?: string;
  language?: string;
}

export interface ToolConfig {
  type: string;
  name?: string;
  config?: Record<string, unknown>;
}

export type AgentStatus = 'draft' | 'active';

export interface AgentFields {
  description?: string;
  instructions?: string;
  greeting?: string;
  llm?: LlmConfig;
  voice?: VoiceConfig;
  knowledge_base_ids?: string[];
  tools?: ToolConfig[];
  status?: AgentStatus;
}

export interface AgentCreate extends AgentFields {
  name: string;
  [extra: string]: unknown;
}

export interface AgentUpdate extends AgentFields {
  name?: string;
  [extra: string]: unknown;
}

export interface Agent extends Required<Omit<AgentFields, 'llm' | 'voice'>> {
  id: string;
  name: string;
  llm: Required<LlmConfig>;
  voice: VoiceConfig;
  owner_id: string;
  org_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgentList {
  items: Agent[];
  total: number;
}

export interface ChatSource {
  text: string;
  score: number;
  source_id?: string | null;
  source_title?: string | null;
  kb_id?: string | null;
}

export interface ChatResponse {
  session_id: string;
  reply: string;
  sources: ChatSource[];
}

export interface ItemList<T = Record<string, unknown>> {
  items: T[];
}

export interface Deleted {
  deleted: boolean;
}

export interface KnowledgeBase {
  id: string;
  name: string;
  description: string;
  source_count: number;
  chunk_count: number;
  owner_id: string;
  org_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface KbSource {
  id: string;
  kb_id: string;
  kind: 'file' | 'url' | 'text';
  title: string;
  status: 'processing' | 'ready' | 'failed';
  error: string | null;
  chunk_count: number;
  created_at: string;
}

export interface KbHit {
  text: string;
  score: number;
  source_id: string;
  source_title: string;
  kb_id: string;
}

export interface CreditBalance {
  quota: number;
  allocated: number;
  remaining: number;
  used_this_period: number;
  bonus: number;
  total_available: number;
  lifetime_used: number;
  billing_period_start: string | null;
  billing_period_end: string | null;
  subscription_tier: string | null;
}

export interface Transcription {
  text: string;
  language: string;
  confidence: number;
  processing_time: number;
  audio_metadata: Record<string, unknown>;
  segments?: Record<string, unknown>[] | null;
  word_timestamps?: Record<string, unknown>[] | null;
  word_count?: number | null;
  speaker_count?: number | null;
  quality_score?: number | null;
  provider?: string | null;
  history_id?: string | null;
}
