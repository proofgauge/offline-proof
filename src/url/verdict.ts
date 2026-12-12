import type { RunData, UrlOptions } from './run.js';
import type { NetEvent, SubCode, UrlFinding, UrlLevel, UrlVerdict } from './types.js';
import { TEXT } from './i18n.js';

export interface UrlEvaluation { verdict: UrlVerdict; level: UrlLevel; subCode: SubCode | null; reason: { en: string; ja: string }; exitCode: number; findings: UrlFinding[] }

const LEVEL: Record<UrlVerdict, UrlLevel> = { NO_CANARY_LEAK: 'PASS', POST_INPUT_NETWORK_ACTIVITY: 'WARN', CANARY_LEAKED: 'FAIL', INCONCLUSIVE: 'INCONCLUSIVE' };

export function exitCodeFor(v: UrlVerdict, strict: boolean): number {
  if (v === 'NO_CANARY_LEAK') return 0;
  if (v === 'CANARY_LEAKED') return 1;
  if (v === 'POST_INPUT_NETWORK_ACTIVITY') return strict ? 1 : 4;
  return 2;
}

const recipient = (e: NetEvent, ja = false) => {
  const who = e.party === 'first' ? (ja ? 'このサイト自身' : 'the site itself') : (ja ? '外部' : 'third party') + (e.trackerName ? ': ' + e.trackerName : e.category ? ': ' + e.category : '');
  return e.host + ' (' + who + ')';
};
const heldText = (e: NetEvent, ja = false) => (e.held ? (ja ? '検査が止めたため実際には送られていません' : 'held: offline-proof stopped it, it never left this computer') : (ja ? '実際に送られました' : 'actually sent'));
const what = (e: NetEvent) => (e.method ? e.method + ' ' : '') + e.url + ' [' + e.type + ']';

/** Japanese wording for the (English) classification reasons stored in each event. */
const REASON_JA: [RegExp, string][] = [
  [/^the canary was found in this request$/, 'この通信にテストデータがありました'],
  [/^the canary was found in this frame$/, 'このフレームにテストデータがありました'],
  [/^same kind of request as before you typed \(repeating background traffic\)$/, '入力前と同じ種類の通信（繰り返している定期通信）'],
  [/^a request the page also made before typing, but its body grew after input$/, '入力前にもあった通信ですが、入力後に本文が大きくなりました'],
  [/^page navigation within the same site$/, '同じサイト内のページ移動'],
  [/^navigation to another site after input$/, '入力後に別のサイトへ移動'],
  [/^form (\w+) after input$/, '入力後のフォーム送信（$1）'],
  [/^CORS preflight \(no data\)$/, 'CORSの事前確認（データなし）'],
  [/^(\w+) request after input$/, '入力後の $1 送信'],
  [/^beacon \/ ping after input$/, '入力後のビーコン送信'],
  [/^high-risk recipient: (.+)$/, '注意が必要な送り先：$1'],
  [/^code \/ style file with a cache-busting query$/, '問い合わせ文字列付きのプログラム・スタイルファイル'],
  [/^request with a query string after input \(query values are not recorded\)$/, '入力後の問い合わせ文字列付きの通信（値は記録しません）'],
  [/^new server contacted after input$/, '入力後に新しいサーバーへ通信'],
  [/^file loaded after input \(code, style, font, image or data file\)$/, '入力後に読み込んだファイル（プログラム、スタイル、フォント、画像、データ）'],
  [/^redirect to (.+)$/, '$1 へのリダイレクト'],
  [/^blocked: (.+)$/, '止めました：$1'],
  [/^WebSocket opened after input$/, '入力後にWebSocketを開きました'],
  [/^small frame on a socket that was already sending before you typed \(heartbeat\)$/, '入力前から送っていたWebSocketの小さなフレーム（ハートビート）'],
  [/^WebSocket frame sent after input$/, '入力後に送られたWebSocketフレーム'],
  [/^the canary was sent over a WebSocket inside a web worker$/, 'Webワーカー内のWebSocketでテストデータが送られました'],
  [/^the canary was in the data handed to (.+?)( \(no matching network request was seen\))?$/, '$1 に渡されたデータにテストデータがありました@@OPTHOOK@@'],
];
export function reasonJa(reason: string): string {
  for (const [re, ja] of REASON_JA) if (re.test(reason)) {
    const out = reason.replace(re, ja);
    return out.replace('@@OPTHOOK@@', reason.includes('(no matching network request was seen)') ? '（同じ通信はネットワーク上では見えませんでした）' : '');
  }
  return reason;
}
const reasonsJa = (e: NetEvent) => e.reasons.map(reasonJa);

export function evaluateUrl(d: RunData, o: Pick<UrlOptions, 'strict' | 'canary' | 'forward' | 'serviceWorkers'>): UrlEvaluation {
  const B = d.events.filter((e) => e.phase === 'B');
  const leaks = B.filter((e) => e.cls === 'leak');
  const susp = B.filter((e) => e.cls === 'suspicious');
  const f: UrlFinding[] = [];
  const t3 = d.timeline.inputConfirmed ?? d.timeline.inputStart ?? 0;

  for (const e of leaks) {
    const h = e.hits[0];
    const chain = h.chain.length ? ' -> ' + h.chain.join(' -> ') : '';
    const kindEn = h.kind === 'derived' ? 'a fingerprint (hash) of the ' + h.canary + ' canary' : h.kind === 'file-hash' ? 'the canary file (by its hash or full content)' : h.kind === 'partial' ? 'part of the ' + h.canary + ' canary' : 'the ' + h.canary + ' canary';
    const kindJa = h.kind === 'derived' ? (h.canary === 'file' ? 'ファイル' : 'テスト文') + 'のハッシュ（指紋）' : h.kind === 'file-hash' ? 'テスト用ファイル（ハッシュまたは中身）' : h.kind === 'partial' ? (h.canary === 'file' ? 'ファイル' : 'テスト文') + 'の一部' : (h.canary === 'file' ? 'テスト用ファイルの目印' : 'テスト文');
    const ms = Math.max(0, e.t - t3);
    f.push({
      level: 'fail', code: 'CANARY_LEAKED',
      en: kindEn + ' (' + h.variant + ') found in ' + h.where + chain + ' of ' + what(e) + ' to ' + recipient(e) + ', ' + ms + ' ms after input; ' + heldText(e) + '. Seen by: ' + e.observedBy.join(' + ') + '.',
      ja: kindJa + '（' + h.variant + '）が、' + recipient(e, true) + ' への ' + what(e) + ' の ' + h.where + chain + ' にありました。入力の ' + ms + ' ミリ秒後。' + heldText(e, true) + '。検出：' + e.observedBy.join(' + ') + '。',
    });
  }
  for (const e of susp) {
    f.push({
      level: 'warn', code: 'POST_INPUT_TRAFFIC',
      en: what(e) + ' to ' + recipient(e) + ' ' + Math.max(0, e.t - t3) + ' ms after input: ' + e.reasons.join('; ') + (e.bodyBytes ? '; body ' + e.bodyBytes + ' bytes' : '') + (e.opaque ? '; body unreadable (possibly encrypted or encoded)' : '') + '; ' + heldText(e) + '.',
      ja: '入力の ' + Math.max(0, e.t - t3) + ' ミリ秒後に ' + recipient(e, true) + ' へ ' + what(e) + '：' + reasonsJa(e).join('、') + (e.bodyBytes ? '、本文 ' + e.bodyBytes + ' バイト' : '') + (e.opaque ? '、中身は読めません（暗号化や変換の可能性）' : '') + '。' + heldText(e, true) + '。',
    });
  }
  const lazy = B.filter((e) => e.cls === 'lazy-asset').length;
  const base = B.filter((e) => e.cls === 'baseline').length;
  if (lazy) f.push({ level: 'info', code: 'LAZY_ASSETS', en: lazy + ' file(s) were loaded after input (code, styles, fonts, images, data files without a query). Loading files is not sending your data, so they do not change the result.', ja: '入力後に ' + lazy + ' 件のファイル（プログラム、スタイル、フォント、画像など、問い合わせ文字列なし）を読み込みました。ファイルを読み込むことはデータを送ることではないため、結果には影響しません。' });
  if (base) f.push({ level: 'info', code: 'BASELINE_TRAFFIC', en: base + ' request(s) or frame(s) after input matched what the page already did before anything was typed (heartbeats, polling) and did not grow. Listed, not counted.', ja: '入力後の ' + base + ' 件の通信は、入力前から繰り返していた通信（ハートビートなど）と同じで、大きさも増えていません。一覧に載せていますが、判定には数えません。' });
  if (d.storedLocally.length) f.push({ level: 'info', code: 'CANARY_STORED_LOCALLY', en: 'The test data was saved in this browser (' + d.storedLocally.join(', ') + '). That is not a network leak, but it stays on the device until the site\'s data is cleared.', ja: 'テストデータがこのブラウザ内（' + d.storedLocally.join('、') + '）に保存されました。通信での漏えいではありませんが、サイトのデータを消すまで端末に残ります。' });
  if (d.consent) f.push({ level: 'info', code: 'CONSENT_BANNER_LIKELY', en: 'The page seems to show a cookie / consent banner. Nothing was accepted; some sites send more after "Accept all".', ja: 'Cookie・同意のバナーが出ているようです。同意はしていません。「すべて同意」のあとに送信が増えるサイトもあります。' });
  if (d.swAttempted && o.serviceWorkers === 'block') f.push({ level: 'info', code: 'SERVICE_WORKER_BLOCKED', en: 'The page tried to register a service worker; it was blocked (default), so everything the page sent was visible.', ja: 'ページがサービスワーカーを登録しようとしましたが、初期設定どおり止めました。そのため、ページの通信はすべて見えています。' });
  if (d.swActive) f.push({ level: 'inconclusive', code: 'SW_BLIND_SPOT', en: 'A service worker was active (--service-workers allow). Its own requests are invisible to this test and were not held.', ja: 'サービスワーカーが動いていました（--service-workers allow）。サービスワーカー自身の通信は見えず、止めることもできていません。' });
  if (d.workerBlind) f.push({ level: 'inconclusive', code: 'WORKER_BLIND_SPOT', en: 'A web worker (' + d.workerBlind + ') ran after input and could not be watched; it may use WebSockets.', ja: '入力後にWebワーカー（' + d.workerBlind + '）が動きましたが、見張れませんでした。WebSocketを使う可能性があります。' });
  for (const n of d.workerNotes) f.push({ level: 'info', code: 'WORKER_WATCHED', en: n + '.', ja: n.replace('worker', 'Webワーカー').replace(': WebSocket frames watched by a hook', '：WebSocketの送信を見張りました') + '。' });
  if (o.forward === 'live') f.push({ level: 'info', code: 'FORWARD_LIVE', en: '--forward live: requests after input were really sent to their servers (only use this for your own site).', ja: '--forward live：入力後の通信も実際にサーバーへ送りました（自分のサイトだけで使ってください）。' });
  const held = B.filter((e) => e.held).length;
  if (held && o.forward === 'hold') f.push({ level: 'info', code: 'HELD', en: held + ' request(s) or frame(s) after input were stopped inside the browser before they left this computer (--forward hold). The page may show an error because of that.', ja: '入力後の ' + held + ' 件の通信は、このパソコンから出る前にブラウザの中で止めました（--forward hold）。そのためページにエラーが出ることがあります。' });
  if (d.popups) f.push({ level: 'info', code: 'POPUPS', en: d.popups + ' popup window(s) were opened and watched.', ja: 'ポップアップを ' + d.popups + ' 個開き、見張りました。' });
  for (const s of d.steps.filter((x) => x.status === 'failed')) f.push({ level: 'inconclusive', code: 'SCENARIO_STEP_FAILED', en: 'Scenario step ' + s.index + ' (' + s.action + ') failed: ' + (s.error || ''), ja: '操作手順のステップ ' + s.index + '（' + s.action + '）が失敗しました：' + (s.error || '') });
  for (const e of d.internalErrors) f.push({ level: 'inconclusive', code: 'INSPECTION_ERROR', en: e, ja: e });

  const inputOk = d.coverage.text.status === 'confirmed' || d.coverage.file.status === 'confirmed';
  let v: UrlVerdict;
  let sub: SubCode | null = null;
  let en = '';
  let ja = '';
  if (leaks.length) {
    v = 'CANARY_LEAKED';
    const e = leaks[0];
    en = 'Leak found: ' + leaks.length + ' request(s) or message(s) after input carried the test data. First: ' + what(e) + ' to ' + recipient(e) + ' (' + e.hits[0].where + ', ' + e.hits[0].variant + '; ' + heldText(e) + ').';
    ja = '漏れを確認：入力後の ' + leaks.length + ' 件の通信にテストデータが含まれていました。最初の1件：' + recipient(e, true) + ' への ' + what(e) + '（' + e.hits[0].where + '、' + e.hits[0].variant + '。' + heldText(e, true) + '）。';
  } else {
    if (!d.loaded) sub = d.rateLimited ? 'RATE_LIMITED' : 'PAGE_NOT_LOADED';
    else if (d.redirectedAway) sub = 'REDIRECTED_AWAY';
    else if (d.bot) sub = 'BOT_CHALLENGE';
    else if (d.noInput) sub = d.loginWall ? 'LOGIN_WALL' : 'NO_INPUT_FOUND';
    else if (!inputOk) sub = d.coverage.file.status === 'unsupported-type' && d.coverage.text.status !== 'not-accepted' ? 'UNSUPPORTED_FILE_TYPE' : 'INPUT_NOT_ACCEPTED';
    else if (o.canary === 'both' && d.coverage.file.status !== 'confirmed') sub = d.coverage.file.status === 'unsupported-type' ? 'UNSUPPORTED_FILE_TYPE' : d.coverage.file.status === 'not-found' ? 'NO_FILE_INPUT' : 'INPUT_NOT_ACCEPTED';
    else if (o.canary === 'both' && d.coverage.text.status !== 'confirmed') sub = d.coverage.text.status === 'not-found' ? 'NO_INPUT_FOUND' : 'INPUT_NOT_ACCEPTED';
    if (sub) v = 'INCONCLUSIVE';
    else if (susp.length) v = 'POST_INPUT_NETWORK_ACTIVITY';
    else if (d.swActive) { v = 'INCONCLUSIVE'; sub = 'SW_BLIND_SPOT'; }
    else if (d.workerBlind) { v = 'INCONCLUSIVE'; sub = 'WORKER_BLIND_SPOT'; }
    else if (!d.coverage.reacted) { v = 'INCONCLUSIVE'; sub = 'NO_REACTION'; }
    else if (d.internalErrors.length || d.steps.some((s) => s.status === 'failed')) { v = 'INCONCLUSIVE'; sub = 'INSPECTION_ERROR'; }
    else v = 'NO_CANARY_LEAK';
    if (v === 'INCONCLUSIVE' && sub) {
      en = TEXT.en.verdict.INCONCLUSIVE + ' ' + TEXT.en.sub[sub] + (sub === 'PAGE_NOT_LOADED' && d.loadError ? ' (' + d.loadError + ')' : '');
      ja = TEXT.ja.verdict.INCONCLUSIVE + TEXT.ja.sub[sub] + (sub === 'PAGE_NOT_LOADED' && d.loadError ? '（' + d.loadError + '）' : '');
      if (sub === 'NO_INPUT_FOUND' && d.excluded.length) { en += ' Seen but skipped on purpose: ' + d.excluded.join(', ') + '.'; ja += ' 見つけたが意図的に除外したもの：' + d.excluded.join('、') + '。'; }
      if (!f.some((x) => x.code === sub)) f.unshift({ level: 'inconclusive', code: sub, en: TEXT.en.sub[sub], ja: TEXT.ja.sub[sub] });
    } else if (v === 'POST_INPUT_NETWORK_ACTIVITY') {
      const hosts = [...new Set(susp.map((e) => e.host))].join(', ');
      en = 'Check needed: the test data itself was not found, but ' + susp.length + ' request(s) or message(s) were sent after input (to ' + hosts + '). They may be encrypted or encoded; this test cannot read that.';
      ja = '要確認：テストデータそのものは見つかりませんでしたが、入力後に ' + susp.length + ' 件の通信がありました（宛先：' + hosts + '）。暗号化や変換で読めないだけの可能性があります。';
    } else {
      const ms = d.timeline.end - t3;
      en = 'Not seen: the test data did not appear in any request, header, WebSocket message or beacon observed during ' + ms + ' ms after input (including a simulated "leave the page"), and nothing else was sent. This covers only what was tried.';
      ja = '漏れは見つかりませんでした：入力後 ' + ms + ' ミリ秒の間（ページを離れる動きの再現を含む）に観測した通信・ヘッダー・WebSocket・ビーコンのどれにもテストデータはなく、ほかの送信もありませんでした。試した範囲だけの結果です。';
    }
  }
  const order = { fail: 0, inconclusive: 1, warn: 2, info: 3 } as const;
  f.sort((a, b) => order[a.level] - order[b.level]);
  return { verdict: v, level: LEVEL[v], subCode: sub, reason: { en, ja }, exitCode: exitCodeFor(v, o.strict), findings: f };
}
