import { createHash, randomBytes } from 'node:crypto';
import zlib from 'node:zlib';

/** Shapes of the text canary. "text" is one plain sentence; the others suit format/convert tools. */
export type CanaryFormat = 'text' | 'json' | 'csv' | 'xml' | 'yaml' | 'md' | 'html' | 'sql';
export const CANARY_FORMATS: CanaryFormat[] = ['text', 'json', 'csv', 'xml', 'yaml', 'md', 'html', 'sql'];
export type FileKind = 'txt' | 'png' | 'csv' | 'json' | 'pdf';

const B32 = 'abcdefghijklmnopqrstuvwxyz234567';

/**
 * 80 random bits as 16 lowercase base32 characters (a-z, 2-7).
 * Lowercase letters and digits only: no URL, JSON, HTML, form or multipart escaping can change it,
 * so only real transforms (base64, hex, hashes, compression, encryption) can hide it.
 */
export function newToken(): string {
  const b = randomBytes(10);
  let bits = 0;
  let val = 0;
  let out = '';
  for (const x of b) {
    val = ((val << 8) | x) & 0xffff;
    bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  return out;
}

export const NOTICE = 'offline-proof synthetic test string, safe to ignore';

export function marker(token: string): string { return 'opc-' + token; }

/** The text that is typed into the page. Self-identifying, so a site operator who finds it in a log knows it is harmless. */
export function textCanary(format: CanaryFormat, token: string): string {
  const m = marker(token);
  switch (format) {
    case 'json': return JSON.stringify({ note: NOTICE, id: m, n: 42 });
    case 'csv': return 'note,id,n\n' + NOTICE.replace(/,/g, '') + ',' + m + ',42';
    case 'xml': return '<test note="' + NOTICE + '"><id>' + m + '</id></test>';
    case 'yaml': return 'note: ' + NOTICE + '\nid: ' + m + '\nn: 42';
    case 'md': return '# ' + NOTICE + '\n\nid: ' + m;
    case 'html': return '<p>' + NOTICE + ': ' + m + '</p>';
    case 'sql': return "SELECT '" + NOTICE + ': ' + m + "' AS note;";
    default: return NOTICE + ': ' + m;
  }
}

/** Picks a canary shape from words on the page (title, headings, placeholder, URL path). */
export function pickFormat(hints: string): CanaryFormat {
  const h = hints.toLowerCase();
  const rules: [CanaryFormat, RegExp][] = [
    ['json', /\bjson\b/], ['csv', /\bcsv\b/], ['yaml', /\bya?ml\b/], ['xml', /\bxml\b/],
    ['sql', /\bsql\b/], ['md', /\bmarkdown\b|\bmd\b/], ['html', /\bhtml\b/],
  ];
  let best: CanaryFormat = 'text';
  let pos = Infinity;
  for (const [f, re] of rules) {
    const m = re.exec(h);
    if (m && m.index < pos) { pos = m.index; best = f; }
  }
  return best;
}

export interface CanaryFile { kind: FileKind | 'custom'; name: string; mime: string; buffer: Buffer; sha256: string }

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function makePng(token: string): Buffer {
  const w = 64, h = 64;
  const seed = createHash('sha256').update(token).digest();
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      const cell = seed[((x >> 3) + (y >> 3) * 8) % 32];
      raw[o] = cell; raw[o + 1] = (cell * 7) & 0xff; raw[o + 2] = 255 - cell;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('tEXt', Buffer.from('Comment\0' + NOTICE + ': ' + marker(token), 'latin1')),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function makePdf(token: string): Buffer {
  const text = NOTICE + ': ' + marker(token);
  const stream = 'BT /F1 12 Tf 40 760 Td (' + text + ') Tj ET';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const xref = out.length;
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R /Info << /Title (' + marker(token) + ') >> >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(out, 'latin1');
}

export function makeFile(kind: FileKind, token: string): CanaryFile {
  const m = marker(token);
  let buffer: Buffer;
  let mime: string;
  switch (kind) {
    case 'png': buffer = makePng(token); mime = 'image/png'; break;
    case 'pdf': buffer = makePdf(token); mime = 'application/pdf'; break;
    case 'csv': buffer = Buffer.from('note,id,n\n' + Array.from({ length: 20 }, (_, i) => NOTICE.replace(/,/g, '') + ',' + m + ',' + i).join('\n') + '\n'); mime = 'text/csv'; break;
    case 'json': buffer = Buffer.from(JSON.stringify({ note: NOTICE, rows: Array.from({ length: 20 }, (_, i) => ({ id: m, n: i })) }, null, 1)); mime = 'application/json'; break;
    default: buffer = Buffer.from('synthetic test file from offline-proof, safe to ignore\n' + Array.from({ length: 20 }, (_, i) => 'line ' + (i + 1) + ': ' + m + ' (synthetic test data)').join('\n') + '\n'); mime = 'text/plain'; kind = 'txt';
  }
  return { kind, name: m + '.' + kind, mime, buffer, sha256: createHash('sha256').update(buffer).digest('hex') };
}

/**
 * Chooses a file type the page says it accepts (input[accept]).
 * Returns null when the page only accepts types offline-proof cannot generate.
 */
export function chooseFileKind(accept: string | null | undefined): FileKind | null {
  const a = String(accept || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  if (!a.length || a.includes('*/*') || a.includes('*')) return 'txt';
  const has = (...xs: string[]) => a.some((t) => xs.includes(t));
  if (has('.txt', 'text/plain', 'text/*')) return 'txt';
  if (has('.png', 'image/png', 'image/*')) return 'png';
  if (has('.csv', 'text/csv')) return 'csv';
  if (has('.json', 'application/json')) return 'json';
  if (has('.pdf', 'application/pdf')) return 'pdf';
  return null;
}
