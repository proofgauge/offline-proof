/**
 * Runs inside every page and frame before the page's own scripts.
 * It only REPORTS which network-capable browser APIs were called and with which URL.
 * It never reads request bodies, form values or storage.
 * Some channels (WebRTC ICE, WebTransport) are invisible to request interception,
 * so these hooks are the only way to see them.
 */
export const INSTRUMENT_SCRIPT = String.raw`(() => {
  if (window.__offlineProofInstalled) return;
  Object.defineProperty(window, '__offlineProofInstalled', { value: true });
  const emit = (api, url) => {
    try {
      const f = window.__offlineProofEmit;
      if (typeof f === 'function') f({ api: String(api), url: String(url == null ? '' : url) });
    } catch (e) { /* never break the page */ }
  };
  const abs = (u) => { try { return new URL(String(u), document.baseURI).href; } catch (e) { return String(u); } };
  const wrapCtor = (name, getUrls) => {
    const C = window[name];
    if (typeof C !== 'function') return;
    const P = new Proxy(C, {
      construct(target, args, newTarget) {
        try { for (const u of getUrls(args)) emit(name, u); } catch (e) {}
        return Reflect.construct(target, args, newTarget);
      }
    });
    try { Object.defineProperty(window, name, { value: P, writable: true, configurable: true }); } catch (e) {}
  };
  wrapCtor('WebSocket', (a) => [abs(a[0])]);
  wrapCtor('EventSource', (a) => [abs(a[0])]);
  wrapCtor('WebTransport', (a) => [abs(a[0])]);
  wrapCtor('Worker', (a) => [abs(a[0])]);
  wrapCtor('SharedWorker', (a) => [abs(a[0])]);
  const iceUrls = (a) => {
    const cfg = a[0] || {};
    const out = [];
    for (const s of (cfg.iceServers || [])) {
      const u = s && (s.urls || s.url);
      if (Array.isArray(u)) out.push(...u); else if (u) out.push(u);
    }
    return out.length ? out : ['rtc:no-ice-servers'];
  };
  wrapCtor('RTCPeerConnection', iceUrls);
  wrapCtor('webkitRTCPeerConnection', iceUrls);
  try {
    const sb = navigator.sendBeacon;
    if (typeof sb === 'function') {
      navigator.sendBeacon = function (u, d) { emit('navigator.sendBeacon', abs(u)); return sb.call(this, u, d); };
    }
  } catch (e) {}
  try {
    const sw = navigator.serviceWorker;
    if (sw && typeof sw.register === 'function') {
      const reg = sw.register;
      sw.register = function (u, o) { emit('serviceWorker.register', abs(u)); return reg.call(this, u, o); };
    }
  } catch (e) {}
  try {
    // Requests refused by the page's own Content-Security-Policy never reach the network layer,
    // so request interception cannot see them. The violation event can.
    document.addEventListener('securitypolicyviolation', (e) => {
      const u = String(e.blockedURI || '');
      if (/^(https?|wss?):/i.test(u)) emit('csp-violation:' + (e.effectiveDirective || e.violatedDirective || ''), u);
    }, true);
  } catch (e) {}
  try {
    const op = window.open;
    window.open = function (u, n, f) { if (u) emit('window.open', abs(u)); return op.call(this, u, n, f); };
  } catch (e) {}
})();`;

/** Runs in the page after load: lists every URL the DOM and CSS declare. Read-only. */
export const DOM_SCAN = String.raw`(() => {
  const out = [];
  const add = (kind, source, url) => { if (url) out.push({ kind, source, url: String(url) }); };
  const abs = (u) => { try { return new URL(String(u).trim(), document.baseURI).href; } catch (e) { return ''; } };
  const srcset = (v) => String(v || '').split(',').map((p) => p.trim().split(/\s+/)[0]).filter(Boolean);
  document.querySelectorAll('script[src]').forEach((e) => add('script', 'script[src]', abs(e.getAttribute('src'))));
  document.querySelectorAll('link[href]').forEach((e) => {
    const rel = (e.getAttribute('rel') || '').toLowerCase();
    const href = abs(e.getAttribute('href'));
    if (/stylesheet/.test(rel)) add('stylesheet', 'link[rel=stylesheet]', href);
    else if (/icon/.test(rel)) add('image', 'link[rel=icon]', href);
    else if (/modulepreload/.test(rel)) add('script', 'link[rel=modulepreload]', href);
    else if (/preload|prefetch|prerender/.test(rel)) add(e.getAttribute('as') || 'preload', 'link[rel=' + rel + ']', href);
    else if (/preconnect|dns-prefetch/.test(rel)) add('connection-hint', 'link[rel=' + rel + ']', href);
    else if (/manifest/.test(rel)) add('manifest', 'link[rel=manifest]', href);
  });
  document.querySelectorAll('img[src],input[type=image][src]').forEach((e) => add('image', e.tagName.toLowerCase() + '[src]', abs(e.getAttribute('src'))));
  document.querySelectorAll('img[srcset],source[srcset]').forEach((e) => srcset(e.getAttribute('srcset')).forEach((u) => add('image', e.tagName.toLowerCase() + '[srcset]', abs(u))));
  document.querySelectorAll('video[src],audio[src],source[src],track[src]').forEach((e) => add('media', e.tagName.toLowerCase() + '[src]', abs(e.getAttribute('src'))));
  document.querySelectorAll('video[poster]').forEach((e) => add('image', 'video[poster]', abs(e.getAttribute('poster'))));
  document.querySelectorAll('iframe[src],frame[src]').forEach((e) => add('frame', e.tagName.toLowerCase() + '[src]', abs(e.getAttribute('src'))));
  document.querySelectorAll('embed[src]').forEach((e) => add('object', 'embed[src]', abs(e.getAttribute('src'))));
  document.querySelectorAll('object[data]').forEach((e) => add('object', 'object[data]', abs(e.getAttribute('data'))));
  document.querySelectorAll('image, use').forEach((e) => {
    const h = e.getAttribute('href') || e.getAttribute('xlink:href');
    if (h && !h.startsWith('#')) add('image', 'svg ' + e.tagName.toLowerCase() + '[href]', abs(h));
  });
  document.querySelectorAll('meta[http-equiv]').forEach((e) => {
    if ((e.getAttribute('http-equiv') || '').toLowerCase() === 'refresh') {
      const m = /url\s*=\s*(.+)$/i.exec(e.getAttribute('content') || '');
      if (m) add('document', 'meta[http-equiv=refresh]', abs(m[1].replace(/^['"]|['"]$/g, '')));
    }
  });
  document.querySelectorAll('form[action]').forEach((e) => add('form-action', 'form[action]', abs(e.getAttribute('action'))));
  document.querySelectorAll('a[ping]').forEach((e) => String(e.getAttribute('ping')).split(/\s+/).forEach((u) => add('ping', 'a[ping]', abs(u))));
  const cssUrls = (text, kind, source, base) => {
    const re = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
    let m;
    while ((m = re.exec(text))) {
      if (/^data:/i.test(m[2]) || m[2].startsWith('#')) continue;
      let u = '';
      try { u = new URL(m[2], base || document.baseURI).href; } catch (e) { u = ''; }
      add(kind, source, u);
    }
  };
  const walkRules = (rules, base, depth) => {
    if (!rules || depth > 5) return;
    for (const r of Array.from(rules)) {
      if (r.type === 3 && r.href) { add('stylesheet', '@import', new URL(r.href, base).href); try { walkRules(r.styleSheet && r.styleSheet.cssRules, r.styleSheet.href || base, depth + 1); } catch (e) {} }
      else if (r.type === 5) cssUrls(r.cssText, 'font', '@font-face', base);
      else if (r.cssRules) walkRules(r.cssRules, base, depth + 1);
      else if (r.cssText && r.cssText.includes('url(')) cssUrls(r.cssText, 'image', 'css url()', base);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try { walkRules(sheet.cssRules, sheet.href || document.baseURI, 0); }
    catch (e) { if (sheet.href) add('stylesheet', 'stylesheet (unreadable rules)', sheet.href); }
  }
  document.querySelectorAll('[style*="url("]').forEach((e) => cssUrls(e.getAttribute('style') || '', 'image', 'style attribute', document.baseURI));
  let links = 0;
  document.querySelectorAll('a[href]').forEach((e) => { const h = abs(e.getAttribute('href')); if (/^https?:/i.test(h) && new URL(h).origin !== location.origin) links++; });
  const cspMeta = document.querySelector('meta[http-equiv="Content-Security-Policy" i]');
  return {
    deps: out,
    outboundLinks: links,
    snapshot: {
      url: location.href,
      title: document.title,
      textLength: (document.body ? (document.body.innerText || '').trim().length : 0),
      elementCount: document.getElementsByTagName('*').length,
      navigatorOnLine: navigator.onLine,
      csp: cspMeta ? cspMeta.getAttribute('content') : null
    }
  };
})()`;
