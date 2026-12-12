import type { SubCode, UrlVerdict } from './types.js';

/** Every visible sentence of --url mode, in English and Japanese. A unit test checks both languages define the same keys. */
export const TEXT = {
  en: {
    verdict: {
      NO_CANARY_LEAK: 'Not seen: the fake test text did not appear in anything this test could observe after it was entered. This covers only what was tried - it is not a guarantee.',
      POST_INPUT_NETWORK_ACTIVITY: 'Check needed: the test text itself was not found, but the page sent something after it was entered (for example a POST, a beacon, a WebSocket message or a new outside server). It may be encrypted or compressed in a way this test cannot read. See who received it.',
      CANARY_LEAKED: 'Leak found: the fake test text (or a transformed copy of it) was in network traffic. Compare this with the page\'s "nothing is uploaded" claim.',
      INCONCLUSIVE: 'Could not test properly. This is NOT a pass.',
    } as Record<UrlVerdict, string>,
    sub: {
      NO_INPUT_FOUND: 'No text box or file input that could take the test data was found. Try --selector, --scenario or --assist.',
      INPUT_NOT_ACCEPTED: 'The test data was entered, but the page did not accept it (the value did not stick). Try --input-mode type, --selector, or --assist.',
      NO_FILE_INPUT: 'A file test was asked for (--canary both / file), but the page has no file input.',
      UNSUPPORTED_FILE_TYPE: 'The page only accepts file types offline-proof cannot generate. Use --file-canary with your own synthetic test file.',
      NO_REACTION: 'The test text was entered, but the page did nothing visible with it (no change on the page, no traffic). It probably needs a button offline-proof could not identify: use --click, --submit-key, --scenario or --assist.',
      PAGE_NOT_LOADED: 'The page did not load.',
      BOT_CHALLENGE: 'The page showed a bot check / CAPTCHA. offline-proof does not try to get around it. Use --assist to pass it yourself.',
      LOGIN_WALL: 'The page only offers a login form. offline-proof does not log in. Use --assist to log in yourself.',
      REDIRECTED_AWAY: 'The page redirected to a different site, so the test did not run on the address you gave.',
      SW_BLIND_SPOT: 'A service worker was active. Requests made by a service worker itself are invisible to this test, so a clean result cannot be confirmed. Run again without --service-workers allow.',
      WORKER_BLIND_SPOT: 'A web worker that may open WebSockets ran after the input and could not be watched. A clean result cannot be confirmed.',
      RATE_LIMITED: 'The site answered "too many requests" (HTTP 429). Try again later; offline-proof does not retry.',
      INSPECTION_ERROR: 'The inspection hit an internal error.',
    } as Record<SubCode, string>,
    phaseA: 'PHASE A - PAGE LOAD (information only: every website must load its own files)',
    phaseB: 'PHASE B - AFTER THE TEST DATA WAS ENTERED (this decides the result)',
    cannotSee: 'What this test cannot see',
    limits: [
      'Encrypted or custom-encoded data: if the page encrypts, hashes or obfuscates the test text before sending it, a search cannot find it. Any POST, beacon or WebSocket message after input is still reported as "check needed", never as clean.',
      'What a server does later: with --forward hold (default) data-carrying requests after input are stopped inside the browser, so they never reach the server. Server-to-server forwarding can never be seen.',
      'Only the path that was tried: one text box, one file input, at most one automatic click. Other buttons, settings, languages, logged-in states, A/B tests or later visits can behave differently. The result describes this run, this version of the site, this moment.',
      'Service workers are blocked by default. With --service-workers allow, requests made by a service worker itself are invisible (and are not held), so a clean result becomes INCONCLUSIVE.',
      'WebSockets inside web workers are watched by a best-effort hook added after the worker starts; WebTransport and WebRTC traffic is not inspected.',
      'Beacons sent when a real tab closes cannot be observed reliably; offline-proof simulates leaving the page (blur, hidden, pagehide) instead.',
      'Fresh browser profile, no cookie consent given, one network location: some sites track only after "Accept all", in some countries, or for logged-in users.',
      'Traffic from the browser itself, extensions, the operating system, DNS, CDNs or a proxy is out of scope. Only Chromium was used.',
      'A file that the page re-encodes before uploading (resized image, zip) loses the test marker; only the "something was sent" signal remains.',
      'Sending to the site\'s own server is reported as such. Whether that contradicts the site\'s promise is for you to judge.',
      'The list of known tracker services is small, offline and incomplete.',
    ],
  },
  ja: {
    verdict: {
      NO_CANARY_LEAK: '漏れは見つかりませんでした：入力した偽のテスト文は、この検査で見える範囲の通信には含まれていませんでした。試した範囲だけの結果で、安全の保証ではありません。',
      POST_INPUT_NETWORK_ACTIVITY: '要確認：テスト文そのものは見つかりませんでしたが、入力したあとにページが通信しました（送信、ビーコン、WebSocket、新しい外部サーバーなど）。暗号化や圧縮で読めないだけの可能性があります。宛先を確認してください。',
      CANARY_LEAKED: '漏れを確認：偽のテスト文（またはその変形）が通信に含まれていました。「アップロードされません」という説明と合うか、レポートの証拠を見てください。',
      INCONCLUSIVE: '最後まで調べられませんでした。合格ではありません。',
    } as Record<UrlVerdict, string>,
    sub: {
      NO_INPUT_FOUND: 'テストデータを入れられる入力欄やファイル選択が見つかりませんでした。--selector、--scenario、--assist を試してください。',
      INPUT_NOT_ACCEPTED: 'テストデータを入れましたが、ページが受け付けませんでした（値が残りませんでした）。--input-mode type、--selector、--assist を試してください。',
      NO_FILE_INPUT: 'ファイルでの検査（--canary both / file）を指定しましたが、ページにファイル選択がありません。',
      UNSUPPORTED_FILE_TYPE: 'ページが受け付けるのは、offline-proof が作れない種類のファイルだけです。--file-canary で自分で作った偽のテスト用ファイルを指定してください。',
      NO_REACTION: 'テスト文を入れましたが、ページは何も反応しませんでした（画面の変化も通信もなし）。押す必要があるボタンを見つけられなかった可能性があります。--click、--submit-key、--scenario、--assist を使ってください。',
      PAGE_NOT_LOADED: 'ページを読み込めませんでした。',
      BOT_CHALLENGE: 'ロボット確認（CAPTCHA）が表示されました。offline-proof はこれを回避しません。--assist で自分で通過してください。',
      LOGIN_WALL: 'ログイン画面しかありません。offline-proof はログインしません。--assist で自分でログインしてください。',
      REDIRECTED_AWAY: '別のサイトへ転送されたため、指定したアドレスでは検査できませんでした。',
      SW_BLIND_SPOT: 'サービスワーカーが動いていました。サービスワーカー自身の通信はこの検査では見えないため、「漏れなし」とは言えません。--service-workers allow を付けずに実行し直してください。',
      WORKER_BLIND_SPOT: '入力後に、WebSocketを開く可能性のあるWebワーカーが動き、見張ることができませんでした。「漏れなし」とは言えません。',
      RATE_LIMITED: 'サイトが「アクセスが多すぎます」（HTTP 429）と応答しました。時間をおいて試してください。offline-proof は自動で再試行しません。',
      INSPECTION_ERROR: '検査中に内部エラーが起きました。',
    } as Record<SubCode, string>,
    phaseA: 'フェーズA - ページの読み込み（参考情報：どのWebサイトも自分のファイルを読み込みます）',
    phaseB: 'フェーズB - テストデータを入れたあと（ここで結果が決まります）',
    cannotSee: 'この検査で見えないこと',
    limits: [
      '暗号化・独自の変換：ページが送信前にテスト文を暗号化・ハッシュ化・難読化すると、検索では見つけられません。ただし入力後の送信（POST、ビーコン、WebSocket）は「要確認」として必ず報告し、「漏れなし」にはしません。',
      'サーバー側でのその後：初期設定（--forward hold）では、入力後にデータを運ぶ通信をブラウザの中で止めるため、サーバーには届きません。サーバーからサーバーへの転送は、そもそも見えません。',
      '試した操作だけ：入力欄1つ、ファイル選択1つ、自動クリックは最大1回です。ほかのボタン、設定、言語、ログイン状態、A/Bテスト、後日のアクセスでは動きが違うことがあります。結果は「この実行・このときのサイト」についてだけです。',
      'サービスワーカーは初期設定で止めています。--service-workers allow のときは、サービスワーカー自身の通信は見えず止めることもできないため、「漏れなし」は「判定不能」になります。',
      'Webワーカー内のWebSocketは、ワーカー起動後に差し込む見張り（ベストエフォート）で確認します。WebTransport と WebRTC の中身は調べません。',
      '本物のタブを閉じたときのビーコンは確実には観測できないため、ページを離れる動き（フォーカスが外れる、非表示、pagehide）を再現して確認します。',
      '新しいブラウザ設定・Cookie同意なし・1か所のネットワークで調べます。「すべて同意」後や特定の国、ログイン中だけ追跡するサイトもあります。',
      'ブラウザ自体、拡張機能、OS、DNS、CDN、プロキシの通信は対象外です。使ったのは Chromium だけです。',
      'ページがアップロード前にファイルを作り直す（画像の縮小、zip化など）と、テスト用の目印は消えます。その場合は「何かが送られた」ことだけが分かります。',
      'サイト自身のサーバーへの送信も、そのまま報告します。それがサイトの説明と矛盾するかどうかは、読む人が判断してください。',
      '既知のトラッカー一覧は小さく、オフラインで、完全ではありません。',
    ],
  },
};

export const CANARY_EXPLAINED = {
  en: 'canary = a made-up test sentence that works like a marker (like the canary in a coal mine): if it shows up in network traffic, the page sent it out.',
  ja: 'カナリア＝炭鉱のカナリアのように、危険を知らせるための「偽の目印の文章」。これが通信に混ざっていたら、ページが外へ送ったということです。',
};

export const BANNER = {
  en: 'Only test sites you own or have permission to test. Only synthetic test data generated by offline-proof is used.',
  ja: '調べてよいのは、自分のサイトか、許可を得たサイトだけです。使うのは offline-proof が作る偽のテストデータだけです。',
};
