import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { launch } from '../audit.js';
import { DISCLAIMER_EN, DISCLAIMER_JA } from '../disclaimer.js';
import { redactHome } from '../sanitize.js';
import { UsageError } from '../target.js';
import type { AuditOptions } from '../types.js';
import { VERSION } from '../version.js';
import { CANARY_FORMATS, type CanaryFormat } from './canary.js';
import { DEMO_CASES, startPracticeServer } from './demo/sites.js';
import { BANNER, CANARY_EXPLAINED } from './i18n.js';
import { consoleSummary, buildReport, toBadge, toHtml, toJson, toMarkdown } from './report.js';
import { runUrl, type AssistIO, type UrlOptions } from './run.js';
import type { Lang } from './types.js';
import { evaluateUrl } from './verdict.js';

export const URL_HELP = [
  'offline-proof ' + VERSION + ' - live website mode ("canary watch")',
  'Opens a live web page, lets it load (Phase A, information only), then enters a made-up test sentence and/or a tiny',
  'test file (the "canary") and watches whether any request, header, WebSocket message or beacon carries it (Phase B).',
  '',
  'Usage:',
  '  offline-proof --url <https://...> [options]',
  '  offline-proof --demo                 self-test on built-in practice pages (no internet needed)',
  '  offline-proof --demo-serve           keep the practice pages running so you can try --url on them',
  '',
  'Options:',
  '  --canary <auto|text|file|both>      What to enter. Default: auto (whatever the page offers)',
  '  --canary-format <auto|' + CANARY_FORMATS.join('|') + '>  Shape of the test text. Default: auto',
  '  --file-canary <file>                Use your own SYNTHETIC test file (never a real document)',
  '  --selector <css> / --file-selector <css>   Choose the text box / file input yourself',
  '  --click <selector>                  Click this after entering the data (repeatable; turns auto-click off)',
  '  --submit-key <key>                  Press this key in the text box after typing (e.g. Enter, Control+Enter)',
  '  --no-auto-click                     Never click a button offline-proof guessed',
  '  --input-mode <auto|fill|type|paste> How text is entered. Default: auto',
  '  --scenario <file>                   Steps (docs/scenario.md) with {{canary}} / {{canaryFile}} placeholders',
  '  --assist                            Open a visible browser and let a person do the steps (logins, CAPTCHAs)',
  '  --wait-ms <ms> (or --wait)          Watch time after the last action. Default: 3000',
  '  --idle-ms <ms>                      Quiet watch before typing (to learn background traffic). Default: 2500',
  '  --settle <ms>                       Wait after each action. Default: 500',
  '  --timeout <ms>                      Page load timeout. Default: 30000',
  '  --forward <hold|live>               hold (default): requests that could carry data after input are stopped inside',
  '                                      the browser, so the test never sends anything. live: let them go (your own site only)',
  '  --service-workers <block|allow>     Default: block',
  '  --allow-private                     Allow private-network addresses (10.x, 192.168.x, ...). Off by default',
  '  --evidence-snippets                 Add 24 characters around each hit (test token replaced) to the report',
  '  --strict                            Treat "traffic after input" as a failure (exit 1 instead of 4)',
  '  --lang <en|ja>                      Language of the console summary and report.md. report.html has both',
  '  --report <list> --out <dir> --badge <file> --quiet --headed --screenshot --browser --executable-path  (as in local mode)',
  '',
  'Results: NO_CANARY_LEAK (exit 0), CANARY_LEAKED (exit 1), INCONCLUSIVE (exit 2, never a pass),',
  '         POST_INPUT_NETWORK_ACTIVITY (exit 4; 1 with --strict). Usage / setup error: exit 3.',
  '',
  BANNER.en,
  CANARY_EXPLAINED.en,
  '',
  DISCLAIMER_EN,
].join('\n');

export interface UrlParsed { o: UrlOptions; formats: ('json' | 'md' | 'html')[]; out: string; badge?: string; quiet: boolean; lang: Lang; demo: boolean; demoServe: boolean }

function num(v: string | undefined, name: string, min: number, max: number): number {
  const n = Number(v);
  if (v === undefined || !Number.isFinite(n) || n < min || n > max) throw new UsageError(name + ' needs a number between ' + min + ' and ' + max + '.');
  return Math.round(n);
}

export function isUrlMode(argv: string[]): boolean {
  return argv.some((a) => a === '--url' || a.startsWith('--url=') || a === '--demo' || a === '--demo-serve');
}

export function parseUrlArgs(argv: string[]): UrlParsed | 'help' {
  const o: UrlOptions = {
    url: '', canary: 'auto', canaryFormat: 'auto', clicks: [], autoClick: true, inputMode: 'auto',
    waitMs: 3000, settleMs: 500, idleMs: 2500, loadWaitMs: 8000, flushMs: 1000, timeoutMs: 30000, forward: 'hold',
    assist: false, assistTimeoutMs: 600000, serviceWorkers: 'block', allowPrivate: false, evidenceSnippets: false, strict: false,
    headed: false, browser: 'chromium', outDir: '', commandLine: '', screenshot: false,
  };
  let formats: ('json' | 'md' | 'html')[] = ['json', 'md', 'html'];
  let out = 'offline-proof-report';
  let badge: string | undefined;
  let quiet = false;
  let lang: Lang = 'en';
  let demo = false, demoServe = false;
  const pos: string[] = [];
  if (argv.includes('-h') || argv.includes('--help')) return 'help';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.startsWith('--') && a.includes('=') ? a.indexOf('=') : -1;
    const key = eq > 0 ? a.slice(0, eq) : a;
    const takes = () => { if (eq > 0) return a.slice(eq + 1); const v = argv[++i]; if (v === undefined) throw new UsageError(key + ' needs a value.'); return v; };
    const oneOf = <T extends string>(v: string, list: readonly T[]): T => { if (!(list as readonly string[]).includes(v)) throw new UsageError(key + ' accepts ' + list.join(', ') + '.'); return v as T; };
    switch (key) {
      case '-h': case '--help': return 'help';
      case '--url': o.url = takes(); break;
      case '--demo': demo = true; break;
      case '--demo-serve': demoServe = true; break;
      case '--canary': o.canary = oneOf(takes(), ['auto', 'text', 'file', 'both'] as const); break;
      case '--canary-format': o.canaryFormat = oneOf(takes(), ['auto', ...CANARY_FORMATS] as const) as CanaryFormat | 'auto'; break;
      case '--file-canary': o.fileCanary = takes(); break;
      case '--selector': o.selector = takes(); break;
      case '--file-selector': o.fileSelector = takes(); break;
      case '--click': o.clicks.push(takes()); break;
      case '--submit-key': o.submitKey = takes(); break;
      case '--no-auto-click': o.autoClick = false; break;
      case '--input-mode': o.inputMode = oneOf(takes(), ['auto', 'fill', 'type', 'paste'] as const); break;
      case '--scenario': o.scenarioPath = takes(); break;
      case '--assist': o.assist = true; o.headed = true; break;
      case '--assist-timeout': o.assistTimeoutMs = num(takes(), key, 1000, 3600000); break;
      case '--wait': case '--wait-ms': o.waitMs = num(takes(), key, 0, 600000); break;
      case '--idle-ms': o.idleMs = num(takes(), key, 0, 600000); break;
      case '--settle': o.settleMs = num(takes(), key, 0, 600000); break;
      case '--flush-ms': o.flushMs = num(takes(), key, 0, 600000); break;
      case '--load-wait': o.loadWaitMs = num(takes(), key, 0, 600000); break;
      case '--timeout': o.timeoutMs = num(takes(), key, 100, 600000); break;
      case '--forward': o.forward = oneOf(takes(), ['hold', 'live'] as const); break;
      case '--service-workers': o.serviceWorkers = oneOf(takes(), ['block', 'allow'] as const); break;
      case '--allow-private': o.allowPrivate = true; break;
      case '--evidence-snippets': o.evidenceSnippets = true; break;
      case '--strict': o.strict = true; break;
      case '--lang': lang = oneOf(takes(), ['en', 'ja'] as const); break;
      case '--report': {
        const set = new Set<'json' | 'md' | 'html'>(['json']);
        for (const x of takes().split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) {
          if (x === 'all') { set.add('md'); set.add('html'); }
          else if (x === 'json' || x === 'html') set.add(x);
          else if (x === 'md' || x === 'markdown') set.add('md');
          else throw new UsageError('--report accepts json, md, html or all.');
        }
        formats = [...set];
        break;
      }
      case '--out': out = takes(); break;
      case '--badge': badge = takes(); break;
      case '--quiet': quiet = true; break;
      case '--headed': o.headed = true; break;
      case '--screenshot': o.screenshot = true; break;
      case '--browser': o.browser = oneOf(takes(), ['chromium', 'chrome', 'msedge'] as const); break;
      case '--executable-path': o.executablePath = takes(); break;
      case '--passes': case '--online': case '--entry': case '--serve':
        throw new UsageError(key + ' is for local files only and cannot be used with --url.');
      default:
        if (a.startsWith('-') && a !== '-') throw new UsageError('Unknown option: ' + a + ' (see offline-proof --url --help)');
        pos.push(a);
    }
  }
  if (pos.length) throw new UsageError('--url mode takes no other target (got "' + pos[0].slice(0, 60) + '"). Use either --url <address> or a local file, not both.');
  if (!demo && !demoServe && !o.url) throw new UsageError('--url needs an address, e.g. --url https://example.com/tool');
  if ((demo || demoServe) && o.url) throw new UsageError('Use either --demo or --url, not both.');
  if (o.scenarioPath && o.assist) throw new UsageError('Use either --scenario or --assist, not both.');
  if (o.clicks.length && o.submitKey) throw new UsageError('Use either --click or --submit-key, not both.');
  if (o.clicks.length) o.autoClick = false;
  return { o, formats, out, badge, quiet, lang, demo, demoServe };
}

function stdinAssist(): AssistIO & { close: () => void } {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  const queue: string[] = [];
  const waiters: ((ok: boolean) => void)[] = [];
  let closed = false;
  rl.on('line', (l) => { const w = waiters.shift(); if (w) w(true); else queue.push(l); });
  rl.on('close', () => { closed = true; for (const w of waiters.splice(0)) w(false); });
  return {
    say: (s) => process.stdout.write(s + '\n'),
    waitEnter: (ms) => {
      if (queue.length) { queue.shift(); return Promise.resolve(true); }
      if (closed) return Promise.resolve(false);
      return new Promise((res) => { const t = setTimeout(() => { const i = waiters.indexOf(fn); if (i >= 0) waiters.splice(i, 1); res(false); }, ms); const fn = (ok: boolean) => { clearTimeout(t); res(ok); }; waiters.push(fn); });
    },
    close: () => rl.close(),
  };
}

/** Result of the last --url run in this process (e.g. INCONCLUSIVE/LOGIN_WALL), for the guided mode. */
export let lastUrlResult = '';

export async function mainUrl(argv: string[], guided = false): Promise<number> {
  let p: UrlParsed | 'help';
  try { p = parseUrlArgs(argv); } catch (e) {
    if (e instanceof UsageError) { process.stderr.write('offline-proof: ' + e.message + '\n'); return 3; }
    throw e;
  }
  if (p === 'help') { process.stdout.write(URL_HELP + '\n'); return 0; }
  if (p.demo) return runDemo(p);
  if (p.demoServe) return serveDemo(p.lang);
  const home = os.homedir();
  const outDir = path.resolve(p.out);
  p.o.outDir = outDir;
  p.o.commandLine = 'offline-proof ' + argv.map((a) => redactHome(a, home)).map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ');
  if (!p.quiet) process.stdout.write(BANNER[p.lang] + '\n' + (p.lang === 'ja' ? '調べています。20秒ほどかかります...' : 'Checking now. This takes about 20 seconds...') + '\n');
  const io = p.o.assist ? stdinAssist() : undefined;
  let report;
  try {
    const d = await runUrl(p.o, undefined, io);
    report = buildReport(d, p.o, evaluateUrl(d, p.o));
  } catch (e) {
    if (e instanceof UsageError) { process.stderr.write('offline-proof: ' + e.message + '\n'); return 3; }
    const m = e instanceof Error ? e.message : String(e);
    process.stderr.write('offline-proof: ' + (/No usable Chromium/.test(m) ? m : 'unexpected error: ' + m.split('\n')[0]) + (p.o.assist && /display|DISPLAY|headed/i.test(m) ? ' (--assist needs a screen: run it on a computer with a desktop)' : '') + '\n');
    return 2;
  } finally {
    io?.close();
  }
  await fs.mkdir(outDir, { recursive: true });
  const written: string[] = [];
  const write = async (name: string, data: string) => { const f = path.join(outDir, name); await fs.writeFile(f, data, 'utf8'); written.push(redactHome(path.relative(process.cwd(), f) || f, home)); };
  for (const fmt of p.formats) {
    if (fmt === 'json') await write('report.json', toJson(report));
    if (fmt === 'md') await write('report.md', toMarkdown(report, p.lang));
    if (fmt === 'html') await write('report.html', toHtml(report, p.lang));
  }
  await write('badge.svg', toBadge(report));
  if (p.badge) { await fs.mkdir(path.dirname(path.resolve(p.badge)), { recursive: true }); await fs.writeFile(path.resolve(p.badge), toBadge(report), 'utf8'); written.push(p.badge); }
  lastUrlResult = report.verdict + (report.subCode ? '/' + report.subCode : '');
  if (p.quiet) process.stdout.write(report.verdict + (report.subCode ? '/' + report.subCode : '') + ': ' + report.reason[p.lang] + '\n');
  else process.stdout.write('\n' + consoleSummary(report, p.lang, written, guided) + '\n');
  return report.exitCode;
}

async function runDemo(p: UrlParsed): Promise<number> {
  const ja = p.lang === 'ja';
  process.stdout.write((ja ? 'offline-proof デモ：このパソコンの中だけで動く練習用サイト ' + DEMO_CASES.length + ' 件で、検出が正しく働くか確かめます（インターネット不要）。\n' : 'offline-proof demo: checks that detection works on ' + DEMO_CASES.length + ' built-in practice sites running only on this computer (no internet needed).\n') + '\n');
  const srv = await startPracticeServer();
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'offline-proof-demo-'));
  let bl;
  try { bl = await launch({ browser: p.o.browser, executablePath: p.o.executablePath, headed: p.o.headed } as AuditOptions, false); }
  catch (e) { process.stderr.write('offline-proof: ' + (e instanceof Error ? e.message : String(e)) + '\n'); await srv.close(); return 2; }
  let ok = 0;
  try {
    for (const c of DEMO_CASES) {
      const o: UrlOptions = { ...p.o, url: srv.url(c.site, c.query), outDir: path.join(tmp, c.site), idleMs: 1000, waitMs: 1200, settleMs: 400, flushMs: 600, loadWaitMs: 3000, canary: c.args?.canary || 'auto', serviceWorkers: c.args?.serviceWorkers || 'block', commandLine: 'offline-proof --demo' };
      let got = 'ERROR', sub: string | null = null;
      try { const d = await runUrl(o, bl); const ev = evaluateUrl(d, o); got = ev.verdict; sub = ev.subCode; } catch (e) { got = 'ERROR: ' + (e instanceof Error ? e.message.split('\n')[0] : String(e)); }
      const pass = got === c.expect && (!c.sub || sub === c.sub);
      if (pass) ok++;
      process.stdout.write((pass ? '  OK   ' : '  FAIL ') + c.title[p.lang].padEnd(ja ? 30 : 62) + ' expected ' + c.expect + (c.sub ? '/' + c.sub : '') + (pass ? '' : ', got ' + got + (sub ? '/' + sub : '')) + '\n');
    }
  } finally {
    await bl.browser.close().catch(() => {});
    await srv.close();
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
  const all = ok === DEMO_CASES.length;
  process.stdout.write('\n' + (ja
    ? (all ? '全 ' + ok + ' 件が期待どおりでした。このパソコンで検出は正しく動いています。' : ok + ' / ' + DEMO_CASES.length + ' 件だけが期待どおりでした。ブラウザや環境の変化で検出が変わった可能性があります。この状態の結果は信用しないでください。')
    : (all ? 'All ' + ok + ' practice sites gave the expected result. Detection works on this computer.' : 'Only ' + ok + ' of ' + DEMO_CASES.length + ' practice sites gave the expected result. Something in this browser or setup changed detection; do not rely on results until this passes.')) + '\n\n' + (ja ? DISCLAIMER_JA : DISCLAIMER_EN) + '\n');
  return all ? 0 : 1;
}

async function serveDemo(lang: Lang): Promise<number> {
  const srv = await startPracticeServer();
  const ja = lang === 'ja';
  process.stdout.write((ja ? '練習用サイトを動かしています（Ctrl+C で終了）。例：' : 'Practice sites are running (Ctrl+C to stop). Try for example:') + '\n');
  for (const c of DEMO_CASES) process.stdout.write('  offline-proof --url ' + srv.url(c.site, c.query) + '   # ' + c.title[lang] + '\n');
  await new Promise<void>((r) => { process.once('SIGINT', () => r()); process.once('SIGTERM', () => r()); });
  await srv.close();
  return 0;
}
