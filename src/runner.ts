import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Browser, Page, Route, Request, Download, WebSocketRoute } from 'playwright-core';
import { DOM_SCAN, INSTRUMENT_SCRIPT } from './instrument.js';
import { sanitizeMessage, sanitizeUrl } from './sanitize.js';
import { globToRegExp, type Scenario, type Step } from './scenario.js';
import { sha256Text } from './target.js';
import type { DownloadRecord, NetworkAttempt, PassMode, PassResult, PageSnapshot } from './types.js';

export interface PassConfig {
  mode: PassMode;
  entryUrl: string;
  localOrigin: string;
  waitMs: number;
  settleMs: number;
  timeoutMs: number;
  online: 'stub' | 'live';
  serviceWorkers: 'block' | 'allow';
  scenario?: Scenario;
  downloadsDir: string;
  screenshotPath?: string;
}

export interface RawDep { kind: string; source: string; url: string }

export interface PassOutput {
  result: PassResult;
  deps: RawDep[];
  outboundLinks: number;
}

export function isInsideTarget(urlStr: string, localOrigin: string): boolean {
  const lower = urlStr.toLowerCase();
  if (/^(data|blob|about|javascript):/.test(lower)) return true;
  if (/^(chrome|chrome-extension|devtools|edge):/.test(lower)) return true;
  if (lower.startsWith('file:')) return localOrigin === 'file';
  if (localOrigin === 'file') return false;
  try {
    const u = new URL(urlStr);
    const lo = new URL(localOrigin);
    if (u.origin === lo.origin) return true;
    if ((u.protocol === 'ws:' || u.protocol === 'wss:') && u.host === lo.host) return true;
  } catch { /* not a URL */ }
  return false;
}

const STUB_TYPES: Record<string, string> = {
  script: 'text/javascript', stylesheet: 'text/css', image: 'image/gif', font: 'font/woff2',
  fetch: 'application/octet-stream', xhr: 'application/octet-stream', media: 'application/octet-stream',
};

function firstLine(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return sanitizeMessage(m.split('\n')[0] || m, 240);
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p.finally(() => clearTimeout(timer)),
    new Promise<T>((_, rej) => { timer = setTimeout(() => rej(new Error(what + ' timed out after ' + ms + ' ms')), ms); }),
  ]);
}

export async function runPass(browser: Browser, cfg: PassConfig): Promise<PassOutput> {
  const t0 = Date.now();
  const now = () => Date.now() - t0;
  const r: PassResult = {
    mode: cfg.mode, completed: false, loaded: false, loadMs: null, loadError: null, observedMs: 0,
    attempts: [], pageErrors: [], consoleErrors: [], localFailures: [], localRequests: 0, snapshot: null,
    steps: [], downloads: [], serviceWorkerRegistrations: [], dialogs: 0, popups: 0, internalErrors: [],
  };
  const deps: RawDep[] = [];
  let outboundLinks = 0;
  let currentStep: number | undefined;
  const apiEvents: { api: string; url: string; t: number; step?: number }[] = [];
  const pendingDownloads: Promise<void>[] = [];
  const live = cfg.mode === 'normal' && cfg.online === 'live';

  const record = (a: Omit<NetworkAttempt, 'pass' | 't' | 'host' | 'hostClass' | 'url' | 'duringStep'> & { rawUrl: string }) => {
    const s = sanitizeUrl(a.rawUrl);
    const { rawUrl: _raw, ...rest } = a;
    r.attempts.push({ pass: cfg.mode, t: now(), ...rest, url: s.url, host: s.host, hostClass: s.hostClass, ...(currentStep !== undefined ? { duringStep: currentStep } : {}) });
  };

  const context = await browser.newContext({
    offline: cfg.mode === 'offline',
    serviceWorkers: cfg.serviceWorkers,
    acceptDownloads: true,
    viewport: { width: 1280, height: 860 },
    locale: 'en-US',
  });
  try {
    await context.exposeBinding('__offlineProofEmit', (_source, ev: { api: string; url: string }) => {
      if (!ev || typeof ev.api !== 'string') return;
      apiEvents.push({ api: ev.api, url: String(ev.url || ''), t: now(), step: currentStep });
    });
    await context.addInitScript({ content: INSTRUMENT_SCRIPT });

    await context.route(() => true, async (route: Route, request: Request) => {
      const url = request.url();
      if (isInsideTarget(url, cfg.localOrigin)) {
        r.localRequests++;
        if (cfg.localOrigin === 'file' || url.startsWith('data:') || url.startsWith('blob:')) { await route.continue().catch(() => {}); return; }
        try {
          // Fetched by offline-proof itself on this machine (loopback only), so it works in the offline pass too.
          const resp = await route.fetch({ maxRedirects: 0, timeout: cfg.timeoutMs });
          await route.fulfill({ response: resp });
        } catch (e) {
          r.localFailures.push({ url: sanitizeUrl(url).url, error: firstLine(e) });
          await route.abort('failed').catch(() => {});
        }
        return;
      }
      const isNav = request.isNavigationRequest();
      const kind = request.resourceType();
      if (cfg.mode === 'offline') {
        record({ channel: 'http', kind, method: request.method(), rawUrl: url, outcome: 'blocked (offline pass); never left this machine' });
        await route.abort('internetdisconnected').catch(() => {});
      } else if (live) {
        record({ channel: 'http', kind, method: request.method(), rawUrl: url, outcome: 'sent to the real network (--online live)' });
        await route.continue().catch(() => {});
      } else if (isNav) {
        record({ channel: 'http', kind, method: request.method(), rawUrl: url, outcome: 'navigation stopped by offline-proof; never left this machine' });
        await route.abort('blockedbyclient').catch(() => {});
      } else {
        record({ channel: 'http', kind, method: request.method(), rawUrl: url, outcome: 'answered by a local empty stub; never left this machine' });
        await route.fulfill({ status: 200, contentType: STUB_TYPES[kind] || 'application/octet-stream', body: '' }).catch(() => {});
      }
    });

    await context.routeWebSocket(() => true, (ws: WebSocketRoute) => {
      const url = ws.url();
      if (isInsideTarget(url, cfg.localOrigin)) { r.localRequests++; ws.connectToServer(); return; }
      if (cfg.mode === 'offline') {
        record({ channel: 'websocket', kind: 'websocket', rawUrl: url, outcome: 'blocked (offline pass); never left this machine' });
        ws.close().catch(() => {});
      } else if (live) {
        record({ channel: 'websocket', kind: 'websocket', rawUrl: url, outcome: 'connected to the real network (--online live)' });
        ws.connectToServer();
      } else {
        record({ channel: 'websocket', kind: 'websocket', rawUrl: url, outcome: 'held by a local mock (no server); never left this machine' });
      }
    });

    const attach = (page: Page) => {
      page.on('pageerror', (err) => r.pageErrors.push({ pass: cfg.mode, t: now(), type: 'pageerror', message: sanitizeMessage(err.message || String(err)) }));
      page.on('console', (msg) => { if (msg.type() === 'error') r.consoleErrors.push({ pass: cfg.mode, t: now(), type: 'console.error', message: sanitizeMessage(msg.text()) }); });
      page.on('crash', () => r.pageErrors.push({ pass: cfg.mode, t: now(), type: 'crash', message: 'The page crashed.' }));
      page.on('dialog', (d) => { r.dialogs++; d.accept().catch(() => {}); });
      page.on('download', (dl: Download) => {
        const step = currentStep ?? null;
        pendingDownloads.push((async () => {
          try {
            const p = await dl.path();
            const buf = await fs.readFile(p);
            const rec: DownloadRecord = { step, filename: sanitizeMessage(dl.suggestedFilename(), 120), bytes: buf.length, sha256: sha256Text(buf) };
            r.downloads.push(rec);
          } catch (e) {
            r.internalErrors.push('download could not be read: ' + firstLine(e));
          }
        })());
      });
    };
    let mainPage: Page | undefined;
    context.on('page', (p) => { if (mainPage && p !== mainPage) { r.popups++; attach(p); } });
    context.on('requestfailed', (req) => {
      const u = req.url();
      if (isInsideTarget(u, cfg.localOrigin) && !u.startsWith('data:') && !u.startsWith('blob:')) {
        const err = req.failure()?.errorText || 'failed';
        if (!/ERR_ABORTED/.test(err)) r.localFailures.push({ url: sanitizeUrl(u).url, error: sanitizeMessage(err, 120) });
      }
    });
    context.on('response', (resp) => {
      const u = resp.url();
      if (isInsideTarget(u, cfg.localOrigin) && resp.status() >= 400) r.localFailures.push({ url: sanitizeUrl(u).url, error: 'HTTP ' + resp.status() });
    });

    const page = await context.newPage();
    mainPage = page;
    attach(page);

    const scan = async () => {
      try {
        const out = (await withTimeout(page.evaluate(DOM_SCAN), 10000, 'DOM scan')) as { deps: RawDep[]; outboundLinks: number; snapshot: PageSnapshot };
        deps.push(...out.deps);
        outboundLinks = Math.max(outboundLinks, out.outboundLinks);
        out.snapshot.url = sanitizeUrl(out.snapshot.url).url;
        out.snapshot.title = sanitizeMessage(out.snapshot.title, 120);
        out.snapshot.csp = out.snapshot.csp ? sanitizeMessage(out.snapshot.csp, 400) : null;
        r.snapshot = out.snapshot;
      } catch (e) {
        r.internalErrors.push('DOM scan failed: ' + firstLine(e));
      }
    };

    const tLoad = now();
    try {
      await page.goto(cfg.entryUrl, { waitUntil: 'load', timeout: cfg.timeoutMs });
      r.loaded = true;
      r.loadMs = now() - tLoad;
    } catch (e) {
      r.loadError = firstLine(e);
    }
    await page.waitForTimeout(cfg.waitMs).catch(() => {});
    if (r.loaded) await scan();

    let scenarioOk = true;
    if (cfg.scenario && r.loaded) {
      const settle = cfg.scenario.settleMs ?? cfg.settleMs;
      let stop = false;
      for (let i = 0; i < cfg.scenario.steps.length; i++) {
        const s = cfg.scenario.steps[i];
        const base = { index: i + 1, action: s.action, ...(s.label ? { label: sanitizeMessage(s.label, 80) } : {}), ...('selector' in s && s.selector ? { selector: sanitizeMessage(s.selector, 120) } : {}) };
        if (stop) { r.steps.push({ ...base, status: 'skipped', ms: 0 }); continue; }
        currentStep = i + 1;
        const ts = now();
        try {
          await runStep(page, s, cfg);
          await page.waitForTimeout(settle).catch(() => {});
          r.steps.push({ ...base, status: 'ok', ms: now() - ts });
        } catch (e) {
          scenarioOk = false;
          stop = true;
          await page.waitForTimeout(settle).catch(() => {});
          r.steps.push({ ...base, status: 'failed', error: firstLine(e), ms: now() - ts });
        }
      }
      currentStep = undefined;
      await page.waitForTimeout(cfg.waitMs).catch(() => {});
      await scan();
    }
    if (cfg.screenshotPath && r.loaded) {
      try { await page.screenshot({ path: cfg.screenshotPath }); r.screenshot = path.basename(cfg.screenshotPath); } catch (e) { r.internalErrors.push('screenshot failed: ' + firstLine(e)); }
    }
    await Promise.all(pendingDownloads);

    // In-page API calls that request interception cannot see (WebRTC ICE, WebTransport),
    // or that never produced a request (e.g. refused by the browser before sending).
    // The CSP reason is the most precise one, so record those first.
    apiEvents.sort((a, b) => Number(b.api.startsWith('csp-violation:')) - Number(a.api.startsWith('csp-violation:')) || a.t - b.t);
    for (const ev of apiEvents) {
      if (ev.api === 'serviceWorker.register') { r.serviceWorkerRegistrations.push(sanitizeUrl(ev.url).url); continue; }
      if (ev.api === 'window.open' || ev.api === 'Worker' || ev.api === 'SharedWorker') continue;
      if (ev.url === 'rtc:no-ice-servers') continue;
      if (isInsideTarget(ev.url, cfg.localOrigin)) continue;
      const s = sanitizeUrl(ev.url);
      if (!s.host) continue;
      const seen = r.attempts.some((a) => a.url === s.url);
      if (seen) continue;
      if (ev.api.startsWith('csp-violation:')) {
        r.attempts.push({
          pass: cfg.mode, t: ev.t, channel: 'api', kind: 'refused by page CSP (' + ev.api.slice(14) + ')', url: s.url, host: s.host, hostClass: s.hostClass,
          outcome: "refused by the page's own Content-Security-Policy before any network activity; never left this machine",
          ...(ev.step !== undefined ? { duringStep: ev.step } : {}),
        });
        continue;
      }
      r.attempts.push({
        pass: cfg.mode, t: ev.t, channel: 'api', kind: ev.api, url: s.url, host: s.host, hostClass: s.hostClass,
        outcome: /RTCPeerConnection|WebTransport/.test(ev.api)
          ? 'API called with this server; this channel cannot be intercepted, counted as an attempt'
          : 'API called; no matching request was observed (the browser may have refused it before sending)',
        ...(ev.step !== undefined ? { duringStep: ev.step } : {}),
      });
    }
    r.attempts.sort((a, b) => a.t - b.t);
    r.completed = r.loaded && r.internalErrors.length === 0;
    void scenarioOk;
  } catch (e) {
    r.internalErrors.push(firstLine(e));
  } finally {
    r.observedMs = now();
    await context.close().catch(() => {});
  }
  return { result: r, deps, outboundLinks };
}

export async function runStep(page: Page, s: Step, cfg: PassConfig): Promise<void> {
  const to = 'timeoutMs' in s && s.timeoutMs ? s.timeoutMs : 10000;
  switch (s.action) {
    case 'click': await page.locator(s.selector).first().click({ timeout: to }); return;
    case 'dblclick': await page.locator(s.selector).first().dblclick({ timeout: to }); return;
    case 'hover': await page.locator(s.selector).first().hover({ timeout: to }); return;
    case 'check': await page.locator(s.selector).first().check({ timeout: to }); return;
    case 'uncheck': await page.locator(s.selector).first().uncheck({ timeout: to }); return;
    case 'fill': await page.locator(s.selector).first().fill(s.value, { timeout: to }); return;
    case 'select': await page.locator(s.selector).first().selectOption(s.value, { timeout: to }); return;
    case 'press':
      if (s.selector) await page.locator(s.selector).first().press(s.key, { timeout: to });
      else await page.keyboard.press(s.key);
      return;
    case 'upload': {
      const files = (Array.isArray(s.file) ? s.file : [s.file]).map((x) => path.resolve(cfg.scenario!.baseDir, x));
      await page.locator(s.selector).first().setInputFiles(files, { timeout: to });
      return;
    }
    case 'wait': await page.waitForTimeout(s.ms); return;
    case 'waitFor': await page.locator(s.selector).first().waitFor({ state: s.state || 'visible', timeout: to }); return;
    case 'expectVisible': await page.locator(s.selector).first().waitFor({ state: 'visible', timeout: to }); return;
    case 'expectText': {
      const loc = page.locator(s.selector).first();
      const end = Date.now() + to;
      while (true) {
        const txt = (await loc.textContent({ timeout: Math.max(1, end - Date.now()) }).catch(() => null)) || '';
        const val = await loc.inputValue({ timeout: 50 }).catch(() => '');
        if (txt.includes(s.contains) || val.includes(s.contains)) return;
        if (Date.now() > end) throw new Error('expected text was not found in ' + s.selector + ' (text not recorded)');
        await page.waitForTimeout(100);
      }
    }
    case 'navigate': await page.goto(new URL(s.path, cfg.entryUrl).href, { waitUntil: 'load', timeout: to }); return;
    case 'reload': await page.reload({ waitUntil: 'load', timeout: to }); return;
    case 'download': {
      const wait = page.waitForEvent('download', { timeout: to });
      wait.catch(() => { /* handled below; avoid an unhandled rejection if the click fails */ });
      await page.locator(s.selector).first().click({ timeout: to });
      const dl = await wait;
      const p = await dl.path();
      const buf = await fs.readFile(p);
      const ex = s.expect || {};
      if (ex.filename && !globToRegExp(ex.filename).test(dl.suggestedFilename())) throw new Error('downloaded file name does not match "' + ex.filename + '"');
      if (ex.minBytes !== undefined && buf.length < ex.minBytes) throw new Error('downloaded file has ' + buf.length + ' bytes, expected at least ' + ex.minBytes);
      if (ex.contains) {
        const text = buf.toString('utf8');
        ex.contains.forEach((c, i) => { if (!text.includes(c)) throw new Error('expected text #' + (i + 1) + ' not found in the downloaded file (text not recorded)'); });
      }
      return;
    }
  }
}
