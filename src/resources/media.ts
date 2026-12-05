/**
 * Video and Image generation, and the generation jobs they share.
 *
 * - `POST /generate/video` · `POST /generate/image` → `{ generation_id, status,
 *   message, estimated_time, credits_estimated }`
 * - `POST /generate/image-tool` `{ tool, generation_id | asset_id, parameters }` → the same
 * - `GET /generate/{id}/status` → `{ status, progress, output_url, thumbnail_url, error_message }`;
 *   `GET /generate/{id}` · `GET /generate/` · `POST /generate/{id}/cancel` · `/retry` ·
 *   `DELETE /generate/{id}`
 * - `GET /ai-models/video` · `GET /ai-models/image`
 * - `POST /generate/extended/video` · `GET /generate/extended/{id}/status`
 * - `POST /assets/upload` (multipart) → an asset usable as `asset_id`
 * - Video dubbing projects: `/video-dubbing/projects` ...
 */
import type { VoiceMint } from '../client.js';
import type { GenerationCreated, GenerationStatus } from '../types.js';
import type { FileInput, FileOptions } from '../uploads.js';
import { Resource, compact, multipart, query, seg, textForm } from './base.js';
import { download, poll, type JobWaitOptions } from './polling.js';
import { toAudioResult, type AudioResult } from './speech.js';

/** Tools accepted by `image.edit`. */
export const IMAGE_TOOLS = [
  'upscale_2x',
  'upscale_4x',
  'remove_bg',
  'style_transfer',
  'variations',
  'face_swap',
  'video_style_transfer',
  'image_caption',
  'img2prompt',
  'colorize',
  'qr_code_art',
  'outpaint',
] as const;
export type ImageTool = (typeof IMAGE_TOOLS)[number];

interface PromptHelp {
  enhance_prompt?: boolean;
  prompt_context?: string;
  prompt_tone?: string;
  prompt_domain?: string;
}

export interface GenerateVideoParams extends PromptHelp {
  model_id?: string;
  /** Seconds; server default 5. */
  duration?: number;
  /** Server default `720p`. */
  resolution?: string;
  /** Server default `16:9`. */
  aspect_ratio?: string;
  fps?: number;
  /** Animate this image. */
  image_url?: string;
  negative_prompt?: string;
  seed?: number;
  guidance_scale?: number;
  interpolate_output?: boolean;
  project_id?: string;
  auto_select_model?: boolean;
  quality_priority?: string;
}

export interface ExtendedVideoParams {
  /** Seconds; server default 60. */
  target_duration?: number;
  resolution?: string;
  aspect_ratio?: string;
  fps?: number;
  continuation_mode?: string;
  transition_type?: string;
  transition_duration?: number;
  expand_prompts?: boolean;
  project_id?: string;
}

export interface GenerateImageParams extends PromptHelp {
  model_id?: string;
  /** Server default 1024. */
  width?: number;
  /** Server default 1024. */
  height?: number;
  num_outputs?: number;
  negative_prompt?: string;
  seed?: number;
  guidance_scale?: number;
  num_inference_steps?: number;
  project_id?: string;
  auto_select_model?: boolean;
  quality_priority?: string;
}

export interface ImageEditParams {
  generation_id?: string;
  asset_id?: string;
  parameters?: Record<string, unknown>;
}

export interface ListGenerationsParams {
  generation_type?: 'video' | 'image';
  status?: string;
  project_id?: string;
  skip?: number;
  limit?: number;
}

/** Video / image generation jobs: status, wait, cancel, download. */
export class Jobs extends Resource {
  /** The full generation record. */
  get(generationId: string): Promise<Record<string, any>> {
    return this.client.request('GET', `/generate/${seg(generationId)}`);
  }

  /** `{ status: pending | processing | completed | failed | cancelled, progress, output_url, ... }` */
  status(generationId: string): Promise<GenerationStatus> {
    return this.client.request('GET', `/generate/${seg(generationId)}/status`);
  }

  /** `{ generations, total, skip, limit }` */
  list(params: ListGenerationsParams = {}): Promise<Record<string, any>> {
    return this.client.request('GET', '/generate/', { params: query({ ...params }) });
  }

  cancel(generationId: string): Promise<Record<string, any>> {
    return this.client.request('POST', `/generate/${seg(generationId)}/cancel`);
  }

  /** Run a failed generation again; resolves to the new job. */
  retry(generationId: string): Promise<GenerationCreated> {
    return this.client.request('POST', `/generate/${seg(generationId)}/retry`);
  }

  delete(generationId: string): Promise<Record<string, any>> {
    return this.client.request('DELETE', `/generate/${seg(generationId)}`);
  }

  /**
   * Poll `status` (2 s, then 1.5x longer, at most 15 s apart) until
   * `completed`; `output_url` is the result. JobFailedError when it failed or
   * was cancelled; WaitTimeoutError after `timeoutMs` (the job keeps running).
   */
  wait(generationId: string, options: JobWaitOptions = {}): Promise<GenerationStatus> {
    return poll(this.client, { fetch: () => this.status(generationId), label: `Generation ${generationId}` }, options);
  }

  /**
   * Fetch a result file (`output_url`, `audio_url`, ...) as bytes; also write
   * it to `path` when given. API URLs go with your key; other links (signed
   * storage URLs) without it.
   */
  async download(url: string, path?: string): Promise<Uint8Array> {
    const bytes = await download(this.client, url);
    if (path) {
      const { writeFile } = await import('node:fs/promises');
      await writeFile(path, bytes);
    }
    return bytes;
  }
}

/** Video dubbing projects: create, upload a video, dub, download the dubbed audio. */
export class VideoDubbing extends Resource {
  createProject(title?: string): Promise<Record<string, any>> {
    return this.client.request('POST', '/video-dubbing/projects', { form: textForm({ title }) });
  }

  listProjects(params: { limit?: number } = {}): Promise<Record<string, any>> {
    return this.client.request('GET', '/video-dubbing/projects', { params: query(params) });
  }

  getProject(projectId: string): Promise<Record<string, any>> {
    return this.client.request('GET', `/video-dubbing/projects/${seg(projectId)}`);
  }

  deleteProject(projectId: string): Promise<Record<string, any>> {
    return this.client.request('DELETE', `/video-dubbing/projects/${seg(projectId)}`);
  }

  /** Attach the source video (or audio). */
  async upload(projectId: string, file: FileInput, options: FileOptions = {}): Promise<Record<string, any>> {
    const form = await multipart('file', file, options, 'video.mp4');
    return this.client.request('POST', `/video-dubbing/projects/${seg(projectId)}/upload`, { form });
  }

  /** Dub into `targetLanguage` (`voice_id` default `nova`); resolves to the project. */
  dub(projectId: string, targetLanguage: string, params: { voice_id?: string } = {}): Promise<Record<string, any>> {
    return this.client.request('POST', `/video-dubbing/projects/${seg(projectId)}/dub`, {
      form: textForm({ target_language: targetLanguage, ...params }),
    });
  }

  /** The dubbed audio track for one language. */
  async download(projectId: string, targetLanguage: string): Promise<AudioResult> {
    const { headers, body } = await this.client.send(
      'GET',
      `/video-dubbing/projects/${seg(projectId)}/download/${seg(targetLanguage)}`,
      { headers: { Accept: '*/*' } },
    );
    return toAudioResult(headers, body);
  }
}

/** Text/image to video, long videos, and video dubbing (`video.dubbing`). */
export class Video extends Resource {
  readonly dubbing: VideoDubbing;

  constructor(client: VoiceMint) {
    super(client);
    this.dubbing = new VideoDubbing(client);
  }

  /** Start a video; then `client.jobs.wait(generation_id)`. */
  generate(prompt: string, params: GenerateVideoParams = {}): Promise<GenerationCreated> {
    return this.client.request('POST', '/generate/video', { json: compact({ prompt, ...params }) });
  }

  /** Video models you can pass as `model_id`. */
  models(): Promise<Record<string, any>> {
    return this.client.request('GET', '/ai-models/video');
  }

  /** A longer video stitched from several clips; follow it with `extendedStatus`. */
  createExtended(prompt: string, params: ExtendedVideoParams = {}): Promise<Record<string, any>> {
    return this.client.request('POST', '/generate/extended/video', { json: compact({ prompt, ...params }) });
  }

  extendedStatus(workflowId: string): Promise<Record<string, any>> {
    return this.client.request('GET', `/generate/extended/${seg(workflowId)}/status`);
  }
}

/** Text to image and image tools. */
export class Image extends Resource {
  /** Start an image; then `client.jobs.wait(generation_id)`. */
  generate(prompt: string, params: GenerateImageParams = {}): Promise<GenerationCreated> {
    return this.client.request('POST', '/generate/image', { json: compact({ prompt, ...params }) });
  }

  /**
   * Apply an image tool to one of your generations or an uploaded asset
   * (`upload`). Exactly one of `generation_id` / `asset_id`. Resolves to a
   * new generation job.
   */
  async edit(tool: ImageTool | string, params: ImageEditParams): Promise<GenerationCreated> {
    if ((params.generation_id === undefined) === (params.asset_id === undefined)) {
      throw new TypeError('Pass exactly one of generation_id or asset_id');
    }
    return this.client.request('POST', '/generate/image-tool', { json: compact({ tool, ...params }) });
  }

  /** Upload an image to your assets; its `id` works as `asset_id` in `edit`. */
  async upload(file: FileInput, options: FileOptions = {}): Promise<Record<string, any>> {
    const form = await multipart('file', file, options, 'image.png');
    return this.client.request('POST', '/assets/upload', { form });
  }

  /** Image models you can pass as `model_id`. */
  models(): Promise<Record<string, any>> {
    return this.client.request('GET', '/ai-models/image');
  }
}
