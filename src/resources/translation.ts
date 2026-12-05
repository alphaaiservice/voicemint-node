/**
 * Voice Lab: translation and dubbing.
 *
 * - `POST /translation/translate-text` (JSON) → TranslateTextResponse
 * - `POST /translation/translate-audio` (multipart `file`, options in the query) → audio
 * - `POST /translation/detect-language` `{ text }` · `GET /translation/languages`
 * - `POST /translation/translate-audio-job` (multipart) → job;
 *   `GET /translation/job/{id}/status` · `/result` · `GET /translation/jobs` ·
 *   `DELETE /translation/job/{id}`
 * - `POST /dubbing/dub` (multipart `file`, options in the query) → dubbed audio (wav)
 */
import type { TranslationJob } from '../types.js';
import type { FileInput, FileOptions } from '../uploads.js';
import { Resource, compact, multipart, query, seg } from './base.js';
import { poll, type JobWaitOptions } from './polling.js';
import { toAudioResult, type AudioResult } from './speech.js';

const AUDIO_ACCEPT = { Accept: 'audio/*, application/json' };

export interface TranslateTextParams {
  /** Default `auto`. */
  source_language?: string;
  /** `text` (default) | `audio` | `both`. */
  format?: 'text' | 'audio' | 'both';
  preserve_formatting?: boolean;
  context?: string;
  glossary?: Record<string, string>;
  /** `openai` | `google` | `azure` | `auto` (default). */
  provider?: string;
}

export interface TranslateAudioParams extends FileOptions {
  source_language?: string;
  preserve_voice?: boolean;
  voice_id?: string;
  enhance_audio?: boolean;
  provider?: string;
}

export interface DubParams extends FileOptions {
  voice?: string;
  preserve_timing?: boolean;
  provider?: string;
}

export class Translation extends Resource {
  /** Translate text. */
  text(text: string, targetLanguage: string, params: TranslateTextParams = {}): Promise<Record<string, any>> {
    return this.client.request('POST', '/translation/translate-text', {
      json: compact({ text, target_language: targetLanguage, ...params }),
    });
  }

  /** Speech in, translated speech out. The upload must be audio, at least 1 KB. */
  async audio(file: FileInput, targetLanguage: string, params: TranslateAudioParams = {}): Promise<AudioResult> {
    const { filename, contentType, ...rest } = params;
    const form = await multipart('file', file, { filename, contentType }, 'audio.mp3');
    const { headers, body } = await this.client.send('POST', '/translation/translate-audio', {
      params: query({ target_language: targetLanguage, ...rest }),
      form,
      headers: AUDIO_ACCEPT,
    });
    return toAudioResult(headers, body);
  }

  detectLanguage(text: string): Promise<Record<string, any>> {
    return this.client.request('POST', '/translation/detect-language', { json: { text } });
  }

  /** Supported languages (text, audio and auto-detection). */
  languages(): Promise<Record<string, any>> {
    return this.client.request('GET', '/translation/languages');
  }

  /** Translate a longer recording in the background; follow it with `waitJob`. */
  async createAudioJob(
    file: FileInput,
    targetLanguage: string,
    params: FileOptions & { source_language?: string; preserve_voice?: boolean } = {},
  ): Promise<TranslationJob> {
    const { filename, contentType, ...rest } = params;
    const form = await multipart('file', file, { filename, contentType }, 'audio.mp3', {
      target_language: targetLanguage,
      ...rest,
    });
    return this.client.request('POST', '/translation/translate-audio-job', { form });
  }

  getJob(jobId: string): Promise<TranslationJob> {
    return this.client.request('GET', `/translation/job/${seg(jobId)}/status`);
  }

  /** Source and translated text, and `translated_audio_url`. */
  jobResult(jobId: string): Promise<Record<string, any>> {
    return this.client.request('GET', `/translation/job/${seg(jobId)}/result`);
  }

  listJobs(params: { limit?: number; status?: string } = {}): Promise<TranslationJob[]> {
    return this.client.request('GET', '/translation/jobs', { params: query(params) });
  }

  deleteJob(jobId: string): Promise<Record<string, any>> {
    return this.client.request('DELETE', `/translation/job/${seg(jobId)}`);
  }

  /** Poll `getJob` until `completed` (resolved) or `failed` (JobFailedError). */
  waitJob(jobId: string, options: JobWaitOptions = {}): Promise<TranslationJob> {
    return poll(this.client, { fetch: () => this.getJob(jobId), label: `Translation job ${jobId}` }, options);
  }

  /** Dub an audio file; resolves to the dubbed audio (wav). Costs credits. */
  async dub(file: FileInput, targetLanguage: string, sourceLanguage: string, params: DubParams = {}): Promise<AudioResult> {
    const { filename, contentType, ...rest } = params;
    const form = await multipart('file', file, { filename, contentType }, 'audio.mp3');
    const { headers, body } = await this.client.send('POST', '/dubbing/dub', {
      params: query({ source_language: sourceLanguage, target_language: targetLanguage, ...rest }),
      form,
      headers: AUDIO_ACCEPT,
    });
    return toAudioResult(headers, body);
  }
}
