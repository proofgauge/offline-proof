import { createHash } from 'node:crypto';
import { promises as fs, createReadStream } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { HashedFile, SourceMention, TargetInfo } from './types.js';
import { classifyHost, redactHome, sanitizeUrl } from './sanitize.js';

export class UsageError extends Error {}
export class InspectionError extends Error {}

const MAX_HASHED_FILES = 2000;
const SCAN_EXT = new Set(['.html', '.htm', '.js', '.mjs', '.cjs', '.css', '.json', '.webmanifest', '.svg', '.xhtml']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.hg', '.svn']);

export const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.xhtml': 'application/xhtml+xml',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.pdf': 'application/pdf',
};

export async function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(file).on('data', (c) => h.update(c)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

export function sha256Text(text: string | Buffer): string {
  return createHash('sha256').update(text).digest('hex');
}

async function walk(dir: string, root: string, out: string[]): Promise<boolean> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of entries) {
    if (out.length >= MAX_HASHED_FILES) return true;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      if (await walk(full, root, out)) return true;
    } else if (e.isFile()) {
      out.push(full);
    }
  }
  return false;
}

export function isLocalUrlHost(host: string): boolean {
  return classifyHost(host) === 'loopback';
}

export interface ResolvedTarget {
  info: TargetInfo;
  /** URL the browser opens. */
  entryUrl: string;
  /** Origin treated as "inside the target" ('file' for file:// targets). */
  localOrigin: string;
  /** Absolute paths of files to scan for URL mentions. */
  scanFiles: string[];
  close: () => Promise<void>;
}

export async function resolveTarget(input: string, opts: { entry?: string; serve: boolean }): Promise<ResolvedTarget> {
  const home = os.homedir();
  const shown = redactHome(input, home);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input) && !/^file:/i.test(input)) {
    let u: URL;
    try { u = new URL(input); } catch { throw new UsageError('Not a valid URL: ' + shown); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new UsageError('Only http:// or https:// URLs are supported.');
    if (!isLocalUrlHost(u.hostname)) {
      throw new UsageError('offline-proof only inspects local targets (a file, a folder, or a localhost / 127.0.0.1 URL). ' +
        'Remote sites are refused on purpose: only audit apps you own or have permission to test, and run them locally. ' +
        'To check whether a live website sends what you type, use: offline-proof --url ' + shown + '');
    }
    return {
      info: {
        input: sanitizeUrl(input).url, type: 'url', entry: sanitizeUrl(input).url, openedAs: 'local-url',
        sha256: null, sha256Note: 'Not hashable: the content is served by your own local server and can change between requests. Audit the built files (a file or folder) to get a SHA-256.',
        files: [], filesTruncated: false,
      },
      entryUrl: u.href,
      localOrigin: u.origin,
      scanFiles: [],
      close: async () => {},
    };
  }
  const abs = path.resolve(/^file:/i.test(input) ? fileURLToPath(input) : input);
  let st;
  try { st = await fs.stat(abs); } catch {
    throw new InspectionError('Target not found or not readable: ' + shown);
  }
  if (st.isFile()) {
    try { await fs.access(abs); } catch { throw new InspectionError('Target not readable: ' + shown); }
    const sha = await sha256File(abs);
    const info: TargetInfo = {
      input: shown, type: 'file', entry: path.basename(abs), openedAs: opts.serve ? 'local-server' : 'file',
      sha256: sha, sha256Note: 'SHA-256 of the audited file.',
      files: [{ path: path.basename(abs), bytes: st.size, sha256: sha }], filesTruncated: false,
    };
    if (opts.serve) {
      const srv = await startStaticServer(path.dirname(abs));
      return { info, entryUrl: srv.origin + '/' + encodeURIComponent(path.basename(abs)), localOrigin: srv.origin, scanFiles: [abs], close: srv.close };
    }
    return { info, entryUrl: pathToFileURL(abs).href, localOrigin: 'file', scanFiles: [abs], close: async () => {} };
  }
  if (st.isDirectory()) {
    const entry = opts.entry || 'index.html';
    const entryAbs = path.resolve(abs, entry);
    if (!entryAbs.startsWith(abs)) throw new UsageError('--entry must stay inside the folder.');
    try { await fs.access(entryAbs); } catch { throw new InspectionError('Entry file not found in folder: ' + entry + ' (use --entry <file>)'); }
    const list: string[] = [];
    const truncated = await walk(abs, abs, list);
    const files: HashedFile[] = [];
    for (const file of list) {
      const s = await fs.stat(file);
      files.push({ path: path.relative(abs, file).split(path.sep).join('/'), bytes: s.size, sha256: await sha256File(file) });
    }
    const tree = sha256Text(files.map((x) => x.sha256 + '  ' + x.path + '\n').join(''));
    const srv = await startStaticServer(abs);
    return {
      info: {
        input: shown, type: 'directory', entry: entry.split(path.sep).join('/'), openedAs: 'local-server',
        sha256: tree, sha256Note: 'Tree hash: SHA-256 of the sorted list "<sha256>  <path>" of every file (' + files.length + (truncated ? '+, truncated' : '') + ' files; node_modules and .git skipped). Per-file hashes are listed below.',
        files, filesTruncated: truncated,
      },
      entryUrl: srv.origin + '/' + entry.split(path.sep).map(encodeURIComponent).join('/'),
      localOrigin: srv.origin,
      scanFiles: list.filter((x) => SCAN_EXT.has(path.extname(x).toLowerCase())),
      close: srv.close,
    };
  }
  throw new InspectionError('Target is neither a file nor a folder: ' + shown);
}

/** Minimal read-only static file server bound to 127.0.0.1 on a random port. */
export async function startStaticServer(root: string): Promise<{ origin: string; close: () => Promise<void> }> {
  const rootAbs = path.resolve(root);
  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      let rel = decodeURIComponent(u.pathname);
      if (rel.endsWith('/')) rel += 'index.html';
      const file = path.resolve(rootAbs, '.' + rel);
      if (file !== rootAbs && !file.startsWith(rootAbs + path.sep)) { res.writeHead(403).end(); return; }
      const st = await fs.stat(file).catch(() => null);
      if (!st || !st.isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }).end('not found'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
      createReadStream(file).pipe(res);
    } catch {
      res.writeHead(500).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    origin: 'http://127.0.0.1:' + port,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}

const API_PATTERNS: [string, RegExp][] = [
  ['fetch', /\bfetch\s*\(/], ['XMLHttpRequest', /\bXMLHttpRequest\b/], ['WebSocket', /\bWebSocket\s*\(/], ['EventSource', /\bEventSource\s*\(/],
  ['sendBeacon', /\bsendBeacon\s*\(/], ['RTCPeerConnection', /\bRTCPeerConnection\b/], ['WebTransport', /\bWebTransport\b/],
  ['serviceWorker.register', /serviceWorker\s*\.\s*register\s*\(/], ['importScripts', /\bimportScripts\s*\(/], ['remote import()', /\bimport\s*\(\s*['"`]https?:/],
];

/** Which network-capable browser APIs appear in the source text (not proof of use). */
export async function scanApiMentions(files: string[]): Promise<string[]> {
  const found = new Set<string>();
  for (const file of files) {
    const st = await fs.stat(file).catch(() => null);
    if (!st || st.size > 20 * 1024 * 1024) continue;
    const text = await fs.readFile(file, 'utf8').catch(() => '');
    for (const [name, re] of API_PATTERNS) if (re.test(text)) found.add(name);
  }
  return API_PATTERNS.map(([n]) => n).filter((n) => found.has(n));
}

const NAMESPACE_HOSTS = new Set(['www.w3.org', 'w3.org', 'purl.org', 'ns.adobe.com', 'schemas.xmlsoap.org', 'schemas.microsoft.com', 'schemas.openxmlformats.org']);

/**
 * Lists external hosts that appear as text in the source files.
 * A mention is NOT evidence that a request happens; it marks code paths
 * the browser run might not have exercised.
 */
export async function scanSourceMentions(files: string[]): Promise<SourceMention[]> {
  const counts = new Map<string, SourceMention>();
  for (const file of files) {
    const st = await fs.stat(file).catch(() => null);
    if (!st || st.size > 20 * 1024 * 1024) continue;
    const text = await fs.readFile(file, 'utf8').catch(() => '');
    const re = /\b(?:https?|wss?):\/\/[A-Za-z0-9.\-\[\]:]+[^\s"'<>)\\]*/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const s = sanitizeUrl(m[0]);
      if (!s.host || NAMESPACE_HOSTS.has(s.host.toLowerCase())) continue;
      if (s.hostClass === 'loopback') continue;
      const cur = counts.get(s.host);
      if (cur) cur.count++; else counts.set(s.host, { host: s.host, count: 1, example: s.url });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || (a.host < b.host ? -1 : 1));
}
