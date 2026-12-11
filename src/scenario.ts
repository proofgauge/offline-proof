import { promises as fs } from 'node:fs';
import path from 'node:path';
import { UsageError, sha256Text } from './target.js';

export type Step =
  | { action: 'click' | 'dblclick' | 'hover' | 'check' | 'uncheck'; selector: string; label?: string; timeoutMs?: number }
  | { action: 'fill'; selector: string; value: string; label?: string; timeoutMs?: number }
  | { action: 'select'; selector: string; value: string | string[]; label?: string; timeoutMs?: number }
  | { action: 'press'; key: string; selector?: string; label?: string; timeoutMs?: number }
  | { action: 'upload'; selector: string; file: string | string[]; label?: string; timeoutMs?: number }
  | { action: 'wait'; ms: number; label?: string }
  | { action: 'waitFor'; selector: string; state?: 'visible' | 'hidden' | 'attached' | 'detached'; label?: string; timeoutMs?: number }
  | { action: 'expectVisible'; selector: string; label?: string; timeoutMs?: number }
  | { action: 'expectText'; selector: string; contains: string; label?: string; timeoutMs?: number }
  | { action: 'navigate'; path: string; label?: string; timeoutMs?: number }
  | { action: 'reload'; label?: string; timeoutMs?: number }
  | { action: 'download'; selector: string; expect?: DownloadExpect; label?: string; timeoutMs?: number };

export interface DownloadExpect {
  /** Simple glob: * matches anything, e.g. "*.csv". */
  filename?: string;
  minBytes?: number;
  /** Strings that must appear in the file. Checked locally; never written to reports. */
  contains?: string[];
}

export interface Scenario {
  name: string;
  /** Wait after each step (ms) so delayed requests are observed. Overrides --settle. */
  settleMs?: number;
  steps: Step[];
  /** Directory of the scenario file; used to resolve upload paths. */
  baseDir: string;
  sha256: string;
}

const ACTIONS = new Set(['click', 'dblclick', 'hover', 'check', 'uncheck', 'fill', 'select', 'press', 'upload', 'wait', 'waitFor', 'expectVisible', 'expectText', 'navigate', 'reload', 'download']);

function need(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new UsageError(msg);
}

export async function loadScenario(file: string): Promise<Scenario> {
  let raw: string;
  try { raw = await fs.readFile(file, 'utf8'); } catch { throw new UsageError('Scenario file not readable: ' + path.basename(file)); }
  let data: any;
  try { data = JSON.parse(raw); } catch (e) { throw new UsageError('Scenario is not valid JSON: ' + (e as Error).message); }
  need(data && typeof data === 'object', 'Scenario must be a JSON object.');
  need(Array.isArray(data.steps), 'Scenario needs a "steps" array.');
  data.steps.forEach((s: any, i: number) => {
    const where = 'Scenario step ' + (i + 1) + ': ';
    need(s && typeof s === 'object', where + 'must be an object.');
    need(ACTIONS.has(s.action), where + 'unknown action "' + s.action + '". Allowed: ' + [...ACTIONS].join(', '));
    const sel = ['click', 'dblclick', 'hover', 'check', 'uncheck', 'fill', 'select', 'upload', 'waitFor', 'expectVisible', 'expectText', 'download'];
    if (sel.includes(s.action)) need(typeof s.selector === 'string' && s.selector, where + '"selector" is required.');
    if (s.action === 'fill') need(typeof s.value === 'string', where + '"value" (string) is required.');
    if (s.action === 'select') need(typeof s.value === 'string' || Array.isArray(s.value), where + '"value" is required.');
    if (s.action === 'press') need(typeof s.key === 'string', where + '"key" is required.');
    if (s.action === 'upload') need(typeof s.file === 'string' || Array.isArray(s.file), where + '"file" is required.');
    if (s.action === 'wait') need(typeof s.ms === 'number' && s.ms >= 0 && s.ms <= 600000, where + '"ms" must be 0..600000.');
    if (s.action === 'expectText') need(typeof s.contains === 'string', where + '"contains" is required.');
    if (s.action === 'navigate') {
      need(typeof s.path === 'string', where + '"path" is required.');
      need(!/^[a-z][a-z0-9+.-]*:/i.test(s.path) && !s.path.startsWith('//'), where + '"navigate" only accepts a path relative to the target (no external URLs).');
    }
    if (s.timeoutMs !== undefined) need(typeof s.timeoutMs === 'number' && s.timeoutMs > 0, where + '"timeoutMs" must be a positive number.');
  });
  if (data.settleMs !== undefined) need(typeof data.settleMs === 'number' && data.settleMs >= 0, '"settleMs" must be a number >= 0.');
  return {
    name: typeof data.name === 'string' ? data.name.slice(0, 120) : path.basename(file),
    settleMs: data.settleMs,
    steps: data.steps,
    baseDir: path.dirname(path.resolve(file)),
    sha256: sha256Text(raw),
  };
}

export function globToRegExp(glob: string): RegExp {
  const esc = glob.replace(/[.+^$(){}|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp('^' + esc + '$', 'i');
}
