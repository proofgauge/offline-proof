import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeUrl, sanitizeMessage } from '../dist/sanitize.js';
import { toBadge, exitCode } from '../dist/report.js';
import { parseArgs } from '../dist/cli.js';
import { isInsideTarget } from '../dist/runner.js';

test('sanitizeUrl strips query, fragment and user info', () => {
  const s = sanitizeUrl('https://user:pass@api.example.com:8443/v1/items?key=abc#frag');
  assert.equal(s.url, 'https://api.example.com:8443/v1/items?[query removed]');
  assert.equal(s.host, 'api.example.com');
  assert.equal(s.hostClass, 'public');
});

test('sanitizeUrl redacts tokens, e-mails and long numbers in the path', () => {
  assert.equal(sanitizeUrl('https://x.example/u/taro@example.com/p').url, 'https://x.example/u/[redacted]/p');
  assert.equal(sanitizeUrl('https://x.example/t/AbC123dEf456GhI789jKl012mNo/x').url, 'https://x.example/t/[redacted]/x');
  assert.equal(sanitizeUrl('https://x.example/order/0312345678').url, 'https://x.example/order/[redacted]');
  assert.equal(sanitizeUrl('https://x.example/static/app.js').url, 'https://x.example/static/app.js');
});

test('sanitizeUrl handles data:, blob:, file:, stun:', () => {
  assert.equal(sanitizeUrl('data:text/plain;base64,SGVsbG8=').url, 'data:text/plain,[content not recorded]');
  assert.equal(sanitizeUrl('stun:stun.example.org:3478').host, 'stun.example.org');
  assert.equal(sanitizeUrl('file:///home/someone/secret/app.html').url, 'file:///.../app.html');
});

test('host classes', () => {
  assert.equal(sanitizeUrl('http://localhost:3000/').hostClass, 'loopback');
  assert.equal(sanitizeUrl('http://192.168.1.10/').hostClass, 'private-network');
  assert.equal(sanitizeUrl('http://10.0.0.1/').hostClass, 'private-network');
  assert.equal(sanitizeUrl('https://cdn.example.com/').hostClass, 'public');
});

test('sanitizeMessage removes queries and e-mails from error text', () => {
  const m = sanitizeMessage('Failed https://a.example/x?token=s3cr3t for bob@example.com');
  assert.ok(!m.includes('s3cr3t'));
  assert.ok(!m.includes('bob@example.com'));
});

test('isInsideTarget', () => {
  assert.equal(isInsideTarget('data:text/plain,x', 'file'), true);
  assert.equal(isInsideTarget('file:///a/b.css', 'file'), true);
  assert.equal(isInsideTarget('http://127.0.0.1:5000/x', 'file'), false, 'loopback is outside a file target');
  assert.equal(isInsideTarget('http://127.0.0.1:5000/x', 'http://127.0.0.1:5000'), true);
  assert.equal(isInsideTarget('http://127.0.0.1:5001/x', 'http://127.0.0.1:5000'), false);
  assert.equal(isInsideTarget('ws://127.0.0.1:5000/ws', 'http://127.0.0.1:5000'), true);
});

test('exit codes and badge', () => {
  assert.equal(exitCode('PASS'), 0);
  assert.equal(exitCode('FAIL'), 1);
  assert.equal(exitCode('INCONCLUSIVE'), 2);
  assert.match(toBadge('PASS'), /<svg[^>]+aria-label="offline-proof: PASS"/);
});

test('parseArgs defaults and options', () => {
  const p = parseArgs(['./index.html']);
  assert.notEqual(p, 'help');
  assert.deepEqual(p.formats, ['json', 'md']);
  assert.equal(p.opts.waitMs, 3000);
  assert.deepEqual(p.opts.passes, ['normal', 'offline']);
  const q = parseArgs(['./a.html', '--report', 'html', '--passes', 'offline', '--wait=500']);
  assert.deepEqual(q.formats.sort(), ['html', 'json']);
  assert.deepEqual(q.opts.passes, ['offline']);
  assert.equal(q.opts.waitMs, 500);
  assert.throws(() => parseArgs(['a.html', '--wait', 'abc']));
  assert.throws(() => parseArgs(['a.html', 'b.html']));
});

import { evaluate } from '../dist/verdict.js';

test('normal-only audit cannot certify offline operation', () => {
  const pass = { mode: 'normal', loaded: true, attempts: [], internalErrors: [], pageErrors: [], consoleErrors: [], steps: [], localFailures: [], serviceWorkerRegistrations: [], popups: 0, observedMs: 10 };
  const opts = { strict: false, hasScenario: false, serviceWorkers: 'block', waitMs: 10 };
  assert.equal(evaluate([pass], [], [], opts).verdict, 'INCONCLUSIVE');
  assert.equal(evaluate([{ ...pass, mode: 'offline' }], [], [], opts).verdict, 'PASS');
  assert.equal(evaluate([pass, { ...pass, mode: 'offline' }], [], [], opts).verdict, 'PASS');
});
