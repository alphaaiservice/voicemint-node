/**
 * `voicemint` command-line tool: the SDK from a terminal. Each command is a
 * thin wrapper over one SDK call (`VOICEMINT_API_KEY`, optional
 * `VOICEMINT_BASE_URL`). Placing a call and starting / resuming / cancelling
 * a campaign show a preview and ask first (`--yes` skips the question).
 *
 * Exit codes: 0 ok, 1 the API refused or failed, 2 usage or configuration
 * error, 3 not confirmed.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { parseArgs, type ParseArgsConfig } from 'node:util';

import { VoiceMint } from './client.js';
import { APIError, VoiceMintError } from './errors.js';
import { VERSION } from './version.js';

export const EXIT_OK = 0;
export const EXIT_API = 1;
export const EXIT_USAGE = 2;
export const EXIT_NOT_CONFIRMED = 3;
export const CLI_USER_AGENT = `voicemint-node/${VERSION} cli`;

export type Prompt = (question: string) => Promise<string | null>;

export interface CliOptions {
  client?: VoiceMint;
  prompt?: Prompt;
  stdout?: { write(s: string): unknown };
  stderr?: { write(s: string): unknown };
}

class Usage extends Error {}

type Options = NonNullable<ParseArgsConfig['options']>;
type Values = Record<string, string | boolean | string[] | undefined>;

interface Ctx {
  client: VoiceMint;
  values: Values;
  args: string[];
  /** Diagnostics and previews (stderr). */
  note(s: string): void;
}

interface Confirm {
  summary: string;
  details?: unknown;
}

interface Command {
  usage: string;
  options?: Options;
  positionals?: string[];
  /** When set, the command shows this preview and asks before running. */
  confirm?(ctx: Ctx): Promise<Confirm | null> | Confirm | null;
  run(ctx: Ctx): Promise<unknown>;
}

const str = { type: 'string' } as const;
const flag = { type: 'boolean' } as const;
const yes = { yes: { type: 'boolean', short: 'y' } } as const;
const out = { out: { type: 'string', short: 'o' } } as const;
const waitOpts = { wait: flag, timeout: str } as const;

function int(values: Values, name: string): number | undefined {
  const v = values[name];
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n)) throw new Usage(`--${name} expects a whole number, got '${v}'`);
  return n;
}

function num(values: Values, name: string): number | undefined {
  const v = values[name];
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Usage(`--${name} expects a number, got '${v}'`);
  return n;
}

function s(values: Values, name: string): string | undefined {
  const v = values[name];
  return typeof v === 'string' ? v : undefined;
}

async function readJson(path: unknown): Promise<any> {
  if (typeof path !== 'string') throw new Usage('--file is required');
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    throw new Usage(`cannot read ${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function vars(pairs: unknown): Record<string, string> | undefined {
  const res: Record<string, string> = {};
  for (const pair of (pairs as string[] | undefined) ?? []) {
    const i = pair.indexOf('=');
    if (i <= 0) throw new Usage(`--var expects KEY=VALUE, got '${pair}'`);
    res[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return Object.keys(res).length ? res : undefined;
}

function waitOptions(values: Values): { timeoutMs?: number } {
  const seconds = num(values, 'timeout');
  return seconds === undefined ? {} : { timeoutMs: seconds * 1000 };
}

function needOut(ctx: Ctx): void {
  if (!s(ctx.values, 'out')) throw new Usage('--out FILE is required');
}

/** Write `bytes` to --out and return a short record of it. */
async function save(ctx: Ctx, bytes: Uint8Array, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const path = s(ctx.values, 'out');
  if (!path) throw new Usage('--out FILE is required');
  await writeFile(path, bytes);
  return { ...extra, saved: path, bytes: bytes.byteLength };
}

/** After a generation: optionally wait for it and download the output. */
async function generation(ctx: Ctx, created: { generation_id: string }): Promise<unknown> {
  if (!ctx.values.wait && !ctx.values.out) return created;
  const done = await ctx.client.jobs.wait(created.generation_id, waitOptions(ctx.values));
  if (ctx.values.out && done.output_url) return save(ctx, await ctx.client.jobs.download(done.output_url), done);
  return done;
}

const campaignAction = (action: 'start' | 'pause' | 'resume' | 'cancel', ask: boolean): Command => ({
  usage: `campaigns ${action} <campaign_id>${ask ? ' [--yes]' : ''}`,
  options: ask ? { ...yes } : {},
  positionals: ['campaign_id'],
  confirm: ask
    ? async ({ client, args: [id] }) => {
        const campaign = await client.campaigns.get(id!);
        return {
          summary: `${action[0]!.toUpperCase()}${action.slice(1)} campaign '${campaign.name ?? id}' (${campaign.status ?? 'unknown'})?`,
          details: { campaign_id: id, action, name: campaign.name, status: campaign.status, counts: campaign.counts },
        };
      }
    : undefined,
  run: ({ client, args: [id] }) => client.campaigns.action(id!, action),
});

const COMMANDS: Record<string, Command> = {
  // ── Agents ────────────────────────────────────────────────────────────
  'agents list': {
    usage: 'agents list [--q TEXT] [--limit N] [--skip N]',
    options: { q: str, limit: str, skip: str },
    run: ({ client, values: v }) => client.agents.list({ q: s(v, 'q'), limit: int(v, 'limit'), skip: int(v, 'skip') }),
  },
  'agents get': {
    usage: 'agents get <agent_id>',
    positionals: ['agent_id'],
    run: ({ client, args: [id] }) => client.agents.get(id!),
  },
  'agents create': {
    usage: 'agents create --file agent.json',
    options: { file: str },
    async run({ client, values }) {
      const body = await readJson(values.file);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Usage('the agent file must hold a JSON object');
      return client.agents.create(body);
    },
  },
  'agents chat': {
    usage: 'agents chat <agent_id> <message> [--session ID]',
    options: { session: str },
    positionals: ['agent_id', 'message'],
    run: ({ client, values, args: [id, message] }) => client.agents.chat(id!, message!, s(values, 'session')),
  },
  // ── Calls ─────────────────────────────────────────────────────────────
  'calls place': {
    usage: 'calls place --agent ID --to +E164 [--from-number-id ID] [--purpose P] [--var KEY=VALUE ...] [--yes]',
    options: { agent: str, to: str, 'from-number-id': str, purpose: str, var: { type: 'string', multiple: true }, ...yes },
    async confirm({ client, values: v }) {
      if (!v.agent || !v.to) throw new Usage('calls place needs --agent and --to');
      const agent = await client.agents.get(String(v.agent));
      const balance = await client.credits.balance().catch(() => null);
      return {
        summary: `Call ${v.to} with agent '${agent.name ?? v.agent}'? This places a real phone call and spends credits.`,
        details: {
          agent_id: v.agent,
          to: v.to,
          from_number_id: v['from-number-id'] ?? '(default number)',
          variables: vars(v.var) ?? {},
          credits_available: balance?.total_available ?? null,
        },
      };
    },
    run({ client, values: v }) {
      return client.calls.create({
        agent_id: String(v.agent),
        to: String(v.to),
        from_number_id: s(v, 'from-number-id'),
        purpose: s(v, 'purpose') as 'service' | 'transactional' | 'promotional' | undefined,
        variables: vars(v.var),
      });
    },
  },
  'calls get': { usage: 'calls get <call_id>', positionals: ['call_id'], run: ({ client, args: [id] }) => client.calls.get(id!) },
  'calls list': {
    usage: 'calls list [--agent ID] [--status S] [--direction inbound|outbound] [--campaign ID] [--date-from D] [--date-to D] [--limit N] [--skip N]',
    options: { agent: str, status: str, direction: str, campaign: str, 'date-from': str, 'date-to': str, limit: str, skip: str },
    run: ({ client, values: v }) =>
      client.calls.list({
        agent_id: s(v, 'agent'),
        status: s(v, 'status') as any,
        direction: s(v, 'direction') as 'inbound' | 'outbound' | undefined,
        campaign_id: s(v, 'campaign'),
        date_from: s(v, 'date-from'),
        date_to: s(v, 'date-to'),
        limit: int(v, 'limit'),
        skip: int(v, 'skip'),
      }),
  },
  'calls wait': {
    usage: 'calls wait <call_id> [--timeout SECONDS]',
    options: { timeout: str },
    positionals: ['call_id'],
    run: ({ client, values, args: [id] }) => client.calls.wait(id!, waitOptions(values)),
  },
  // ── Campaigns ─────────────────────────────────────────────────────────
  'campaigns create': {
    usage: 'campaigns create --file campaign.json [--default-country CC] [--idempotency-key KEY]',
    options: { file: str, 'default-country': str, 'idempotency-key': str },
    async run({ client, values: v }) {
      const body = await readJson(v.file);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Usage('the campaign file must hold a JSON object');
      const { contacts, ...settings } = body;
      if (!Array.isArray(contacts)) throw new Usage('the campaign file needs a "contacts" array');
      return client.campaigns.createFromContacts(settings, contacts, {
        defaultCountry: s(v, 'default-country'),
        idempotencyKey: s(v, 'idempotency-key'),
      });
    },
  },
  'campaigns contacts add': {
    usage: 'campaigns contacts add <campaign_id> --file contacts.json [--default-country CC] [--idempotency-key KEY]',
    options: { file: str, 'default-country': str, 'idempotency-key': str },
    positionals: ['campaign_id'],
    async run({ client, values: v, args: [id] }) {
      const data = await readJson(v.file);
      const contacts = Array.isArray(data) ? data : data?.contacts;
      if (!Array.isArray(contacts)) throw new Usage('the contacts file must hold a JSON array or {"contacts": [...]}');
      return client.campaigns.addContacts(id!, contacts, {
        defaultCountry: s(v, 'default-country'),
        idempotencyKey: s(v, 'idempotency-key'),
      });
    },
  },
  'campaigns start': campaignAction('start', true),
  'campaigns pause': campaignAction('pause', false),
  'campaigns resume': campaignAction('resume', true),
  'campaigns cancel': campaignAction('cancel', true),
  'campaigns status': {
    usage: 'campaigns status <campaign_id>',
    positionals: ['campaign_id'],
    run: ({ client, args: [id] }) => client.campaigns.get(id!),
  },
  'campaigns results': {
    usage: 'campaigns results <campaign_id> [--status S] [--limit N] [--skip N]',
    options: { status: str, limit: str, skip: str },
    positionals: ['campaign_id'],
    run: ({ client, values: v, args: [id] }) =>
      client.campaigns.contacts(id!, { status: s(v, 'status') as any, limit: int(v, 'limit'), skip: int(v, 'skip') }),
  },
  credits: { usage: 'credits', run: ({ client }) => client.credits.balance() },
  // ── Voice Lab ─────────────────────────────────────────────────────────
  tts: {
    usage: 'tts <text> --out FILE [--voice V] [--format mp3|wav|ogg] [--speed X] [--provider P]',
    options: { voice: str, format: str, speed: str, provider: str, ...out },
    positionals: ['text'],
    async run(ctx) {
      const v = ctx.values;
      needOut(ctx);
      const res = await ctx.client.textToSpeech.create(ctx.args[0]!, {
        voice: s(v, 'voice'),
        format: s(v, 'format') as 'mp3' | 'wav' | 'ogg' | undefined,
        speed: num(v, 'speed'),
        provider: s(v, 'provider'),
      });
      return save(ctx, res.audio, { content_type: res.contentType });
    },
  },
  stt: {
    usage: 'stt <audio_file> [--language xx] [--provider P]',
    options: { language: str, provider: str },
    positionals: ['audio_file'],
    run: ({ client, values: v, args: [file] }) =>
      client.speechToText.transcribe(file!, { language: s(v, 'language'), provider: s(v, 'provider') }),
  },
  'voices list': { usage: 'voices list [--status S]', options: { status: str }, run: ({ client, values }) => client.voices.list({ status: s(values, 'status') }) },
  'voices clone': {
    usage: 'voices clone <audio_file> --name NAME [--description TEXT]',
    options: { name: str, description: str },
    positionals: ['audio_file'],
    run({ client, values: v, args: [file] }) {
      if (!v.name) throw new Usage('voices clone needs --name');
      return client.voices.clone(file!, { name: String(v.name), description: s(v, 'description') });
    },
  },
  'voices speak': {
    usage: 'voices speak <voice_id> <text> --out FILE [--format mp3]',
    options: { format: str, ...out },
    positionals: ['voice_id', 'text'],
    async run(ctx) {
      needOut(ctx);
      const res = await ctx.client.voices.speak(ctx.args[0]!, ctx.args[1]!, { output_format: s(ctx.values, 'format') });
      return save(ctx, res.audio, { content_type: res.contentType });
    },
  },
  translate: {
    usage: 'translate <text> --to LANG [--from LANG]',
    options: { to: str, from: str },
    positionals: ['text'],
    run({ client, values: v, args: [text] }) {
      if (!v.to) throw new Usage('translate needs --to');
      return client.translation.text(text!, String(v.to), { source_language: s(v, 'from') });
    },
  },
  isolate: {
    usage: 'isolate <audio_file> [--preset vocals|instrumental|karaoke|stems|drums_bass] [--wait] [--timeout SECONDS]',
    options: { preset: str, ...waitOpts },
    positionals: ['audio_file'],
    async run({ client, values: v, args: [file] }) {
      const job = await client.audio.isolate(file!, s(v, 'preset') ?? 'vocals');
      return v.wait ? client.audio.waitJob(String(job.jobId), waitOptions(v)) : job;
    },
  },
  // ── Music ─────────────────────────────────────────────────────────────
  'music generate': {
    usage: 'music generate <style> [--duration SECONDS] [--mood M] [--out FILE]',
    options: { duration: str, mood: str, ...out },
    positionals: ['style'],
    async run(ctx) {
      const track = await ctx.client.music.generate(ctx.args[0]!, {
        duration_seconds: int(ctx.values, 'duration'),
        mood: s(ctx.values, 'mood'),
      });
      return ctx.values.out ? save(ctx, await ctx.client.jobs.download(track.audio_url), track) : track;
    },
  },
  'music song': {
    usage: 'music song <prompt> [--language L] [--genre G] [--mood M] [--instrumental] [--wait] [--timeout SECONDS] [--out FILE]',
    options: { language: str, genre: str, mood: str, instrumental: flag, ...waitOpts, ...out },
    positionals: ['prompt'],
    async run(ctx) {
      const v = ctx.values;
      const song = await ctx.client.music.songs.create(ctx.args[0]!, {
        language: s(v, 'language'),
        genre: s(v, 'genre'),
        mood: s(v, 'mood'),
        instrumental: v.instrumental ? true : undefined,
      });
      if (!v.wait && !v.out) return song;
      const done = await ctx.client.music.songs.wait(song.id, { ...waitOptions(v), jobId: song.music_job_id ?? undefined });
      if (v.out && done.audio_url) return save(ctx, await ctx.client.jobs.download(done.audio_url), done);
      return done;
    },
  },
  // ── Video & Image ─────────────────────────────────────────────────────
  'image generate': {
    usage: 'image generate <prompt> [--model ID] [--width N] [--height N] [--wait] [--timeout SECONDS] [--out FILE]',
    options: { model: str, width: str, height: str, ...waitOpts, ...out },
    positionals: ['prompt'],
    async run(ctx) {
      const created = await ctx.client.image.generate(ctx.args[0]!, {
        model_id: s(ctx.values, 'model'),
        width: int(ctx.values, 'width'),
        height: int(ctx.values, 'height'),
      });
      return generation(ctx, created);
    },
  },
  'video generate': {
    usage: 'video generate <prompt> [--model ID] [--duration SECONDS] [--aspect-ratio 16:9] [--wait] [--timeout SECONDS] [--out FILE]',
    options: { model: str, duration: str, 'aspect-ratio': str, ...waitOpts, ...out },
    positionals: ['prompt'],
    async run(ctx) {
      const created = await ctx.client.video.generate(ctx.args[0]!, {
        model_id: s(ctx.values, 'model'),
        duration: int(ctx.values, 'duration'),
        aspect_ratio: s(ctx.values, 'aspect-ratio'),
      });
      return generation(ctx, created);
    },
  },
  'jobs status': {
    usage: 'jobs status <generation_id>',
    positionals: ['generation_id'],
    run: ({ client, args: [id] }) => client.jobs.status(id!),
  },
  'jobs wait': {
    usage: 'jobs wait <generation_id> [--timeout SECONDS] [--out FILE]',
    options: { timeout: str, ...out },
    positionals: ['generation_id'],
    run: (ctx) => generation({ ...ctx, values: { ...ctx.values, wait: true } }, { generation_id: ctx.args[0]! }),
  },
  'jobs download': {
    usage: 'jobs download <url> --out FILE',
    options: { ...out },
    positionals: ['url'],
    async run(ctx) {
      needOut(ctx);
      return save(ctx, await ctx.client.jobs.download(ctx.args[0]!), { url: ctx.args[0] });
    },
  },
  // ── Meet ──────────────────────────────────────────────────────────────
  'meet experts list': {
    usage: 'meet experts list [--category ID]',
    options: { category: str },
    run: ({ client, values }) => client.meet.experts.list({ category_id: s(values, 'category') }),
  },
  'meet meets list': { usage: 'meet meets list', run: ({ client }) => client.meet.meets.list() },
  'meet live-session': {
    usage: 'meet live-session <meet_id>',
    positionals: ['meet_id'],
    run: ({ client, args: [id] }) => client.meet.meets.createLiveSession(id!),
  },
};

export const USAGE = [
  'Usage: voicemint <command> [options] [--json]',
  '',
  'VoiceMint from the command line (uses VOICEMINT_API_KEY, optional VOICEMINT_BASE_URL).',
  '',
  ...Object.values(COMMANDS).map((c) => `  voicemint ${c.usage}`),
  '',
  'Exit codes: 0 ok, 1 API error, 2 usage, 3 not confirmed.',
].join('\n');

const ROW_KEYS = ['id', 'name', 'status', 'phone', 'to_number', 'number', 'agent_name', 'direction', 'started_at', 'created_at'];

function rows(result: any): any[] | null {
  if (Array.isArray(result)) return result;
  if (result && typeof result === 'object') {
    for (const key of ['items', 'generations', 'experts', 'meets', 'personas']) {
      if (Array.isArray(result[key])) return result[key];
    }
  }
  return null;
}

function human(result: any): string {
  const items = rows(result);
  if (items && items.every((i) => i && typeof i === 'object')) {
    const lines: string[] = items.map((item: any) =>
      ROW_KEYS.filter((k) => item[k] !== undefined && item[k] !== null && item[k] !== '').map((k) => String(item[k])).join('  '),
    );
    const total = result && !Array.isArray(result) ? result.total : undefined;
    lines.push(`(${items.length} shown${total !== undefined && total !== null ? ` of ${total})` : ')'}`);
    return lines.join('\n');
  }
  return JSON.stringify(result ?? null, null, 2);
}

async function defaultPrompt(question: string): Promise<string | null> {
  if (!process.stdin.isTTY) return null;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

function resolve(argv: string[]): { key: string; rest: string[] } | null {
  for (const n of [3, 2, 1]) {
    const key = argv.slice(0, n).join(' ');
    if (argv.length >= n && key in COMMANDS) return { key, rest: argv.slice(n) };
  }
  return null;
}

/** Run the CLI; resolves to the exit code. */
export async function main(argvIn: string[] = process.argv.slice(2), options: CliOptions = {}): Promise<number> {
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const println = (stream: { write(s: string): unknown }, line: string) => stream.write(`${line}\n`);
  const asJson = argvIn.includes('--json');
  const argv = argvIn.filter((a) => a !== '--json');

  if (argv[0] === '--version') {
    println(stdout, `voicemint ${VERSION}`);
    return EXIT_OK;
  }
  if (!argv.length || argv[0] === '--help' || argv[0] === '-h' || argv[0] === 'help') {
    println(argv.length ? stdout : stderr, USAGE);
    return argv.length ? EXIT_OK : EXIT_USAGE;
  }
  const found = resolve(argv);
  if (!found) {
    println(stderr, `voicemint: unknown command '${argv.slice(0, 2).join(' ')}'\n\n${USAGE}`);
    return EXIT_USAGE;
  }

  const command = COMMANDS[found.key]!;
  let client = options.client;
  try {
    let parsed: { values: Values; positionals: string[] };
    try {
      parsed = parseArgs({ args: found.rest, options: command.options ?? {}, allowPositionals: true, strict: true }) as any;
    } catch (e) {
      throw new Usage(`${e instanceof Error ? e.message : String(e)}\nusage: voicemint ${command.usage}`);
    }
    if (parsed.positionals.length !== (command.positionals ?? []).length) {
      throw new Usage(`usage: voicemint ${command.usage}`);
    }
    client ??= new VoiceMint({ defaultHeaders: { 'User-Agent': CLI_USER_AGENT } });
    const ctx: Ctx = { client, values: parsed.values, args: parsed.positionals, note: (line) => println(stderr, line) };

    if (command.confirm) {
      const preview = await command.confirm(ctx);
      if (preview) {
        println(stderr, preview.summary);
        if (preview.details !== undefined) println(stderr, JSON.stringify(preview.details, null, 2));
        if (!parsed.values.yes) {
          const answer = await (options.prompt ?? defaultPrompt)('Proceed? [y/N] ');
          if (answer === null) {
            println(stderr, 'voicemint: not confirmed (no terminal to ask): pass --yes to proceed.');
            return EXIT_NOT_CONFIRMED;
          }
          if (!['y', 'yes'].includes(answer.trim().toLowerCase())) {
            println(stderr, 'voicemint: cancelled.');
            return EXIT_NOT_CONFIRMED;
          }
        }
      }
    }

    const result = await command.run(ctx);
    println(stdout, asJson ? JSON.stringify(result ?? null, null, 2) : human(result));
    return EXIT_OK;
  } catch (e) {
    if (e instanceof Usage) {
      println(stderr, `voicemint: ${e.message}`);
      return EXIT_USAGE;
    }
    if (e instanceof APIError) {
      if (asJson) println(stdout, JSON.stringify({ error: { status: e.status, message: e.message, body: e.body ?? null } }));
      println(stderr, `voicemint: API error ${e.status}: ${e.message}`);
      return EXIT_API;
    }
    if (e instanceof VoiceMintError) {
      println(stderr, `voicemint: ${e.message}`);
      return client ? EXIT_API : EXIT_USAGE;
    }
    if (e instanceof TypeError || (e as NodeJS.ErrnoException)?.code === 'ENOENT') {
      println(stderr, `voicemint: ${(e as Error).message}`);
      return EXIT_USAGE;
    }
    throw e;
  }
}
