/** Turning the ways a caller can name a file into one multipart part. */

export type FileData = Blob | Uint8Array | ArrayBuffer | string;

/**
 * A file to upload:
 * - a `Blob`/`File` (a `File`'s name is used),
 * - raw bytes (`Uint8Array`, `Buffer`, `ArrayBuffer`),
 * - a filesystem path (string; read with node:fs),
 * - or `{ data, filename?, contentType? }` with any of the above as `data`.
 */
export type FileInput =
  | FileData
  | { data: FileData; filename?: string; contentType?: string };

export interface FileOptions {
  filename?: string;
  contentType?: string;
}

const TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  html: 'text/html',
  htm: 'text/html',
  json: 'application/json',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  webm: 'audio/webm',
  aac: 'audio/aac',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
};

export function guessContentType(filename: string): string {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  return TYPES[ext] ?? 'application/octet-stream';
}

function basename(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

/** Read `file` into a Blob with a filename, ready for FormData. */
export async function toFilePart(
  file: FileInput,
  options: FileOptions = {},
  defaultName = 'upload',
): Promise<{ blob: Blob; filename: string }> {
  let data: FileData;
  let filename = options.filename;
  let contentType = options.contentType;

  if (typeof file === 'object' && file !== null && 'data' in file && !(file instanceof Blob)) {
    data = file.data;
    filename = filename ?? file.filename;
    contentType = contentType ?? file.contentType;
  } else {
    data = file as FileData;
  }

  let bytes: Blob | Uint8Array;
  if (typeof data === 'string') {
    const { readFile } = await import('node:fs/promises');
    bytes = new Uint8Array(await readFile(data));
    filename = filename ?? basename(data);
  } else if (data instanceof Blob) {
    bytes = data;
    const named = (data as Blob & { name?: unknown }).name;
    if (!filename && typeof named === 'string' && named) filename = basename(named);
    contentType = contentType ?? (data.type || undefined);
  } else if (data instanceof ArrayBuffer) {
    bytes = new Uint8Array(data);
  } else if (data instanceof Uint8Array) {
    bytes = data;
  } else {
    throw new TypeError('Unsupported file input: pass a path, Blob, Uint8Array/Buffer or ArrayBuffer');
  }

  filename = filename || defaultName;
  contentType = contentType || guessContentType(filename);
  const blob = bytes instanceof Blob && bytes.type === contentType
    ? bytes
    : new Blob([bytes], { type: contentType });
  return { blob, filename };
}
