# offline-proof report: PASS

**PASS**: No attempt to reach anything outside the target was observed in 2 pass(es) (up to 9261 ms each, with the scenario), and the page worked offline. This covers only what was observed.

No attempt to reach anything outside the target was seen during this run, and the page worked offline. This is evidence for the run described below, not a guarantee for every possible use.

| | |
|---|---|
| Target | releases/okuyami-note-v0.1.0/おくやみノート.html (file, opened as file) |
| SHA-256 | `c2eb471ed78254fab6f92ce951ba8e7cfef2084ec6bc552f74ec32b4d7ac6d23` |
| Browser | Playwright Chromium 160.0.8195.19 |
| Automation | playwright-core 1.66.0, Node v24.22.3, Linux 6.12.115+ x64 |
| Started (UTC) | 2026-12-11T23:36:02.439Z |
| Scenario | Open the fictional practice family, then save to a file (3 steps) |

## Normal vs offline

| | normal | offline |
|---|---|---|
| Page loaded | yes (156 ms) | yes (56 ms) |
| navigator.onLine | true | false |
| Visible text (characters) | 932 | 932 |
| Elements | 122 | 122 |
| Attempts to reach outside | 0 | 0 |
| JavaScript errors | 0 | 0 |
| console.error messages | 0 | 0 |
| Local files that failed | 0 | 0 |
| Scenario steps OK | 3 / 3 | 3 / 3 |
| Downloads | 1 | 1 |
| Observed for (ms) | 9261 | 9126 |

## Findings

- **note** CSP: The page declares a Content Security Policy with connect-src or default-src 'none'. offline-proof checks what the page actually does, not only what the policy says.
- **note** UNCONTACTED_URL_MENTIONS: 21 external host(s) appear as text in the source but were not contacted during this run (www.nta.go.jp, www.keisan.nta.go.jp, www.nenkin.go.jp, www.moj.go.jp, faq.myna.go.jp, ...). Usually links or docs; they may also be code paths this run did not exercise.

## Attempts to reach outside the target (0)

None observed.

## External references declared in the page (0)

None found.

Ordinary links to other sites: 0 (navigation only when clicked; not counted as dependencies).

## JavaScript errors (0)

None.

## Scenario steps

| pass | # | action | selector | status | ms | error |
|---|---|---|---|---|---|---|
| normal | 1 | click (open demo data (fictional)) | button:has-text("練習用の家族") | ok | 875 |  |
| normal | 2 | wait |  | ok | 1302 |  |
| normal | 3 | download (save to a file) | button:has-text("ファイルに保存") | ok | 830 |  |
| offline | 1 | click (open demo data (fictional)) | button:has-text("練習用の家族") | ok | 858 |  |
| offline | 2 | wait |  | ok | 1303 |  |
| offline | 3 | download (save to a file) | button:has-text("ファイルに保存") | ok | 822 |  |

## Downloads (contents not recorded)

- normal: おくやみノート_2026-12-12.json, 7069 bytes, sha256 e44a6c97513dcc8c4ac82597ca2b69ccbbaf98f3eae14a6e3a95ddd148904e3f (step 3)
- offline: おくやみノート_2026-12-12.json, 7069 bytes, sha256 5843ebe057840673aed152d7a4d59e5bcb39f5a6a40cbbe3ba5780a78bc10275 (step 3)

## External hosts mentioned in the source text

A mention is not a request. It shows where to look if a code path was not exercised.

- www.nta.go.jp (66x)
- www.keisan.nta.go.jp (38x)
- www.nenkin.go.jp (9x)
- www.moj.go.jp (6x)
- faq.myna.go.jp (3x)
- laws.e-gov.go.jp (3x)
- www.courts.go.jp (3x)
- www.e-tax.nta.go.jp (2x)
- www.mlit.go.jp (2x)
- www.soumu.go.jp (2x)
- houmukyoku.moj.go.jp (1x)
- komatsu-taxoffice.com (1x)
- nen-cho.com (1x)
- www.city.bunkyo.lg.jp (1x)
- www.city.kagoshima.lg.jp (1x)
- www.city.saitama.lg.jp (1x)
- www.city.suginami.tokyo.jp (1x)
- www.gov-online.go.jp (1x)
- www.kyoukaikenpo.or.jp (1x)
- www.mhlw.go.jp (1x)
- www.seiho.or.jp (1x)

## Not verified by this run

- Code paths that did not run: only the scenario steps (3) were exercised. Other buttons, settings, dates, languages or saved data may trigger requests that were not observed.
- Activity after the observation window: offline-proof waited 3000 ms after load, 800 ms after each step and 3000 ms after the last step. Timers that fire later were not seen.
- Only Chromium was tested. Firefox and Safari can behave differently.
- Only page-initiated traffic is observed. Traffic from the browser itself, extensions, the operating system, or a native helper app is out of scope.
- WebRTC and WebTransport are detected from API calls only; their traffic cannot be intercepted. WebSockets opened inside web workers are not intercepted.
- Service workers were blocked; behavior that depends on a service worker cache was not tested.
- Network activity is not the same as personal data leaving. offline-proof does not inspect request contents, and it does not prove that no data leaves through downloads, the clipboard or printing.

## Conditions

- Passes: normal, offline
- Normal pass network: stub: requests outside the target are answered locally with an empty response and never leave this machine; browser DNS is disabled except for localhost
- Offline pass: Playwright offline emulation, plus every request outside the target is aborted and recorded; browser DNS disabled except for localhost
- Service workers: blocked (default)
- Wait after load: 3000 ms; after each step: 800 ms; load timeout: 30000 ms
- Scenario SHA-256: `ecd284b65adb9ad1d7bfe082026d45b2fd9150e6e4c4dadfc8c1ab36e73f4425`
- Command: `offline-proof releases/okuyami-note-v0.1.0/おくやみノート.html --scenario scenarios/okuyami-note.json --out reports/okuyami-note --report all --screenshot`

> Only audit apps you own or have permission to test.
> Request bodies, query strings, form values and downloaded file contents are never written to this report.

---

Disclaimer: offline-proof is provided "as is", without warranty of any kind. Nothing is absolute: browsers, web technology and rules change, and the browser behaviors this tool relies on can change too. A PASS covers only what was observed in this run. The author accepts no liability for any damage, data loss, leaked API keys or other secrets, or any resulting claims.

免責：offline-proof は現状のまま（as is）無保証で提供します。ブラウザ・Web技術・ルールは変わるため、絶対はありません。このツールが前提にしているブラウザの動きも変わることがあります。PASS はこの検査で観測できた範囲だけの結果です。本ツールの利用による損害、データの消失、APIキーなど秘密情報の漏えい、それらに起因する請求について、作者は一切責任を負いません。
