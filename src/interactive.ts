import { promises as fs } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { DISCLAIMER_EN, DISCLAIMER_JA } from './disclaimer.js';
import type { Readable, Writable } from 'node:stream';

export type Lang = 'en' | 'ja';

export interface InteractiveIO { input: Readable; output: Writable }

/** Words shown to the person. Plain language on purpose. */
const T = {
  en: {
    title: 'offline-proof: guided mode',
    intro: [
      'This wizard checks whether an "offline" web page really stays offline.',
      'It asks 3 short questions. Press Enter to accept the answer shown in [brackets].',
      'Only check pages you own or have permission to test.',
    ],
    q1: 'Step 1/3. Which HTML file (or folder) should be checked?\n  Drag the file into this window, or paste its path, then press Enter.\n  New: to test a live website, paste its address (https://...). Type demo for a safe practice run.\n  > ',
    q2: 'Step 2/3. Optional: a scenario file (JSON) that clicks buttons for you. Press Enter to skip.\n  > ',
    q3: 'Step 3/3. Where should the report go? [./offline-proof-report]\n  > ',
    missing: (p: string) => 'Cannot find: ' + p + '\n  Check the path and try again.',
    missingScenario: (p: string) => 'Cannot find the scenario file: ' + p + '\n  Check the path, or press Enter to skip.',
    tooMany: 'Too many wrong answers. Nothing was checked.',
    noInput: 'No answer received. Nothing was checked.',
    running: 'Checking now. This takes a few seconds...',
    resultTitle: 'In plain words:',
    PASS: 'PASS: no attempt to reach outside was seen in this run, and the page still worked offline. (This covers only what was tried, not everything.)',
    FAIL: 'FAIL: the page tried to reach something outside, needs an outside file, or broke without a network. Open the report to see exactly what.',
    INCONCLUSIVE: 'INCONCLUSIVE: the check could not be finished (for example a time-out). This is NOT a pass. Open the report to see why.',
    error: 'The check did not start because of a setup problem (see the message above).',
    report: 'Open this file in your browser to read the report:',
    folder: 'All report files are in:',
    exit: 'Exit code',
    urlIntro: [
      'Live website check ("canary watch"): offline-proof opens the page, types a made-up test sentence',
      '(and, if the page takes files, a tiny made-up test file), and watches whether the page sends it anywhere.',
      'Requests that could carry the test data are stopped inside the browser, so nothing is actually sent.',
    ],
    urlQ2: 'Step 2/3. Do you own this website, or do you have permission to test it? [y/N]\n  > ',
    urlNo: 'OK. Nothing was checked. Only test websites you own or have permission to test.',
    urlQ3: 'Step 3/3. Where should the report go? [./offline-proof-report]\n  > ',
    urlRunning: 'Checking the website now. This takes about 20 seconds...',
    url0: 'NO LEAK SEEN: the test data was not found in anything the page sent, and nothing else was sent after typing. (This covers only what was tried in this run.)',
    url1: 'LEAK: the page sent the made-up test data somewhere. Real text typed into this page could be sent the same way. Open the report to see where.',
    url2: 'INCONCLUSIVE: the check could not be finished (for example no text box, a login, or a robot check). This is NOT a pass. The report says why.',
    url4: 'CHECK NEEDED: the test data was not found, but the page sent something after typing (it may be encrypted). This is NOT a pass. The report lists each request.',
    assistAsk: 'Try again with a visible browser where YOU do the steps (log in, click, paste)? [y/N]\n  > ',
    assistCmd: 'To try again with a visible browser where you do the steps yourself, run:',
  },
  ja: {
    title: 'offline-proof ガイドモード',
    intro: [
      '「オフラインで動く」とうたうページが、本当に外へ通信しないかを確かめます。',
      '質問は3つだけです。[かっこ] の答えでよければ、そのままEnterを押してください。',
      '調べてよいのは、自分のものか、許可をもらったページだけです。',
    ],
    q1: 'ステップ1/3　調べるHTMLファイル（またはフォルダ）はどれですか？\n  ファイルをこの画面にドラッグするか、場所（パス）を貼り付けて、Enterを押してください。\n  新機能：公開中のWebサイトを調べるときは、そのアドレス（https://...）を貼り付けます。安全な練習は demo と入力します。\n  > ',
    q2: 'ステップ2/3　任意：ボタン操作などを自動で行う「操作手順ファイル（JSON）」があれば指定します。なければEnterで飛ばせます。\n  > ',
    q3: 'ステップ3/3　結果の保存先フォルダ [./offline-proof-report]\n  > ',
    missing: (p: string) => '見つかりません：' + p + '\n  場所（パス）を確かめて、もう一度入力してください。',
    missingScenario: (p: string) => '操作手順ファイルが見つかりません：' + p + '\n  場所を確かめるか、Enterで飛ばしてください。',
    tooMany: '入力が合わなかったため、何も調べずに終了します。',
    noInput: '入力がなかったため、何も調べずに終了します。',
    running: '調べています。数秒かかります...',
    resultTitle: '結果をやさしく言うと：',
    PASS: 'PASS（合格）：今回の検査では、外へ出ようとする通信は見つからず、オフラインでもページは動きました。（試した範囲だけの結果です。すべてを保証するものではありません。）',
    FAIL: 'FAIL（不合格）：ページが外へ通信しようとした、外のファイルが必要、またはネットワークがないと壊れました。レポートを開くと、何が原因か分かります。',
    INCONCLUSIVE: 'INCONCLUSIVE（判定不能）：検査を最後までできませんでした（時間切れなど）。合格ではありません。理由はレポートに書いてあります。',
    error: '設定に問題があり、検査は始まりませんでした（上のメッセージを確認してください）。',
    report: 'このファイルをブラウザで開くと、レポートが読めます：',
    folder: 'レポート一式の保存先：',
    exit: '終了コード',
    urlIntro: [
      '公開中のWebサイトの検査（「カナリア見張り」）：ページを開き、作り物のテスト文（ファイルを受け付けるページなら小さな作り物のテストファイルも）を入れて、',
      'ページがそれをどこかへ送らないかを見張ります。テストデータを運びそうな通信はブラウザの中で止めるので、実際には何も送られません。',
    ],
    urlQ2: 'ステップ2/3　このWebサイトはあなたのものですか？または調べる許可を得ていますか？ [y/N]\n  > ',
    urlNo: '何も調べずに終了しました。調べてよいのは、自分のサイトか、許可を得たサイトだけです。',
    urlQ3: 'ステップ3/3　結果の保存先フォルダ [./offline-proof-report]\n  > ',
    urlRunning: 'Webサイトを調べています。20秒ほどかかります...',
    url0: '漏れは見つかりませんでした：ページが送った通信にテストデータはなく、入力後に送られたものもありませんでした。（今回試した範囲だけの結果です。）',
    url1: '漏れあり：ページが作り物のテストデータをどこかへ送りました。このページに入れた本物の文章も同じように送られる可能性があります。送り先はレポートに書いてあります。',
    url2: '判定不能：検査を最後までできませんでした（入力欄がない、ログインが必要、ロボット確認が出た、など）。合格ではありません。理由はレポートに書いてあります。',
    url4: '要確認：テストデータは見つかりませんでしたが、入力後にページが何かを送りました（暗号化されている可能性があります）。合格ではありません。通信の一覧はレポートにあります。',
    assistAsk: 'ブラウザを画面に出して、あなた自身が操作（ログイン・クリック・貼り付け）する方法でもう一度試しますか？ [y/N]\n  > ',
    assistCmd: 'ブラウザを画面に出して自分で操作する方法で試すには、次を実行します：',
  },
} as const;

/** Removes the quotes and spaces that drag-and-drop or copy-paste adds around a path. */
export function cleanPath(raw: string): string {
  let s = raw.trim();
  for (let i = 0; i < 2; i++) {
    if (s.length >= 2 && ((s[0] === '"' && s[s.length - 1] === '"') || (s[0] === "'" && s[s.length - 1] === "'"))) s = s.slice(1, -1).trim();
  }
  // macOS / Linux terminals write a dropped path as /My\ Folder/a.html
  if (process.platform !== 'win32') s = s.replace(/\\(.)/g, '$1');
  return s;
}

class Lines {
  private queue: string[] = [];
  private waiters: ((v: string | null) => void)[] = [];
  private closed = false;
  private rl: readline.Interface;
  constructor(private io: InteractiveIO) {
    this.rl = readline.createInterface({ input: io.input, terminal: false });
    this.rl.on('line', (l) => { const w = this.waiters.shift(); if (w) w(l); else this.queue.push(l); });
    this.rl.on('close', () => { this.closed = true; for (const w of this.waiters.splice(0)) w(null); });
  }
  ask(prompt: string): Promise<string | null> {
    this.io.output.write(prompt);
    const q = this.queue.shift();
    if (q !== undefined) return Promise.resolve(q);
    if (this.closed) return Promise.resolve(null);
    return new Promise((res) => this.waiters.push(res));
  }
  close() { this.rl.close(); }
}

async function exists(p: string): Promise<boolean> { try { await fs.access(p); return true; } catch { return false; } }
const isLocalUrl = (s: string) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(s);

export interface InteractiveResult { lang: Lang; args: string[]; outDir: string; mode: 'local' | 'url' | 'demo' }

/** A web address that is not one of the local ones the file check handles. A bare "example.com/tool" counts too. */
export function asWebsite(s: string): string | null {
  if (isLocalUrl(s)) return null;
  if (/^https?:\/\/[^\s/]+/i.test(s)) return s;
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(s) && !/\.(html?|xhtml|svg)$/i.test(s)) return 'https://' + s;
  return null;
}

/**
 * Asks the questions. Returns the arguments to hand to the normal command line,
 * or a number (the exit code) when the person gave no usable answer.
 */
export async function collect(io: InteractiveIO, lang: Lang | undefined): Promise<InteractiveResult | number> {
  const lines = new Lines(io);
  const out = (s: string) => io.output.write(s + '\n');
  try {
    if (!lang) {
      const a = await lines.ask('Language? [1] English / [2] 日本語 (default: 1)\n  > ');
      if (a === null) { out('\n' + T.en.noInput); return 3; }
      lang = /^\s*(2|ja|jp|japanese|日本語)\s*$/i.test(a) ? 'ja' : 'en';
    }
    const t = T[lang];
    out('');
    out(t.title);
    for (const l of t.intro) out('  ' + l);
    out('');

    let target = '';
    for (let tries = 0; tries < 3; tries++) {
      const a = await lines.ask(t.q1);
      if (a === null) { out('\n' + t.noInput); return 3; }
      const p = cleanPath(a);
      if (/^\s*(demo|デモ)\s*$/i.test(p)) return { lang, args: ['--demo', '--lang', lang], outDir: '', mode: 'demo' };
      if (p && (isLocalUrl(p) || (await exists(path.resolve(p))))) { target = p; break; }
      const site = p ? asWebsite(p) : null;
      if (site) return await collectUrl(lines, out, lang, site);
      out(p ? t.missing(p) : t.missing('(empty)'));
      if (tries === 2) { out(t.tooMany); return 3; }
    }

    let scenario = '';
    for (let tries = 0; tries < 3; tries++) {
      const a = await lines.ask(t.q2);
      if (a === null) break; // nothing more typed: skip, carry on with defaults
      const p = cleanPath(a);
      if (!p) break;
      if (await exists(path.resolve(p))) { scenario = p; break; }
      out(t.missingScenario(p));
      if (tries === 2) { out(t.tooMany); return 3; }
    }

    const o = await lines.ask(t.q3);
    const outDir = (o === null ? '' : cleanPath(o)) || './offline-proof-report';

    const args = [target, '--report', 'all', '--out', outDir];
    if (scenario) args.push('--scenario', scenario);
    return { lang, args, outDir, mode: 'local' };
  } finally {
    lines.close();
  }
}

async function collectUrl(lines: Lines, out: (s: string) => void, lang: Lang, site: string): Promise<InteractiveResult | number> {
  const t = T[lang];
  out('');
  for (const l of t.urlIntro) out('  ' + l);
  out('');
  const ok = await lines.ask(t.urlQ2);
  if (ok === null || !/^\s*(y|yes|はい|ok)\s*$/i.test(ok)) { out(t.urlNo); return 3; }
  const o = await lines.ask(t.urlQ3);
  const outDir = (o === null ? '' : cleanPath(o)) || './offline-proof-report';
  return { lang, args: ['--url', site, '--report', 'all', '--out', outDir, '--lang', lang], outDir, mode: 'url' };
}

/** Plain-words result for the live website check. */
export function urlPlainSummary(lang: Lang, code: number, outDir: string, assistHint?: string): string {
  const t = T[lang];
  const L: string[] = ['', t.resultTitle];
  L.push('  ' + (code === 0 ? t.url0 : code === 1 ? t.url1 : code === 2 ? t.url2 : code === 4 ? t.url4 : t.error));
  if (code !== 3) {
    L.push('', t.report, '  ' + path.join(path.resolve(outDir), 'report.html'), t.folder + ' ' + path.resolve(outDir));
  }
  if (assistHint) L.push('', t.assistCmd, '  ' + assistHint);
  L.push('', lang === 'ja' ? DISCLAIMER_JA : DISCLAIMER_EN, '');
  L.push(t.exit + ': ' + code + ' (0 = ' + (lang === 'ja' ? '漏れなし' : 'no leak seen') + ', 1 = ' + (lang === 'ja' ? '漏れあり' : 'leak') + ', 2 = ' + (lang === 'ja' ? '判定不能' : 'inconclusive') + ', 3 = ' + (lang === 'ja' ? '設定エラー' : 'setup error') + ', 4 = ' + (lang === 'ja' ? '要確認' : 'check needed') + ')');
  return L.join('\n');
}

/** Asks one more y/N question on the same input (used for the --assist offer). */
export async function askYesNo(io: InteractiveIO, lang: Lang): Promise<boolean> {
  const lines = new Lines(io);
  try { const a = await lines.ask(T[lang].assistAsk); return a !== null && /^\s*(y|yes|はい)\s*$/i.test(a); } finally { lines.close(); }
}

export function plainSummary(lang: Lang, code: number, outDir: string): string {
  const t = T[lang];
  const L: string[] = [''];
  L.push(t.resultTitle);
  if (code === 0) L.push('  ' + t.PASS);
  else if (code === 1) L.push('  ' + t.FAIL);
  else if (code === 2) L.push('  ' + t.INCONCLUSIVE);
  else L.push('  ' + t.error);
  if (code <= 2) {
    L.push('');
    L.push(t.report);
    L.push('  ' + path.join(path.resolve(outDir), 'report.html'));
    L.push(t.folder + ' ' + path.resolve(outDir));
  }
  L.push('');
  L.push(lang === 'ja' ? DISCLAIMER_JA : DISCLAIMER_EN);
  L.push('');
  L.push(t.exit + ': ' + code + ' (0 = PASS, 1 = FAIL, 2 = INCONCLUSIVE, 3 = ' + (lang === 'ja' ? '設定エラー' : 'setup error') + ')');
  return L.join('\n');
}

export { T as interactiveText };
