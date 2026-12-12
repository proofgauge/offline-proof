/**
 * Scripts that run inside the page in --url mode only. They are separate from the 0.1.0 INSTRUMENT_SCRIPT
 * (which promises never to read bodies). These hooks DO look at outgoing payloads, but only to test them against
 * the synthetic canary inside the page; they report "which API, which URL, which encoding matched", never the payload.
 */
export interface HookConfig { n: { id: string; token: string; ci: [string, string][]; cs: [string, string][] }[] }

function fill(t: string, map: Record<string, string>): string {
  return t.replace(/__(CFG|COMMON|HOLD)__/g, (m) => map[m] ?? m);
}

const COMMON = String.raw`
  const test = (s) => {
    if (s == null) return null; s = String(s); if (!s) return null;
    const low = s.toLowerCase();
    for (const c of CFG.n) {
      for (const p of c.ci) if (low.indexOf(p[0]) >= 0) return { id: c.id, variant: p[1] };
      for (const p of c.cs) if (s.indexOf(p[0]) >= 0) return { id: c.id, variant: p[1] };
    }
    return null;
  };
  const MAXB = 1048576;
  const textOf = (d, cb) => {
    try {
      if (d == null) return;
      if (typeof d === 'string') return cb(d);
      if (typeof URLSearchParams !== 'undefined' && d instanceof URLSearchParams) { cb(d.toString()); let x = ''; d.forEach((v, k) => { x += k + '=' + v + '\n'; }); return cb(x); }
      if (typeof FormData !== 'undefined' && d instanceof FormData) { d.forEach((v, k) => { if (typeof v === 'string') cb(k + '=' + v); else { cb(String(v && v.name || '')); textOf(v, cb); } }); return; }
      if (typeof Blob !== 'undefined' && d instanceof Blob) { if (d.size <= MAXB) d.text().then(cb, () => {}); return; }
      if (d instanceof ArrayBuffer) return cb(new TextDecoder().decode(new Uint8Array(d).subarray(0, MAXB)));
      if (ArrayBuffer.isView(d)) return cb(new TextDecoder().decode(new Uint8Array(d.buffer, d.byteOffset, Math.min(d.byteLength, MAXB))));
      if (typeof d === 'object') { try { cb(JSON.stringify(d)); } catch (e) {} }
    } catch (e) {}
  };
  const check = (api, url, body, report) => {
    let done = false;
    const f = (s) => { if (done) return; const h = test(s); if (h) { done = true; report({ api: api, url: String(url || ''), hit: h }); } };
    f(url); textOf(body, f);
  };
`;

export function hookScript(cfg: HookConfig): string {
  return fill(String.raw`(() => {
  if (window.__opUrlInstalled) return;
  Object.defineProperty(window, '__opUrlInstalled', { value: true });
  const CFG = __CFG__;
  const emit = (ev) => { try { const f = window.__opUrlEmit; if (typeof f === 'function') f(ev); } catch (e) {} };
  const abs = (u) => { try { return new URL(String(u), document.baseURI).href; } catch (e) { return String(u); } };
  __COMMON__
  const rep = (x) => emit({ type: 'call', api: x.api, url: x.url, hit: x.hit });
  try {
    const of = window.fetch;
    if (typeof of === 'function') window.fetch = function (input, init) {
      try {
        const u = typeof input === 'string' ? input : (input && input.url) || String(input);
        check('fetch', abs(u), init && init.body, rep);
        if (input && typeof Request !== 'undefined' && input instanceof Request && !(init && init.body)) { try { input.clone().text().then((t) => check('fetch', abs(u), t, rep), () => {}); } catch (e) {} }
      } catch (e) {}
      return of.apply(this, arguments);
    };
  } catch (e) {}
  try {
    const XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (m, u) { try { this.__opUrl = abs(u); } catch (e) {} return XO.apply(this, arguments); };
    XMLHttpRequest.prototype.send = function (b) { try { check('XMLHttpRequest', this.__opUrl, b, rep); } catch (e) {} return XS.apply(this, arguments); };
  } catch (e) {}
  try {
    const sb = navigator.sendBeacon;
    if (typeof sb === 'function') navigator.sendBeacon = function (u, d) { try { check('navigator.sendBeacon', abs(u), d, rep); } catch (e) {} return sb.call(this, u, d); };
  } catch (e) {}
  try {
    const WS = WebSocket.prototype.send;
    WebSocket.prototype.send = function (d) { try { check('WebSocket.send', this.url, d, rep); } catch (e) {} return WS.apply(this, arguments); };
  } catch (e) {}
  try {
    const FS = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function () { try { check('form.submit', abs(this.action), new FormData(this), rep); } catch (e) {} return FS.apply(this, arguments); };
    document.addEventListener('submit', (e) => { try { const f = e.target; check('form submit', abs(f.action), new FormData(f), rep); } catch (err) {} }, true);
  } catch (e) {}
  try {
    const W = window.Worker;
    if (typeof W === 'function') {
      const P = new Proxy(W, { construct(t, a, nt) { try { emit({ type: 'worker', url: abs(a[0]) }); } catch (e) {} return Reflect.construct(t, a, nt); } });
      Object.defineProperty(window, 'Worker', { value: P, writable: true, configurable: true });
      const PM = W.prototype.postMessage;
      W.prototype.postMessage = function (m) { try { check('Worker.postMessage', '', m, (x) => emit({ type: 'worker-msg', hit: x.hit })); } catch (e) {} return PM.apply(this, arguments); };
    }
  } catch (e) {}
  try {
    const sw = navigator.serviceWorker;
    if (sw && typeof sw.register === 'function') { const reg = sw.register; sw.register = function (u, o) { emit({ type: 'sw-register', url: abs(u) }); return reg.call(this, u, o); }; }
  } catch (e) {}
  // When did the canary really arrive in the page? The page's own input/change/drop event tells us.
  const onInput = (e) => {
    try {
      let el = (e.composedPath && e.composedPath()[0]) || e.target;
      if (el && el.nodeType === 3) el = el.parentElement;
      let v = '';
      if (el && typeof el.value === 'string') v = el.value;
      else if (el && el.isContentEditable) { let r = el; while (r.parentElement && r.parentElement.isContentEditable) r = r.parentElement; v = r.textContent || ''; }
      let names = '';
      const fl = (el && el.files) || (e.dataTransfer && e.dataTransfer.files);
      if (fl) for (const f of fl) names += f.name + '\n';
      const low = (v + '\n' + names).toLowerCase();
      for (const c of CFG.n) if (low.indexOf(c.token) >= 0) emit({ type: 'input', canary: c.id, event: e.type });
    } catch (err) {}
  };
  ['input', 'change', 'drop', 'paste'].forEach((t) => window.addEventListener(t, onInput, true));
  // Did the page react? Count DOM changes outside the element we typed into.
  let mut = 0, armed = false;
  const inTyped = (n) => { for (let x = n; x; x = x.parentNode || x.host) { if (x.nodeType === 1 && x.hasAttribute && x.hasAttribute('data-op-typed')) return true; } return false; };
  const mo = new MutationObserver((list) => {
    if (!armed) return;
    for (const m of list) {
      if (m.type === 'attributes' && /^data-op-/.test(m.attributeName || '')) continue;
      if (inTyped(m.target)) continue;
      mut++;
    }
  });
  const OPTS = { subtree: true, childList: true, characterData: true, attributes: true };
  try { mo.observe(document, OPTS); } catch (e) {}
  try {
    const AS = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function () { const r = AS.apply(this, arguments); try { mo.observe(r, OPTS); } catch (e) {} return r; };
  } catch (e) {}
  const sig = () => {
    let s = '';
    const walk = (root) => {
      for (const el of root.querySelectorAll('input,textarea,select,output')) if (!el.hasAttribute('data-op-typed') && typeof el.value === 'string' && el.type !== 'file') s += '|' + el.value;
      for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { s += '#' + (el.shadowRoot.textContent || ''); walk(el.shadowRoot); }
    };
    try {
      walk(document);
      let t = document.body ? document.body.innerText || '' : '';
      const ty = window.__opTypedEl;
      if (ty && ty.isContentEditable) t = t.split(ty.innerText || '\u0000').join('');
      s += '@' + t;
    } catch (e) {}
    let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return s.length + ':' + h;
  };
  Object.defineProperty(window, '__opUrlArm', { value: () => { armed = true; mut = 0; return sig(); } });
  Object.defineProperty(window, '__opUrlState', { value: () => ({ mut: mut, sig: sig() }) });
  Object.defineProperty(window, '__opUrlFlush', { value: () => {
    try { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); } catch (e) {}
    try { document.dispatchEvent(new Event('visibilitychange')); } catch (e) {}
    try { window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })); } catch (e) { try { window.dispatchEvent(new Event('pagehide')); } catch (e2) {} }
    try { window.dispatchEvent(new Event('beforeunload', { cancelable: true })); } catch (e) {}
  } });
})();`, { __CFG__: JSON.stringify(cfg), __COMMON__: COMMON });
}

/** Injected into web workers right after they start: watches WebSocket frames (invisible to request interception). */
export function workerHookScript(cfg: HookConfig, hold: boolean): string {
  return fill(String.raw`(() => {
  if (self.__opWorkerHook) return true;
  self.__opWorkerHook = true; self.__opHold = __HOLD__; self.__opHits = [];
  const CFG = __CFG__;
  __COMMON__
  try {
    const WS = WebSocket.prototype.send;
    WebSocket.prototype.send = function (d) {
      let hit = null; const ws = this;
      try { check('WebSocket.send (in worker)', ws.url, d, (x) => { hit = x; }); } catch (e) {}
      if (hit) { self.__opHits.push({ api: hit.api, url: hit.url, hit: hit.hit, held: !!self.__opHold }); if (self.__opHold) return; }
      return WS.apply(this, arguments);
    };
  } catch (e) {}
  return true;
})()`, { __CFG__: JSON.stringify(cfg), __COMMON__: COMMON, __HOLD__: hold ? 'true' : 'false' });
}

/** Finds input candidates in one frame (open shadow roots included). Marks them with data-op-cand. */
export const DISCOVER = String.raw`(fi) => {
  const els = [];
  const walk = (root) => { for (const el of root.querySelectorAll('*')) { els.push(el); if (el.shadowRoot) walk(el.shadowRoot); } };
  walk(document);
  for (const el of els) if (el.hasAttribute('data-op-cand')) el.removeAttribute('data-op-cand');
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { w: r.width, h: r.height, shown: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none', inView: r.top < innerHeight && r.bottom > 0 }; };
  const labelOf = (el) => ([el.getAttribute('aria-label'), el.labels ? Array.from(el.labels).map((l) => l.textContent).join(' ') : '', el.getAttribute('placeholder'), el.getAttribute('title'), el.getAttribute('name'), el.id].find((x) => x && String(x).trim()) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const isEditor = (el) => !!(el.closest && el.closest('.monaco-editor,.CodeMirror,.ace_editor,.cm-editor')) || el.classList.contains('ace_text-input');
  const BAD = /newsletter|subscribe|log ?in|sign ?in|sign ?up|password|e-?mail|coupon|メール|ログイン|会員|パスワード|検索|search/i;
  const cands = [], excluded = [];
  let pw = 0, total = 0, n = 0;
  const add = (el, c) => { const id = fi + '-' + (n++); el.setAttribute('data-op-cand', id); c.id = id; cands.push(c); };
  for (const el of els) {
    const tag = el.tagName.toLowerCase();
    let kind = null, type = '';
    if (tag === 'input') {
      type = (el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'password') { pw++; total++; excluded.push('password field'); continue; }
      if (type === 'file') { total++; if (el.disabled) { excluded.push('disabled file input'); continue; } add(el, { kind: 'file', tag, accept: el.getAttribute('accept') || '', multiple: !!el.multiple, label: labelOf(el), score: 50 }); continue; }
      if (['hidden', 'submit', 'button', 'reset', 'image', 'checkbox', 'radio', 'range', 'color'].includes(type)) continue;
      total++;
      if (!['text', 'search', 'url', ''].includes(type)) { excluded.push(type + ' field'); continue; }
      kind = 'input';
    } else if (tag === 'textarea') { kind = 'textarea'; total++; }
    else if (el.isContentEditable && el.getAttribute('contenteditable') !== null && !(el.parentElement && el.parentElement.isContentEditable)) { kind = 'contenteditable'; total++; }
    else if (el.getAttribute('role') === 'textbox' && !el.isContentEditable) { kind = 'role-textbox'; total++; }
    else continue;
    if (el.disabled || el.readOnly) { excluded.push('read-only ' + kind); continue; }
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (/^cc-|email|username|password|tel|one-time-code/.test(ac)) { excluded.push('personal-data field (' + ac + ')'); continue; }
    const lab = labelOf(el);
    if (type === 'search' || BAD.test(lab) || (kind === 'input' && el.closest('nav,header,footer'))) { excluded.push('login / newsletter / search field'); continue; }
    const v = vis(el); const ed = isEditor(el);
    const minH = kind === 'input' ? 14 : 20;
    if (!ed && (!v.shown || v.w < 40 || v.h < minH)) { excluded.push('hidden or tiny ' + kind); continue; }
    let score = kind === 'textarea' ? 40 : kind === 'contenteditable' ? 35 : kind === 'role-textbox' ? 30 : 15;
    score += Math.min(25, Math.round((v.w * v.h) / 8000));
    if (v.inView) score += 10;
    if (/paste|text|input|content|source|code|document|json|csv|貼り付け|入力|テキスト|本文|文章/i.test(lab)) score += 15;
    if (el.closest('main')) score += 10;
    if (ed) score += 20;
    add(el, { kind: 'text', tag: kind, label: lab, score, editor: ed, multiline: kind !== 'input' });
  }
  for (const el of els) {
    if (!/^(button|a|label)$/i.test(el.tagName) && el.getAttribute('role') !== 'button') continue;
    const t = (el.innerText || el.getAttribute('aria-label') || '').trim();
    if (!t || t.length > 60 || !/upload|browse|choose (a )?file|select (a )?file|open file|アップロード|ファイルを選択|ファイル選択|ファイルを開く/i.test(t)) continue;
    const v = vis(el); if (!v.shown) continue;
    add(el, { kind: 'filebutton', tag: el.tagName.toLowerCase(), label: t.slice(0, 60), score: 10 });
  }
  const text = document.body ? (document.body.innerText || '') : '';
  const head = (document.title + ' ' + text.slice(0, 600));
  return {
    cands, excluded, pw, total,
    botText: /just a moment|checking your browser|verify you are (a )?human|attention required|are you a robot|ロボットではありません|アクセスを確認しています/i.test(head),
    botWidget: !!document.querySelector('iframe[src*="challenges.cloudflare.com"],iframe[src*="hcaptcha.com"],iframe[src*="recaptcha"],#challenge-form,.cf-turnstile,#cf-challenge-running'),
    consent: /cookie|consent|クッキー|同意/i.test(text) && /accept|agree|allow|同意|許可/i.test(text),
    hints: [document.title, Array.from(document.querySelectorAll('h1,h2')).slice(0, 3).map((h) => h.textContent).join(' '), Array.from(document.querySelectorAll('[placeholder]')).slice(0, 3).map((e) => e.getAttribute('placeholder')).join(' ')].join(' ').slice(0, 400),
    iframes: document.querySelectorAll('iframe').length,
  };
}`;

/** Finds ONE safe-looking action button near the element we typed into. Returns its label, or null. */
export const AUTOCLICK = String.raw`() => {
  const ALLOW = /convert|check|analy[sz]e|summari[sz]e|format|beautify|prettify|minify|validate|count|generate|compress|merge|translate|encode|decode|process|calculate|submit|scan|preview|\b(go|run|test|ok)\b|変換|チェック|解析|要約|整形|圧縮|結合|翻訳|実行|開始|送信|検査|処理|計算|確認/i;
  const DENY = /delete|remove|buy|pay|purchase|checkout|order|subscribe|upgrade|sign ?(in|up|out)|log ?(in|out)|register|donate|share|clear|reset|cancel|close|購入|削除|支払|登録|ログイン|ログアウト|退会|寄付|共有|消去|クリア|注文|閉じる|キャンセル/i;
  let node = window.__opTypedEl || null;
  for (let i = 0; i < 7 && node; i++) {
    node = node.parentElement || (node.getRootNode && node.getRootNode().host) || null;
    if (!node) break;
    for (const b of node.querySelectorAll('button,[role=button],input[type=submit],input[type=button]')) {
      const t = ((b.innerText || b.value || '') + ' ' + (b.getAttribute('aria-label') || '')).replace(/\s+/g, ' ').trim();
      if (!t || b.disabled) continue;
      const r = b.getBoundingClientRect(); if (!r.width || !r.height) continue;
      if (DENY.test(t)) continue;
      if (ALLOW.test(t)) { b.setAttribute('data-op-click', '1'); return t.slice(0, 60); }
    }
  }
  return null;
}`;
