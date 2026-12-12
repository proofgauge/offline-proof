import os from 'node:os';
import { DISCLAIMER_EN, DISCLAIMER_JA } from '../disclaimer.js';
import { VERSION } from '../version.js';
import { playwrightVersion } from '../audit.js';
import { sanitizeMessage } from '../sanitize.js';
import { BANNER, CANARY_EXPLAINED, TEXT } from './i18n.js';
import type { RunData, UrlOptions } from './run.js';
import { reasonJa, type UrlEvaluation } from './verdict.js';
import type { Lang, NetEvent, PhaseAHost, UrlReport, UrlVerdict } from './types.js';

export function buildReport(d: RunData, o: UrlOptions, ev: UrlEvaluation): UrlReport {
  const A = d.events.filter((e) => e.phase === 'A' && (e.channel === 'http' || e.channel === 'websocket-open'));
  const B = d.events.filter((e) => e.phase === 'B');
  const hosts = new Map<string, PhaseAHost>();
  for (const e of A) {
    if (!e.host) continue;
    const h = hosts.get(e.host) || { host: e.host, party: e.party, category: e.party === 'first' ? 'first-party' : e.category || 'other third-party', ...(e.trackerName ? { name: e.trackerName } : {}), requests: 0, types: [] };
    h.requests++;
    if (!h.types.includes(e.type)) h.types.push(e.type);
    hosts.set(e.host, h);
  }
  const hl = [...hosts.values()].sort((a, b) => (a.party === b.party ? b.requests - a.requests : a.party === 'first' ? -1 : 1));
  const categories: Record<string, number> = {};
  for (const h of hl) if (h.party === 'third') categories[h.category] = (categories[h.category] || 0) + 1;
  const cnt = (c: string) => B.filter((e) => e.cls === c).length;
  return {
    tool: { name: 'offline-proof', version: VERSION, reportKind: 'url-canary', reportSchema: 1 },
    kind: 'url-canary',
    verdict: ev.verdict, level: ev.level, subCode: ev.subCode, reason: ev.reason, exitCode: ev.exitCode,
    startedAt: d.startedAt.toISOString(), durationMs: d.endT,
    target: { input: d.input, finalUrl: d.finalUrl, site: d.site, httpStatus: d.httpStatus },
    mode: d.mode,
    conditions: {
      canary: o.canary, canaryFormat: o.canaryFormat, forward: o.forward, serviceWorkers: o.serviceWorkers,
      idleMs: o.idleMs, waitMs: o.waitMs, settleMs: o.settleMs, flushMs: o.flushMs, timeoutMs: o.timeoutMs, autoClick: o.autoClick,
      selector: o.selector ? sanitizeMessage(o.selector, 120) : null, fileSelector: o.fileSelector ? sanitizeMessage(o.fileSelector, 120) : null,
      clicks: o.clicks.map((c) => sanitizeMessage(c, 120)), submitKey: o.submitKey || null, strict: o.strict, allowPrivate: o.allowPrivate,
      scenario: o.scenarioPath ? sanitizeMessage(o.scenarioPath.split(/[\\/]/).pop() || '', 120) : null, commandLine: o.commandLine,
    },
    environment: { browser: d.browserLabel, browserVersion: d.browserVersion, automation: 'playwright-core ' + playwrightVersion(), node: process.version, os: os.type() + ' ' + os.release(), arch: process.arch },
    canaries: d.canaries,
    coverage: d.coverage,
    phaseA: {
      loadMs: d.loadMs, hosts: hl, firstPartyHosts: hl.filter((h) => h.party === 'first').length, thirdPartyHosts: hl.filter((h) => h.party === 'third').length,
      requests: A.length, categories, cookieNames: d.cookieNames, storageKeys: d.storageKeys, cspHeader: d.cspHeader, iframes: d.iframes,
      consentBannerLikely: d.consent, serviceWorkerAttempted: d.swAttempted, webSockets: A.filter((e) => e.channel === 'websocket-open').length,
    },
    phaseB: {
      startedAtMs: d.timeline.inputStart, inputConfirmedAtMs: d.timeline.inputConfirmed, flushAtMs: d.timeline.flushAt, endedAtMs: d.endT,
      events: B, leaks: cnt('leak'), suspicious: cnt('suspicious'), lazyAssets: cnt('lazy-asset'), baseline: cnt('baseline'), navigations: cnt('navigation'), held: B.filter((e) => e.held).length,
    },
    timeline: d.timeline,
    findings: ev.findings,
    limits: { en: TEXT.en.limits, ja: TEXT.ja.limits },
    notes: {
      en: [BANNER.en, 'This report contains the synthetic test tokens and test-file hashes (they are made up, and needed to reproduce the result). It never contains request bodies, query-string values or anything you typed yourself.', CANARY_EXPLAINED.en],
      ja: [BANNER.ja, 'このレポートには偽のテスト用の目印とテスト用ファイルのハッシュを載せています（作り物で、結果を確かめ直すために必要です）。通信の本文、URLの問い合わせ文字列の値、あなた自身が入力した内容は載せません。', CANARY_EXPLAINED.ja],
    },
  };
}

const COLOR: Record<UrlVerdict, string> = { NO_CANARY_LEAK: '#2e7d32', POST_INPUT_NETWORK_ACTIVITY: '#b26a00', CANARY_LEAKED: '#c62828', INCONCLUSIVE: '#616161' };
const CLS_COLOR: Record<string, string> = { leak: '#c62828', suspicious: '#e07b00', baseline: '#8c959f', 'lazy-asset': '#0b6bcb', navigation: '#1a7f64', 'page-load': '#c3cbd3' };
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const mdc = (s: unknown) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const BT = '`';

export function toJson(r: UrlReport): string { return JSON.stringify(r, null, 2) + '\n'; }

const L = {
  en: { result: 'Result', what: 'What this means', target: 'Target', canaries: 'Test data used (synthetic)', findings: 'Findings', hosts: 'Hosts contacted while loading', cond: 'Conditions', env: 'Environment', repro: 'Reproduce', none: 'none', text: 'text', file: 'file', clicked: 'clicked', reacted: 'page reacted', yes: 'yes', no: 'no', disclaimer: 'Disclaimer', notes: 'Notes', cls: 'class', when: 'ms after input', held: 'held', whereHow: 'where / how', reason: 'why' },
  ja: { result: '結果', what: 'どういう意味か', target: '調べたページ', canaries: '使ったテストデータ（偽物）', findings: '見つかったこと', hosts: '読み込み中に通信した相手', cond: '条件', env: '環境', repro: '同じ検査をもう一度', none: 'なし', text: '文字', file: 'ファイル', clicked: 'クリック', reacted: 'ページの反応', yes: 'あり', no: 'なし', disclaimer: '免責', notes: '注記', cls: '分類', when: '入力後(ミリ秒)', held: '停止', whereHow: '場所・方法', reason: '理由' },
};

function phaseALine(r: UrlReport, lang: Lang): string {
  const a = r.phaseA;
  const cats = Object.entries(a.categories).map(([k, v]) => v + ' ' + k).join(', ');
  return lang === 'ja'
    ? '通信した相手 ' + a.hosts.length + ' 件：このサイト ' + a.firstPartyHosts + ' ・外部 ' + a.thirdPartyHosts + (cats ? '（' + cats + '）' : '') + '。読み込みに必要な通信なので、結果には数えません。'
    : a.hosts.length + ' host(s): ' + a.firstPartyHosts + ' first-party, ' + a.thirdPartyHosts + ' third-party' + (cats ? ' (' + cats + ')' : '') + '. Loading is normal for any website and does not decide the result.';
}
function coverageLine(r: UrlReport, lang: Lang): string {
  const c = r.coverage;
  const t = L[lang];
  const ST: Record<Lang, Record<string, string>> = {
    en: { confirmed: 'entered and confirmed', 'not-found': 'none found', 'not-requested': 'not tried', 'not-accepted': 'could not be entered', 'unsupported-type': 'file type not supported' },
    ja: { confirmed: '入力して確認済み', 'not-found': '見つからず', 'not-requested': '試していない', 'not-accepted': '入力できず', 'unsupported-type': '未対応のファイル形式' },
  };
  const one = (x: typeof c.text) => (ST[lang][x.status] || x.status) + (x.target ? ' - ' + x.target : '') + (x.method ? ' (' + x.method + ')' : '') + (x.note ? ' - ' + x.note : '');
  return t.text + ': ' + one(c.text) + ' | ' + t.file + ': ' + one(c.file) + ' | ' + t.clicked + ': ' + (c.clicked || t.none) + ' | ' + t.reacted + ': ' + (c.reacted ? t.yes : t.no);
}
function phaseBLine(r: UrlReport, lang: Lang): string {
  const b = r.phaseB;
  const watched = b.startedAtMs !== null ? b.endedAtMs - b.startedAtMs : 0;
  return lang === 'ja'
    ? watched + ' ミリ秒見張りました（ページを離れる動きの再現を含む）。通信 ' + b.events.length + ' 件：漏れ ' + b.leaks + ' ・要確認 ' + b.suspicious + ' ・ファイル読み込み ' + b.lazyAssets + ' ・入力前と同じ ' + b.baseline + ' ・止めた ' + b.held
    : 'watched ' + watched + ' ms (including a simulated "leave the page") - ' + b.events.length + ' event(s): ' + b.leaks + ' leak, ' + b.suspicious + ' check-needed, ' + b.lazyAssets + ' file load, ' + b.baseline + ' same-as-before, ' + b.held + ' held';
}
const evWhere = (e: NetEvent) => (e.hits[0] ? e.hits[0].where + (e.hits[0].chain.length ? ' -> ' + e.hits[0].chain.join(' -> ') : '') + ' [' + e.hits[0].variant + ']' : '');
const since = (r: UrlReport, e: NetEvent) => Math.max(0, e.t - (r.phaseB.inputConfirmedAtMs ?? r.phaseB.startedAtMs ?? 0));

/** skipDisclaimer: the guided mode prints the single disclaimer itself, right after its plain-words result. */
export function consoleSummary(r: UrlReport, lang: Lang, written: string[], skipDisclaimer = false): string {
  const T = TEXT[lang];
  const out: string[] = [];
  out.push('offline-proof ' + r.tool.version + '  --url  ' + r.target.input);
  out.push('');
  out.push(T.phaseA);
  out.push('  ' + phaseALine(r, lang));
  out.push(T.phaseB);
  out.push('  ' + coverageLine(r, lang));
  out.push('  ' + phaseBLine(r, lang));
  out.push('');
  out.push((lang === 'ja' ? '結果: ' : 'RESULT: ') + r.verdict + (r.subCode ? ' / ' + r.subCode : '') + '  (' + r.level + ', exit ' + r.exitCode + ')');
  out.push('  ' + r.reason[lang]);
  for (const f of r.findings.filter((x) => x.level === 'fail' || x.level === 'warn').slice(0, 5)) out.push('  - ' + (f.level === 'fail' ? '[LEAK] ' : '[CHECK] ') + f[lang]);
  out.push('');
  out.push(T.cannotSee + ':');
  for (const l of T.limits.slice(0, 3)) out.push('  - ' + l);
  out.push('  ' + (lang === 'ja' ? '（全項目はレポートに記載）' : '(full list in the report)'));
  if (written.length) { out.push(''); out.push((lang === 'ja' ? 'レポート: ' : 'Reports: ') + written.join(', ')); }
  if (!skipDisclaimer) { out.push(''); out.push(lang === 'ja' ? DISCLAIMER_JA : DISCLAIMER_EN); }
  return out.join('\n');
}

export function toMarkdown(r: UrlReport, lang: Lang): string {
  const T = TEXT[lang];
  const t = L[lang];
  const c = (s: unknown) => BT + String(s) + BT;
  const M: string[] = [];
  M.push('# offline-proof --url: ' + r.verdict + (r.subCode ? ' / ' + r.subCode : ''));
  M.push('');
  M.push('**' + t.result + ':** ' + r.reason[lang]);
  M.push('');
  M.push('**' + t.what + ':** ' + T.verdict[r.verdict]);
  M.push('');
  M.push('> ' + BANNER[lang]);
  M.push('');
  M.push('- ' + t.target + ': ' + c(r.target.input) + ' (site ' + c(r.target.site) + ', HTTP ' + (r.target.httpStatus ?? '-') + ', final ' + c(r.target.finalUrl) + ')');
  M.push('- ' + t.cond + ': canary ' + r.conditions.canary + ', forward ' + r.conditions.forward + ', service workers ' + r.conditions.serviceWorkers + ', idle ' + r.conditions.idleMs + ' ms, wait ' + r.conditions.waitMs + ' ms, auto-click ' + (r.conditions.autoClick ? 'on' : 'off') + ', mode ' + r.mode);
  M.push('- ' + t.env + ': ' + r.environment.browser + ' ' + r.environment.browserVersion + ', ' + r.environment.automation + ', Node ' + r.environment.node + ', ' + r.environment.os + ' ' + r.environment.arch + ', started ' + r.startedAt + ' (UTC), ' + r.durationMs + ' ms');
  M.push('');
  M.push('## ' + T.phaseA);
  M.push('');
  M.push(phaseALine(r, lang));
  M.push('');
  if (r.phaseA.hosts.length) {
    M.push('| host | party | category | requests | types |');
    M.push('|---|---|---|---|---|');
    for (const h of r.phaseA.hosts) M.push('| ' + mdc(h.host) + ' | ' + h.party + ' | ' + mdc(h.category + (h.name ? ' (' + h.name + ')' : '')) + ' | ' + h.requests + ' | ' + mdc(h.types.join(', ')) + ' |');
    M.push('');
  }
  M.push('## ' + T.phaseB);
  M.push('');
  M.push(coverageLine(r, lang));
  M.push('');
  M.push(phaseBLine(r, lang));
  M.push('');
  if (r.phaseB.events.length) {
    M.push('| ' + t.when + ' | ' + t.cls + ' | request | to | ' + t.whereHow + ' | ' + t.held + ' | ' + t.reason + ' |');
    M.push('|---|---|---|---|---|---|---|');
    for (const e of r.phaseB.events) M.push('| ' + since(r, e) + ' | ' + e.cls + ' | ' + mdc((e.method ? e.method + ' ' : '') + e.url + ' [' + e.type + ']') + ' | ' + mdc(e.host + ' (' + e.party + (e.category ? ', ' + e.category : '') + ')') + ' | ' + mdc(evWhere(e)) + ' | ' + (e.held ? 'yes' : 'no') + ' | ' + mdc((lang === 'ja' ? e.reasons.map(reasonJa) : e.reasons).join(lang === 'ja' ? '、' : '; ')) + ' |');
    M.push('');
  }
  M.push('## ' + t.findings);
  M.push('');
  for (const f of r.findings) M.push('- **' + f.level + '** ' + c(f.code) + ' ' + f[lang]);
  M.push('');
  M.push('## ' + t.canaries);
  M.push('');
  for (const x of r.canaries) M.push('- ' + x.id + ': ' + c(x.marker) + (x.fileName ? ' - file ' + c(x.fileName) + ', ' + x.fileBytes + ' bytes, SHA-256 ' + c(x.fileSha256) : ''));
  M.push('');
  M.push('## ' + T.cannotSee);
  M.push('');
  for (const l of T.limits) M.push('- ' + l);
  M.push('');
  M.push('## ' + t.notes);
  M.push('');
  for (const n of r.notes[lang]) M.push('- ' + n);
  M.push('');
  M.push('## ' + t.repro);
  M.push('');
  M.push(BT + BT + BT);
  M.push(r.conditions.commandLine);
  M.push(BT + BT + BT);
  M.push('');
  M.push('## ' + t.disclaimer);
  M.push('');
  M.push(lang === 'ja' ? DISCLAIMER_JA : DISCLAIMER_EN);
  M.push('');
  return M.join('\n');
}

function timeline(r: UrlReport): string {
  const W = 960, H = 96, pad = 10;
  const end = Math.max(1, r.timeline.end);
  const x = (t: number | null) => pad + ((t ?? 0) / end) * (W - 2 * pad);
  const parts: string[] = [];
  const ib = r.timeline.inputStart;
  parts.push('<rect x="' + pad + '" y="18" width="' + (x(ib ?? end) - pad).toFixed(1) + '" height="54" fill="#eef1f4"/>');
  if (ib !== null) parts.push('<rect x="' + x(ib).toFixed(1) + '" y="18" width="' + (x(end) - x(ib)).toFixed(1) + '" height="54" fill="#fff4e5"/>');
  const mark = (t: number | null, label: string) => { if (t === null) return; parts.push('<line x1="' + x(t).toFixed(1) + '" x2="' + x(t).toFixed(1) + '" y1="14" y2="76" stroke="#57606a" stroke-dasharray="3 3"/><text x="' + (x(t) + 3).toFixed(1) + '" y="12" font-size="10" fill="#57606a">' + esc(label) + '</text>'); };
  mark(r.timeline.loadAt, 'load'); mark(r.timeline.idleStart, 'idle'); mark(ib, 'input'); mark(r.timeline.flushAt, 'leave-page');
  const rows: Record<string, number> = { http: 32, 'websocket-open': 46, 'websocket-frame': 46, 'page-api': 60, worker: 60 };
  for (const e of r.phaseB.events) parts.push('<circle cx="' + x(e.t).toFixed(1) + '" cy="' + (rows[e.channel] || 32) + '" r="' + (e.cls === 'leak' || e.cls === 'suspicious' ? 5 : 3.5) + '" fill="' + (CLS_COLOR[e.cls] || '#888') + '"><title>' + esc(e.cls + ' ' + (e.method || '') + ' ' + e.url) + '</title></circle>');
  parts.push('<text x="' + pad + '" y="90" font-size="10" fill="#57606a">0 ms</text><text x="' + (W - pad - 60) + '" y="90" font-size="10" fill="#57606a">' + end + ' ms</text>');
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="timeline">' + parts.join('') + '</svg>';
}

function htmlBody(r: UrlReport, lang: Lang): string {
  const T = TEXT[lang];
  const t = L[lang];
  const table = (head: string[], rows: string[][]) => '<table><thead><tr>' + head.map((h) => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' + rows.map((row) => '<tr>' + row.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  const H: string[] = [];
  H.push('<header class="verdict" style="background:' + COLOR[r.verdict] + '"><div class="v">' + r.verdict + (r.subCode ? ' <small>/ ' + r.subCode + '</small>' : '') + '</div><p>' + esc(r.reason[lang]) + '</p></header>');
  H.push('<div class="plain"><b>' + t.what + ':</b> ' + esc(T.verdict[r.verdict]) + '<div class="muted">' + esc(BANNER[lang]) + '</div></div>');
  H.push('<section><h2>' + esc(T.phaseA) + '</h2><p>' + esc(phaseALine(r, lang)) + '</p>' + (r.phaseA.hosts.length ? table(['host', 'party', 'category', 'requests', 'types'], r.phaseA.hosts.map((h) => [esc(h.host), h.party, esc(h.category + (h.name ? ' (' + h.name + ')' : '')), String(h.requests), esc(h.types.join(', '))])) : '') +
    '<p class="muted">cookies (names): ' + esc(r.phaseA.cookieNames.join(', ') || '-') + ' · storage keys: ' + esc(r.phaseA.storageKeys.join(', ') || '-') + ' · CSP header: ' + (r.phaseA.cspHeader ? 'yes' : 'no') + ' · iframes: ' + r.phaseA.iframes + '</p></section>');
  H.push('<section class="b"><h2>' + esc(T.phaseB) + '</h2><p>' + esc(coverageLine(r, lang)) + '</p><p>' + esc(phaseBLine(r, lang)) + '</p>' + timeline(r) +
    '<p class="legend">' + Object.entries(CLS_COLOR).map(([k, c]) => '<span><i style="background:' + c + '"></i>' + k + '</span>').join(' ') + '</p>' +
    (r.phaseB.events.length ? table([t.when, t.cls, 'request', 'to', t.whereHow, t.held, t.reason], r.phaseB.events.map((e) => [String(since(r, e)), '<span class="c c-' + e.cls + '">' + e.cls + '</span>', '<code>' + esc((e.method ? e.method + ' ' : '') + e.url) + '</code> ' + esc(e.type), esc(e.host + ' (' + e.party + (e.category ? ', ' + e.category : '') + ')'), esc(evWhere(e)), e.held ? t.yes : t.no, esc((lang === 'ja' ? e.reasons.map(reasonJa) : e.reasons).join(lang === 'ja' ? '、' : '; '))])) : '') + '</section>');
  H.push('<section><h2>' + t.findings + '</h2><ul class="f">' + r.findings.map((f) => '<li><span class="sev sev-' + f.level + '">' + f.level + '</span><code>' + esc(f.code) + '</code> ' + esc(f[lang]) + '</li>').join('') + '</ul></section>');
  H.push('<section><h2>' + t.canaries + '</h2><ul>' + r.canaries.map((c) => '<li>' + c.id + ': <code>' + esc(c.marker) + '</code>' + (c.fileName ? ' · <code>' + esc(c.fileName) + '</code> ' + c.fileBytes + ' bytes · SHA-256 <code>' + esc(c.fileSha256) + '</code>' : '') + '</li>').join('') + '</ul></section>');
  H.push('<section><h2>' + esc(T.cannotSee) + '</h2><ul>' + T.limits.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul></section>');
  H.push('<section><h2>' + t.cond + ' / ' + t.env + '</h2><div class="grid"><div>' + t.target + '</div><div><code>' + esc(r.target.input) + '</code> → <code>' + esc(r.target.finalUrl) + '</code> (HTTP ' + (r.target.httpStatus ?? '-') + ')</div>' +
    '<div>' + t.cond + '</div><div>canary ' + esc(r.conditions.canary) + ' · forward ' + r.conditions.forward + ' · service workers ' + r.conditions.serviceWorkers + ' · idle ' + r.conditions.idleMs + ' ms · wait ' + r.conditions.waitMs + ' ms · auto-click ' + (r.conditions.autoClick ? 'on' : 'off') + ' · mode ' + r.mode + '</div>' +
    '<div>' + t.env + '</div><div>' + esc(r.environment.browser + ' ' + r.environment.browserVersion + ' · ' + r.environment.automation + ' · Node ' + r.environment.node + ' · ' + r.environment.os + ' ' + r.environment.arch) + '</div>' +
    '<div>Started (UTC)</div><div>' + esc(r.startedAt) + ' (' + r.durationMs + ' ms)</div><div>' + t.repro + '</div><div><code>' + esc(r.conditions.commandLine) + '</code></div></div></section>');
  H.push('<section><h2>' + t.notes + '</h2><ul>' + r.notes[lang].map((n) => '<li>' + esc(n) + '</li>').join('') + '</ul><p class="disc"><b>' + t.disclaimer + ':</b> ' + esc(lang === 'ja' ? DISCLAIMER_JA : DISCLAIMER_EN) + '</p></section>');
  return H.join('');
}

/** One self-contained file, no scripts. English and Japanese, switched with CSS only. */
export function toHtml(r: UrlReport, first: Lang = 'en'): string {
  const other: Lang = first === 'en' ? 'ja' : 'en';
  const css = [
    ':root{font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans JP",sans-serif;color:#1f2328;background:#f6f8fa}body{margin:0}main{max-width:1060px;margin:0 auto;padding:20px 20px 48px}',
    'header.verdict{border-radius:12px;padding:18px 22px;color:#fff}header.verdict .v{font-size:28px;font-weight:800}header.verdict small{font-size:16px;font-weight:600;opacity:.9}header.verdict p{margin:6px 0 0;line-height:1.5}',
    '.plain,section{background:#fff;border:1px solid #d0d7de;border-radius:10px;padding:12px 16px;margin:12px 0;line-height:1.55}section.b{border-color:#e0a050}',
    'h2{font-size:16px;margin:0 0 8px}table{border-collapse:collapse;width:100%;font-size:12.5px}th,td{border-bottom:1px solid #eaeef2;padding:5px 7px;text-align:left;vertical-align:top;word-break:break-word}th{background:#f6f8fa}',
    'code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;background:#f6f8fa;padding:1px 4px;border-radius:4px}.muted{color:#57606a;font-size:13px}.disc{font-size:12px;color:#57606a}',
    '.grid{display:grid;grid-template-columns:160px 1fr;gap:4px 12px;font-size:13.5px}.grid div:nth-child(odd){color:#57606a}',
    '.sev{display:inline-block;min-width:84px;font-size:11px;font-weight:700;border-radius:999px;padding:2px 8px;text-align:center;margin-right:8px;color:#fff}.sev-fail{background:#c62828}.sev-inconclusive{background:#616161}.sev-warn{background:#b26a00}.sev-info{background:#0b6bcb}',
    'ul.f{list-style:none;padding:0;margin:0}ul.f li{padding:5px 0;border-bottom:1px solid #eaeef2;font-size:13.5px}',
    '.c{font-weight:700}' + Object.entries(CLS_COLOR).map(([k, c]) => '.c-' + k + '{color:' + c + '}').join(''),
    '.legend span{margin-right:12px;font-size:12px}.legend i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:4px;vertical-align:middle}',
    '.lang{display:flex;gap:8px;justify-content:flex-end;margin-bottom:6px}.lang label{border:1px solid #d0d7de;border-radius:999px;padding:3px 12px;background:#fff;cursor:pointer;font-size:13px}',
    '#l-' + other + ':checked~.l-' + first + '{display:none}#l-' + first + ':checked~.l-' + other + '{display:none}input[name=lang]{position:absolute;opacity:0}',
    '#l-en:checked~.lang label[for=l-en],#l-ja:checked~.lang label[for=l-ja]{background:#1f2328;color:#fff}',
  ].join('');
  return '<!doctype html><html lang="' + first + '"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>offline-proof --url: ' + r.verdict + ' - ' + esc(r.target.input) + '</title><style>' + css + '</style></head><body><main>' +
    '<input type="radio" name="lang" id="l-' + first + '" checked><input type="radio" name="lang" id="l-' + other + '">' +
    '<div class="lang"><label for="l-en">English</label><label for="l-ja">日本語</label></div>' +
    '<div class="l-' + first + '" lang="' + first + '">' + htmlBody(r, first) + '</div><div class="l-' + other + '" lang="' + other + '">' + htmlBody(r, other) + '</div>' +
    '</main></body></html>\n';
}

/** A modest, dated badge. It never says "safe", "private" or "verified". */
export function toBadge(r: UrlReport): string {
  const msg = { NO_CANARY_LEAK: 'no leak seen', POST_INPUT_NETWORK_ACTIVITY: 'traffic after input', CANARY_LEAKED: 'canary leaked', INCONCLUSIVE: 'inconclusive' }[r.verdict] + ' ' + r.startedAt.slice(0, 10);
  const label = 'canary watch';
  const lw = 6.5 * label.length + 14, mw = 6.3 * msg.length + 14;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + (lw + mw).toFixed(0) + '" height="20" role="img" aria-label="' + label + ': ' + esc(msg) + '"><rect width="' + lw.toFixed(0) + '" height="20" fill="#555"/><rect x="' + lw.toFixed(0) + '" width="' + mw.toFixed(0) + '" height="20" fill="' + COLOR[r.verdict] + '"/>' +
    '<g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11"><text x="7" y="14">' + label + '</text><text x="' + (lw + 7).toFixed(0) + '" y="14">' + esc(msg) + '</text></g></svg>\n';
}
