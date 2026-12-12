// Guided mode (npm start) with a live website address or "demo" at step 1.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startPracticeServer } from '../dist/url/demo/sites.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'dist', 'cli.js');
let srv;
before(async () => { srv = await startPracticeServer(); });
after(async () => { await srv?.close(); });

async function guided(args, answers) {
  const cwd = await mkdtemp(path.join(tmpdir(), 'op-guided-url-'));
  const child = spawn(process.execPath, [cli, '--interactive', '--idle-ms', '1000', '--wait', '1200', '--settle', '400', ...args], { cwd });
  let stdout = '', stderr = '';
  child.stdout.on('data', (d) => (stdout += d));
  child.stderr.on('data', (d) => (stderr += d));
  child.stdin.end(answers);
  const code = await new Promise((resolve) => child.on('close', resolve));
  const exists = (p) => access(path.join(cwd, p)).then(() => true, () => false);
  return { code, stdout, stderr, exists, cleanup: () => rm(cwd, { recursive: true, force: true }) };
}

test('English: website address + yes + Enter -> checked, plain result, exit 0', async () => {
  const r = await guided(['--lang', 'en'], srv.url('honest-local') + '\ny\n\n');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Step 1\/3/);
  assert.match(r.stdout, /Step 2\/3\. Do you own this website/);
  assert.match(r.stdout, /NO LEAK SEEN/);
  assert.match(r.stdout, /Disclaimer: offline-proof is provided "as is"/);
  assert.ok(await r.exists('offline-proof-report/report.html'));
  await r.cleanup();
});

test('Japanese: a leaking site gives the plain "漏れあり" explanation, exit 1', async () => {
  const r = await guided(['--lang', 'ja'], srv.url('beacon-leak') + '\nはい\nout-ja\n');
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /ステップ2\/3/);
  assert.match(r.stdout, /漏れあり/);
  assert.match(r.stdout, /免責：offline-proof/);
  assert.ok(await r.exists('out-ja/report.html'));
  await r.cleanup();
});

test('no permission -> nothing is checked, exit 3', async () => {
  const r = await guided(['--lang', 'en'], srv.url('honest-local') + '\n\n');
  assert.equal(r.code, 3);
  assert.match(r.stdout, /Nothing was checked/);
  assert.equal(await r.exists('offline-proof-report'), false);
  await r.cleanup();
});

test('INCONCLUSIVE without a terminal: prints the --assist command instead of asking', async () => {
  const r = await guided(['--lang', 'en'], srv.url('no-input') + '\ny\n\n');
  assert.equal(r.code, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /INCONCLUSIVE: /);
  assert.match(r.stdout, /--assist/);
  await r.cleanup();
});

test('"demo" at step 1 runs the practice self-test', async () => {
  const r = await guided(['--lang', 'ja'], 'demo\n');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /全 \d+ 件が期待どおり/);
  await r.cleanup();
});
