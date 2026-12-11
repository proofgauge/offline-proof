// End-to-end tests: every case runs the real CLI in a real (headless) Chromium.
// No test needs the internet: external URLs use the reserved .invalid domain and are
// intercepted before they could leave the machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'dist', 'cli.js');
const fx = (p) => path.join(root, 'test', 'fixtures', p);
const sc = (p) => path.join(root, 'test', 'fixtures', 'scenarios', p);

async function run(args) {
  const out = await mkdtemp(path.join(tmpdir(), 'op-test-'));
  const child = spawn(process.execPath, [cli, ...args, '--out', out, '--report', 'all'], { cwd: root });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d));
  child.stderr.on('data', (d) => (stderr += d));
  const code = await new Promise((resolve) => child.on('close', resolve));
  let report = null;
  try { report = JSON.parse(await readFile(path.join(out, 'report.json'), 'utf8')); } catch { /* usage errors write no report */ }
  const files = await readdir(out).catch(() => []);
  const read = (name) => readFile(path.join(out, name), 'utf8');
  return { code, stdout, stderr, report, files, read, cleanup: () => rm(out, { recursive: true, force: true }) };
}
const codes = (r) => r.report.findings.map((f) => f.code);
const attempts = (r, pass) => r.report.passes.filter((p) => !pass || p.mode === pass).flatMap((p) => p.attempts);

test('clean single-file HTML passes, with SHA-256 and environment recorded', async () => {
  const r = await run([fx('clean.html')]);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.report.verdict, 'PASS');
  assert.match(r.report.target.sha256, /^[0-9a-f]{64}$/);
  assert.equal(r.report.target.openedAs, 'file');
  assert.ok(r.report.environment.browserVersion.length > 0);
  assert.match(r.report.environment.node, /^v\d+/);
  assert.deepEqual(r.report.conditions.passes, ['normal', 'offline']);
  const off = r.report.passes.find((p) => p.mode === 'offline');
  assert.equal(off.snapshot.navigatorOnLine, false);
  assert.ok(r.report.unverified.length >= 5);
  assert.ok(codes(r).includes('CSP'));
  assert.equal(r.report.outboundLinks, 1);
  for (const f of ['report.json', 'report.md', 'report.html', 'badge.svg']) assert.ok(r.files.includes(f), f);
  await r.cleanup();
});

test('external font dependency fails (font request + @font-face + preconnect)', async () => {
  const r = await run([fx('ext-font.html')]);
  assert.equal(r.code, 1);
  assert.equal(r.report.verdict, 'FAIL');
  assert.ok(attempts(r, 'offline').some((a) => a.kind === 'font' && a.host === 'fonts.example.invalid'));
  const kinds = r.report.declaredDependencies.map((d) => d.kind);
  assert.ok(kinds.includes('font'));
  assert.ok(kinds.includes('connection-hint'));
  await r.cleanup();
});

test('external JavaScript dependency fails', async () => {
  const r = await run([fx('ext-script.html')]);
  assert.equal(r.code, 1);
  assert.ok(attempts(r).some((a) => a.kind === 'script' && a.host === 'cdn.example.invalid'));
  assert.ok(r.report.declaredDependencies.some((d) => d.source === 'script[src]'));
  await r.cleanup();
});

test('a swallowed failing fetch still fails, and secrets in the URL are not recorded', async () => {
  const r = await run([fx('swallowed-fetch.html')]);
  assert.equal(r.code, 1);
  const off = attempts(r, 'offline');
  assert.equal(off.length, 1);
  assert.equal(off[0].kind, 'fetch');
  assert.match(off[0].outcome, /blocked/);
  assert.equal(off[0].url, 'https://api.example.invalid/v1/ping?[query removed]');
  for (const name of ['report.json', 'report.md', 'report.html']) {
    const text = await r.read(name);
    assert.ok(!text.includes('SECRET_TOKEN_123'), name + ' leaked a token');
    assert.ok(!text.includes('a@b.example'), name + ' leaked an e-mail');
  }
  await r.cleanup();
});

test('communication after a button click: unseen at startup, caught with a scenario', async () => {
  const idle = await run([fx('click-beacon.html')]);
  assert.equal(idle.report.verdict, 'PASS', 'startup alone does not trigger the beacon');
  assert.ok(codes(idle).includes('UNCONTACTED_URL_MENTIONS'), 'the source mention is still reported as unexercised');
  assert.ok(codes(idle).includes('STARTUP_ONLY'));
  await idle.cleanup();
  const r = await run([fx('click-beacon.html'), '--scenario', sc('click-beacon.json')]);
  assert.equal(r.code, 1);
  const a = attempts(r, 'offline');
  assert.ok(a.length >= 1);
  assert.ok(a.every((x) => x.duringStep === 1), 'attributed to step 1');
  assert.ok(a.some((x) => x.host === 'stats.example.invalid'));
  await r.cleanup();
});

test('delayed communication inside the observation window fails; the window is reported', async () => {
  const r = await run([fx('delayed.html')]);
  assert.equal(r.code, 1);
  assert.ok(attempts(r, 'offline').some((a) => a.kind === 'image' && a.t >= 1400));
  await r.cleanup();
  const short = await run([fx('delayed.html'), '--wait', '300']);
  assert.equal(short.report.verdict, 'PASS', 'a request after the window is not seen...');
  assert.ok(short.report.unverified.some((u) => u.includes('300 ms')), '...and the report says how long it watched');
  await short.cleanup();
});

test('an app that breaks offline fails (offline-only JS error and blank page)', async () => {
  const r = await run([fx('offline-break.html')]);
  assert.equal(r.code, 1);
  assert.ok(codes(r).includes('OFFLINE_ONLY_JS_ERROR'));
  assert.ok(codes(r).includes('OFFLINE_BLANK_PAGE'));
  await r.cleanup();
});

test('sample input -> file download works offline and passes; contents are not recorded', async () => {
  const r = await run([fx('download.html'), '--scenario', sc('download-ok.json')]);
  assert.equal(r.code, 0, JSON.stringify(r.report.findings));
  for (const p of r.report.passes) {
    assert.equal(p.downloads.length, 1);
    assert.equal(p.downloads[0].filename, 'export.csv');
    assert.match(p.downloads[0].sha256, /^[0-9a-f]{64}$/);
    assert.ok(p.steps.every((s) => s.status === 'ok'));
  }
  const text = await r.read('report.json');
  assert.ok(!text.includes('Hanako'), 'typed value must not be in the report');
  await r.cleanup();
});

test('a scenario that fails in both passes is INCONCLUSIVE, never PASS', async () => {
  const wrong = await run([fx('download.html'), '--scenario', sc('download-wrong.json')]);
  assert.equal(wrong.code, 2);
  assert.ok(codes(wrong).includes('SCENARIO_FAILED_BOTH'));
  await wrong.cleanup();
  const missing = await run([fx('download.html'), '--scenario', sc('missing-button.json')]);
  assert.equal(missing.code, 2);
  assert.equal(missing.report.verdict, 'INCONCLUSIVE');
  await missing.cleanup();
});

test('WebSocket, EventSource and WebRTC attempts are observed', async () => {
  const ws = await run([fx('websocket.html')]);
  assert.equal(ws.code, 1);
  assert.ok(attempts(ws, 'offline').some((a) => a.channel === 'websocket' && a.host === 'sync.example.invalid'));
  await ws.cleanup();
  const es = await run([fx('eventsource.html')]);
  assert.equal(es.code, 1);
  assert.ok(attempts(es).some((a) => a.host === 'push.example.invalid'));
  await es.cleanup();
  const rtc = await run([fx('webrtc.html')]);
  assert.equal(rtc.code, 1);
  assert.ok(attempts(rtc).some((a) => a.channel === 'api' && a.kind === 'RTCPeerConnection' && a.host === 'stun.example.invalid'));
  await rtc.cleanup();
});

test('a request refused by the page CSP still counts as an attempt', async () => {
  const r = await run([fx('csp-blocked.html')]);
  assert.equal(r.code, 1);
  const a = attempts(r, 'offline');
  assert.ok(a.some((x) => x.kind.startsWith('refused by page CSP') && x.host === 'telemetry.example.invalid'));
  assert.ok(a.every((x) => /never left this machine/.test(x.outcome)));
  await r.cleanup();
});

test('--online live on a clean page passes and records the network mode', async () => {
  const r = await run([fx('clean.html'), '--online', 'live', '--wait', '500']);
  assert.equal(r.code, 0);
  assert.match(r.report.conditions.normalNetwork, /^live/);
  await r.cleanup();
});

test('--passes offline runs a single pass', async () => {
  const r = await run([fx('ext-script.html'), '--passes', 'offline', '--wait', '500']);
  assert.equal(r.code, 1);
  assert.equal(r.report.passes.length, 1);
  assert.equal(r.report.passes[0].mode, 'offline');
  await r.cleanup();
});

test('local folder app passes with a tree hash and per-file hashes', async () => {
  const r = await run([fx('site')]);
  assert.equal(r.code, 0, JSON.stringify(r.report.findings));
  assert.equal(r.report.target.type, 'directory');
  assert.equal(r.report.target.openedAs, 'local-server');
  assert.equal(r.report.target.files.length, 4);
  assert.match(r.report.target.sha256, /^[0-9a-f]{64}$/);
  const off = r.report.passes.find((p) => p.mode === 'offline');
  assert.ok(off.localRequests >= 3, 'local files were served in the offline pass');
  await r.cleanup();
});

test('service worker registration is recorded', async () => {
  const r = await run([fx('sw-site')]);
  assert.ok(codes(r).includes('SERVICE_WORKER'));
  await r.cleanup();
});

test('local URL target works; remote URL is refused (exit 3)', async () => {
  const site = await readFile(fx('clean.html'));
  const srv = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(site); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const r = await run(['http://127.0.0.1:' + srv.address().port + '/']);
  srv.close();
  assert.equal(r.code, 0, JSON.stringify(r.report && r.report.findings));
  assert.equal(r.report.target.type, 'url');
  assert.equal(r.report.target.sha256, null);
  await r.cleanup();
  const remote = await run(['https://example.com/']);
  assert.equal(remote.code, 3);
  assert.match(remote.stderr, /only inspects local targets/);
  await remote.cleanup();
});

test('a page that never finishes loading is INCONCLUSIVE (timeout is never PASS)', async () => {
  const srv = http.createServer(() => { /* never respond */ });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const r = await run(['http://127.0.0.1:' + srv.address().port + '/', '--timeout', '1500', '--wait', '200']);
  srv.closeAllConnections();
  srv.close();
  assert.equal(r.code, 2);
  assert.equal(r.report.verdict, 'INCONCLUSIVE');
  assert.ok(codes(r).includes('TARGET_NOT_LOADED'));
  await r.cleanup();
});

test('a missing target is INCONCLUSIVE with a report', async () => {
  const r = await run([fx('does-not-exist.html')]);
  assert.equal(r.code, 2);
  assert.equal(r.report.verdict, 'INCONCLUSIVE');
  await r.cleanup();
});

test('usage errors exit 3: unknown option, invalid scenario, broken JSON, no target', async () => {
  for (const args of [[fx('clean.html'), '--bogus'], [fx('clean.html'), '--scenario', sc('bad.json')], [fx('clean.html'), '--scenario', sc('not-json.json')], []]) {
    const r = await run(args);
    assert.equal(r.code, 3, args.join(' ') + ' -> ' + r.stderr);
    await r.cleanup();
  }
});

test('HTML report is self-contained, locked down by CSP, and carries the disclaimer', async () => {
  const r = await run([fx('ext-script.html')]);
  const html = await r.read('report.html');
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.ok(!/<script/i.test(html), 'no scripts in the report');
  assert.ok(!/(src|href)="https?:/i.test(html), 'no external resources in the report');
  assert.match(html, /provided &quot;as is&quot;/);
  assert.match(html, /免責/);
  const md = await r.read('report.md');
  assert.match(md, /Not verified by this run/);
  const badge = await r.read('badge.svg');
  assert.match(badge, /offline-proof: FAIL/);
  await r.cleanup();
});

test('--help shows usage, exit codes and the disclaimer', async () => {
  const child = spawn(process.execPath, [cli, '--help']);
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  const code = await new Promise((r) => child.on('close', r));
  assert.equal(code, 0);
  assert.match(out, /Exit codes: 0 = PASS, 1 = FAIL, 2 = INCONCLUSIVE/);
  assert.match(out, /Disclaimer/);
});
