import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomInt } from 'node:crypto';
import type { Browser, BrowserContext, Frame, Locator, Page, Request, Route, WebSocketRoute, Worker } from 'playwright-core';
import { launch } from '../audit.js';
import { runStep, type PassConfig } from '../runner.js';
import { loadScenario, type Scenario, type Step } from '../scenario.js';
import { sanitizeMessage, sanitizeUrl } from '../sanitize.js';
import { UsageError } from '../target.js';
import type { AuditOptions, StepResult } from '../types.js';
import { chooseFileKind, makeFile, marker, newToken, pickFormat, textCanary, type CanaryFile, type CanaryFormat } from './canary.js';
import { AUTOCLICK, DISCOVER, hookScript, workerHookScript, type HookConfig } from './hooks.js';
import { buildNeedles, dedupeHits, looksOpaque, newBudget, pageNeedles, scan, type CanarySpec, type Hit, type Needle, type ScanBudget } from './match.js';
import { assertAllowedTarget, checkHost, parseTargetUrl } from './net.js';
import { siteOf } from './party.js';
import { HIGH_RISK, lookupTracker } from './trackers.js';
import type { CanaryRecord, EvClass, EvidenceHit, InputCoverage, NetEvent } from './types.js';

/** Turns a function written as a string into a real function, so Playwright passes the element/argument to it
 * (a plain string is evaluated as an expression and its arguments are ignored). */
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const jsFn = (src: string) => new Function('a', 'b', 'return (' + src + ')(a, b);') as (a: unknown, b?: unknown) => unknown;

export interface UrlOptions {
  url: string;
  canary: 'auto' | 'text' | 'file' | 'both';
  canaryFormat: CanaryFormat | 'auto';
  fileCanary?: string;
  selector?: string;
  fileSelector?: string;
  clicks: string[];
  submitKey?: string;
  autoClick: boolean;
  inputMode: 'auto' | 'fill' | 'type' | 'paste';
  waitMs: number;
  settleMs: number;
  idleMs: number;
  loadWaitMs: number;
  flushMs: number;
  timeoutMs: number;
  forward: 'hold' | 'live';
  scenarioPath?: string;
  assist: boolean;
  assistTimeoutMs: number;
  serviceWorkers: 'block' | 'allow';
  allowPrivate: boolean;
  evidenceSnippets: boolean;
  strict: boolean;
  headed: boolean;
  browser: 'chromium' | 'chrome' | 'msedge';
  executablePath?: string;
  outDir: string;
  commandLine: string;
  screenshot: boolean;
}

export interface AssistIO { say: (s: string) => void; waitEnter: (ms: number) => Promise<boolean> }

export interface RunData {
  startedAt: Date;
  endT: number;
  mode: 'auto' | 'scenario' | 'assisted';
  input: string;
  site: string;
  finalUrl: string;
  httpStatus: number | null;
  loaded: boolean;
  loadError: string | null;
  loadMs: number | null;
  rateLimited: boolean;
  redirectedAway: boolean;
  bot: boolean;
  loginWall: boolean;
  noInput: boolean;
  excluded: string[];
  totalInputs: number;
  events: NetEvent[];
  canaries: CanaryRecord[];
  coverage: { text: InputCoverage; file: InputCoverage; clicked: string | null; reacted: boolean; reactionSignals: string[] };
  timeline: { loadAt: number | null; idleStart: number | null; idleEnd: number | null; inputStart: number | null; inputConfirmed: number | null; flushAt: number | null; end: number };
  cookieNames: string[];
  storageKeys: string[];
  cspHeader: boolean;
  iframes: number;
  consent: boolean;
  swAttempted: boolean;
  swActive: boolean;
  workerBlind: string | null;
  workerNotes: string[];
  storedLocally: string[];
  internalErrors: string[];
  steps: StepResult[];
  popups: number;
  browserLabel: string;
  browserVersion: string;
  screenshot?: string;
}

const STATIC_TYPES = new Set(['script', 'stylesheet', 'font', 'image', 'media', 'manifest', 'texttrack']);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const firstLine = (e: unknown) => sanitizeMessage((e instanceof Error ? e.message : String(e)).split('\n')[0], 200);
const PLACEHOLDER = /\{\{\s*canary(File)?(?::\s*(\w+))?\s*\}\}/;

function scenarioUses(s: Scenario): boolean {
  return s.steps.some((st) => (st.action === 'fill' && PLACEHOLDER.test(st.value)) || (st.action === 'upload' && (Array.isArray(st.file) ? st.file : [st.file]).some((f) => PLACEHOLDER.test(f))));
}

export async function runUrl(o: UrlOptions, shared?: { browser: Browser; label: string }, io?: AssistIO): Promise<RunData> {
  const target = parseTargetUrl(o.url);
  await assertAllowedTarget(target, o.allowPrivate);
  const scenario = o.scenarioPath ? await loadScenario(o.scenarioPath) : undefined;
  if (scenario && !scenarioUses(scenario)) throw new UsageError('In --url mode the scenario must use {{canary}} in a "fill" value or {{canaryFile}} in an "upload" file, so offline-proof knows where the test data goes in.');
  let custom: { buf: Buffer; name: string } | undefined;
  if (o.fileCanary) {
    try { custom = { buf: await fs.readFile(o.fileCanary), name: path.basename(o.fileCanary) }; } catch { throw new UsageError('--file-canary file not readable: ' + path.basename(o.fileCanary)); }
    if (!custom.buf.length) throw new UsageError('--file-canary file is empty.');
  }

  const startedAt = new Date();
  const t0 = Date.now();
  const now = () => Date.now() - t0;
  const site = siteOf(target.hostname);
  const tokens = { text: newToken(), file: newToken() };
  const d: RunData = {
    startedAt, endT: 0, mode: scenario ? 'scenario' : o.assist ? 'assisted' : 'auto', input: sanitizeUrl(target.href).url, site,
    finalUrl: '', httpStatus: null, loaded: false, loadError: null, loadMs: null, rateLimited: false, redirectedAway: false, bot: false, loginWall: false,
    noInput: false, excluded: [], totalInputs: 0, events: [], canaries: [],
    coverage: {
      text: { requested: o.canary !== 'file', status: o.canary === 'file' ? 'not-requested' : 'not-found' },
      file: { requested: o.canary !== 'text', status: o.canary === 'text' ? 'not-requested' : 'not-found' },
      clicked: null, reacted: false, reactionSignals: [],
    },
    timeline: { loadAt: null, idleStart: null, idleEnd: null, inputStart: null, inputConfirmed: null, flushAt: null, end: 0 },
    cookieNames: [], storageKeys: [], cspHeader: false, iframes: 0, consent: false, swAttempted: false, swActive: false,
    workerBlind: null, workerNotes: [], storedLocally: [], internalErrors: [], steps: [], popups: 0, browserLabel: '', browserVersion: '',
  };

  // ---- state shared by the observers ----
  let phase: 'A' | 'B' = 'A';
  let inIdle = false;
  let fatal: string | null = null;
  let evId = 0;
  let inflight = 0;
  let lastAct = 0;
  const confirmed = new Set<string>();
  const sigOf = new Map<number, { sig: string; body: number }>();
  const baseline = new Map<string, number>();
  const hostsA = new Set<string>();
  const hostCache = new Map<string, Promise<{ ok: boolean; reason?: string }>>();
  const hookHits: { t: number; api: string; url: string; host: string; canary: string; variant: string }[] = [];
  const swRegs: string[] = [];
  let canaryToWorker = false;
  const workers: { w: Worker; url: string; t: number; hooked: boolean; hookedT: number | null }[] = [];
  let needles: Needle[] = [];
  let budget: ScanBudget = newBudget([tokens.text, tokens.file], o.evidenceSnippets);
  const hold = () => o.forward === 'hold' && phase === 'B';
  const inB = () => phase === 'B';
  const hookCfg: HookConfig = { n: pageNeedles([{ id: 'text', token: tokens.text }, { id: 'file', token: tokens.file }]).map((x) => ({ ...x, token: x.id === 'text' ? tokens.text : tokens.file })) };

  const party = (host: string): 'first' | 'third' => (siteOf(host) === site ? 'first' : 'third');
  const baseEvent = (channel: NetEvent['channel'], rawUrl: string, type: string, method?: string): NetEvent => {
    const s = sanitizeUrl(rawUrl);
    const tr = s.host ? lookupTracker(s.host) : null;
    return {
      id: ++evId, t: now(), phase, channel, ...(method ? { method } : {}), url: s.url, host: s.host, party: party(s.host),
      ...(tr ? { category: tr.category, trackerName: tr.name } : {}), type, bodyBytes: 0, hits: [], cls: phase === 'A' ? 'page-load' : 'lazy-asset',
      reasons: [], held: false, observedBy: ['network'], ...(inIdle ? { inIdle: true } : {}),
    };
  };
  const toEv = (h: Hit): EvidenceHit => ({ canary: h.canaryId, kind: h.kind, variant: h.variant, where: h.chain[0] || 'body', chain: h.chain.slice(1), ...(h.snippet ? { snippet: h.snippet } : {}) });
  const scanRequest = (rawUrl: string, headers: Record<string, string>, body: Buffer | null): EvidenceHit[] => {
    if (!needles.length) return [];
    const out: Hit[] = [];
    let u: URL | null = null;
    try { u = new URL(rawUrl); } catch { /* keep null */ }
    if (u) {
      let p = u.pathname; try { p = decodeURIComponent(p); } catch { /* raw */ }
      scan(Buffer.from(p), needles, ['url path'], 0, out, budget);
      scan(Buffer.from(u.hostname), needles, ['url host name'], 0, out, budget);
      for (const [k, v] of u.searchParams) scan(Buffer.from(k + '=' + v), needles, ['url query "' + k.slice(0, 40) + '"'], 0, out, budget);
      if (u.hash) { let h = u.hash; try { h = decodeURIComponent(h); } catch { /* raw */ } scan(Buffer.from(h), needles, ['url fragment'], 0, out, budget); }
    } else scan(Buffer.from(rawUrl), needles, ['url'], 0, out, budget);
    for (const [k, v] of Object.entries(headers)) scan(Buffer.from(String(v)), needles, ['header "' + k + '"'], 0, out, budget);
    if (body && body.length) scan(body, needles, ['body'], 0, out, budget, headers['content-type'] || '', headers['content-encoding'] || '');
    return dedupeHits(out).map(toEv);
  };
  const classify = (e: NetEvent, method: string, type: string, isNav: boolean, hasQuery: boolean, sig: string, bodyLen: number): { cls: EvClass; reasons: string[] } => {
    if (e.hits.length) return { cls: 'leak', reasons: ['the canary was found in this request'] };
    const b = baseline.get(sig);
    if (b !== undefined && bodyLen <= b * 1.5 + 64) return { cls: 'baseline', reasons: ['same kind of request as before you typed (repeating background traffic)'] };
    const r: string[] = [];
    if (b !== undefined) r.push('a request the page also made before typing, but its body grew after input');
    if (isNav) {
      if (method === 'GET' && party(e.host) === 'first' && !r.length) return { cls: 'navigation', reasons: ['page navigation within the same site'] };
      r.push(method === 'GET' ? 'navigation to another site after input' : 'form ' + method + ' after input');
      return { cls: 'suspicious', reasons: r };
    }
    if (method === 'OPTIONS') return { cls: 'lazy-asset', reasons: ['CORS preflight (no data)'] };
    if (method !== 'GET' && method !== 'HEAD') r.push(method + ' request after input');
    if (type === 'ping') r.push('beacon / ping after input');
    if (e.category && HIGH_RISK.has(e.category)) r.push('high-risk recipient: ' + e.category + (e.trackerName ? ' (' + e.trackerName + ')' : ''));
    if (r.length) return { cls: 'suspicious', reasons: r };
    if (hasQuery) {
      if ((type === 'script' || type === 'stylesheet' || type === 'font') && hostsA.has(e.host)) return { cls: 'lazy-asset', reasons: ['code / style file with a cache-busting query'] };
      return { cls: 'suspicious', reasons: ['request with a query string after input (query values are not recorded)'] };
    }
    if (!STATIC_TYPES.has(type) && !hostsA.has(e.host)) return { cls: 'suspicious', reasons: ['new server contacted after input'] };
    return { cls: 'lazy-asset', reasons: ['file loaded after input (code, style, font, image or data file)'] };
  };
  const hostAllowed = (host: string) => {
    let p = hostCache.get(host);
    if (!p) { p = checkHost(host, o.allowPrivate); hostCache.set(host, p); }
    return p;
  };

  const opts = { browser: o.browser, executablePath: o.executablePath, headed: o.assist && process.env.OFFLINE_PROOF_ASSIST_HEADLESS ? false : o.headed || o.assist } as AuditOptions;
  const bl = shared || (await launch(opts, false));
  d.browserLabel = bl.label;
  d.browserVersion = bl.browser.version();
  const context: BrowserContext = await bl.browser.newContext({ serviceWorkers: o.serviceWorkers, acceptDownloads: false, viewport: { width: 1280, height: 860 }, locale: 'en-US' });
  let page: Page | undefined;
  // No single page action may hang the run: every action without its own limit gives up after 8 s.
  context.setDefaultTimeout(8000);
  try {
    await context.exposeBinding('__opUrlEmit', (_src, ev: { type?: string; canary?: string; api?: string; url?: string; hit?: { id: string; variant: string } | null }) => {
      if (!ev || typeof ev.type !== 'string') return;
      if (ev.type === 'input' && ev.canary) {
        confirmed.add(ev.canary);
        if (phase === 'B' && d.timeline.inputConfirmed === null) d.timeline.inputConfirmed = now();
      } else if (ev.type === 'call' && ev.hit && phase === 'B') {
        const s = sanitizeUrl(String(ev.url || ''));
        hookHits.push({ t: now(), api: String(ev.api || ''), url: s.url, host: s.host, canary: ev.hit.id, variant: ev.hit.variant });
      } else if (ev.type === 'worker-msg' && ev.hit && phase === 'B') canaryToWorker = true;
      else if (ev.type === 'sw-register') { swRegs.push(sanitizeUrl(String(ev.url || '')).url); }
    });
    await context.addInitScript({ content: hookScript(hookCfg) });
    context.on('request', () => { inflight++; lastAct = now(); });
    context.on('requestfinished', () => { inflight = Math.max(0, inflight - 1); lastAct = now(); });
    context.on('requestfailed', () => { inflight = Math.max(0, inflight - 1); lastAct = now(); });

    // Redirect hops are not passed through context.route, so check them here: a main-page redirect into a
    // private network stops the run at once (exit 3); other redirected hops are recorded.
    context.on('request', (req: Request) => {
      if (!req.redirectedFrom()) return;
      let host = '';
      try { host = new URL(req.url()).hostname; } catch { return; }
      void hostAllowed(host).then(async (chk) => {
        if (chk.ok) return;
        const ev = baseEvent('http', req.url(), req.resourceType(), req.method());
        ev.blockedPrivate = true; ev.reasons = ['redirect to ' + (chk.reason || 'a private network address')];
        if (phase === 'B') ev.cls = 'suspicious';
        d.events.push(ev);
        if (req.isNavigationRequest() && page && !d.loaded) {
          let main = false;
          try { main = req.frame() === page.mainFrame(); } catch { /* service worker */ }
          if (main) { fatal = chk.reason || 'a private network address'; await page.close().catch(() => {}); }
        }
      });
    });
    await context.route(() => true, async (route: Route, req: Request) => {
      const raw = req.url();
      if (/^(data|blob|about|chrome|chrome-extension|devtools|edge):/i.test(raw)) { await route.continue().catch(() => {}); return; }
      let u: URL;
      try { u = new URL(raw); } catch { await route.continue().catch(() => {}); return; }
      const method = req.method();
      const type = req.resourceType();
      const isNav = req.isNavigationRequest();
      const ev = baseEvent('http', raw, type, method);
      try { if (req.serviceWorker()) ev.fromServiceWorker = true; } catch { /* no frame */ }
      const chk = await hostAllowed(u.hostname);
      if (!chk.ok) {
        ev.blockedPrivate = true; ev.held = true; ev.reasons = ['blocked: ' + (chk.reason || 'private network address')];
        if (phase === 'B') ev.cls = 'suspicious';
        d.events.push(ev);
        if (isNav && (!page || req.frame() === page.mainFrame()) && !d.loaded) fatal = chk.reason || 'redirect into a private network';
        await route.abort('blockedbyclient').catch(() => {});
        return;
      }
      const body = req.postDataBuffer();
      ev.bodyBytes = body ? body.length : 0;
      const sig = method + ' ' + ev.host + ' ' + ev.url.replace(/^[a-z]+:\/\/[^/]+/i, '') + ' ' + type;
      sigOf.set(ev.id, { sig, body: ev.bodyBytes });
      if (phase === 'A') {
        hostsA.add(ev.host);
        d.events.push(ev);
        await route.continue().catch(() => {});
        return;
      }
      const headers = { ...req.headers() };
      try {
        const ck = await context.cookies(raw);
        if (ck.length) headers['cookie'] = ck.map((c) => c.name + '=' + c.value).join('; ');
      } catch { /* ignore */ }
      ev.hits = scanRequest(raw, headers, body);
      const c = classify(ev, method, type, isNav, !!u.search, sig, ev.bodyBytes);
      ev.cls = c.cls; ev.reasons = c.reasons;
      if (ev.cls === 'suspicious' || ev.cls === 'leak') ev.opaque = looksOpaque(body);
      d.events.push(ev);
      if (hold() && (ev.cls === 'leak' || ev.cls === 'suspicious')) {
        ev.held = true;
        // A held page navigation (e.g. a form POST) gets an empty "204 No Content" answer made up inside the browser:
        // nothing is sent, and the browser stays on the page instead of showing an error page.
        if (isNav) await route.fulfill({ status: 204, body: '' }).catch(() => route.abort('blockedbyclient').catch(() => {}));
        else await route.abort('blockedbyclient').catch(() => {});
      } else await route.continue().catch(() => {});
    });

    let sockN = 0;
    await context.routeWebSocket(() => true, (ws: WebSocketRoute) => {
      const raw = ws.url();
      const sock = { id: ++sockN, idleFrames: 0, maxIdle: 0, frames: 0 };
      const open = baseEvent('websocket-open', raw, 'websocket');
      let server: WebSocketRoute | null = null;
      if (phase === 'A' || o.forward === 'live') { server = ws.connectToServer(); hostsA.add(open.host); }
      else { open.cls = 'suspicious'; open.reasons = ['WebSocket opened after input']; open.held = true; }
      d.events.push(open);
      ws.onMessage((m) => {
        const buf = typeof m === 'string' ? Buffer.from(m, 'utf8') : Buffer.from(m);
        sock.frames++;
        if (phase === 'A') {
          if (inIdle) { sock.idleFrames++; sock.maxIdle = Math.max(sock.maxIdle, buf.length); }
          server?.send(m);
          return;
        }
        const ev = baseEvent('websocket-frame', raw, typeof m === 'string' ? 'text frame #' + sock.frames : 'binary frame #' + sock.frames);
        ev.bodyBytes = buf.length;
        const out: Hit[] = [];
        if (needles.length) scan(buf, needles, ['websocket frame'], 0, out, budget);
        ev.hits = dedupeHits(out).map(toEv);
        if (ev.hits.length) { ev.cls = 'leak'; ev.reasons = ['the canary was found in this frame']; }
        else if (sock.idleFrames > 0 && buf.length <= Math.max(64, sock.maxIdle * 1.5)) { ev.cls = 'baseline'; ev.reasons = ['small frame on a socket that was already sending before you typed (heartbeat)']; }
        else { ev.cls = 'suspicious'; ev.reasons = ['WebSocket frame sent after input']; ev.opaque = looksOpaque(buf); }
        d.events.push(ev);
        const drop = hold() && ev.cls !== 'baseline';
        ev.held = drop || !server;
        if (!drop && server) server.send(m);
      });
    });

    const attach = (p: Page) => {
      p.on('dialog', (dl) => { dl.dismiss().catch(() => {}); });
      p.on('worker', (w: Worker) => {
        const rec = { w, url: w.url(), t: now(), hooked: false, hookedT: null as number | null };
        workers.push(rec);
        w.evaluate(workerHookScript(hookCfg, hold())).then(() => { rec.hooked = true; rec.hookedT = now(); }, () => {});
      });
    };
    page = await context.newPage();
    const mainPage = page;
    attach(page);
    context.on('page', (p) => { if (p !== mainPage) { d.popups++; attach(p); } });

    // ---------------- Phase A: page load ----------------
    const tl = now();
    try {
      const resp = await page.goto(target.href, { waitUntil: 'load', timeout: o.timeoutMs });
      d.httpStatus = resp ? resp.status() : null;
      d.loaded = !resp || resp.status() < 400;
      if (resp && resp.status() === 429) d.rateLimited = true;
      if (resp && resp.status() >= 400) d.loadError = 'HTTP ' + resp.status();
      try { d.cspHeader = !!(resp && (await resp.allHeaders())['content-security-policy']); } catch { /* ignore */ }
      d.loadMs = now() - tl;
    } catch (e) {
      d.loadError = firstLine(e);
    }
    if (fatal) throw new UsageError('Refused: the page redirected to an address offline-proof does not test by default (' + fatal + '). Use --allow-private only for your own local test servers.');
    d.timeline.loadAt = now();
    d.finalUrl = sanitizeUrl(page.url()).url;
    try { if (siteOf(new URL(page.url()).hostname) !== site) d.redirectedAway = d.loaded; } catch { /* ignore */ }
    const waitQuiet = async (quiet: number, cap: number) => {
      const end = now() + cap;
      while (now() < end) { if (inflight <= 0 && now() - lastAct >= quiet) return; await sleep(100); }
    };
    if (d.loaded && !d.redirectedAway) {
      await waitQuiet(1000, o.loadWaitMs);
      d.timeline.idleStart = now();
      inIdle = true;
      await sleep(o.idleMs);
      inIdle = false;
      d.timeline.idleEnd = now();
      try { d.cookieNames = [...new Set((await context.cookies()).map((c) => sanitizeMessage(c.name, 60)))].slice(0, 40); } catch { /* ignore */ }
      try { d.storageKeys = ((await page.evaluate('(() => { try { return Object.keys(localStorage).concat(Object.keys(sessionStorage)); } catch (e) { return []; } })()')) as string[]).map((k) => sanitizeMessage(k, 60)).slice(0, 40); } catch { /* ignore */ }
    }

    const computeBaseline = () => {
      const count = new Map<string, { n: number; max: number }>();
      for (const e of d.events) {
        if (e.phase !== 'A' || e.channel !== 'http') continue;
        const s = sigOf.get(e.id);
        if (!s) continue;
        if (e.inIdle) baseline.set(s.sig, Math.max(baseline.get(s.sig) ?? 0, s.body));
        if (d.timeline.loadAt !== null && e.t >= d.timeline.loadAt) {
          const c = count.get(s.sig) || { n: 0, max: 0 };
          c.n++; c.max = Math.max(c.max, s.body); count.set(s.sig, c);
        }
      }
      for (const [k, c] of count) if (c.n >= 2) baseline.set(k, Math.max(baseline.get(k) ?? 0, c.max));
    };
    const frames = () => page!.frames().filter((f) => !f.isDetached());
    const armed = new Map<Frame, string>();
    const arm = async () => {
      armed.clear();
      for (const f of frames()) { try { const s = await f.evaluate('window.__opUrlArm ? window.__opUrlArm() : null'); if (typeof s === 'string') armed.set(f, s); } catch { /* frame gone */ } }
    };
    const reactionSignals = async (): Promise<string[]> => {
      const sig: string[] = [];
      for (const f of frames()) {
        try {
          const st = (await f.evaluate('window.__opUrlState ? window.__opUrlState() : null')) as { mut: number; sig: string } | null;
          if (!st) continue;
          if (st.mut > 0) sig.push('page content changed (' + st.mut + ' DOM change(s) outside the input)');
          const before = armed.get(f);
          if (before !== undefined && before !== st.sig) sig.push('page text or output values changed');
        } catch { /* frame gone */ }
      }
      const net = d.events.filter((e) => e.phase === 'B' && e.cls !== 'baseline').length;
      if (net) sig.push(net + ' network event(s) after input');
      return [...new Set(sig)];
    };
    const files: { kind: string; file: CanaryFile }[] = [];
    const setCanaries = async (format: CanaryFormat, typed: string | null, file: CanaryFile | null) => {
      d.canaries = [];
      const specs: CanarySpec[] = [];
      if (typed !== null) { d.canaries.push({ id: 'text', token: tokens.text, marker: marker(tokens.text), format }); specs.push({ id: 'text', token: tokens.text, text: typed }); }
      if (file) {
        const dir = path.join(o.outDir, 'canary-files');
        await fs.mkdir(dir, { recursive: true });
        const fp = path.join(dir, file.name);
        await fs.writeFile(fp, file.buffer);
        files.push({ kind: file.kind, file });
        const windows: Buffer[] = [];
        if (file.kind === 'custom' && file.buffer.length >= 48) for (let i = 0; i < 8; i++) { const at = randomInt(0, file.buffer.length - 24); windows.push(file.buffer.subarray(at, at + 24)); }
        d.canaries.push({ id: 'file', token: tokens.file, marker: marker(tokens.file), fileName: file.name, fileKind: file.kind, fileBytes: file.buffer.length, fileSha256: file.sha256, filePath: path.join('canary-files', file.name) });
        specs.push({ id: 'file', token: tokens.file, file: file.buffer, windows });
      }
      needles = buildNeedles(specs);
      budget = newBudget([tokens.text, tokens.file], o.evidenceSnippets);
    };
    const customFile = (): CanaryFile => {
      return { kind: 'custom', name: marker(tokens.file) + '-' + custom!.name, mime: 'application/octet-stream', buffer: custom!.buf, sha256: createHash('sha256').update(custom!.buf).digest('hex') };
    };
    const startB = async () => {
      computeBaseline();
      phase = 'B';
      d.timeline.inputStart = now();
      if (o.forward === 'hold') for (const w of workers) w.w.evaluate('self.__opHold = true').catch(() => {});
    };
    const readBack = async (loc: Locator, token: string) => {
      try { const v = (await loc.evaluate(jsFn('(el) => (typeof el.value === "string" ? el.value : el.textContent || "")'))) as string; return String(v).toLowerCase().includes(token); } catch { return false; }
    };
    const markTyped = (loc: Locator) => loc.evaluate(jsFn('(el) => { el.setAttribute("data-op-typed", "1"); window.__opTypedEl = el; }')).catch(() => {});
    const enterText = async (loc: Locator, text: string): Promise<string | null> => {
      const modes = o.inputMode === 'auto' ? ['fill', 'type', 'paste'] : [o.inputMode];
      for (const m of modes) {
        try {
          if (m === 'fill') await loc.fill(text, { timeout: 5000 });
          else if (m === 'type') { await loc.click({ timeout: 3000 }); await loc.press('ControlOrMeta+a').catch(() => {}); await loc.pressSequentially(text, { timeout: 20000 }); }
          else { await loc.focus({ timeout: 3000 }); await loc.evaluate(jsFn('(el, t) => { if (typeof el.select === "function") el.select(); document.execCommand("insertText", false, t); }'), text); }
          await sleep(150);
          if (confirmed.has('text') || (await readBack(loc, tokens.text))) return m === 'paste' ? 'paste (insertText)' : m;
        } catch { /* try next mode */ }
      }
      return null;
    };
    let typedLoc: Locator | null = null;
    let typedFrame: Frame | null = null;
    const putFile = async (loc: Locator, frame: Frame, accept: string, label: string, viaChooser: boolean) => {
      let file: CanaryFile | null = null;
      if (custom) file = customFile();
      else { const k = chooseFileKind(accept); if (!k) { d.coverage.file = { requested: true, status: 'unsupported-type', target: label, note: 'accepts: ' + sanitizeMessage(accept, 80) }; return; } file = makeFile(k, tokens.file); }
      await setCanaries(d.canaries.find((c) => c.id === 'text')?.format || 'text', d.canaries.some((c) => c.id === 'text') ? lastTyped : null, file);
      const payload = { name: file.name, mimeType: file.mime, buffer: file.buffer };
      try {
        if (viaChooser) {
          const wait = page!.waitForEvent('filechooser', { timeout: 4000 });
          wait.catch(() => {});
          await loc.click({ timeout: 4000 });
          const fc = await wait;
          await fc.setFiles(payload);
        } else await loc.setInputFiles(payload, { timeout: 5000 });
        await sleep(200);
        let ok = confirmed.has('file');
        if (!ok && !viaChooser) { try { ok = !!(await loc.evaluate(jsFn('(el, t) => !!(el.files && Array.from(el.files).some((f) => f.name.toLowerCase().includes(t)))'), tokens.file)); } catch { /* ignore */ } }
        d.coverage.file = { requested: true, status: ok ? 'confirmed' : 'not-accepted', target: label, method: viaChooser ? 'file chooser' : 'setInputFiles', note: file.name + ' (' + file.buffer.length + ' bytes)' };
        if (ok && d.timeline.inputConfirmed === null) d.timeline.inputConfirmed = now();
        if (ok && !typedLoc) { typedFrame = frame; await loc.evaluate(jsFn('(el) => { window.__opTypedEl = el; }')).catch(() => {}); }
      } catch (e) {
        d.coverage.file = { requested: true, status: 'not-accepted', target: label, note: firstLine(e) };
      }
    };
    let lastTyped: string | null = null;

    const discover = async () => {
      const all: { frame: Frame; c: { id: string; kind: string; tag: string; label: string; score: number; accept?: string; multiline?: boolean } }[] = [];
      let botText = false, botWidget = false, consent = false, pw = 0, total = 0, iframes = 0;
      let hints = '';
      const excluded: string[] = [];
      const fs_ = frames();
      for (let i = 0; i < fs_.length; i++) {
        try {
          const r = (await fs_[i].evaluate('(' + DISCOVER + ')(' + JSON.stringify(String(i)) + ')')) as { cands: typeof all[number]['c'][]; excluded: string[]; pw: number; total: number; botText: boolean; botWidget: boolean; consent: boolean; hints: string; iframes: number };
          for (const c of r.cands) all.push({ frame: fs_[i], c });
          excluded.push(...r.excluded); pw += r.pw; total += r.total;
          botText ||= r.botText; botWidget ||= r.botWidget; consent ||= r.consent;
          if (i === 0) { hints = r.hints; iframes = r.iframes; }
        } catch { /* cross-process frame gone */ }
      }
      return { all, botText, botWidget, consent, pw, total, hints, excluded, iframes };
    };

    const watchAndFlush = async () => {
      await sleep(o.waitMs);
      await waitQuiet(300, 2000);
      if (typedLoc) await typedLoc.blur({ timeout: 1500 }).catch(() => {});
      d.timeline.flushAt = now();
      for (const f of frames()) await f.evaluate('window.__opUrlFlush && window.__opUrlFlush()').catch(() => {});
      await sleep(o.flushMs);
      await waitQuiet(200, 1500);
    };

    const runAuto = async () => {
      const disc = await discover();
      d.consent = disc.consent; d.iframes = disc.iframes; d.totalInputs = disc.total; d.excluded = [...new Set(disc.excluded)];
      const textC = disc.all.filter((x) => x.c.kind === 'text').sort((a, b) => b.c.score - a.c.score);
      const fileC = disc.all.filter((x) => x.c.kind === 'file');
      const fileB = disc.all.filter((x) => x.c.kind === 'filebutton');
      const wantText = o.canary !== 'file';
      const wantFile = o.canary !== 'text';
      d.bot = disc.botText || (disc.botWidget && !textC.length && !fileC.length);
      if (d.bot) return;
      const textTargets: { loc: Locator; frame: Frame; label: string; multiline: boolean }[] = [];
      if (o.selector) {
        const loc = page!.locator(o.selector).first();
        const multi = await loc.evaluate(jsFn('(el) => el.tagName !== "INPUT"')).catch(() => true) as boolean;
        if (await loc.count().catch(() => 0)) textTargets.push({ loc, frame: page!.mainFrame(), label: o.selector, multiline: multi });
      } else for (const x of textC.slice(0, 3)) textTargets.push({ loc: x.frame.locator('[data-op-cand="' + x.c.id + '"]').first(), frame: x.frame, label: x.c.tag + (x.c.label ? ' "' + x.c.label + '"' : '') + (x.frame !== page!.mainFrame() ? ' (in a frame)' : ''), multiline: !!x.c.multiline });
      const fileTargets: { loc: Locator; frame: Frame; label: string; accept: string; chooser: boolean }[] = [];
      if (o.fileSelector) {
        const loc = page!.locator(o.fileSelector).first();
        if (await loc.count().catch(() => 0)) fileTargets.push({ loc, frame: page!.mainFrame(), label: o.fileSelector, accept: String(await loc.getAttribute('accept').catch(() => '') || ''), chooser: false });
      } else {
        for (const x of fileC.slice(0, 1)) fileTargets.push({ loc: x.frame.locator('[data-op-cand="' + x.c.id + '"]').first(), frame: x.frame, label: 'file input' + (x.c.label ? ' "' + x.c.label + '"' : ''), accept: x.c.accept || '', chooser: false });
        if (!fileTargets.length) for (const x of fileB.slice(0, 1)) fileTargets.push({ loc: x.frame.locator('[data-op-cand="' + x.c.id + '"]').first(), frame: x.frame, label: 'button "' + x.c.label + '"', accept: '', chooser: true });
      }
      const canText = wantText && textTargets.length > 0;
      const canFile = wantFile && fileTargets.length > 0;
      if (!canText && !canFile) {
        d.noInput = true;
        d.loginWall = disc.pw > 0;
        return;
      }
      const format: CanaryFormat = o.canaryFormat === 'auto' ? pickFormat(disc.hints + ' ' + target.pathname) : o.canaryFormat;
      const full = textCanary(format, tokens.text);
      await setCanaries(format, canText ? full : null, null);
      await arm();
      await startB();
      if (canText) {
        d.coverage.text = { requested: true, status: 'not-accepted' };
        for (const t of textTargets) {
          const txt = t.multiline ? full : full.replace(/\n+/g, ' ');
          if (txt !== full) await setCanaries(format, txt, null);
          lastTyped = txt;
          await markTyped(t.loc);
          await arm(); // re-take the 'before' snapshot without the box we are about to type into
          const m = await enterText(t.loc, txt);
          if (m) {
            d.coverage.text = { requested: true, status: 'confirmed', target: sanitizeMessage(t.label, 100), method: m };
            typedLoc = t.loc; typedFrame = t.frame;
            if (d.timeline.inputConfirmed === null) d.timeline.inputConfirmed = now();
            break;
          }
          d.coverage.text = { requested: true, status: 'not-accepted', target: sanitizeMessage(t.label, 100), note: 'typed, but the value did not stick' };
          await t.loc.evaluate(jsFn('(el) => el.removeAttribute("data-op-typed")')).catch(() => {});
        }
      } else if (wantText) d.coverage.text = { requested: true, status: 'not-found' };
      if (canFile) { const f = fileTargets[0]; await putFile(f.loc, f.frame, f.accept, sanitizeMessage(f.label, 100), f.chooser); }
      else if (wantFile) d.coverage.file = { requested: true, status: 'not-found' };
      await sleep(o.settleMs);
      if (o.clicks.length) {
        for (const sel of o.clicks) {
          try { await page!.locator(sel).first().click({ timeout: 8000 }); d.coverage.clicked = sanitizeMessage(sel, 80); await sleep(o.settleMs); }
          catch (e) { d.internalErrors.push('--click ' + sanitizeMessage(sel, 60) + ' failed: ' + firstLine(e)); break; }
        }
      } else if (o.submitKey && typedLoc) {
        await typedLoc.press(o.submitKey).catch((e) => d.internalErrors.push('--submit-key failed: ' + firstLine(e)));
        d.coverage.clicked = 'key ' + o.submitKey;
      } else if (o.autoClick && (typedFrame || fileTargets.length) && !(await reactionSignals()).length) {
        const fr = typedFrame || fileTargets[0].frame;
        try {
          const label = (await fr.evaluate('(' + AUTOCLICK + ')()')) as string | null;
          if (label) {
            await fr.locator('[data-op-click="1"]').first().click({ timeout: 5000 });
            d.coverage.clicked = 'auto: "' + sanitizeMessage(label, 60) + '"';
            await sleep(o.settleMs);
          }
        } catch (e) { d.internalErrors.push('auto-click failed: ' + firstLine(e)); }
      }
      await watchAndFlush();
    };

    const runScenario = async () => {
      const sc = scenario!;
      const settle = sc.settleMs ?? o.settleMs;
      const cfg = { entryUrl: target.href, scenario: sc, timeoutMs: o.timeoutMs } as unknown as PassConfig;
      let fmt: CanaryFormat = 'text';
      const full = () => textCanary(fmt, tokens.text);
      for (let i = 0; i < sc.steps.length; i++) {
        let st: Step = sc.steps[i];
        const ts = now();
        const base = { index: i + 1, action: st.action, ...(st.label ? { label: sanitizeMessage(st.label, 80) } : {}), ...('selector' in st && st.selector ? { selector: sanitizeMessage(st.selector, 120) } : {}) };
        try {
          if (st.action === 'fill' && PLACEHOLDER.test(st.value)) {
            const m = PLACEHOLDER.exec(st.value)!;
            if (m[2] && m[2] !== 'json' && (['text', 'json', 'csv', 'xml', 'yaml', 'md', 'html', 'sql'] as string[]).includes(m[2])) fmt = m[2] as CanaryFormat;
            const txt = full();
            const value = st.value.replace(/\{\{\s*canary:json\s*\}\}/g, () => JSON.stringify(txt).slice(1, -1)).replace(/\{\{\s*canary(?::\s*\w+)?\s*\}\}/g, () => txt);
            lastTyped = value;
            await setCanaries(fmt, value, files.length ? files[files.length - 1].file : null);
            if (phase === 'A') { await arm(); await startB(); }
            const loc = page!.locator(st.selector).first();
            await markTyped(loc);
            typedLoc = loc; typedFrame = page!.mainFrame();
            st = { ...st, value };
            d.coverage.text = { requested: true, status: 'not-accepted', target: sanitizeMessage(st.selector, 100), method: 'scenario fill' };
          } else if (st.action === 'upload' && (Array.isArray(st.file) ? st.file : [st.file]).some((f) => PLACEHOLDER.test(f))) {
            const list = Array.isArray(st.file) ? st.file : [st.file];
            const out: string[] = [];
            for (const f of list) {
              const m = PLACEHOLDER.exec(f);
              if (!m) { out.push(f); continue; }
              const file = custom ? customFile() : makeFile((chooseFileKind(m[2] ? '.' + m[2] : '') || 'txt'), tokens.file);
              await setCanaries(fmt, d.canaries.some((c) => c.id === 'text') ? lastTyped : null, file);
              out.push(path.join(o.outDir, 'canary-files', file.name));
            }
            if (phase === 'A') { await arm(); await startB(); }
            st = { ...st, file: out };
            d.coverage.file = { requested: true, status: 'not-accepted', target: sanitizeMessage(st.selector, 100), method: 'scenario upload' };
          }
          await runStep(page!, st, cfg);
          await sleep(settle);
          d.steps.push({ ...base, status: 'ok', ms: now() - ts });
        } catch (e) {
          await sleep(settle);
          d.steps.push({ ...base, status: 'failed', error: firstLine(e), ms: now() - ts });
          for (let j = i + 1; j < sc.steps.length; j++) d.steps.push({ index: j + 1, action: sc.steps[j].action, status: 'skipped', ms: 0 });
          break;
        }
      }
      if (d.coverage.text.method === 'scenario fill' && (confirmed.has('text') || (typedLoc && (await readBack(typedLoc, tokens.text))))) d.coverage.text.status = 'confirmed';
      if (d.coverage.file.method === 'scenario upload' && confirmed.has('file')) d.coverage.file.status = 'confirmed';
      if (d.coverage.text.method !== 'scenario fill') d.coverage.text = { requested: false, status: 'not-requested' };
      if (d.coverage.file.method !== 'scenario upload') d.coverage.file = { requested: false, status: 'not-requested' };
      if ((d.coverage.text.status === 'confirmed' || d.coverage.file.status === 'confirmed') && d.timeline.inputConfirmed === null) d.timeline.inputConfirmed = now();
      d.coverage.clicked = 'scenario (' + sc.steps.length + ' steps)';
      await watchAndFlush();
    };

    const runAssist = async () => {
      const say = io?.say || ((s: string) => process.stdout.write(s + '\n'));
      const waitEnter = io?.waitEnter || (async () => true);
      say(ASSIST_TEXT.ready);
      await waitEnter(o.assistTimeoutMs);
      const txt = textCanary('text', tokens.text);
      lastTyped = txt;
      const file = custom ? customFile() : makeFile('txt', tokens.file);
      await setCanaries('text', txt, file);
      await arm();
      await startB();
      const fp = path.join(o.outDir, 'canary-files', file.name);
      await page!.evaluate(jsFn('(t) => navigator.clipboard && navigator.clipboard.writeText(t).catch(() => {})'), txt).catch(() => {});
      say(ASSIST_TEXT.type(txt, fp));
      d.coverage.text = { requested: true, status: 'not-accepted', method: 'typed by a person' };
      d.coverage.file = { requested: true, status: 'not-accepted', method: 'chosen by a person', note: file.name };
      if (process.env.OFFLINE_PROOF_ASSIST_AUTOTYPE === '1') {
        // Test hook: stands in for the person (types the sentence into the first text box).
        const disc = await discover();
        const x = disc.all.filter((c) => c.c.kind === 'text').sort((a, b) => b.c.score - a.c.score)[0];
        if (x) { const loc = x.frame.locator('[data-op-cand="' + x.c.id + '"]').first(); await markTyped(loc); await loc.fill(txt).catch(() => {}); typedLoc = loc; typedFrame = x.frame; }
      }
      await waitEnter(o.assistTimeoutMs);
      if (confirmed.has('text')) d.coverage.text.status = 'confirmed';
      if (confirmed.has('file')) d.coverage.file.status = 'confirmed';
      if (!confirmed.has('file') && d.coverage.file.status !== 'confirmed') d.coverage.file = { requested: false, status: 'not-requested', note: 'no file was chosen' };
      if (!confirmed.has('text')) d.coverage.text = { ...d.coverage.text, note: 'the test sentence was not seen in any input' };
      d.coverage.clicked = 'actions by a person (not recorded)';
      await watchAndFlush();
    };

    if (d.loaded && !d.redirectedAway) {
      if (scenario) await runScenario();
      else if (o.assist) await runAssist();
      else await runAuto();
      if (inB()) {
        d.coverage.reactionSignals = await reactionSignals();
        d.coverage.reacted = d.coverage.reactionSignals.length > 0;
        // Saved in the browser? (not a network leak)
        for (const f of frames()) {
          try {
            const r = (await f.evaluate(jsFn('(t) => { const out = []; const has = (s) => t.some((x) => String(s || "").toLowerCase().includes(x)); const st = (n, s) => { try { for (let i = 0; i < s.length; i++) { const k = s.key(i); if (has(k) || has(s.getItem(k))) { out.push(n); return; } } } catch (e) {} }; st("localStorage", localStorage); st("sessionStorage", sessionStorage); try { if (has(document.cookie)) out.push("cookie"); } catch (e) {} return out; }'), [tokens.text, tokens.file])) as string[];
            d.storedLocally.push(...r);
          } catch { /* frame gone */ }
        }
        d.storedLocally = [...new Set(d.storedLocally)];
      }
    }
    // Service workers and workers: what this run could not see.
    d.swAttempted = swRegs.length > 0;
    d.swActive = o.serviceWorkers === 'allow' && (context.serviceWorkers().length > 0 || swRegs.length > 0);
    for (const w of workers) {
      try {
        const hits = (await w.w.evaluate('self.__opHits || []')) as { api: string; url: string; hit: { id: string; variant: string }; held: boolean }[];
        for (const h of hits) {
          const ev = baseEvent('worker', h.url, 'websocket frame (in worker)');
          ev.phase = 'B'; ev.cls = 'leak'; ev.observedBy = ['worker-hook']; ev.held = h.held; ev.reasons = ['the canary was sent over a WebSocket inside a web worker'];
          ev.hits = [{ canary: h.hit.id, kind: 'token', variant: h.hit.variant, where: 'websocket frame (worker)', chain: [] }];
          d.events.push(ev);
        }
      } catch { /* worker ended */ }
    }
    if (inB()) {
      const inputT = d.timeline.inputStart ?? 0;
      const relevant = workers.filter((w) => w.t >= inputT || canaryToWorker);
      const covered = (w: typeof workers[number]) => w.hooked && w.hookedT !== null && w.hookedT <= (d.timeline.inputConfirmed ?? inputT);
      for (const w of relevant) {
        if (covered(w)) { d.workerNotes.push('worker ' + sanitizeUrl(w.url).url + ': WebSocket frames watched by a hook'); continue; }
        let src = '';
        if (/^https?:/i.test(w.url)) { try { const r = await context.request.get(w.url, { timeout: 5000 }); src = await r.text(); } catch { /* unknown */ } }
        if (!src || /WebSocket|WebTransport/.test(src)) { d.workerBlind = sanitizeUrl(w.url).url; break; }
      }
    }
    // In-page hook hits: confirm network hits, or add what only the page saw (e.g. unload beacons).
    for (const h of hookHits) {
      const same = d.events.find((e) => e.phase === 'B' && e.url === h.url && e.hits.some((x) => x.canary === h.canary));
      if (same) { if (!same.observedBy.includes('page-hook')) same.observedBy.push('page-hook'); continue; }
      const net = d.events.find((e) => e.phase === 'B' && e.url === h.url && e.t >= h.t - 50);
      const ev = baseEvent('page-api', h.url, h.api);
      ev.t = h.t; ev.phase = 'B'; ev.cls = 'leak'; ev.observedBy = ['page-hook']; ev.held = !!net?.held;
      ev.reasons = ['the canary was in the data handed to ' + h.api + (net ? '' : ' (no matching network request was seen)')];
      ev.hits = [{ canary: h.canary, kind: 'token', variant: h.variant, where: 'page API payload (' + h.api + ')', chain: [] }];
      d.events.push(ev);
    }
    d.events.sort((a, b) => a.t - b.t);
    if (o.screenshot && page && d.loaded) {
      try { await fs.mkdir(o.outDir, { recursive: true }); await page.screenshot({ path: path.join(o.outDir, 'screenshot-url.png') }); d.screenshot = 'screenshot-url.png'; } catch (e) { d.internalErrors.push('screenshot failed: ' + firstLine(e)); }
    }
  } catch (e) {
    if (e instanceof UsageError) throw e;
    d.internalErrors.push(firstLine(e));
  } finally {
    d.endT = now();
    d.timeline.end = d.endT;
    await context.close().catch(() => {});
    if (!shared) await bl.browser.close().catch(() => {});
  }
  return d;
}

export const ASSIST_TEXT = {
  ready: '\n[assist] A browser window is open. If the page needs you to log in, accept cookies, or open the right tool, do that now.\n[assist] Press Enter here when the page is ready.\n[assist] ブラウザの窓が開きました。ログインやCookieの同意、ツールを開くなどの準備が必要なら、いま行ってください。準備ができたらここでEnterを押します。',
  type: (txt: string, file: string) => '\n[assist] Now paste or type this test sentence into the page (it is also on the clipboard if the browser allowed it):\n\n    ' + txt + '\n\n[assist] and/or choose this test file: ' + file + '\n[assist] Then use the tool the way you normally would, and press Enter here when finished.\n[assist] 上のテスト文をページに貼り付け（または入力）し、必要ならテスト用ファイルを選んで、いつも通りツールを使ってください。終わったらここでEnterを押します。',
};
