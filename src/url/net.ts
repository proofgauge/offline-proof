import dns from 'node:dns/promises';
import { isIP } from 'node:net';
import { UsageError } from '../target.js';

export type AddrClass = 'loopback' | 'private' | 'link-local' | 'reserved' | 'public';

export function classifyAddress(ip: string): AddrClass {
  let a = ip.replace(/^\[|\]$/g, '').toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) a = mapped[1];
  if (isIP(a) === 4) {
    const [p, q] = a.split('.').map(Number);
    if (p === 127) return 'loopback';
    if (p === 10 || (p === 172 && q >= 16 && q <= 31) || (p === 192 && q === 168) || (p === 100 && q >= 64 && q <= 127)) return 'private';
    if (p === 169 && q === 254) return 'link-local';
    if (p === 0 || p >= 224) return 'reserved';
    return 'public';
  }
  if (isIP(a) === 6) {
    if (a === '::1') return 'loopback';
    if (a === '::') return 'reserved';
    if (/^fe[89ab]/.test(a)) return 'link-local';
    if (/^f[cd]/.test(a)) return 'private';
    return 'public';
  }
  return 'public';
}

const METADATA_NAMES = new Set(['metadata.google.internal', 'metadata', 'instance-data', 'instance-data.ec2.internal']);

export interface HostCheck { ok: boolean; cls: AddrClass; reason?: string }

/** Private, link-local (including the cloud metadata address) and reserved targets are refused unless --allow-private. Loopback is allowed. */
export async function checkHost(host: string, allowPrivate: boolean): Promise<HostCheck> {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost')) return { ok: true, cls: 'loopback' };
  if (METADATA_NAMES.has(h)) return { ok: allowPrivate, cls: 'link-local', reason: h + ' is a cloud metadata address' };
  let addrs: string[] = [];
  if (isIP(h)) addrs = [h];
  else {
    try { addrs = (await dns.lookup(h, { all: true, verbatim: true })).map((x) => x.address); } catch { return { ok: true, cls: 'public' }; }
  }
  for (const a of addrs) {
    const c = classifyAddress(a);
    if (c === 'private' || c === 'link-local' || c === 'reserved') {
      if (allowPrivate) return { ok: true, cls: c };
      return { ok: false, cls: c, reason: (isIP(h) ? h : h + ' (' + a + ')') + ' is a ' + c + ' network address' };
    }
  }
  return { ok: true, cls: addrs.some((a) => classifyAddress(a) === 'loopback') ? 'loopback' : 'public' };
}

export function parseTargetUrl(input: string): URL {
  let u: URL;
  try { u = new URL(input); } catch { throw new UsageError('--url needs a full web address such as https://example.com/ (got: ' + String(input).slice(0, 80) + ')'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new UsageError('--url only accepts http:// or https:// addresses. For a file on this computer, use: offline-proof ./file.html');
  if (u.username || u.password) throw new UsageError('--url must not contain a user name or password.');
  return u;
}

export async function assertAllowedTarget(u: URL, allowPrivate: boolean): Promise<void> {
  const c = await checkHost(u.hostname, allowPrivate);
  if (!c.ok) throw new UsageError('Refused: ' + c.reason + '. offline-proof does not test private-network or cloud-metadata addresses by default (use --allow-private only for your own machines).');
}
