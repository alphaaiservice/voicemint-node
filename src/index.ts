export {
  VoiceMint,
  DEFAULT_BASE_URL,
  DEV_BASE_URL,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_MAX_RETRIES,
  MAX_RETRY_AFTER_SECONDS,
  USER_AGENT,
} from './client.js';
export type { ClientOptions, RequestOptions, FetchLike, QueryValue } from './client.js';
export {
  VoiceMintError,
  APIError,
  BadRequestError,
  AuthenticationError,
  InsufficientCreditsError,
  PermissionDeniedError,
  NotFoundError,
  ValidationError,
  RateLimitError,
  InternalServerError,
  APIConnectionError,
  APITimeoutError,
} from './errors.js';
export type { ListAgentsParams } from './resources/agents.js';
export { TERMINAL_CALL_STATUSES, WaitTimeoutError } from './resources/calls.js';
export type { CreateCallParams, ListCallsParams, WaitOptions } from './resources/calls.js';
export type { SearchNumbersParams, BuyNumberParams } from './resources/numbers.js';
export type { CampaignAction, ListCampaignsParams, ListContactsParams } from './resources/campaigns.js';
export type { CreateLiveSessionParams } from './resources/liveSessions.js';
export type { AudioResult, TextToSpeechOptions, TranscribeOptions } from './resources/speech.js';
export type { FileInput, FileOptions } from './uploads.js';
// Voice Lab, Music, Video, Image, Meet, jobs (0.3.0)
export { Voices } from './resources/voices.js';
export type { CloneVoiceParams, SpeakParams } from './resources/voices.js';
export { Translation } from './resources/translation.js';
export type { TranslateTextParams, TranslateAudioParams, DubParams } from './resources/translation.js';
export { Audio, ISOLATION_PRESETS } from './resources/audio.js';
export type { IsolationPreset, IsolateParams, VoiceEffect } from './resources/audio.js';
export { Music, Songs } from './resources/music.js';
export type { GenerateMusicParams, LyriaParams, CreateSongParams } from './resources/music.js';
export { Video, VideoDubbing, Image, Jobs, IMAGE_TOOLS } from './resources/media.js';
export type {
  ImageTool,
  GenerateVideoParams,
  ExtendedVideoParams,
  GenerateImageParams,
  ImageEditParams,
  ListGenerationsParams,
} from './resources/media.js';
export { Meet, Experts, Meets } from './resources/meet.js';
export type { CreateExpertParams, CreateMeetParams, UpdateMeetParams } from './resources/meet.js';
export {
  JobFailedError,
  DEFAULT_JOB_TIMEOUT_MS,
  DEFAULT_JOB_INTERVAL_MS,
  DEFAULT_JOB_MAX_INTERVAL_MS,
} from './resources/polling.js';
export type { JobWaitOptions } from './resources/polling.js';
export type * from './types.js';
export { VERSION } from './version.js';
export { VoiceMint as default } from './client.js';
