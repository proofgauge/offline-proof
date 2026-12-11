import type { AuditReport, Finding, PassResult, Verdict } from './types.js';
import { DISCLAIMER_EN, DISCLAIMER_JA } from './disclaimer.js';

const COLORS: Record<Verdict, string> = { PASS: '#2e7d32', FAIL: '#c62828', INCONCLUSIVE: '#616161' };

export const PLAIN: Record<Verdict, string> = {
  PASS: 'No attempt to reach anything outside the target was seen during this run, and the page worked offline. This is evidence for the run described below, not a guarantee for every possible use.',
  FAIL: 'The page tried to reach something outside itself, needs an outside file, or broke when offline. See the findings for exactly what.',
  INCONCLUSIVE: 'offline-proof could not finish the check (for example a timeout, a page that never loaded, or a scenario that does not fit the app). This is NOT a pass.',
};

export function exitCode(v: Verdict): number {
  return v === 'PASS' ? 0 : v === 'FAIL' ? 1 : 2;
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function mdc(s: unknown): string {
  return String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}
const icon = (s: Finding['severity']) => (s === 'fail' ? 'FAIL' : s === 'inconclusive' ? 'INCONCLUSIVE' : s === 'warn' ? 'warning' : 'note');

interface Row { label: string; normal: string; offline: string }

export function comparisonRows(r: AuditReport): Row[] {
  const n = r.passes.find((p) => p.mode === 'normal');
  const o = r.passes.find((p) => p.mode === 'offline');
  const cell = (p: PassResult | undefined, fn: (p: PassResult) => string) => (p ? fn(p) : 'not run');
  const rows: [string, (p: PassResult) => string][] = [
    ['Page loaded', (p) => (p.loaded ? 'yes (' + p.loadMs + ' ms)' : 'no: ' + (p.loadError || 'unknown'))],
    ['navigator.onLine', (p) => (p.snapshot ? String(p.snapshot.navigatorOnLine) : '-')],
    ['Visible text (characters)', (p) => (p.snapshot ? String(p.snapshot.textLength) : '-')],
    ['Elements', (p) => (p.snapshot ? String(p.snapshot.elementCount) : '-')],
    ['Attempts to reach outside', (p) => String(p.attempts.length)],
    ['JavaScript errors', (p) => String(p.pageErrors.length)],
    ['console.error messages', (p) => String(p.consoleErrors.length)],
    ['Local files that failed', (p) => String(new Set(p.localFailures.map((x) => x.url)).size)],
    ['Scenario steps OK', (p) => (p.steps.length ? p.steps.filter((s) => s.status === 'ok').length + ' / ' + p.steps.length : '-')],
    ['Downloads', (p) => String(p.downloads.length)],
    ['Observed for (ms)', (p) => String(p.observedMs)],
  ];
  return rows.map(([label, fn]) => ({ label, normal: cell(n, fn), offline: cell(o, fn) }));
}

export function toJson(r: AuditReport): string {
  return JSON.stringify(r, null, 2) + '\n';
}

export function toMarkdown(r: AuditReport): string {
  const L: string[] = [];
  L.push('# offline-proof report: ' + r.verdict);
  L.push('');
  L.push('**' + r.verdict + '**: ' + r.verdictReason);
  L.push('');
  L.push(PLAIN[r.verdict]);
  L.push('');
  L.push('| | |');
  L.push('|---|---|');
  L.push('| Target | ' + mdc(r.target.input) + ' (' + r.target.type + ', opened as ' + r.target.openedAs + ') |');
  L.push('| SHA-256 | ' + (r.target.sha256 ? '`' + r.target.sha256 + '`' : 'not available') + ' |');
  L.push('| Browser | ' + mdc(r.environment.browser + ' ' + r.environment.browserVersion) + ' |');
  L.push('| Automation | ' + mdc(r.environment.automation) + ', Node ' + r.environment.node + ', ' + mdc(r.environment.os) + ' ' + r.environment.arch + ' |');
  L.push('| Started (UTC) | ' + r.startedAt + ' |');
  L.push('| Scenario | ' + (r.conditions.scenario ? mdc(r.conditions.scenario.name) + ' (' + r.conditions.scenario.steps + ' steps)' : 'none (startup only)') + ' |');
  L.push('');
  L.push('## Normal vs offline');
  L.push('');
  L.push('| | normal | offline |');
  L.push('|---|---|---|');
  for (const row of comparisonRows(r)) L.push('| ' + row.label + ' | ' + mdc(row.normal) + ' | ' + mdc(row.offline) + ' |');
  L.push('');
  L.push('## Findings');
  L.push('');
  for (const f of r.findings) L.push('- **' + icon(f.severity) + '** ' + f.code + ': ' + mdc(f.message));
  const att = r.passes.flatMap((p) => p.attempts);
  L.push('');
  L.push('## Attempts to reach outside the target (' + att.length + ')');
  L.push('');
  if (att.length) {
    L.push('| pass | ms | channel | kind | method | URL (sanitized) | outcome | step |');
    L.push('|---|---|---|---|---|---|---|---|');
    for (const a of att.slice(0, 200)) L.push('| ' + [a.pass, a.t, a.channel, a.kind, a.method || '', mdc(a.url), mdc(a.outcome), a.duringStep ?? ''].join(' | ') + ' |');
    if (att.length > 200) L.push('', '(' + (att.length - 200) + ' more in report.json)');
  } else L.push('None observed.');
  L.push('');
  L.push('## External references declared in the page (' + r.declaredDependencies.length + ')');
  L.push('');
  if (r.declaredDependencies.length) {
    L.push('| kind | found in | URL (sanitized) |');
    L.push('|---|---|---|');
    for (const d of r.declaredDependencies.slice(0, 200)) L.push('| ' + d.kind + ' | ' + mdc(d.source) + ' | ' + mdc(d.url) + ' |');
  } else L.push('None found.');
  L.push('');
  L.push('Ordinary links to other sites: ' + r.outboundLinks + ' (navigation only when clicked; not counted as dependencies).');
  const errs = r.passes.flatMap((p) => [...p.pageErrors, ...p.consoleErrors]);
  L.push('');
  L.push('## JavaScript errors (' + errs.length + ')');
  L.push('');
  if (errs.length) for (const e of errs.slice(0, 50)) L.push('- ' + e.pass + ' / ' + e.type + ' @' + e.t + 'ms: ' + mdc(e.message));
  else L.push('None.');
  const steps = r.passes.flatMap((p) => p.steps.map((s) => ({ pass: p.mode, ...s })));
  if (steps.length) {
    L.push('');
    L.push('## Scenario steps');
    L.push('');
    L.push('| pass | # | action | selector | status | ms | error |');
    L.push('|---|---|---|---|---|---|---|');
    for (const s of steps) L.push('| ' + [s.pass, s.index, s.action + (s.label ? ' (' + mdc(s.label) + ')' : ''), mdc(s.selector || ''), s.status, s.ms, mdc(s.error || '')].join(' | ') + ' |');
  }
  const dls = r.passes.flatMap((p) => p.downloads.map((d) => ({ pass: p.mode, ...d })));
  if (dls.length) {
    L.push('');
    L.push('## Downloads (contents not recorded)');
    L.push('');
    for (const d of dls) L.push('- ' + d.pass + ': ' + mdc(d.filename) + ', ' + d.bytes + ' bytes, sha256 ' + d.sha256 + (d.step ? ' (step ' + d.step + ')' : ''));
  }
  if (r.sourceMentions.length) {
    L.push('');
    L.push('## External hosts mentioned in the source text');
    L.push('');
    L.push('A mention is not a request. It shows where to look if a code path was not exercised.');
    L.push('');
    for (const m of r.sourceMentions.slice(0, 30)) L.push('- ' + m.host + ' (' + m.count + 'x)');
  }
  L.push('');
  L.push('## Not verified by this run');
  L.push('');
  for (const u of r.unverified) L.push('- ' + u);
  L.push('');
  L.push('## Conditions');
  L.push('');
  L.push('- Passes: ' + r.conditions.passes.join(', '));
  L.push('- Normal pass network: ' + r.conditions.normalNetwork);
  L.push('- Offline pass: ' + r.conditions.offlineMethod);
  L.push('- Service workers: ' + r.conditions.serviceWorkers);
  L.push('- Wait after load: ' + r.conditions.waitMs + ' ms; after each step: ' + r.conditions.settleMs + ' ms; load timeout: ' + r.conditions.timeoutMs + ' ms');
  if (r.conditions.scenario) L.push('- Scenario SHA-256: `' + r.conditions.scenario.sha256 + '`');
  if (r.conditions.commandLine) L.push('- Command: `' + r.conditions.commandLine + '`');
  if (r.target.files.length > 1) {
    L.push('');
    L.push('<details><summary>Per-file SHA-256 (' + r.target.files.length + ' files)</summary>');
    L.push('');
    for (const x of r.target.files) L.push('- ' + x.sha256 + ' ' + mdc(x.path) + ' (' + x.bytes + ' bytes)');
    L.push('');
    L.push('</details>');
  }
  L.push('');
  for (const n of r.notes) L.push('> ' + n);
  L.push('');
  L.push('---');
  L.push('');
  L.push(DISCLAIMER_EN);
  L.push('');
  L.push(DISCLAIMER_JA);
  L.push('');
  return L.join('\n');
}

export function toHtml(r: AuditReport): string {
  const color = COLORS[r.verdict];
  const att = r.passes.flatMap((p) => p.attempts);
  const errs = r.passes.flatMap((p) => [...p.pageErrors, ...p.consoleErrors]);
  const steps = r.passes.flatMap((p) => p.steps.map((s) => ({ pass: p.mode, ...s })));
  const dls = r.passes.flatMap((p) => p.downloads.map((d) => ({ pass: p.mode, ...d })));
  const sevClass = (s: string) => 'sev-' + s;
  const table = (head: string[], rows: string[][]) =>
    '<table><thead><tr>' + head.map((h) => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map((row) => '<tr>' + row.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  const H: string[] = [];
  H.push('<!doctype html><html lang="en"><head><meta charset="utf-8">');
  H.push('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">');
  H.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
  H.push('<title>offline-proof: ' + r.verdict + ' - ' + esc(r.target.entry || r.target.input) + '</title>');
  H.push('<style>' + [
    ':root{color-scheme:light;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans JP",sans-serif;color:#1f2328;background:#f6f8fa}',
    'body{margin:0}main{max-width:1040px;margin:0 auto;padding:24px 20px 48px}',
    'header.verdict{border-radius:12px;padding:20px 24px;color:#fff;background:' + color + '}',
    'header.verdict .v{font-size:34px;font-weight:800;letter-spacing:.5px}header.verdict p{margin:6px 0 0;font-size:15px;line-height:1.5}',
    '.plain{background:#fff;border:1px solid #d0d7de;border-radius:10px;padding:12px 16px;margin:14px 0;line-height:1.55}',
    'section{background:#fff;border:1px solid #d0d7de;border-radius:10px;padding:14px 18px;margin:14px 0}',
    'h2{font-size:17px;margin:0 0 10px}table{border-collapse:collapse;width:100%;font-size:13px}',
    'th,td{border-bottom:1px solid #eaeef2;padding:6px 8px;text-align:left;vertical-align:top;word-break:break-word}th{background:#f6f8fa;font-weight:600}',
    'code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;background:#f6f8fa;padding:1px 4px;border-radius:4px}',
    '.grid{display:grid;grid-template-columns:180px 1fr;gap:4px 12px;font-size:14px}.grid div:nth-child(odd){color:#57606a}',
    '.sev{display:inline-block;min-width:92px;font-size:11px;font-weight:700;border-radius:999px;padding:2px 8px;text-align:center;margin-right:8px;color:#fff}',
    '.sev-fail{background:#c62828}.sev-inconclusive{background:#616161}.sev-warn{background:#b26a00}.sev-info{background:#0b6bcb}',
    'ul.f{list-style:none;padding:0;margin:0}ul.f li{padding:6px 0;border-bottom:1px solid #eaeef2;font-size:14px;line-height:1.45}',
    '.muted{color:#57606a;font-size:13px}.disc{font-size:12px;color:#57606a;line-height:1.6}',
    'td.bad{color:#c62828;font-weight:600}',
  ].join('') + '</style></head><body><main>');
  H.push('<header class="verdict"><div class="v">' + r.verdict + '</div><p>' + esc(r.verdictReason) + '</p></header>');
  H.push('<div class="plain"><b>What this means:</b> ' + esc(PLAIN[r.verdict]) + '</div>');
  H.push('<section><h2>Target and environment</h2><div class="grid">' +
    '<div>Target</div><div><code>' + esc(r.target.input) + '</code> (' + esc(r.target.type) + ', opened as ' + esc(r.target.openedAs) + ')</div>' +
    '<div>SHA-256</div><div>' + (r.target.sha256 ? '<code>' + esc(r.target.sha256) + '</code>' : 'not available') + '<div class="muted">' + esc(r.target.sha256Note) + '</div></div>' +
    '<div>Browser</div><div>' + esc(r.environment.browser + ' ' + r.environment.browserVersion) + '</div>' +
    '<div>Automation</div><div>' + esc(r.environment.automation) + ', Node ' + esc(r.environment.node) + ', ' + esc(r.environment.os + ' ' + r.environment.arch) + '</div>' +
    '<div>Started (UTC)</div><div>' + esc(r.startedAt) + ' (took ' + r.durationMs + ' ms)</div>' +
    '<div>Scenario</div><div>' + (r.conditions.scenario ? esc(r.conditions.scenario.name) + ' (' + r.conditions.scenario.steps + ' steps)' : 'none (startup only)') + '</div>' +
    '<div>offline-proof</div><div>' + esc(r.tool.version) + '</div></div></section>');
  H.push('<section><h2>Normal vs offline</h2>' + table(['', 'normal pass', 'offline pass'], comparisonRows(r).map((row) => [esc(row.label), esc(row.normal), esc(row.offline)])) +
    '<p class="muted">Normal pass: ' + esc(r.conditions.normalNetwork) + '.<br>Offline pass: ' + esc(r.conditions.offlineMethod) + '.</p></section>');
  H.push('<section><h2>Findings</h2><ul class="f">' + r.findings.map((f) => '<li><span class="sev ' + sevClass(f.severity) + '">' + esc(icon(f.severity)) + '</span><b>' + esc(f.code) + '</b> ' + esc(f.message) + '</li>').join('') + '</ul></section>');
  H.push('<section><h2>Attempts to reach outside the target (' + att.length + ')</h2>' + (att.length
    ? table(['pass', 'ms', 'channel', 'kind', 'method', 'URL (sanitized)', 'outcome', 'step'], att.slice(0, 300).map((a) => [esc(a.pass), String(a.t), esc(a.channel), esc(a.kind), esc(a.method || ''), '<code>' + esc(a.url) + '</code>', esc(a.outcome), esc(a.duringStep ?? '')]))
    : '<p>None observed during this run.</p>') + '<p class="muted">Query strings, request bodies and long tokens are never recorded.</p></section>');
  H.push('<section><h2>External references declared in the page (' + r.declaredDependencies.length + ')</h2>' + (r.declaredDependencies.length
    ? table(['kind', 'found in', 'URL (sanitized)'], r.declaredDependencies.slice(0, 300).map((d) => [esc(d.kind), esc(d.source), '<code>' + esc(d.url) + '</code>']))
    : '<p>None found in the DOM or CSS.</p>') + '<p class="muted">Ordinary links to other sites: ' + r.outboundLinks + ' (only navigation when clicked; not dependencies).</p></section>');
  H.push('<section><h2>JavaScript errors (' + errs.length + ')</h2>' + (errs.length
    ? table(['pass', 'type', 'ms', 'message'], errs.slice(0, 100).map((e) => [esc(e.pass), esc(e.type), String(e.t), esc(e.message)]))
    : '<p>None.</p>') + '</section>');
  if (steps.length) H.push('<section><h2>Scenario steps</h2>' + table(['pass', '#', 'action', 'selector', 'status', 'ms', 'error'], steps.map((s) => [esc(s.pass), String(s.index), esc(s.action + (s.label ? ' (' + s.label + ')' : '')), '<code>' + esc(s.selector || '') + '</code>', s.status === 'failed' ? '<span class="sev sev-fail">failed</span>' : esc(s.status), String(s.ms), esc(s.error || '')])) + '<p class="muted">Typed values are never recorded.</p></section>');
  if (dls.length) H.push('<section><h2>Downloads</h2>' + table(['pass', 'file', 'bytes', 'SHA-256', 'step'], dls.map((d) => [esc(d.pass), esc(d.filename), String(d.bytes), '<code>' + esc(d.sha256) + '</code>', esc(d.step ?? '')])) + '<p class="muted">File contents are never recorded.</p></section>');
  if (r.sourceMentions.length) H.push('<section><h2>External hosts mentioned in the source text</h2><p class="muted">A mention is not a request. It shows where to look if a code path was not exercised.</p>' + table(['host', 'mentions', 'example (sanitized)'], r.sourceMentions.slice(0, 40).map((m) => [esc(m.host), String(m.count), '<code>' + esc(m.example) + '</code>'])) + '</section>');
  H.push('<section><h2>Not verified by this run</h2><ul>' + r.unverified.map((u) => '<li>' + esc(u) + '</li>').join('') + '</ul></section>');
  H.push('<section><h2>Conditions and how to reproduce</h2><div class="grid">' +
    '<div>Passes</div><div>' + esc(r.conditions.passes.join(', ')) + '</div>' +
    '<div>Service workers</div><div>' + esc(r.conditions.serviceWorkers) + '</div>' +
    '<div>Timing</div><div>wait after load ' + r.conditions.waitMs + ' ms, after each step ' + r.conditions.settleMs + ' ms, load timeout ' + r.conditions.timeoutMs + ' ms</div>' +
    (r.conditions.scenario ? '<div>Scenario SHA-256</div><div><code>' + esc(r.conditions.scenario.sha256) + '</code></div>' : '') +
    (r.conditions.commandLine ? '<div>Command</div><div><code>' + esc(r.conditions.commandLine) + '</code></div>' : '') +
    '</div>' + (r.target.files.length > 1 ? '<details><summary>Per-file SHA-256 (' + r.target.files.length + ' files)</summary>' + table(['path', 'bytes', 'SHA-256'], r.target.files.map((x) => [esc(x.path), String(x.bytes), '<code>' + esc(x.sha256) + '</code>'])) + '</details>' : '') + '</section>');
  H.push('<section class="disc"><b>Notes.</b> ' + r.notes.map(esc).join(' ') + '<br><br>' + esc(DISCLAIMER_EN) + '<br>' + esc(DISCLAIMER_JA) + '</section>');
  H.push('</main></body></html>\n');
  return H.join('\n');
}

/** Small flat SVG badge. One badge, one fact: the verdict of a specific report. */
export function toBadge(v: Verdict): string {
  const label = 'offline-proof';
  const msg = v;
  const w = (s: string) => Math.round(s.length * 6.6 + 12);
  const lw = w(label);
  const mw = w(msg);
  const total = lw + mw;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + total + '" height="20" role="img" aria-label="' + label + ': ' + msg + '">' +
    '<title>' + label + ': ' + msg + '</title>' +
    '<rect width="' + lw + '" height="20" rx="3" fill="#24292f"/>' +
    '<rect x="' + lw + '" width="' + mw + '" height="20" rx="3" fill="' + COLORS[v] + '"/>' +
    '<rect x="' + (lw - 3) + '" width="6" height="20" fill="' + COLORS[v] + '"/>' +
    '<g fill="#fff" text-anchor="middle" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11">' +
    '<text x="' + lw / 2 + '" y="14">' + label + '</text>' +
    '<text x="' + (lw + mw / 2) + '" y="14">' + msg + '</text></g></svg>\n';
}

export function consoleSummary(r: AuditReport, files: string[]): string {
  const L: string[] = [];
  L.push('offline-proof ' + r.tool.version);
  L.push('Target:   ' + r.target.input + ' (' + r.target.type + ')' + (r.target.sha256 ? '  sha256 ' + r.target.sha256.slice(0, 16) + '...' : ''));
  L.push('Browser:  ' + (r.environment.browser + ' ' + r.environment.browserVersion).trim() + '  passes: ' + r.conditions.passes.join(' + '));
  L.push('');
  L.push('Result:   ' + r.verdict);
  L.push('          ' + r.verdictReason);
  const important = r.findings.filter((f) => f.severity !== 'info');
  if (important.length) {
    L.push('');
    for (const f of important.slice(0, 12)) L.push('  [' + icon(f.severity) + '] ' + f.code + ': ' + f.message);
    if (important.length > 12) L.push('  ... ' + (important.length - 12) + ' more in the report');
  }
  if (files.length) {
    L.push('');
    L.push('Reports:  ' + files.join(', '));
  }
  return L.join('\n');
}
