import { readFileSync } from 'node:fs';

let v = '0.0.0';
try {
  v = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || v;
} catch { /* keep default */ }
export const VERSION: string = v;
