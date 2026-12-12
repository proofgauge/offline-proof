// Unit tests for --url mode (0.2.0): matcher, decoders, address checks, canaries, options.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { buildNeedles, scan, newBudget, dedupeHits, base64Aligned, looksOpaque } from '../dist/url/match.js';
import { classifyAddress, checkHost, parseTargetUrl } from '../dist/url/net.js';
import { newToken, marker, textCanary, makeFile, chooseFileKind, pickFormat, crc32, CANARY_FORMATS, NOTICE } from '../dist/url/canary.js';
import { siteOf, sameSite } from '../dist/url/party.js';
import { lookupTracker, TRACKERS } from '../dist/url/trackers.js';
import { parseUrlArgs, isUrlMode } from '../dist/url/cli.js';
import { exitCodeFor } from '../dist/url/verdict.js';
import { DISCLAIMER_EN, DISCLAIMER_JA } from '../dist/disclaimer.js';
import { asWebsite } from '../dist/interactive.js';

const token = newToken();
const typed = textCanary('json', token);
const needles = buildNeedles([{ id: 'text', token, text: typed }]);
const find = (buf, ct = '', ce = '') => { const out = []; scan(Buffer.isBuffer(buf) ? buf : Buffer.from(buf, 'latin1'), needles, ['body'], 0, out, newBudget([token]), ct, ce); return dedupeHits(out); };
const found = (buf, ct, ce) => find(buf, ct, ce).length > 0;

test('token: 16 lowercase base32 characters, unique, with a readable notice', () => {
  assert.match(token, /^[a-z2-7]{16}$/);
  assert.notEqual(newToken(), newToken());
  assert.equal(marker(token), 'opc-' + token);
  for (const f of CANARY_FORMATS) { const t = textCanary(f, token); assert.ok(t.includes(marker(token)), f); assert.ok(t.includes('offline-proof synthetic test string'), f); }
  assert.match(NOTICE, /safe to ignore/);
  assert.equal(pickFormat('Paste your JSON here'), 'json');
  assert.equal(pickFormat('CSV to table'), 'csv');
});

test('matcher: plain, URL-encoded, JSON-escaped and UTF-16 text', () => {
  assert.ok(found('x=' + typed));
  assert.ok(found('q=' + encodeURIComponent(typed), 'application/x-www-form-urlencoded'));
  assert.ok(found(JSON.stringify({ a: { b: typed } }), 'application/json'));
  assert.ok(found(Buffer.from(typed, 'utf16le')));
  assert.ok(!found('nothing to see here ' + 'a'.repeat(200)));
});

test('matcher: base64 at every alignment, base64url and hex', () => {
  for (const pad of ['', 'x', 'xy']) {
    assert.ok(found(Buffer.from(pad + typed).toString('base64')), 'shift ' + pad.length);
    assert.ok(found(Buffer.from(pad + typed).toString('base64url')), 'url shift ' + pad.length);
  }
  assert.ok(found(Buffer.from(typed).toString('hex')));
  assert.equal(base64Aligned(Buffer.from('abcdefghijkl')).length, 3);
});

test('matcher: a hash of the typed text counts as a leak (D2)', () => {
  for (const alg of ['sha256', 'sha1', 'md5']) assert.ok(found(createHash(alg).update(typed).digest('hex')), alg);
  assert.ok(found(createHash('sha256').update(token).digest('hex')));
  const h = find(createHash('sha256').update(typed).digest('hex'));
  assert.equal(h[0].kind, 'derived');
});

test('decoders: gzip (with and without header), deflate, brotli, nested gzip-base64-JSON, NDJSON', () => {
  const gz = zlib.gzipSync(Buffer.from(typed));
  assert.ok(found(gz, '', 'gzip'));
  assert.ok(found(gz));
  assert.ok(found(zlib.deflateSync(Buffer.from(typed))));
  assert.ok(found(zlib.deflateRawSync(Buffer.from(typed)), '', 'deflate'));
  assert.ok(found(zlib.brotliCompressSync(Buffer.from(typed)), '', 'br'));
  const nested = JSON.stringify({ v: 1, d: gz.toString('base64') });
  const hits = find(nested, 'application/json');
  assert.ok(hits.length > 0);
  assert.ok(hits.some((x) => x.chain.includes('gzip')), JSON.stringify(hits[0].chain));
  assert.ok(found('{"a":1}\n{"t":' + JSON.stringify(typed) + '}\n', 'application/x-ndjson'));
});

test('decoders: multipart file part, file name and file hash', () => {
  const f = makeFile('txt', token);
  const fn = buildNeedles([{ id: 'file', token, file: f.buffer }]);
  const s = (body, ct) => { const out = []; scan(Buffer.from(body, 'latin1'), fn, ['body'], 0, out, newBudget([token]), ct); return out.length > 0; };
  const b = '----x';
  const mp = '--' + b + '\r\nContent-Disposition: form-data; name="f"; filename="' + f.name + '"\r\nContent-Type: text/plain\r\n\r\n' + f.buffer.toString('latin1') + '\r\n--' + b + '--\r\n';
  assert.ok(s(mp, 'multipart/form-data; boundary=' + b));
  assert.ok(s('name=' + f.name));
  assert.ok(s('{"sha":"' + f.sha256 + '"}', 'application/json'));
  assert.ok(!s('{"size":123}', 'application/json'));
});

test('canary files: valid PNG (CRC) and type choice from accept=', () => {
  const p = makeFile('png', token);
  assert.equal(p.buffer.subarray(1, 4).toString(), 'PNG');
  const ihdr = p.buffer.subarray(12, 29);
  assert.equal(p.buffer.readUInt32BE(29), crc32(ihdr));
  assert.ok(p.name.startsWith('opc-' + token));
  assert.equal(chooseFileKind('image/*'), 'png');
  assert.equal(chooseFileKind('.csv'), 'csv');
  assert.equal(chooseFileKind('application/pdf'), 'pdf');
  assert.equal(chooseFileKind(''), 'txt');
  assert.equal(chooseFileKind('video/mp4'), null);
  assert.equal(makeFile('pdf', token).buffer.subarray(0, 5).toString(), '%PDF-');
});

test('opaque body detection (encrypted-looking data)', () => {
  assert.ok(looksOpaque(Buffer.from(Array.from({ length: 256 }, (_, i) => (i * 97 + 13) % 256))));
  assert.ok(!looksOpaque(Buffer.from('{"event":"click"}')));
});

test('addresses: private, link-local, metadata and reserved are refused', async () => {
  assert.equal(classifyAddress('10.0.0.1'), 'private');
  assert.equal(classifyAddress('192.168.1.1'), 'private');
  assert.equal(classifyAddress('172.20.0.1'), 'private');
  assert.equal(classifyAddress('169.254.169.254'), 'link-local');
  assert.equal(classifyAddress('[fe80::1]'), 'link-local');
  assert.equal(classifyAddress('fd00::1'), 'private');
  assert.equal(classifyAddress('::ffff:10.1.2.3'), 'private');
  assert.equal(classifyAddress('127.0.0.1'), 'loopback');
  assert.equal(classifyAddress('93.184.216.34'), 'public');
  for (const h of ['10.0.0.1', '169.254.169.254', '[fe80::1]', 'metadata.google.internal', '0.0.0.0']) assert.equal((await checkHost(h, false)).ok, false, h);
  assert.equal((await checkHost('10.0.0.1', true)).ok, true);
  assert.equal((await checkHost('practice.localhost', false)).ok, true);
});

test('target URL: only http(s), no credentials', () => {
  assert.equal(parseTargetUrl('https://example.com/x').hostname, 'example.com');
  assert.throws(() => parseTargetUrl('ftp://example.com/'), /only accepts http/);
  assert.throws(() => parseTargetUrl('https://u:p@example.com/'), /user name or password/);
  assert.throws(() => parseTargetUrl('example'), /full web address/);
});

test('first / third party and tracker list', () => {
  assert.equal(siteOf('a.b.example.co.jp'), 'example.co.jp');
  assert.equal(siteOf('cdn.example.com'), 'example.com');
  assert.ok(sameSite('www.example.com', 'api.example.com'));
  assert.ok(!sameSite('beacon-leak.localhost', 'tracker.practice.localhost'));
  assert.equal(lookupTracker('www.google-analytics.com')?.category, 'analytics');
  assert.equal(lookupTracker('example.com'), null);
  assert.ok(TRACKERS.length >= 60 && TRACKERS.length <= 120);
});

test('options: defaults follow the approved design', () => {
  const p = parseUrlArgs(['--url', 'https://example.com/']);
  assert.equal(p.o.forward, 'hold');
  assert.equal(p.o.autoClick, true);
  assert.equal(p.o.serviceWorkers, 'block');
  assert.equal(p.o.allowPrivate, false);
  assert.equal(p.o.strict, false);
  assert.equal(parseUrlArgs(['--url=https://e.com', '--click', '#go']).o.autoClick, false);
  assert.equal(parseUrlArgs(['--url', '--help']), 'help');
  assert.ok(isUrlMode(['--demo']) && !isUrlMode(['./a.html']));
});

test('options: clear usage errors', () => {
  assert.throws(() => parseUrlArgs(['--url', 'https://e.com', '--passes', 'offline']), /local files only/);
  assert.throws(() => parseUrlArgs(['--url', 'https://e.com', './a.html']), /no other target/);
  assert.throws(() => parseUrlArgs(['--url', 'https://e.com', '--forward', 'maybe']), /hold, live/);
  assert.throws(() => parseUrlArgs(['--url', 'https://e.com', '--scenario', 's.json', '--assist']), /either --scenario or --assist/);
  assert.throws(() => parseUrlArgs(['--url', 'https://e.com', '--bogus']), /Unknown option/);
  assert.throws(() => parseUrlArgs([]), /needs an address/);
});

test('exit codes (D1)', () => {
  assert.equal(exitCodeFor('NO_CANARY_LEAK', false), 0);
  assert.equal(exitCodeFor('CANARY_LEAKED', false), 1);
  assert.equal(exitCodeFor('INCONCLUSIVE', false), 2);
  assert.equal(exitCodeFor('POST_INPUT_NETWORK_ACTIVITY', false), 4);
  assert.equal(exitCodeFor('POST_INPUT_NETWORK_ACTIVITY', true), 1);
});

test('disclaimer: one section, with the permission + synthetic-data sentence in both languages', () => {
  assert.match(DISCLAIMER_EN, /^Disclaimer: offline-proof is provided "as is"/);
  assert.match(DISCLAIMER_EN, /Only test websites you own or have permission to test, and only with the synthetic test data/);
  assert.match(DISCLAIMER_EN, /leaked API keys/);
  assert.match(DISCLAIMER_JA, /^免責：offline-proof/);
  assert.match(DISCLAIMER_JA, /許可を得たサイトだけ/);
});

test('wizard: website addresses are told apart from local ones', () => {
  assert.equal(asWebsite('https://example.com/tool'), 'https://example.com/tool');
  assert.equal(asWebsite('example.com/tool'), 'https://example.com/tool');
  assert.equal(asWebsite('http://localhost:3000/'), null);
  assert.equal(asWebsite('index.html'), null);
  assert.equal(asWebsite('./a/b'), null);
});
