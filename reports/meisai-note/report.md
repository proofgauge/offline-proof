# offline-proof report: PASS

**PASS**: No attempt to reach anything outside the target was observed in 2 pass(es) (up to 9297 ms each, with the scenario), and the page worked offline. This covers only what was observed.

No attempt to reach anything outside the target was seen during this run, and the page worked offline. This is evidence for the run described below, not a guarantee for every possible use.

| | |
|---|---|
| Target | releases/meisai-note-v0.3.0/明細ノート.html (file, opened as file) |
| SHA-256 | `e02fefa40e2b21fd076c2455ea1821a2c0f17a0a161cfdf34d7f7308670d250b` |
| Browser | Playwright Chromium 160.0.8195.19 |
| Automation | playwright-core 1.66.0, Node v24.22.3, Linux 6.12.115+ x64 |
| Started (UTC) | 2026-12-11T23:35:05.797Z |
| Scenario | Open the fictional practice family, then save (3 steps) |

## Normal vs offline

| | normal | offline |
|---|---|---|
| Page loaded | yes (150 ms) | yes (42 ms) |
| navigator.onLine | true | false |
| Visible text (characters) | 492 | 492 |
| Elements | 89 | 89 |
| Attempts to reach outside | 0 | 0 |
| JavaScript errors | 0 | 0 |
| console.error messages | 0 | 0 |
| Local files that failed | 0 | 0 |
| Scenario steps OK | 3 / 3 | 3 / 3 |
| Downloads | 1 | 1 |
| Observed for (ms) | 9297 | 9194 |

## Findings

- **note** CSP: The page declares a Content Security Policy with connect-src or default-src 'none'. offline-proof checks what the page actually does, not only what the policy says.
- **note** UNCONTACTED_URL_MENTIONS: 9 external host(s) appear as text in the source but were not contacted during this run (www.nta.go.jp, laws.e-gov.go.jp, support.yayoi-kk.co.jp, biz.moneyforward.com, json-schema.org, ...). Usually links or docs; they may also be code paths this run did not exercise.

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
| normal | 1 | click (open demo data (fictional)) | button:has-text("練習用の家族") | ok | 919 |  |
| normal | 2 | wait |  | ok | 1303 |  |
| normal | 3 | download (save to a file) | button:has-text("保存") | ok | 825 |  |
| offline | 1 | click (open demo data (fictional)) | button:has-text("練習用の家族") | ok | 933 |  |
| offline | 2 | wait |  | ok | 1302 |  |
| offline | 3 | download (save to a file) | button:has-text("保存") | ok | 827 |  |

## Downloads (contents not recorded)

- normal: 明細ノート_2026_控え_202612120835.json, 128181 bytes, sha256 48964b8181d1c7f962c6ddf04dbc089c1297ad28959d9e891abbeab52a8b894f (step 3)
- offline: 明細ノート_2026_控え_202612120835.json, 128180 bytes, sha256 5dafde04fa24b37d422e52da3e6d53818e7bc9442b005cd3d4b1f9ab894325a2 (step 3)

## External hosts mentioned in the source text

A mention is not a request. It shows where to look if a code path was not exercised.

- www.nta.go.jp (12x)
- laws.e-gov.go.jp (2x)
- support.yayoi-kk.co.jp (2x)
- biz.moneyforward.com (1x)
- json-schema.org (1x)
- proofgauge.invalid (1x)
- support.freee.co.jp (1x)
- www.keisan.nta.go.jp (1x)
- www.stat.go.jp (1x)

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
- Scenario SHA-256: `ebc09d3880a19e25f1713a0a66d258766cc3243fbf441403e2018f003c91d5a7`
- Command: `offline-proof releases/meisai-note-v0.3.0/明細ノート.html --scenario scenarios/meisai-note.json --out reports/meisai-note --report all --screenshot`

> Only audit apps you own or have permission to test.
> Request bodies, query strings, form values and downloaded file contents are never written to this report.

---

Disclaimer: offline-proof is provided "as is", without warranty of any kind. Nothing is absolute: browsers, web technology and rules change, and the browser behaviors this tool relies on can change too. A PASS covers only what was observed in this run. The author accepts no liability for any damage, data loss, leaked API keys or other secrets, or any resulting claims.

免責：offline-proof は現状のまま（as is）無保証で提供します。ブラウザ・Web技術・ルールは変わるため、絶対はありません。このツールが前提にしているブラウザの動きも変わることがあります。PASS はこの検査で観測できた範囲だけの結果です。本ツールの利用による損害、データの消失、APIキーなど秘密情報の漏えい、それらに起因する請求について、作者は一切責任を負いません。
