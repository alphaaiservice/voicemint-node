/**
 * Voice Lab: cloned voices and the voice catalogue.
 *
 * - `GET /voice-cloning/voices` · `GET|DELETE /voice-cloning/voice/{id}`
 * - `POST /voice-cloning/clone` (multipart: `file`, `voice_name`,
 *   `description`, `metadata`) → `{ voice_id, status, characteristics, preview_url }`
 * - `POST /voice-cloning/generate` (JSON) → the audio itself
 * - `GET /voice-profiles/catalog` → premade voices by category
 */
import type { ClonedVoice, VoiceCatalog } from '../types.js';
import type { FileInput, FileOptions } from '../uploads.js';
import { Resource, compact, multipart, query, seg } from './base.js';
import { toAudioResult, type AudioResult } from './speech.js';

export interface CloneVoiceParams extends FileOptions {
  name: string;
  description?: string;
  /** Free-form details stored with the voice (sent as JSON). */
  metadata?: Record<string, unknown> | string;
}

export interface SpeakParams {
  /** Default `mp3`. */
  output_format?: string;
  speed?: number;
  pitch?: number;
  emotion?: string;
  style?: string;
}

export class Voices extends Resource {
  /** Your cloned voices; `status` filters (`completed`, `training`, ...). */
  list(params: { status?: string; public_only?: boolean } = {}): Promise<ClonedVoice[]> {
    return this.client.request('GET', '/voice-cloning/voices', { params: query(params) });
  }

  get(voiceId: string): Promise<ClonedVoice> {
    return this.client.request('GET', `/voice-cloning/voice/${seg(voiceId)}`);
  }

  /**
   * Clone a voice from one clean recording (10 s or more, one speaker).
   * Resolves to `{ voice_id, status, ... }`; use `voice_id` with `speak`.
   * Costs credits.
   */
  async clone(file: FileInput, params: CloneVoiceParams): Promise<Record<string, any>> {
    const form = await multipart('file', file, params, 'sample.wav', {
      voice_name: params.name,
      description: params.description,
      metadata: params.metadata,
    });
    return this.client.request('POST', '/voice-cloning/clone', { form });
  }

  delete(voiceId: string): Promise<Record<string, any>> {
    return this.client.request('DELETE', `/voice-cloning/voice/${seg(voiceId)}`);
  }

  /** Say `text` in a cloned voice; resolves to the audio. */
  async speak(voiceId: string, text: string, params: SpeakParams = {}): Promise<AudioResult> {
    const { headers, body } = await this.client.send('POST', '/voice-cloning/generate', {
      json: compact({ text, voice_clone_id: voiceId, ...params }),
      headers: { Accept: 'audio/*, application/json' },
    });
    return toAudioResult(headers, body);
  }

  /** Premade voices by category, with the providers available. */
  catalog(params: { category?: string; skip?: number; limit?: number } = {}): Promise<VoiceCatalog> {
    return this.client.request('GET', '/voice-profiles/catalog', { params: query(params) });
  }
}
