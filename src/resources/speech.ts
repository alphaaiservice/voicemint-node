/**
 * Speech: the TTS and STT endpoints the VoiceMint web app uses.
 *
 * - Text to speech: `POST /text-to-speech/` (backend/app/api/endpoints/speech/
 *   text_to_speech.py `text_to_speech`; body TextToSpeechRequest in
 *   backend/app/schemas/requests.py). The response body is the audio
 *   (`audio/<format>`) with `X-Audio-URL`, `X-Audio-Duration`,
 *   `X-History-Entry-ID` headers. The trailing slash is part of the route.
 * - Speech to text: `POST /speech-to-text/transcribe` (backend/app/api/
 *   endpoints/speech/speech_to_text.py `speech_to_text`): multipart `file`
 *   plus form fields, returns TranscriptionResult JSON.
 */
import { VoiceMintError } from '../errors.js';
import type { Transcription } from '../types.js';
import type { FileInput } from '../uploads.js';
import { toFilePart } from '../uploads.js';
import { Resource, compact } from './base.js';

export const TTS_PATH = '/text-to-speech/';
export const STT_PATH = '/speech-to-text/transcribe';

export interface TextToSpeechOptions {
  /** e.g. "alloy" (OpenAI) or a Gemini voice such as "Kore" with provider "gemini". */
  voice?: string;
  /** 0.5 - 2.0 */
  speed?: number;
  /** Default "mp3". */
  format?: 'mp3' | 'wav' | 'ogg';
  /** "openai" (server default) or "gemini" (premium). */
  provider?: string;
  saveToHistory?: boolean;
  /** "tts" (default) or "voiceover". */
  historyType?: 'tts' | 'voiceover';
}

export interface AudioResult {
  /** The audio file's bytes. */
  audio: Uint8Array;
  contentType: string;
  /** Stored copy, only when `saveToHistory: true`. */
  audioUrl: string | null;
  /** Generation time in seconds reported by the server. */
  duration: number | null;
  historyEntryId: string | null;
  /** Every response header (lower-case names), e.g. `x-history-id` from voice effects. */
  headers: Record<string, string>;
}

/** @internal Audio bytes + headers from a `send` result. */
export function toAudioResult(headers: Headers, body: unknown): AudioResult {
  let audio: Uint8Array;
  if (body instanceof Uint8Array) audio = body;
  else if (body === undefined) audio = new Uint8Array(0);
  else throw new VoiceMintError('Expected audio but got a non-audio response.');
  const duration = Number.parseFloat(headers.get('x-audio-duration') ?? '');
  const all: Record<string, string> = {};
  headers.forEach((value, key) => {
    all[key.toLowerCase()] = value;
  });
  return {
    audio,
    contentType: headers.get('content-type') ?? '',
    audioUrl: headers.get('x-audio-url') || null,
    duration: Number.isFinite(duration) ? duration : null,
    historyEntryId: headers.get('x-history-entry-id') || null,
    headers: all,
  };
}

export interface TranscribeOptions {
  /** 2-letter code; server default "en". */
  language?: string;
  includeTimestamps?: boolean;
  /** "openai" (fast) or "gemini" (emotion-focused). */
  provider?: string;
  /** Server default true. */
  saveToHistory?: boolean;
  filename?: string;
  contentType?: string;
}

export class TextToSpeech extends Resource {
  /** Synthesize `text`; resolves to the audio bytes. Costs credits (402 if short). */
  async create(text: string, options: TextToSpeechOptions = {}): Promise<AudioResult> {
    const json = compact({
      text,
      voice: options.voice,
      speed: options.speed,
      format: options.format ?? 'mp3',
      provider: options.provider,
      save_to_history: options.saveToHistory,
      history_type: options.historyType,
    });
    const { headers, body } = await this.client.send('POST', TTS_PATH, {
      json,
      headers: { Accept: 'audio/*, application/json' },
    });
    if (!(body instanceof Uint8Array) && body !== undefined) {
      throw new VoiceMintError('Expected audio from text-to-speech but got a non-audio response.');
    }
    return toAudioResult(headers, body);
  }
}

export class SpeechToText extends Resource {
  /** Transcribe an audio file (mp3, wav, ogg, m4a, flac, webm). */
  async transcribe(file: FileInput, options: TranscribeOptions = {}): Promise<Transcription> {
    const part = await toFilePart(file, options, 'audio.mp3');
    const form = new FormData();
    form.append('file', part.blob, part.filename);
    const fields = compact({
      language: options.language,
      include_timestamps: options.includeTimestamps,
      provider: options.provider,
      save_to_history: options.saveToHistory,
    });
    for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
    return this.client.request('POST', STT_PATH, { form });
  }
}
