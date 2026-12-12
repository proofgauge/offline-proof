import { createHash } from 'node:crypto';
import zlib from 'node:zlib';

/** One thing to look for, already turned into the exact bytes (as a latin1 string) that would appear on the wire. */
export interface Needle {
  canaryId: string;
  /** token = the random marker; partial = first/last 10 characters; derived = a hash of the canary; file-hash / file-bytes = the canary file */
  kind: 'token' | 'partial' | 'derived' | 'file-hash' | 'file-bytes';
  variant: string;
  /** latin1 string of the bytes; lowercased when caseInsensitive */
  s: string;
  ci: boolean;
}

export interface Hit {
  canaryId: string;
  kind: Needle['kind'];
  variant: string;
  /** How the value was reached, e.g. ["body", "json $.d", "base64", "gzip"]. */
  chain: string[];
  snippet?: string;
}

export interface CanarySpec {
  id: string;
  token: string;
  /** Exact typed text (text canary) for derived hashes. */
  text?: string;
  /** File bytes (file canary). */
  file?: Buffer;
  /** Random windows of a user-supplied file. */
  windows?: Buffer[];
}

const lat = (b: Buffer) => b.toString('latin1');

/**
 * Base64 of a needle as it would appear INSIDE a longer base64 stream.
 * The characters depend on the needle's byte offset modulo 3, so all three alignments are produced,
 * with the characters that also depend on neighbouring bytes cut off.
 */
export function base64Aligned(needle: Buffer, url = false): string[] {
  const out: string[] = [];
  for (let s = 0; s < 3; s++) {
    let b = Buffer.concat([Buffer.alloc(s, 0x41), needle]).toString('base64');
    b = b.replace(/=+$/, '');
    if ((s + needle.length) % 3 !== 0) b = b.slice(0, -1);
    b = b.slice([0, 2, 3][s]);
    if (url) b = b.replace(/\+/g, '-').replace(/\//g, '_');
    if (b.length >= 8) out.push(b);
  }
  return out;
}

function textVariants(id: string, kind: Needle['kind'], value: string): Needle[] {
  const u = Buffer.from(value, 'utf8');
  const n: Needle[] = [
    { canaryId: id, kind, variant: 'plain', s: lat(u).toLowerCase(), ci: true },
    { canaryId: id, kind, variant: 'utf-16le', s: lat(Buffer.from(value, 'utf16le')).toLowerCase(), ci: true },
    { canaryId: id, kind, variant: 'utf-16be', s: lat(Buffer.from(value, 'utf16le').swap16()).toLowerCase(), ci: true },
    { canaryId: id, kind, variant: 'hex', s: u.toString('hex'), ci: true },
  ];
  for (const b of base64Aligned(u)) n.push({ canaryId: id, kind, variant: 'base64', s: b, ci: false });
  for (const b of base64Aligned(u, true)) if (!n.some((x) => x.s === b)) n.push({ canaryId: id, kind, variant: 'base64url', s: b, ci: false });
  return n;
}

function digestNeedles(id: string, kind: Needle['kind'], data: Buffer, label: string, algos = ['sha256', 'sha1', 'md5']): Needle[] {
  const out: Needle[] = [];
  for (const a of algos) {
    const d = createHash(a).update(data).digest();
    out.push({ canaryId: id, kind, variant: a + ' of ' + label + ' (hex)', s: d.toString('hex'), ci: true });
    out.push({ canaryId: id, kind, variant: a + ' of ' + label + ' (base64)', s: d.toString('base64').replace(/=+$/, ''), ci: false });
    out.push({ canaryId: id, kind, variant: a + ' of ' + label + ' (base64url)', s: d.toString('base64url'), ci: false });
  }
  return out;
}

export function buildNeedles(specs: CanarySpec[]): Needle[] {
  const n: Needle[] = [];
  for (const c of specs) {
    n.push(...textVariants(c.id, 'token', c.token));
    n.push({ canaryId: c.id, kind: 'partial', variant: 'first 10 characters', s: c.token.slice(0, 10), ci: true });
    n.push({ canaryId: c.id, kind: 'partial', variant: 'last 10 characters', s: c.token.slice(-10), ci: true });
    n.push(...digestNeedles(c.id, 'derived', Buffer.from(c.token), 'the token'));
    n.push(...digestNeedles(c.id, 'derived', Buffer.from('opc-' + c.token), 'the marker'));
    if (c.text) n.push(...digestNeedles(c.id, 'derived', Buffer.from(c.text, 'utf8'), 'the typed text'));
    if (c.file) n.push(...digestNeedles(c.id, 'file-hash', c.file, 'the file', ['sha256', 'sha1', 'md5']));
    for (const w of c.windows || []) n.push({ canaryId: c.id, kind: 'file-bytes', variant: 'bytes of the file', s: lat(w), ci: false });
  }
  return n;
}

/** In-page matching uses only the cheap, high-signal needles. */
export function pageNeedles(specs: CanarySpec[]): { id: string; ci: [string, string][]; cs: [string, string][] }[] {
  return specs.map((c) => {
    const ns = buildNeedles([{ id: c.id, token: c.token, text: c.text }]).filter((x) => x.kind === 'token' && ['plain', 'hex', 'base64', 'base64url'].includes(x.variant));
    return { id: c.id, ci: ns.filter((x) => x.ci).map((x) => [x.s, x.variant] as [string, string]), cs: ns.filter((x) => !x.ci).map((x) => [x.s, x.variant] as [string, string]) };
  });
}

export interface ScanBudget { bytes: number; snippets: boolean; tokens: string[] }
export function newBudget(tokens: string[], snippets = false): ScanBudget { return { bytes: 32 * 1024 * 1024, snippets, tokens }; }

const MAX_OUT = 8 * 1024 * 1024;
const MAX_DEPTH = 3;
const B64ISH = /^[A-Za-z0-9+/_-]{20,}={0,2}$/;
const HEXISH = /^(?:[0-9a-fA-F]{2}){10,}$/;

function searchRaw(buf: Buffer, needles: Needle[], chain: string[], out: Hit[], budget: ScanBudget) {
  const hay = lat(buf);
  let low: string | null = null;
  for (const n of needles) {
    let idx: number;
    if (n.ci) { low ??= hay.toLowerCase(); idx = low.indexOf(n.s); } else idx = hay.indexOf(n.s);
    if (idx >= 0) {
      const h: Hit = { canaryId: n.canaryId, kind: n.kind, variant: n.variant, chain: chain.slice() };
      if (budget.snippets) {
        let sn = hay.slice(Math.max(0, idx - 24), idx + n.s.length + 24).replace(/[^\x20-\x7e]/g, '.');
        for (const t of budget.tokens) sn = sn.split(t).join('<canary>');
        h.snippet = sn;
      }
      out.push(h);
    }
  }
}

function tryDecompress(buf: Buffer, encoding: string): { name: string; out: Buffer }[] {
  const res: { name: string; out: Buffer }[] = [];
  const opt = { maxOutputLength: MAX_OUT };
  const enc = encoding.toLowerCase();
  const attempt = (name: string, f: () => Buffer) => { try { const o = f(); if (o.length) res.push({ name, out: o }); } catch { /* not this format */ } };
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) attempt('gzip', () => zlib.gunzipSync(buf, opt));
  else if (buf.length >= 2 && buf[0] === 0x78 && ((buf[0] << 8) | buf[1]) % 31 === 0) attempt('deflate', () => zlib.inflateSync(buf, opt));
  else if (/\bdeflate\b/.test(enc)) attempt('deflate (raw)', () => zlib.inflateRawSync(buf, opt));
  if (/\bbr\b/.test(enc)) attempt('brotli', () => zlib.brotliDecompressSync(buf, opt));
  const zs = (zlib as unknown as { zstdDecompressSync?: (b: Buffer, o?: unknown) => Buffer }).zstdDecompressSync;
  if (zs && buf.length >= 4 && buf.readUInt32LE(0) === 0xfd2fb528) attempt('zstd', () => zs(buf, opt));
  return res;
}

function isText(buf: Buffer): boolean {
  if (!buf.length) return false;
  let bad = 0;
  const n = Math.min(buf.length, 4096);
  for (let i = 0; i < n; i++) { const b = buf[i]; if (b < 9 || (b > 13 && b < 32) || b === 127) bad++; }
  return bad / n < 0.02;
}

function scanString(s: string, needles: Needle[], chain: string[], depth: number, out: Hit[], budget: ScanBudget) {
  const t = s.trim();
  if (depth >= MAX_DEPTH || t.length < 20) return;
  if (B64ISH.test(t)) {
    const b = Buffer.from(t.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    if (b.length >= 10) scan(b, needles, [...chain, 'base64'], depth + 1, out, budget, '', '');
  }
  if (HEXISH.test(t)) scan(Buffer.from(t, 'hex'), needles, [...chain, 'hex'], depth + 1, out, budget, '', '');
  if (/^[[{]/.test(t)) { try { walkJson(JSON.parse(t), '$', needles, [...chain, 'json string'], depth + 1, out, budget); } catch { /* not JSON */ } }
}

function walkJson(v: unknown, p: string, needles: Needle[], chain: string[], depth: number, out: Hit[], budget: ScanBudget, count = { n: 0 }) {
  if (count.n++ > 20000) return;
  if (typeof v === 'string') { scanString(v, needles, [...chain, 'json ' + p], depth, out, budget); return; }
  if (Array.isArray(v)) { v.forEach((x, i) => walkJson(x, p + '[' + i + ']', needles, chain, depth, out, budget, count)); return; }
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walkJson(x, p + '.' + k, needles, chain, depth, out, budget, count);
}

function multipart(buf: Buffer, contentType: string): { name: string; filename?: string; headers: string; body: Buffer }[] | null {
  let boundary = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType)?.slice(1).find(Boolean);
  const s = lat(buf);
  if (!boundary) { const m = /^--([^\r\n]{1,200})\r\n/.exec(s); if (!m) return null; boundary = m[1]; }
  const sep = '--' + boundary;
  const parts = s.split(sep).slice(1).filter((p) => !p.startsWith('--'));
  if (!parts.length) return null;
  return parts.map((p) => {
    const body = p.replace(/^\r\n/, '');
    const i = body.indexOf('\r\n\r\n');
    const headers = i >= 0 ? body.slice(0, i) : '';
    let content = i >= 0 ? body.slice(i + 4) : body;
    content = content.replace(/\r\n$/, '');
    const name = /name="([^"]*)"/i.exec(headers)?.[1] || '';
    const filename = /filename="([^"]*)"/i.exec(headers)?.[1];
    return { name, filename, headers, body: Buffer.from(content, 'latin1') };
  });
}

/**
 * Searches a buffer and everything that can be decoded from it (depth <= 3):
 * compression (gzip/zlib/deflate/brotli/zstd, also without a header), JSON values, form fields,
 * multipart parts, and base64 / hex strings inside them.
 */
export function scan(buf: Buffer, needles: Needle[], chain: string[], depth: number, out: Hit[], budget: ScanBudget, contentType = '', contentEncoding = ''): void {
  if (!buf || !buf.length || budget.bytes <= 0) return;
  budget.bytes -= buf.length;
  searchRaw(buf, needles, chain, out, budget);
  if (depth >= MAX_DEPTH) return;
  for (const d of tryDecompress(buf, contentEncoding)) scan(d.out, needles, [...chain, d.name], depth + 1, out, budget, '', '');
  const ct = contentType.toLowerCase();
  const mp = /multipart\//.test(ct) || (!ct && /^--[^\r\n]{1,200}\r\n/.test(lat(buf.subarray(0, 210)))) ? multipart(buf, contentType) : null;
  if (mp) {
    const fileHashes = needles.filter((n) => n.kind === 'file-hash' && n.variant.startsWith('sha256') && n.variant.endsWith('(hex)'));
    for (const p of mp) {
      const where = 'multipart part "' + p.name + '"';
      if (p.filename) searchRaw(Buffer.from(p.filename, 'latin1'), needles, [...chain, where, 'file name'], out, budget);
      const sha = createHash('sha256').update(p.body).digest('hex');
      for (const f of fileHashes) if (f.s === sha) out.push({ canaryId: f.canaryId, kind: 'file-hash', variant: 'whole file content', chain: [...chain, where] });
      scan(p.body, needles, [...chain, where], depth + 1, out, budget, /content-type:\s*([^\r\n]+)/i.exec(p.headers)?.[1] || '', '');
    }
    return;
  }
  if (!isText(buf)) return;
  const text = buf.toString('utf8');
  const t = text.trim();
  if (/^[[{]/.test(t) || /json/.test(ct)) {
    try { walkJson(JSON.parse(t), '$', needles, chain, depth, out, budget); return; } catch { /* maybe NDJSON */ }
    const lines = t.split('\n').filter(Boolean);
    if (lines.length > 1) lines.slice(0, 500).forEach((l, i) => { try { walkJson(JSON.parse(l), '$[' + i + ']', needles, [...chain, 'ndjson'], depth, out, budget); } catch { /* skip */ } });
  }
  if (/x-www-form-urlencoded/.test(ct) || /^[\w.%+\-[\]]+=[^&\s]*(&[\w.%+\-[\]]+=[^&\s]*)*$/.test(t)) {
    try { for (const [k, v] of new URLSearchParams(t)) scanString(v, needles, [...chain, 'form field "' + k.slice(0, 40) + '"'], depth, out, budget); } catch { /* not a form */ }
  }
  scanString(t, needles, chain, depth, out, budget);
}

/** Keeps one hit per canary + kind + variant, preferring the most specific evidence chain; drops partial hits when the full token was found. */
export function dedupeHits(hits: Hit[]): Hit[] {
  const best = new Map<string, Hit>();
  for (const h of hits) {
    const k = h.canaryId + '|' + h.kind + '|' + h.variant;
    const cur = best.get(k);
    if (!cur || h.chain.length > cur.chain.length) best.set(k, h);
  }
  let out = [...best.values()];
  const full = new Set(out.filter((h) => h.kind === 'token').map((h) => h.canaryId));
  out = out.filter((h) => !(h.kind === 'partial' && full.has(h.canaryId)));
  const order = { token: 0, 'file-hash': 1, 'file-bytes': 2, derived: 3, partial: 4 } as const;
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

/** A body that could not be read: binary or one long random-looking string. Possibly encrypted or obfuscated. */
export function looksOpaque(buf: Buffer | null): boolean {
  if (!buf || buf.length <= 16) return false;
  if (!isText(buf)) return true;
  const t = buf.toString('utf8').trim();
  if (B64ISH.test(t) && t.length >= 24) return true;
  const m = /"[^"]{0,40}"\s*:\s*"([A-Za-z0-9+/_=-]{40,})"/.exec(t);
  return !!m;
}
