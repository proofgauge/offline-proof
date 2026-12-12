// End-to-end tests for --url mode against the built-in practice sites (no internet needed).
// Every site runs on this computer; "*.localhost" names resolve to 127.0.0.1.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startPracticeServer, DEMO_CASES } from '../dist/url/demo/sites.js';
import { runUrl } from '../dist/url/run.js';
import { evaluateUrl } from '../dist/url/verdict.js';
import { buildReport, toHtml } from '../dist/url/report.js';
import { buildNeedles, scan, newBudget } from '../dist/url/match.js';
import { launch } from '../dist/audit.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'dist', 'cli.js');
let srv, bl, tmp;

before(async () => {
  srv = await startPracticeServer();
  bl = await launch({ browser: 'chromium' }, false);
  tmp = await mkdtemp(path.join(tmpdir(), 'op-url-'));
});
after(async () => {
  await bl?.browser.close().catch(() => {});
  await srv?.close();
  await rm(tmp, { recursive: true, force: true });
});

const FAST = { idleMs: 1000, waitMs: 1200, settleMs: 400, flushMs: 600, loadWaitMs: 3000 };
function opts(url, extra = {}) {
  return {
    url, canary: 'auto', canaryFormat: 'auto', clicks: [], autoClick: true, inputMode: 'auto', timeoutMs: 15000, forward: 'hold',
    assist: false, assistTimeoutMs: 5000, serviceWorkers: 'block', allowPrivate: false, evidenceSnippets: false, strict: false,
    headed: false, browser: 'chromium', outDir: path.join(tmp, 'r' + Math.random().toString(36).slice(2)), commandLine: 'test', screenshot: false,
    ...FAST, ...extra,
  };
}
/** Runs one practice site in-process and returns the verdict plus what the practice server actually received. */
async function check(site, query = '', extra = {}) {
  srv.clear();
  const o = opts(srv.url(site, query), extra);
  const d = await runUrl(o, bl);
  const ev = evaluateUrl(d, o);
  await new Promise((r) => setTimeout(r, 150));
  const tokens = d.canaries.map((c) => c.token);
  const needles = buildNeedles(d.canaries.map((c) => ({ id: c.id, token: c.token })));
  const leakedToServer = srv.received.filter((r) => { const out = []; scan(Buffer.from(r.path + '\n' + r.body, 'latin1'), needles, ['body'], 0, out, newBudget(tokens)); return out.length > 0; });
  return { d, ev, o, leakedToServer, report: buildReport(d, o, ev) };
}
function cliRun(args, { input = '', env = {} } = {}) {
  return new Promise((resolve) => {
    const ch = spawn(process.execPath, [cli, ...args], { cwd: tmp, env: { ...process.env, ...env } });
    let stdout = '', stderr = '';
    ch.stdout.on('data', (x) => (stdout += x));
    ch.stderr.on('data', (x) => (stderr += x));
    ch.stdin.end(input);
    ch.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}
const fast = ['--idle-ms', '1000', '--wait-ms', '1200', '--settle', '400'];

// ---- every demo case, with "nothing reached the server" for held runs ----
for (const c of DEMO_CASES) {
  test('practice: ' + c.title.en + ' -> ' + c.expect + (c.sub ? '/' + c.sub : ''), async () => {
    const r = await check(c.site, c.query, c.args || {});
    assert.equal(r.ev.verdict, c.expect, JSON.stringify(r.ev.findings.map((f) => f.code)));
    if (c.sub) assert.equal(r.ev.subCode, c.sub);
    assert.deepEqual(r.leakedToServer.map((x) => x.path), [], '--forward hold: the server must receive no test data');
  });
}

// ---- more leak shapes ----
const LEAKS = [
  ['b64-post', 'shift=0'], ['b64-post', 'shift=2'], ['encodings', 'mode=json'], ['encodings', 'mode=urlenc'],
  ['gzip-upload', 'mode=header'], ['gzip-upload', 'mode=noheader'], ['file-upload-leak', 'mode=name'], ['file-upload-leak', 'mode=hash'],
  ['pixel-and-form', ''], ['pixel-and-form', 'mode=form'], ['worker-ws', ''], ['worker-ws', 'mode=fetch'],
];
for (const [site, q] of LEAKS) {
  test('leak shape: ' + site + (q ? '?' + q : '') + ' -> CANARY_LEAKED, held', async () => {
    const r = await check(site, q);
    assert.equal(r.ev.verdict, 'CANARY_LEAKED', JSON.stringify(r.ev.findings.map((f) => f.code + ' ' + f.en.slice(0, 80))));
    assert.deepEqual(r.leakedToServer.map((x) => x.path), []);
  });
}

test('WebSocket leak: the frame is dropped in hold mode, so the server log has no test data', async () => {
  const r = await check('ws-leak');
  assert.equal(r.ev.verdict, 'CANARY_LEAKED');
  assert.ok(r.d.events.some((e) => e.channel === 'websocket-frame' && e.cls === 'leak' && e.held));
  assert.equal(r.leakedToServer.length, 0);
});

test('multipart file upload leak is found in the file part (whole-file hash or bytes)', async () => {
  const r = await check('file-upload-leak', '', { canary: 'file' });
  assert.equal(r.ev.verdict, 'CANARY_LEAKED');
  assert.equal(r.d.coverage.file.status, 'confirmed');
  assert.ok(r.d.events.some((e) => e.cls === 'leak' && e.hits.some((h) => h.canary === 'file')));
});

test('file tool that keeps the file local passes', async () => {
  const r = await check('file-upload-leak', 'mode=none', { canary: 'file' });
  assert.equal(r.ev.verdict, 'NO_CANARY_LEAK', JSON.stringify(r.ev.findings.map((f) => f.code)));
});

test('--forward live lets the request through (the server receives the test data)', async () => {
  const r = await check('beacon-leak', '', { forward: 'live' });
  assert.equal(r.ev.verdict, 'CANARY_LEAKED');
  assert.ok(r.leakedToServer.length >= 1);
  assert.ok(r.ev.findings.some((f) => f.code === 'FORWARD_LIVE'));
});

// ---- inputs of different kinds ----
for (const site of ['contenteditable-tool', 'monaco-like', 'shadow-dom-tool', 'iframe-tool']) {
  test('input kind: ' + site + ' is filled and confirmed, no leak', async () => {
    const r = await check(site);
    assert.equal(r.d.coverage.text.status, 'confirmed');
    assert.equal(r.ev.verdict, 'NO_CANARY_LEAK', JSON.stringify(r.ev.findings.map((f) => f.code)));
  });
}

test('auto-click presses "Convert", never "Delete account"', async () => {
  const r = await check('needs-button', 'mode=leak');
  assert.equal(r.ev.verdict, 'CANARY_LEAKED');
  assert.match(r.d.coverage.clicked || '', /Convert/);
  assert.ok(!srv.received.some((x) => /\/delete/.test(x.path)));
});

test('--no-auto-click: a tool that needs a click gives NO_REACTION, not a pass', async () => {
  const r = await check('needs-button', 'mode=leak', { autoClick: false });
  assert.equal(r.ev.verdict, 'INCONCLUSIVE');
  assert.equal(r.ev.subCode, 'NO_REACTION');
});

test('walls: bot check and login-only pages are INCONCLUSIVE', async () => {
  assert.equal((await check('bot-wall')).ev.subCode, 'BOT_CHALLENGE');
  assert.equal((await check('login-only')).ev.subCode, 'LOGIN_WALL');
});

test('service worker blind spot: allowed SW that may send on its own -> INCONCLUSIVE/SW_BLIND_SPOT', async () => {
  const r = await check('sw-relay', 'mode=quiet', { serviceWorkers: 'allow' });
  assert.equal(r.ev.verdict, 'INCONCLUSIVE');
  assert.equal(r.ev.subCode, 'SW_BLIND_SPOT');
});

test('service workers blocked (default): the page sends directly and the leak is seen', async () => {
  const r = await check('sw-relay');
  assert.equal(r.ev.verdict, 'CANARY_LEAKED');
  assert.ok(r.ev.findings.some((f) => f.code === 'SERVICE_WORKER_BLOCKED'));
});

test('report: honest "cannot see" section, tokens + file hashes, both languages in HTML, no JS', async () => {
  const r = await check('beacon-leak');
  const html = toHtml(r.report, 'en');
  assert.match(html, /免責/);
  assert.match(html, /Disclaimer/);
  assert.doesNotMatch(html, /<script/i);
  assert.ok(r.report.limits.en.length >= 8 && r.report.limits.ja.length >= 8);
  assert.ok(r.report.canaries.some((c) => /^[a-z2-7]{16}$/.test(c.token)));
  assert.equal(r.report.kind, 'url-canary');
});

// ---- scenario + assist ----
test('scenario with {{canary}} and {{canaryFile}} placeholders', async () => {
  const sc = path.join(tmp, 'sc.json');
  await writeFile(sc, JSON.stringify({ name: 'paste + upload', steps: [{ action: 'fill', selector: '#src', value: '{{canary}}' }] }));
  const r = await check('beacon-leak', '', { scenarioPath: sc });
  assert.equal(r.ev.verdict, 'CANARY_LEAKED');
  const sc2 = path.join(tmp, 'sc2.json');
  await writeFile(sc2, JSON.stringify({ name: 'upload', steps: [{ action: 'upload', selector: '#f', file: '{{canaryFile}}' }] }));
  const r2 = await check('file-upload-leak', '', { scenarioPath: sc2 });
  assert.equal(r2.ev.verdict, 'CANARY_LEAKED', JSON.stringify(r2.ev.findings.map((f) => f.code)));
});

test('--assist: a person does the steps (simulated), the leak is still caught', async () => {
  const r = await cliRun(['--url', srv.url('beacon-leak'), '--assist', ...fast, '--out', 'assist'], { input: '\n\n', env: { OFFLINE_PROOF_ASSIST_HEADLESS: '1', OFFLINE_PROOF_ASSIST_AUTOTYPE: '1' } });
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /CANARY_LEAKED/);
});

// ---- command line ----
test('CLI: clean site -> exit 0 with every report file and the disclaimer', async () => {
  const r = await cliRun(['--url', srv.url('honest-local'), ...fast, '--out', 'o1', '--lang', 'ja']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  for (const f of ['report.json', 'report.md', 'report.html', 'badge.svg']) await access(path.join(tmp, 'o1', f));
  assert.match(r.stdout, /フェーズA/);
  assert.match(r.stdout, /フェーズB/);
  assert.match(r.stdout, /免責：offline-proof/);
  const j = JSON.parse(await readFile(path.join(tmp, 'o1', 'report.json'), 'utf8'));
  assert.equal(j.verdict, 'NO_CANARY_LEAK');
  assert.equal(j.tool.version, '0.2.0');
});

test('CLI: analytics after typing -> exit 4, and 1 with --strict', async () => {
  const a = await cliRun(['--url', srv.url('analytics-no-canary'), ...fast, '--out', 'o2', '--quiet']);
  assert.equal(a.code, 4, a.stdout + a.stderr);
  const b = await cliRun(['--url', srv.url('analytics-no-canary'), ...fast, '--out', 'o3', '--quiet', '--strict']);
  assert.equal(b.code, 1, b.stdout + b.stderr);
});

test('CLI: private, link-local and metadata addresses are refused (exit 3)', async () => {
  for (const u of ['http://10.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://[fe80::1]/', 'http://metadata.google.internal/', 'http://192.168.0.1/']) {
    const r = await cliRun(['--url', u, '--out', 'o4']);
    assert.equal(r.code, 3, u + ' ' + r.stderr);
    assert.match(r.stderr, /Refused/);
  }
  const red = await cliRun(['--url', srv.url('redirect-private'), ...fast, '--out', 'o5']);
  assert.equal(red.code, 3, red.stdout + red.stderr);
  assert.match(red.stderr, /redirected/);
  const ftp = await cliRun(['--url', 'ftp://example.com/']);
  assert.equal(ftp.code, 3);
});

test('CLI: --url --help and --demo', async () => {
  const h = await cliRun(['--url', '--help']);
  assert.equal(h.code, 0);
  assert.match(h.stdout, /--forward <hold\|live>/);
  assert.match(h.stdout, /Disclaimer/);
  const d = await cliRun(['--demo']);
  assert.equal(d.code, 0, d.stdout + d.stderr);
  assert.match(d.stdout, new RegExp('All ' + DEMO_CASES.length + ' practice sites gave the expected result'));
});
