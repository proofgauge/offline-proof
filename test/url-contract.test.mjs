// Contract tests: the 0.1.0 local-file behaviour must not change in 0.2.0.
// The fixtures in test/fixtures/contract/ were recorded from 0.1.0 before --url mode was added.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from '../dist/cli.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fx = path.join(root, 'test', 'fixtures', 'contract');
const cli = path.join(root, 'dist', 'cli.js');
const run = (args, cwd) => new Promise((resolve) => {
  const ch = spawn(process.execPath, [cli, ...args], { cwd });
  let stdout = '', stderr = '';
  ch.stdout.on('data', (x) => (stdout += x));
  ch.stderr.on('data', (x) => (stderr += x));
  ch.on('close', (code) => resolve({ code, stdout, stderr }));
});

test('local option parsing is identical to 0.1.0', async () => {
  const frozen = JSON.parse(await readFile(path.join(fx, 'frozen-parse.json'), 'utf8'));
  for (const f of frozen) assert.deepEqual(JSON.parse(JSON.stringify(parseArgs(f.argv))), f.parsed, f.argv.join(' '));
});

test('every 0.1.0 --help line is still there (only the version changed)', async () => {
  const old = (await readFile(path.join(fx, 'frozen-help.txt'), 'utf8')).split(/\r?\n/).filter((l) => l.trim());
  const r = await run(['--help'], root);
  assert.equal(r.code, 0);
  const now = r.stdout.split(/\r?\n/);
  assert.match(now[0], /^offline-proof 0\.2\.0/);
  // The disclaimer gained one approved sentence in 0.2.0; it is checked separately.
  for (const l of old.slice(1).filter((x) => !x.startsWith('Disclaimer:'))) assert.ok(now.includes(l), 'missing help line: ' + l);
  assert.ok(now.some((l) => l.startsWith('Disclaimer: offline-proof is provided "as is"') && l.includes('have permission to test')));
  assert.match(r.stdout, /--url <https:\/\/\.\.\.>/);
});

test('local report keeps the same keys and reportSchema 1', async () => {
  const frozen = JSON.parse(await readFile(path.join(fx, 'frozen-report.json'), 'utf8'));
  const cwd = await mkdtemp(path.join(tmpdir(), 'op-contract-'));
  const r = await run([path.join(root, 'test', 'fixtures', 'clean.html'), '--wait', '300', '--settle', '100', '--out', 'o'], cwd);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const j = JSON.parse(await readFile(path.join(cwd, 'o', 'report.json'), 'utf8'));
  assert.deepEqual(Object.keys(j).sort(), frozen.top);
  assert.deepEqual(Object.keys(j.tool).sort(), Object.keys(frozen.tool).sort());
  assert.equal(j.tool.reportSchema, 1);
  assert.equal(j.tool.version, '0.2.0');
  assert.deepEqual(Object.keys(j.conditions).sort(), frozen.conditions);
  assert.deepEqual(Object.keys(j.target).sort(), frozen.target);
  for (const p of j.passes) assert.deepEqual(Object.keys(p).sort(), frozen.pass);
  await rm(cwd, { recursive: true, force: true });
});

test('a remote URL given as the target is still refused (exit 3) and points to --url', async () => {
  const r = await run(['https://example.com/'], root);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /only inspects local targets/);
  assert.match(r.stderr, /--url https:\/\/example\.com\//);
});
