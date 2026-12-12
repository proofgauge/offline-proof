#!/usr/bin/env node
import { promises as fs, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { audit } from './audit.js';
import { DISCLAIMER_EN } from './disclaimer.js';
import { consoleSummary, exitCode, toBadge, toHtml, toJson, toMarkdown } from './report.js';
import { redactHome } from './sanitize.js';
import { UsageError } from './target.js';
import { askYesNo, collect, plainSummary, urlPlainSummary, type Lang } from './interactive.js';
import type { AuditOptions, PassMode, ReportFormat } from './types.js';
import { VERSION } from './version.js';
import { isUrlMode, lastUrlResult, mainUrl } from './url/cli.js';

const HELP = [
  'offline-proof ' + VERSION,
  'Checks in a real browser whether an "offline" / "no network" web app really works without reaching anything outside itself,',
  'and writes a report others can reproduce.',
  '',
  'Usage:',
  '  offline-proof <target> [options]',
  '',
  '  <target>   a single .html file, a folder (opens index.html), or a local URL (http://localhost:PORT/ or http://127.0.0.1:PORT/)',
  '',
  'Examples:',
  '  npx offline-proof ./index.html',
  '  npx offline-proof ./index.html --report html',
  '  npx offline-proof ./index.html --scenario test.json',
  '  npx offline-proof ./dist --entry app.html --report all --badge offline-proof.svg',
  '',
  'Options:',
  '  --report <list>        json, md, html or all (comma separated). Default: json,md. report.json is always written.',
  '  --out <dir>            Where reports go. Default: ./offline-proof-report',
  '  --scenario <file>      JSON file with steps to perform (click, fill, upload, download ...). See docs/scenario.md',
  '  --wait <ms>            How long to watch after load and after the last step. Default: 3000',
  '  --settle <ms>          How long to watch after each step. Default: 500',
  '  --timeout <ms>         Page load timeout. Default: 30000',
  '  --entry <file>         Entry page when the target is a folder. Default: index.html',
  '  --serve                Open a single file through a temporary 127.0.0.1 server instead of file://',
  '  --passes <list>        normal,offline (default), or just offline / normal',
  '  --online <stub|live>   Normal pass: stub (default) answers outside requests locally so nothing leaves this machine;',
  '                         live lets them really go out (only for your own app).',
  '  --service-workers <block|allow>  Default: block',
  '  --browser <chromium|chrome|msedge>  Default: chromium (falls back to installed Chrome / Edge)',
  '  --executable-path <path>  Use this Chromium-based browser binary',
  '  --badge <file.svg>     Also write the verdict badge here (badge.svg is always written to --out)',
  '  --screenshot           Save a screenshot of each pass into --out',
  '  --strict               Treat warnings as failures',
  '  --headed               Show the browser window',
  '  --quiet                Print only the verdict line',
  '  -i, --interactive      Guided mode for beginners: asks 3 questions, then runs everything (same as npm start)',
  '  --lang <en|ja>         Language of guided mode (otherwise it asks)',
  '  -h, --help             Show this help',
  '  -v, --version          Show the version',
  '',
  'Live website mode (new in 0.2.0): does a "runs in your browser" site really keep your text?',
  '  --url <https://...>    Enter a made-up test sentence / test file and watch whether the page sends it anywhere',
  '  --demo                 Self-test on built-in practice sites (no internet). See: offline-proof --url --help',
  '',
  'Exit codes: 0 = PASS, 1 = FAIL, 2 = INCONCLUSIVE (could not finish; never a pass), 3 = usage or configuration error.',
  '',
  'Only audit apps you own or have permission to test. Reports never contain request bodies, query strings, typed values or file contents.',
  '',
  DISCLAIMER_EN,
].join('\n');

interface Parsed { opts: AuditOptions; formats: ReportFormat[]; out: string; badge?: string; quiet: boolean; screenshot: boolean }

function num(v: string | undefined, name: string, min: number, max: number): number {
  const n = Number(v);
  if (v === undefined || !Number.isFinite(n) || n < min || n > max) throw new UsageError(name + ' needs a number between ' + min + ' and ' + max + '.');
  return Math.round(n);
}

export function parseArgs(argv: string[]): Parsed | 'help' | 'version' {
  const pos: string[] = [];
  const o: AuditOptions = {
    target: '', waitMs: 3000, settleMs: 500, timeoutMs: 30000, serve: false, passes: ['normal', 'offline'],
    online: 'stub', serviceWorkers: 'block', browser: 'chromium', headed: false, strict: false,
  };
  let formats: ReportFormat[] = ['json', 'md'];
  let out = 'offline-proof-report';
  let badge: string | undefined;
  let quiet = false;
  let screenshot = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.startsWith('--') && a.includes('=') ? a.indexOf('=') : -1;
    const key = eq > 0 ? a.slice(0, eq) : a;
    const takes = () => { if (eq > 0) return a.slice(eq + 1); const v = argv[++i]; if (v === undefined) throw new UsageError(key + ' needs a value.'); return v; };
    switch (key) {
      case '-h': case '--help': return 'help';
      case '-v': case '--version': return 'version';
      case '--report': {
        const v = takes().split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
        const set = new Set<ReportFormat>();
        for (const x of v) {
          if (x === 'all') { set.add('json'); set.add('md'); set.add('html'); }
          else if (x === 'json' || x === 'html') set.add(x);
          else if (x === 'md' || x === 'markdown') set.add('md');
          else throw new UsageError('--report accepts json, md, html or all.');
        }
        set.add('json');
        formats = [...set];
        break;
      }
      case '--out': out = takes(); break;
      case '--scenario': o.scenarioPath = takes(); break;
      case '--wait': o.waitMs = num(takes(), '--wait', 0, 600000); break;
      case '--settle': o.settleMs = num(takes(), '--settle', 0, 600000); break;
      case '--timeout': o.timeoutMs = num(takes(), '--timeout', 100, 600000); break;
      case '--entry': o.entry = takes(); break;
      case '--serve': o.serve = true; break;
      case '--passes': {
        const v = takes().split(',').map((s) => s.trim()).filter(Boolean);
        if (!v.length || v.some((x) => x !== 'normal' && x !== 'offline')) throw new UsageError('--passes accepts normal and/or offline.');
        o.passes = [...new Set(v)].sort((x, y) => (x === 'normal' ? -1 : y === 'normal' ? 1 : 0)) as PassMode[];
        break;
      }
      case '--online': { const v = takes(); if (v !== 'stub' && v !== 'live') throw new UsageError('--online accepts stub or live.'); o.online = v; break; }
      case '--service-workers': { const v = takes(); if (v !== 'block' && v !== 'allow') throw new UsageError('--service-workers accepts block or allow.'); o.serviceWorkers = v; break; }
      case '--browser': { const v = takes(); if (v !== 'chromium' && v !== 'chrome' && v !== 'msedge') throw new UsageError('--browser accepts chromium, chrome or msedge.'); o.browser = v; break; }
      case '--executable-path': o.executablePath = takes(); break;
      case '--badge': badge = takes(); break;
      case '--screenshot': screenshot = true; break;
      case '--strict': o.strict = true; break;
      case '--headed': o.headed = true; break;
      case '--quiet': quiet = true; break;
      default:
        if (a.startsWith('-') && a !== '-') throw new UsageError('Unknown option: ' + a + ' (see --help)');
        pos.push(a);
    }
  }
  if (pos.length !== 1) throw new UsageError(pos.length ? 'Give exactly one target.' : 'Missing target. Example: npx offline-proof ./index.html');
  o.target = pos[0];
  return { opts: o, formats, out, badge, quiet, screenshot };
}

export async function main(argv: string[]): Promise<number> {
  const guided = splitGuided(argv);
  if (guided) return runGuided(guided.lang, guided.rest);
  return mainCore(argv);
}

/** Pulls out -i / --interactive / --lang. Returns null when guided mode was not asked for. */
function splitGuided(argv: string[]): { lang?: Lang; rest: string[] } | null {
  let on = false;
  let lang: Lang | undefined;
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-i' || a === '--interactive') on = true;
    else if (a === '--lang' || a.startsWith('--lang=')) {
      const v = a === '--lang' ? argv[++i] : a.slice(7);
      if (v !== 'en' && v !== 'ja') { process.stderr.write('offline-proof: --lang accepts en or ja.\n'); lang = undefined; on = true; rest.push('--bad-lang'); }
      else lang = v;
    } else rest.push(a);
  }
  return on ? { lang, rest } : null;
}

async function runGuided(lang: Lang | undefined, rest: string[]): Promise<number> {
  if (rest.includes('--bad-lang')) return 3;
  if (rest.includes('-h') || rest.includes('--help')) return mainCore(['--help']);
  const got = await collect({ input: process.stdin, output: process.stdout }, lang);
  if (typeof got === 'number') return got;
  if (got.mode === 'demo') return mainUrl(got.args);
  if (got.mode === 'url') {
    process.stdout.write('\n');
    const args = [...got.args, ...rest];
    const code = await mainUrl(args, true);
    let hint: string | undefined;
    // Offer --assist only when a person doing the steps could change the result (not for a page that did not load).
    if (code === 2 && !rest.includes('--assist') && /\/ (NO_INPUT_FOUND|LOGIN_WALL|BOT_CHALLENGE|NO_REACTION|INPUT_NOT_ACCEPTED|NO_FILE_INPUT|UNSUPPORTED_FILE_TYPE)\b/.test(lastUrlResult)) {
      const again = process.stdin.isTTY && process.stdout.isTTY ? await askYesNo({ input: process.stdin, output: process.stdout }, got.lang) : false;
      if (again) {
        const code2 = await mainUrl([...args, '--assist'], true);
        process.stdout.write(urlPlainSummary(got.lang, code2, got.outDir) + '\n');
        return code2;
      }
      hint = 'offline-proof ' + args.map((a) => (/[\s"']/.test(a) ? JSON.stringify(a) : a)).join(' ') + ' --assist';
    }
    process.stdout.write(urlPlainSummary(got.lang, code, got.outDir, hint) + '\n');
    return code;
  }
  process.stdout.write('\n' + (got.lang === 'ja' ? '調べています。数秒かかります...' : 'Checking now. This takes a few seconds...') + '\n\n');
  const code = await mainCore([...got.args, ...rest]);
  process.stdout.write(plainSummary(got.lang, code, got.outDir) + '\n');
  return code;
}

async function mainCore(argv: string[]): Promise<number> {
  if (isUrlMode(argv)) return mainUrl(argv);
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs(argv);
  } catch (e) {
    if (e instanceof UsageError) { process.stderr.write('offline-proof: ' + e.message + '\n'); return 3; }
    throw e;
  }
  if (parsed === 'help') { process.stdout.write(HELP + '\n'); return 0; }
  if (parsed === 'version') { process.stdout.write(VERSION + '\n'); return 0; }
  const { opts, formats, out, badge, quiet, screenshot } = parsed;
  const home = os.homedir();
  opts.commandLine = 'offline-proof ' + argv.map((a) => redactHome(a, home)).map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ');
  const outDir = path.resolve(out);
  if (screenshot) { await fs.mkdir(outDir, { recursive: true }); opts.screenshotDir = outDir; }
  let report;
  try {
    report = await audit(opts);
  } catch (e) {
    if (e instanceof UsageError) { process.stderr.write('offline-proof: ' + e.message + '\n'); return 3; }
    process.stderr.write('offline-proof: unexpected error: ' + (e instanceof Error ? e.message : String(e)) + '\n');
    return 2;
  }
  await fs.mkdir(outDir, { recursive: true });
  const written: string[] = [];
  const write = async (name: string, data: string) => { const p = path.join(outDir, name); await fs.writeFile(p, data, 'utf8'); written.push(redactHome(path.relative(process.cwd(), p) || p, home)); };
  for (const fmt of formats) {
    if (fmt === 'json') await write('report.json', toJson(report));
    if (fmt === 'md') await write('report.md', toMarkdown(report));
    if (fmt === 'html') await write('report.html', toHtml(report));
  }
  await write('badge.svg', toBadge(report.verdict));
  if (badge) { await fs.mkdir(path.dirname(path.resolve(badge)), { recursive: true }); await fs.writeFile(path.resolve(badge), toBadge(report.verdict), 'utf8'); written.push(badge); }
  if (quiet) process.stdout.write(report.verdict + ': ' + report.verdictReason + '\n');
  else process.stdout.write(consoleSummary(report, written) + '\n');
  return exitCode(report.verdict);
}

const isMain = (() => {
  try {
    if (!process.argv[1]) return false;
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch { return false; }
})();

if (isMain) {
  // A crash must never look like FAIL (exit 1): report it as INCONCLUSIVE (exit 2).
  process.on('unhandledRejection', (e) => { process.stderr.write('offline-proof: internal error: ' + (e instanceof Error ? e.message.split('\n')[0] : String(e)) + '\n'); process.exit(2); });
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { process.stderr.write(String(e) + '\n'); process.exitCode = 2; });
}
