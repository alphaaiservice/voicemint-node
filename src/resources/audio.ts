/**
 * Voice Lab: voice isolation, voice effects (voice changer) and audio tools.
 *
 * - `POST /audio-processing/isolate` (multipart `file`, `preset`, `options`
 *   JSON, `title`) → `{ jobId, status, progress, tracks }`
 * - `GET|DELETE /audio-processing/jobs/{id}` ·
 *   `GET /audio-processing/jobs/{id}/tracks/{track_id}` (audio) ·
 *   `GET /audio-processing/isolation-presets`
 * - `GET /voice-effects/effects` · `POST /voice-effects/apply` (multipart
 *   `file`, `effects` JSON list, `save_to_history`) → audio
 * - `POST /audio-processing/process` · `/convert` (→ audio) · `/info` (→ JSON) ·
 *   `GET /audio-processing/formats`
 */
import type { FileInput, FileOptions } from '../uploads.js';
import { Resource, multipart, seg } from './base.js';
import { poll, type JobWaitOptions } from './polling.js';
import { toAudioResult, type AudioResult } from './speech.js';

const AUDIO_ACCEPT = { Accept: 'audio/*, application/json' };

/** Presets accepted by `isolate`. */
export const ISOLATION_PRESETS = ['vocals', 'instrumental', 'karaoke', 'stems', 'drums_bass'] as const;
export type IsolationPreset = (typeof ISOLATION_PRESETS)[number];

/** An effect by name (`"robot"`) or with parameters. */
export type VoiceEffect = string | { type: string; parameters?: Record<string, unknown> };

export interface IsolateParams extends FileOptions {
  options?: Record<string, unknown>;
  title?: string;
}

export class Audio extends Resource {
  /**
   * Separate a recording. Resolves to the job `{ jobId, status, ... }`;
   * `waitJob` resolves to the finished job, whose `result.tracks` you fetch
   * with `downloadTrack`.
   */
  async isolate(file: FileInput, preset: IsolationPreset | string = 'vocals', params: IsolateParams = {}): Promise<Record<string, any>> {
    const form = await multipart('file', file, params, 'audio.wav', {
      preset,
      options: params.options ?? {},
      title: params.title,
    });
    return this.client.request('POST', '/audio-processing/isolate', { form });
  }

  getJob(jobId: string): Promise<Record<string, any>> {
    return this.client.request('GET', `/audio-processing/jobs/${seg(jobId)}`);
  }

  cancelJob(jobId: string): Promise<Record<string, any>> {
    return this.client.request('DELETE', `/audio-processing/jobs/${seg(jobId)}`);
  }

  /** Poll `getJob` until `completed` or `failed` (JobFailedError). */
  waitJob(jobId: string, options: JobWaitOptions = {}): Promise<Record<string, any>> {
    return poll(this.client, { fetch: () => this.getJob(jobId), label: `Isolation job ${jobId}` }, options);
  }

  /** One separated track's audio. */
  async downloadTrack(jobId: string, trackId: string): Promise<AudioResult> {
    const { headers, body } = await this.client.send('GET', `/audio-processing/jobs/${seg(jobId)}/tracks/${seg(trackId)}`, {
      headers: { Accept: '*/*' },
    });
    return toAudioResult(headers, body);
  }

  isolationPresets(): Promise<Record<string, any>> {
    return this.client.request('GET', '/audio-processing/isolation-presets');
  }

  /** The voice effects `applyEffects` accepts, with their parameters. */
  effects(): Promise<Record<string, any>> {
    return this.client.request('GET', '/voice-effects/effects');
  }

  /**
   * Voice changer: apply effects in order, e.g. `['robot']` or
   * `[{ type: 'pitch_shift', parameters: { semitones: 4 } }]`. With history
   * on, `headers` carry `x-history-id` and `x-processed-url`.
   */
  async applyEffects(
    file: FileInput,
    effects: VoiceEffect[],
    params: FileOptions & { save_to_history?: boolean } = {},
  ): Promise<AudioResult> {
    const list = effects.map((e) => (typeof e === 'string' ? { type: e, parameters: {} } : { parameters: {}, ...e }));
    const form = await multipart('file', file, params, 'audio.wav', {
      effects: JSON.stringify(list),
      save_to_history: params.save_to_history,
    });
    const { headers, body } = await this.client.send('POST', '/voice-effects/apply', { form, headers: AUDIO_ACCEPT });
    return toAudioResult(headers, body);
  }

  /**
   * Enhance / normalise / trim; `options` is the `processing_options` JSON
   * (`format` picks the output). The file name's extension must be supported.
   */
  async process(file: FileInput, options: Record<string, unknown>, fileOptions: FileOptions = {}): Promise<AudioResult> {
    const form = await multipart('file', file, fileOptions, 'audio.wav', { processing_options: JSON.stringify(options) });
    const { headers, body } = await this.client.send('POST', '/audio-processing/process', { form, headers: AUDIO_ACCEPT });
    return toAudioResult(headers, body);
  }

  /** Convert to `mp3` | `wav` | `flac` | `aac` | `ogg`. */
  async convert(
    file: FileInput,
    outputFormat: string,
    params: FileOptions & { options?: Record<string, unknown> } = {},
  ): Promise<AudioResult> {
    const form = await multipart('file', file, params, 'audio.wav', {
      output_format: outputFormat,
      options: params.options,
    });
    const { headers, body } = await this.client.send('POST', '/audio-processing/convert', { form, headers: AUDIO_ACCEPT });
    return toAudioResult(headers, body);
  }

  /** Duration, sample rate, channels, bitrate ... of a recording. */
  async info(file: FileInput, fileOptions: FileOptions = {}): Promise<Record<string, any>> {
    const form = await multipart('file', file, fileOptions, 'audio.wav');
    return this.client.request('POST', '/audio-processing/info', { form });
  }

  formats(): Promise<Record<string, any>> {
    return this.client.request('GET', '/audio-processing/formats');
  }
}
