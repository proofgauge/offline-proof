// Tests for the beginner guided mode (npm start / --interactive).
// Answers are piped into stdin, exactly like a person pressing Enter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, access, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanPath } from '../dist/interactive.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'dist', 'cli.js');
const clean = path.join(root, 'test', 'fixtures', 'clean.html');
const extFont = path.join(root, 'test', 'fixtures', 'ext-font.html');
const scenario = path.join(root, 'test', 'fixtures', 'scenarios', 'click-beacon.json');

async function guided(args, answers) {
  const cwd = await mkdtemp(path.join(tmpdir(), 'op-guided-'));
  const child = spawn(process.execPath, [cli, '--interactive', '--wait', '300', '--settle', '100', ...args], { cwd });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d));
  child.stderr.on('data', (d) => (stderr += d));
  child.stdin.end(answers);
  const code = await new Promise((resolve) => child.on('close', resolve));
  const exists = async (p) => access(path.join(cwd, p)).then(() => true, () => false);
  return { code, stdout, stderr, cwd, exists, cleanup: () => rm(cwd, { recursive: true, force: true }) };
}

test('cleanPath strips quotes and spaces', () => {
  assert.equal(cleanPath('  "/a/b c/index.html"  '), '/a/b c/index.html');
  assert.equal(cleanPath("'/a/b.html'"), '/a/b.html');
  assert.equal(cleanPath('   '), '');
});

test('English: quoted path + Enter defaults writes report.html and exits 0', async () => {
  const r = await guided(['--lang', 'en'], '"' + clean + '"\n\n\n');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.ok(await r.exists('offline-proof-report/report.html'));
  for (const f of ['report.json', 'report.md', 'badge.svg']) assert.ok(await r.exists('offline-proof-report/' + f), f);
  assert.match(r.stdout, /Step 1\/3/);
  assert.match(r.stdout, /In plain words/);
  assert.match(r.stdout, /PASS: /);
  assert.match(r.stdout, /Disclaimer: offline-proof is provided "as is"/);
  assert.ok(r.stdout.includes(path.join('offline-proof-report', 'report.html')));
  const j = JSON.parse(await readFile(path.join(r.cwd, 'offline-proof-report', 'report.json'), 'utf8'));
  assert.equal(j.verdict, 'PASS');
  await r.cleanup();
});

test('Japanese: single-quoted path + Enter defaults works with --lang ja', async () => {
  const r = await guided(['--lang', 'ja'], "'" + clean + "'\n\n\n");
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.ok(await r.exists('offline-proof-report/report.html'));
  assert.match(r.stdout, /ステップ1\/3/);
  assert.match(r.stdout, /結果をやさしく言うと/);
  assert.match(r.stdout, /PASS（合格）/);
  assert.match(r.stdout, /免責：offline-proof/);
  await r.cleanup();
});

test('asks for the language when --lang is missing (2 = Japanese)', async () => {
  const r = await guided([], '2\n' + clean + '\n\n\n');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Language\? \[1\] English/);
  assert.match(r.stdout, /ステップ1\/3/);
  await r.cleanup();
});

test('language question: Enter means English', async () => {
  const r = await guided([], '\n' + clean + '\n\n\n');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Step 1\/3/);
  await r.cleanup();
});

test('custom output folder is used', async () => {
  const r = await guided(['--lang', 'en'], clean + '\n\nmy-out\n');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.ok(await r.exists('my-out/report.html'));
  assert.equal(await r.exists('offline-proof-report'), false);
  await r.cleanup();
});

test('a failing page gives exit 1 and a plain FAIL explanation', async () => {
  const r = await guided(['--lang', 'en'], extFont + '\n\n\n');
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /FAIL: /);
  assert.ok(await r.exists('offline-proof-report/report.html'));
  await r.cleanup();
});

test('scenario file is accepted at step 2', async () => {
  const r = await guided(['--lang', 'en'], clean + '\n' + scenario + '\n\n');
  assert.ok([0, 1, 2].includes(r.code), r.stdout + r.stderr);
  const j = JSON.parse(await readFile(path.join(r.cwd, 'offline-proof-report', 'report.json'), 'utf8'));
  assert.ok(j.conditions.scenario && j.conditions.scenario.steps > 0, 'scenario recorded');
  await r.cleanup();
});

test('missing file: friendly message, no crash, nothing checked, exit 3 (English)', async () => {
  const r = await guided(['--lang', 'en'], '/no/such/file.html\n/no/such/file.html\n/no/such/file.html\n');
  assert.equal(r.code, 3);
  assert.match(r.stdout, /Cannot find: \/no\/such\/file\.html/);
  assert.match(r.stdout, /Nothing was checked/);
  assert.doesNotMatch(r.stderr, /at .*\.js:\d+/);
  assert.equal(await r.exists('offline-proof-report'), false);
  await r.cleanup();
});

test('missing file then a correct path: second try works (Japanese)', async () => {
  const r = await guided(['--lang', 'ja'], '/no/such/file.html\n' + clean + '\n\n\n');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /見つかりません/);
  assert.ok(await r.exists('offline-proof-report/report.html'));
  await r.cleanup();
});

test('closed input with no answers exits 3 without crashing', async () => {
  const r = await guided(['--lang', 'ja'], '');
  assert.equal(r.code, 3);
  assert.match(r.stdout, /何も調べずに終了/);
  assert.equal(r.stderr, '');
  await r.cleanup();
});

test('bad --lang value is a clean usage error', async () => {
  const r = await guided(['--lang', 'fr'], '');
  assert.equal(r.code, 3);
  assert.match(r.stderr, /--lang accepts en or ja/);
  await r.cleanup();
});

test('-i is the same as --interactive and --help lists it', async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'op-guided-'));
  const child = spawn(process.execPath, [cli, '--help'], { cwd });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  await new Promise((r) => child.on('close', r));
  assert.match(out, /-i, --interactive/);
  assert.match(out, /--lang <en\|ja>/);
  await rm(cwd, { recursive: true, force: true });
});
