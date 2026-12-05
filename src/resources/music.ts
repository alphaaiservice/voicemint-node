/**
 * Music: instrumental generation, Lyria 3 tracks and full songs.
 *
 * - `POST /music-generation/generate` (JSON) → `{ track_id, audio_url, duration_seconds, credits_used, ... }`
 * - `GET /music-generation/music-history` · `.../music-history/{id}` · `DELETE .../music-history/{id}`
 * - `POST /music/lyria3/generate` (form) → `{ track_id, audio_url, ... }`
 * - Songs: `POST /music/songs` → the song (`status: "generating_music"`,
 *   `music_job_id`); `GET /music/songs/{id}/jobs/{job_id}` →
 *   `{ status: processing | completed | failed, audio_url }`;
 *   `GET|DELETE /music/songs/{id}` · `GET /music/songs`
 */
import type { VoiceMint } from '../client.js';
import { VoiceMintError } from '../errors.js';
import type { MusicTrack, Song } from '../types.js';
import { Resource, compact, query, seg, textForm } from './base.js';
import { poll, type JobWaitOptions } from './polling.js';

export interface GenerateMusicParams {
  duration_seconds?: number;
  /** e.g. happy, sad, energetic, relaxed, uplifting */
  mood?: string;
  tempo_bpm?: number;
  key_signature?: string;
  time_signature?: string;
  instruments?: string[];
  parameters?: Record<string, unknown>;
  reference_track_id?: string;
  variation_amount?: number;
  loop?: boolean;
}

export interface LyriaParams {
  /** `clip` (default) | `pro` */
  variant?: 'clip' | 'pro';
  output_format?: 'mp3' | 'wav';
  instrumental_only?: boolean;
  lyrics?: string;
}

export interface CreateSongParams {
  /** Server defaults: Hindi, Bollywood, Romantic, Medium, 180 s. */
  language?: string;
  genre?: string;
  mood?: string;
  tempo?: string;
  duration_seconds?: number;
  instrumental?: boolean;
  custom_lyrics?: string;
  artist_slug?: string;
  persona_id?: number;
  vocal_gender?: string;
  weirdness?: number;
  style_influence?: number;
  exclude_styles?: string;
}

export class Songs extends Resource {
  /** Start a song; resolves at once with `status: "generating_music"`. `wait` resolves to it finished. */
  create(prompt: string, params: CreateSongParams = {}): Promise<Song> {
    return this.client.request('POST', '/music/songs', { json: compact({ prompt, ...params }) });
  }

  list(params: { limit?: number; search?: string } = {}): Promise<Song[] | Record<string, any>> {
    return this.client.request('GET', '/music/songs', { params: query(params) });
  }

  get(songId: number | string): Promise<Song> {
    return this.client.request('GET', `/music/songs/${seg(String(songId))}`);
  }

  delete(songId: number | string): Promise<Record<string, any>> {
    return this.client.request('DELETE', `/music/songs/${seg(String(songId))}`);
  }

  /** `{ status: processing | completed | failed, audio_url }`; polling it moves a finished render onto the song. */
  job(songId: number | string, jobId: string): Promise<{ status: string; audio_url: string | null }> {
    return this.client.request('GET', `/music/songs/${seg(String(songId))}/jobs/${seg(jobId)}`);
  }

  /**
   * Poll the song's render until `completed` and resolve to the song;
   * JobFailedError if it failed. `jobId` defaults to the song's `music_job_id`.
   * Polls every 5 s at first.
   */
  async wait(songId: number | string, options: JobWaitOptions & { jobId?: string } = {}): Promise<Song> {
    let jobId = options.jobId;
    if (!jobId) {
      const song = await this.get(songId);
      jobId = song.music_job_id ?? undefined;
      if (!jobId) {
        if (song.status === 'completed' || song.status === 'failed') return song;
        throw new VoiceMintError(`Song ${songId} has no render job to wait for`);
      }
    }
    const id = jobId;
    await poll(this.client, { fetch: () => this.job(songId, id), label: `Song ${songId}` }, {
      intervalMs: 5_000,
      ...options,
    });
    return this.get(songId);
  }
}

export class Music extends Resource {
  /** Songs with vocals and lyrics. */
  readonly songs: Songs;

  constructor(client: VoiceMint) {
    super(client);
    this.songs = new Songs(client);
  }

  /**
   * Generate an instrumental track (`style` e.g. electronic, ambient, pop,
   * rock, jazz, classical, hip-hop). Fetch the file with
   * `client.jobs.download(result.audio_url)`.
   */
  generate(style: string, params: GenerateMusicParams = {}): Promise<MusicTrack> {
    return this.client.request('POST', '/music-generation/generate', { json: compact({ style, ...params }) });
  }

  /** Google Lyria 3 track. */
  generateLyria(prompt: string, params: LyriaParams = {}): Promise<Record<string, any>> {
    return this.client.request('POST', '/music/lyria3/generate', { form: textForm({ prompt, ...params }) });
  }

  /** Your generated tracks, newest first. */
  history(params: { limit?: number } = {}): Promise<Record<string, any>> {
    return this.client.request('GET', '/music-generation/music-history', { params: query(params) });
  }

  getHistoryEntry(entryId: string): Promise<Record<string, any>> {
    return this.client.request('GET', `/music-generation/music-history/${seg(entryId)}`);
  }

  deleteHistoryEntry(entryId: string): Promise<Record<string, any>> {
    return this.client.request('DELETE', `/music-generation/music-history/${seg(entryId)}`);
  }
}
