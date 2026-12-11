import type { HostClass } from './types.js';

export interface SanitizedUrl {
  url: string;
  host: string;
  scheme: string;
  hostClass: HostClass;
}

const MAX_PATH = 100;

/** Looks like a token, key, id, e-mail or phone number: never written to reports. */
function sensitiveSegment(seg: string): boolean {
  let s = seg;
  try { s = decodeURIComponent(seg); } catch { /* keep raw */ }
  if (s.includes('@')) return true;
  if (/^[A-Za-z0-9_\-+=.~]{24,}$/.test(s) && /\d/.test(s)) return true;
  if (/\d{7,}/.test(s)) return true;
  if (/^[0-9a-f]{16,}$/i.test(s)) return true;
  return false;
}

export function classifyHost(host: string): HostClass {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!h) return 'unknown';
  if (h === 'localhost' || h.endsWith('.localhost') || /^127\./.test(h) || h === '::1' || h === '0.0.0.0') return 'loopback';
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return 'private-network';
  if (/^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h) || h.endsWith('.local')) return 'private-network';
  return 'public';
}

function sanitizePath(pathname: string): string {
  const parts = pathname.split('/').map((seg) => (seg && sensitiveSegment(seg) ? '[redacted]' : seg));
  let p = parts.join('/');
  if (p.length > MAX_PATH) p = p.slice(0, MAX_PATH) + '...';
  return p;
}

/**
 * Turns any URL into a form that is safe to store in a public report:
 * scheme, host, port and path only. Query strings, fragments and user:password
 * are removed; long tokens, e-mail addresses and long numbers in the path are redacted.
 */
export function sanitizeUrl(raw: string): SanitizedUrl {
  const text = String(raw || '').trim();
  const lower = text.toLowerCase();
  if (lower.startsWith('data:')) {
    const mime = text.slice(5).split(/[;,]/)[0] || 'unknown';
    return { url: 'data:' + mime.slice(0, 40) + ',[content not recorded]', host: '', scheme: 'data', hostClass: 'unknown' };
  }
  if (/^(stun|stuns|turn|turns):/i.test(text)) {
    const scheme = text.split(':')[0].toLowerCase();
    const rest = text.slice(scheme.length + 1).split('?')[0];
    const host = rest.replace(/^\/\//, '').replace(/:\d+$/, '').replace(/^.*@/, '');
    return { url: scheme + ':' + host, host, scheme, hostClass: classifyHost(host) };
  }
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return { url: '[unparseable URL not recorded]', host: '', scheme: 'unknown', hostClass: 'unknown' };
  }
  const scheme = u.protocol.replace(/:$/, '');
  if (scheme === 'blob') {
    let inner = '';
    try { inner = new URL(u.pathname).origin; } catch { inner = ''; }
    return { url: 'blob:' + inner + '/[id]', host: '', scheme, hostClass: 'unknown' };
  }
  if (scheme === 'file') {
    const name = u.pathname.split('/').filter(Boolean).pop() || '';
    return { url: 'file:///.../' + name, host: '', scheme, hostClass: 'unknown' };
  }
  const host = u.hostname;
  const port = u.port ? ':' + u.port : '';
  const query = u.search ? '?[query removed]' : '';
  return {
    url: u.protocol + '//' + host + port + sanitizePath(u.pathname) + query,
    host,
    scheme,
    hostClass: classifyHost(host),
  };
}

/** Error messages can quote URLs with tokens; strip queries and cap length. */
export function sanitizeMessage(msg: string, max = 300): string {
  let s = String(msg || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/\b((?:https?|wss?):\/\/[^\s'"<>)]+)/gi, (m) => sanitizeUrl(m).url);
  s = s.replace(/file:\/\/\/[^\s'"<>)]+/gi, (m) => sanitizeUrl(m).url);
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email redacted]');
  if (s.length > max) s = s.slice(0, max) + '...';
  return s;
}

/** Replace the user's home directory so reports do not reveal account names. */
export function redactHome(p: string, home: string): string {
  if (!home) return p;
  const variants = [home, home.replace(/\\/g, '/')];
  let out = p;
  for (const v of variants) {
    if (v && out.toLowerCase().startsWith(v.toLowerCase())) out = '~' + out.slice(v.length);
  }
  return out;
}
