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

// ── phone calls, numbers, campaigns, live sessions (0.2.0) ────────────────
// Sources: backend/app/api/endpoints/agents/calls.py (CallStatus, CallCreate),
// backend/app/services/agents/call_logs.py (call_summary, get_call,
// number_view), backend/app/services/agents/outbound_calls.py (place_call),
// backend/app/services/agents/campaigns.py (CampaignSettings, CallWindow,
// RetryPolicy), backend/app/core/api_key_ws.py (mint_for_request).

export type CallStatus =
  | 'initiating'
  | 'ringing'
  | 'in_progress'
  | 'transferring'
  | 'ended'
  | 'failed'
  | 'busy'
  | 'no_answer'
  | 'canceled';

/** `POST /agents/calls` (201). */
export interface CallCreated {
  call_id: string;
  status: CallStatus | (string & {});
  agent_id: string;
  to_number: string;
  from_number: string;
  credits_reserved: number;
  [extra: string]: unknown;
}

export interface CallSummary {
  id: string;
  direction: 'inbound' | 'outbound' | null;
  status: CallStatus | (string & {});
  agent_id: string | null;
  agent_name: string | null;
  from_number: string | null;
  to_number: string | null;
  purpose: string | null;
  campaign_id: string | null;
  contact_name: string | null;
  started_at: string | null;
  answered_at: string | null;
  ended_at: string | null;
  duration_sec: number;
  billable_minutes: number;
  end_reason: string | null;
  has_recording: boolean;
  [extra: string]: unknown;
}

/** `GET /agents/calls/{id}`: the summary plus transcript, dispositions and recording. */
export interface Call extends CallSummary {
  transcript?: { speaker: string; text: string; at_seconds: number | null }[];
  dispositions?: { name: string; values: Record<string, unknown>; error: boolean; created_at: string | null }[];
  recording?: { provider: string | null; url: string | null; duration_sec: number | null } | null;
  metadata?: Record<string, unknown>;
}

export interface CallList {
  items: CallSummary[];
  total: number;
}

export interface PhoneNumber {
  id: string;
  number: string;
  friendly_name: string | null;
  provider: string | null;
  status: string;
  agent_id: string | null;
  agent_name?: string | null;
  after_hours_agent_id?: string | null;
  after_hours_agent_name?: string | null;
  timezone?: string | null;
  has_business_hours?: boolean;
  created_at?: string | null;
  [extra: string]: unknown;
}

export interface NumberList {
  items: PhoneNumber[];
  purchase_enabled: boolean;
}

/** `GET /agents/numbers/available`, as voice-runtime returns it. */
export interface AvailableNumbers {
  items: Record<string, unknown>[];
  [extra: string]: unknown;
}

export interface ReleasedNumber {
  released_at_provider?: boolean;
  [extra: string]: unknown;
}

export interface TelephonyProvider {
  id: string;
  can_search?: boolean;
  can_buy?: boolean;
  can_release?: boolean;
  can_call?: boolean;
  note?: string | null;
  [extra: string]: unknown;
}

export interface ProviderList {
  items: TelephonyProvider[];
  purchase_enabled: boolean;
}

export interface CallWindow {
  /** IANA zone, default Asia/Kolkata. */
  timezone?: string;
  /** `HH:MM`, default 09:00. */
  start?: string;
  /** `HH:MM`, default 20:00. */
  end?: string;
  /** 0 = Monday … 6 = Sunday; default Monday-Saturday. */
  days?: number[];
}

export interface RetryPolicy {
  /** 1-5, default 2 */
  max_attempts?: number;
  /** 5-1440, default 30 */
  delay_minutes?: number;
  /** Outcomes retried, default `["no_answer", "busy"]`. */
  on?: string[];
}

export interface CampaignSettings {
  name: string;
  agent_id: string;
  /** One of your numbers (E.164); omitted = your default number. */
  from_number?: string;
  purpose?: 'service' | 'transactional' | 'promotional';
  /** ISO datetime; omitted = as soon as it is started. */
  start_at?: string;
  window?: CallWindow;
  /** 1-100 (capped by the platform), default 3. */
  concurrency?: number;
  retry?: RetryPolicy;
}

export interface Campaign {
  id: string;
  name: string;
  agent_id: string;
  status: 'draft' | 'scheduled' | 'running' | 'paused' | 'completed' | 'cancelled' | (string & {});
  [extra: string]: unknown;
}

export interface CampaignList {
  items: Campaign[];
  total: number;
}

export interface CampaignPreview {
  valid: number;
  sample: Record<string, unknown>[];
  max_contacts: number;
  estimated_credits: number;
  credits_per_minute: number;
  [extra: string]: unknown;
}

/** `POST /agents/{agent_id}/live-sessions` (201). */
export interface LiveSessionToken {
  /** `wss://…/api/v1/agents/{agent_id}/live` */
  ws_url: string;
  /** `vm_lst_…`, single use, valid for `expires_in` seconds (60). */
  token: string;
  expires_at: string;
  expires_in: number;
  /** `voicemint.live`: open the socket with `[subprotocol, token]`. */
  subprotocol: string;
}

// ── Voice Lab, Music, Video, Image (0.3.0) ──────────────────────────────────

export interface ClonedVoice {
  id: string;
  name: string;
  description?: string | null;
  /** instant | basic | advanced | professional | realtime */
  type?: string;
  /** pending | processing | training | completed | failed | cancelled */
  status: string;
  quality?: string;
  creator_id?: string;
  created_at?: string;
  updated_at?: string;
  training_progress?: number;
  audio_samples?: Array<Record<string, any>>;
  voice_characteristics?: Record<string, any>;
  [key: string]: any;
}

export interface VoiceCatalog {
  categories: Record<string, any>;
  total_voices: number;
  providers_available: string[];
  [key: string]: any;
}

export interface TranslationJob {
  job_id: string;
  /** pending | processing | completed | failed */
  status: string;
  progress?: number;
  current_step?: string | null;
  source_text?: string | null;
  translated_text?: string | null;
  translated_audio_url?: string | null;
  error?: string | null;
  created_at?: string;
  updated_at?: string;
  completed_at?: string | null;
  [key: string]: any;
}

export interface MusicTrack {
  track_id: string;
  audio_url: string;
  preview_url?: string;
  style?: string;
  duration_seconds?: number;
  metadata?: Record<string, any>;
  generation_time_ms?: number;
  credits_used?: number;
  created_at?: string;
  [key: string]: any;
}

export interface Song {
  id: number;
  title?: string;
  prompt?: string;
  lyrics?: string | null;
  language?: string;
  genre?: string;
  mood?: string | null;
  /** generating_music | completed | failed ... */
  status: string;
  audio_url?: string | null;
  cover_url?: string | null;
  duration?: number | null;
  music_job_id?: string | null;
  created_at?: string;
  [key: string]: any;
}

export interface GenerationCreated {
  generation_id: string;
  status: string;
  message?: string;
  estimated_time?: number | null;
  credits_estimated?: number;
  [key: string]: any;
}

export interface GenerationStatus {
  generation_id: string;
  /** pending | processing | completed | failed | cancelled */
  status: string;
  progress?: number;
  output_url?: string | null;
  thumbnail_url?: string | null;
  error_message?: string | null;
  processing_time_seconds?: number | null;
  metadata?: Record<string, any>;
  [key: string]: any;
}
