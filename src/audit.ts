import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { loadScenario, type Scenario } from './scenario.js';
import { runPass, isInsideTarget, type RawDep } from './runner.js';
import { createRequire } from 'node:module';
import { InspectionError, UsageError, resolveTarget, scanApiMentions, scanSourceMentions, type ResolvedTarget } from './target.js';
import { sanitizeMessage, sanitizeUrl } from './sanitize.js';
import { evaluate, unverifiedItems } from './verdict.js';
import { VERSION } from './version.js';
import type { AuditOptions, AuditReport, DeclaredDependency, PassResult } from './types.js';

const BASE_ARGS = [
  '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-domain-reliability',
  '--disable-client-side-phishing-detection', '--no-first-run', '--no-default-browser-check',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
];
/** Belt and braces for stub/offline passes: the browser cannot resolve any host name except localhost. */
const DNS_BLOCK = '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1';

export async function launch(o: AuditOptions, dnsBlock: boolean): Promise<{ browser: Browser; label: string }> {
  const args = dnsBlock ? [...BASE_ARGS, DNS_BLOCK] : [...BASE_ARGS];
  const tries: { channel?: string; executablePath?: string; label: string }[] = o.executablePath
    ? [{ executablePath: o.executablePath, label: 'custom executable' }]
    : o.browser === 'chromium'
      ? [{ label: 'Playwright Chromium' }, { channel: 'chrome', label: 'Google Chrome' }, { channel: 'msedge', label: 'Microsoft Edge' }]
      : [{ channel: o.browser, label: o.browser === 'chrome' ? 'Google Chrome' : 'Microsoft Edge' }];
  let last = '';
  for (const t of tries) {
    try {
      const browser = await chromium.launch({ headless: !o.headed, args, ...(t.channel ? { channel: t.channel } : {}), ...(t.executablePath ? { executablePath: t.executablePath } : {}) });
      return { browser, label: t.label };
    } catch (e) {
      last = (e instanceof Error ? e.message : String(e)).split('\n')[0];
    }
  }
  throw new InspectionError('No usable Chromium browser was found (' + sanitizeMessage(last, 160) + '). Install one for free with "npx playwright-core install chromium-headless-shell", install Google Chrome, or pass --executable-path.');
}

function emptyReport(o: AuditOptions, started: Date, scenario: Scenario | undefined): AuditReport {
  return {
    tool: { name: 'offline-proof', version: VERSION, reportSchema: 1 },
    verdict: 'INCONCLUSIVE', verdictReason: '', startedAt: started.toISOString(), durationMs: 0,
    target: { input: o.target, type: 'file', entry: '', openedAs: 'file', sha256: null, sha256Note: 'Not computed.', files: [], filesTruncated: false },
    conditions: {
      passes: o.passes,
      normalNetwork: o.online === 'live' ? 'live: requests outside the target really go to the network' : 'stub: requests outside the target are answered locally with an empty response and never leave this machine; browser DNS is disabled except for localhost',
      offlineMethod: 'Playwright offline emulation, plus every request outside the target is aborted and recorded; browser DNS disabled except for localhost',
      serviceWorkers: o.serviceWorkers === 'block' ? 'blocked (default)' : 'allowed',
      waitMs: o.waitMs, settleMs: scenario?.settleMs ?? o.settleMs, timeoutMs: o.timeoutMs,
      scenario: scenario ? { name: sanitizeMessage(scenario.name, 120), steps: scenario.steps.length, sha256: scenario.sha256 } : null,
      strict: o.strict,
      commandLine: o.commandLine || '',
    },
    environment: { browser: 'not started', browserVersion: '', automation: 'playwright-core', node: process.version, os: os.type() + ' ' + os.release(), arch: process.arch },
    findings: [], passes: [], declaredDependencies: [], outboundLinks: 0, sourceMentions: [], sourceApiMentions: [], unverified: [], notes: [],
  };
}

export async function audit(o: AuditOptions): Promise<AuditReport> {
  const started = new Date();
  const scenario = o.scenarioPath ? await loadScenario(o.scenarioPath) : undefined; // UsageError propagates
  const report = emptyReport(o, started, scenario);
  let target: ResolvedTarget | undefined;
  const browsers: Browser[] = [];
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'offline-proof-'));
  try {
    target = await resolveTarget(o.target, { entry: o.entry, serve: o.serve });
    report.target = target.info;
    report.sourceMentions = await scanSourceMentions(target.scanFiles);
    report.sourceApiMentions = await scanApiMentions(target.scanFiles);
    const needDnsBlocked = o.passes.includes('offline') || (o.passes.includes('normal') && o.online === 'stub');
    const needLive = o.passes.includes('normal') && o.online === 'live';
    let blocked: Browser | undefined;
    let liveB: Browser | undefined;
    if (needDnsBlocked) { const l = await launch(o, true); blocked = l.browser; browsers.push(l.browser); report.environment.browser = l.label; report.environment.browserVersion = l.browser.version(); }
    if (needLive) { const l = await launch(o, false); liveB = l.browser; browsers.push(l.browser); report.environment.browser = l.label; report.environment.browserVersion = l.browser.version(); }
    report.environment.automation = 'playwright-core ' + playwrightVersion();
    const allDeps: RawDep[] = [];
    for (const mode of o.passes) {
      const b = mode === 'normal' && o.online === 'live' ? liveB! : blocked!;
      const out = await runPass(b, {
        mode, entryUrl: target.entryUrl, localOrigin: target.localOrigin, waitMs: o.waitMs, settleMs: o.settleMs, timeoutMs: o.timeoutMs,
        online: o.online, serviceWorkers: o.serviceWorkers, scenario, downloadsDir: tmp,
        screenshotPath: o.screenshotDir ? path.join(o.screenshotDir, 'screenshot-' + mode + '.png') : undefined,
      });
      report.passes.push(out.result);
      allDeps.push(...out.deps);
      report.outboundLinks = Math.max(report.outboundLinks, out.outboundLinks);
    }
    report.declaredDependencies = dedupeDeps(allDeps, target.localOrigin);
  } catch (e) {
    if (e instanceof UsageError) throw e;
    report.findings.push({ severity: 'inconclusive', code: 'INSPECTION_ERROR', message: sanitizeMessage(e instanceof Error ? e.message : String(e)) });
  } finally {
    for (const b of browsers) await b.close().catch(() => {});
    if (target) await target.close().catch(() => {});
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
  const pre = report.findings.slice();
  const ev = evaluate(report.passes, report.declaredDependencies, report.sourceMentions, { strict: o.strict, hasScenario: !!scenario, serviceWorkers: o.serviceWorkers, waitMs: o.waitMs, apiMentions: report.sourceApiMentions });
  report.findings = [...pre, ...ev.findings];
  if (pre.length && ev.verdict !== 'FAIL') { report.verdict = 'INCONCLUSIVE'; report.verdictReason = pre[0].message; }
  else { report.verdict = ev.verdict; report.verdictReason = ev.reason; }
  report.unverified = unverifiedItems(report);
  report.notes = [
    'Only audit apps you own or have permission to test.',
    'Request bodies, query strings, form values and downloaded file contents are never written to this report.',
  ];
  report.durationMs = Date.now() - started.getTime();
  return report;
}

function dedupeDeps(raw: RawDep[], localOrigin: string): DeclaredDependency[] {
  const seen = new Set<string>();
  const out: DeclaredDependency[] = [];
  for (const d of raw) {
    if (!d.url || isInsideTarget(d.url, localOrigin)) continue;
    if (!/^(https?|wss?):/i.test(d.url)) continue;
    const s = sanitizeUrl(d.url);
    const key = d.kind + '|' + d.source + '|' + s.url;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind: d.kind, source: d.source, url: s.url, host: s.host, hostClass: s.hostClass });
  }
  return out;
}

export function playwrightVersion(): string {
  try {
    const req = createRequire(import.meta.url);
    return String(req('playwright-core/package.json').version || '');
  } catch {
    return '';
  }
}
