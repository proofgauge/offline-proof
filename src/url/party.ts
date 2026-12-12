import { isIP } from 'node:net';

/** Second-level suffixes under which each name is its own site. Small and offline on purpose. */
const MULTI = new Set([
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp', 'gr.jp', 'lg.jp', 'ed.jp', 'ad.jp',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'ltd.uk', 'plc.uk',
  'com.au', 'net.au', 'org.au', 'edu.au', 'co.nz', 'org.nz', 'com.br', 'com.cn', 'com.tw', 'co.kr', 'co.in', 'com.sg', 'com.hk', 'com.mx', 'co.za',
  'github.io', 'gitlab.io', 'pages.dev', 'workers.dev', 'vercel.app', 'netlify.app', 'web.app', 'firebaseapp.com', 'herokuapp.com', 'glitch.me',
  'onrender.com', 'azurewebsites.net', 'cloudfront.net', 'appspot.com', 'blogspot.com', 'fly.dev', 'replit.app', 'surge.sh', 'neocities.org',
]);

/** Registrable domain ("site") of a host, e.g. www.example.co.jp -> example.co.jp; a.demo.localhost -> demo.localhost. */
export function siteOf(host: string): string {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (!h || isIP(h) || h === 'localhost') return h;
  const l = h.split('.');
  if (l.length <= 2) return h;
  const last2 = l.slice(-2).join('.');
  if (MULTI.has(last2)) return l.slice(-3).join('.');
  return last2;
}

export function sameSite(a: string, b: string): boolean { return siteOf(a) === siteOf(b); }
