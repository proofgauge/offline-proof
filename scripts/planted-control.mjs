#!/usr/bin/env node
// Control experiment: proves offline-proof notices problems in a REAL app, not only in toy fixtures.
// It copies an HTML file, plants one fault per copy, and runs offline-proof on each copy.
// Expected: the original passes (if it is clean) and every planted copy FAILS.
// Planted URLs use the reserved .invalid domain, and offline-proof never lets them leave the machine.
//
// Usage: node scripts/planted-control.mjs <file.html> [outDir]
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'dist', 'cli.js');
const [input, outArg] = process.argv.slice(2);
if (!input) { console.error('Usage: node scripts/planted-control.mjs <file.html> [outDir]'); process.exit(3); }
const out = path.resolve(outArg || path.join(tmpdir(), 'offline-proof-planted'));
mkdirSync(out, { recursive: true });
const src = readFileSync(input, 'utf8');
// </head> is planted at its FIRST occurrence and </body> at its LAST one, because single-file apps
// often contain these strings again inside JavaScript (for example print templates).
const before = (marker, text) => { const i = marker === '</head>' ? src.indexOf(marker) : src.lastIndexOf(marker); if (i < 0) throw new Error('marker not found: ' + marker); return src.slice(0, i) + text + src.slice(i); };
const variants = {
  'original': src,
  'planted-delayed-fetch': before('</body>', '<script>setTimeout(function(){ fetch("https://collector.example.invalid/t").catch(function(){}); }, 1000);<\/script>'),
  'planted-external-stylesheet': before('</head>', '<link rel="stylesheet" href="https://fonts.example.invalid/css">'),
  'planted-beacon': before('</body>', '<script>try { navigator.sendBeacon("https://stats.example.invalid/c", "x"); } catch (e) {}<\/script>'),
};
let ok = true;
for (const [name, html] of Object.entries(variants)) {
  const file = path.join(out, name + '.html');
  writeFileSync(file, html);
  const r = spawnSync(process.execPath, [cli, file, '--out', path.join(out, name), '--quiet'], { encoding: 'utf8' });
  const expected = name === 'original' ? 'any' : 1;
  let good = expected === 'any' || r.status === expected;
  let note = '';
  if (!good && r.status === 0) {
    // A planted inline script that the page's own CSP refuses never runs, so it cannot send anything.
    // Then "not detected" is correct, not a miss. Report it as such instead of hiding it.
    let rep = null;
    try { rep = JSON.parse(readFileSync(path.join(out, name, 'report.json'), 'utf8')); } catch {}
    if (rep && rep.findings.some((f) => f.code === 'CSP_BLOCKED_INLINE_SCRIPT')) {
      good = true;
      note = '  [planted inline script was refused by the page\'s own CSP and never ran; not an outside attempt]';
    }
  }
  if (!good) ok = false;
  console.log((good ? (note ? 'note ' : 'ok   ') : 'BAD  ') + name.padEnd(30) + ' exit ' + r.status + '  ' + (r.stdout || '').trim().split('\n')[0].slice(0, 120) + note);
}
process.exit(ok ? 0 : 1);
