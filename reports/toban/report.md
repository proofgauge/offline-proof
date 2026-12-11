# offline-proof report: PASS

**PASS**: No attempt to reach anything outside the target was observed in 2 pass(es) (up to 10533 ms each, with the scenario), and the page worked offline. This covers only what was observed.

No attempt to reach anything outside the target was seen during this run, and the page worked offline. This is evidence for the run described below, not a guarantee for every possible use.

| | |
|---|---|
| Target | releases/toban-v0.2.1/toban.html (file, opened as file) |
| SHA-256 | `5ac5d57febfa9f847077950831624822313f2919bbf4ed45c8d570a6bfe100b6` |
| Browser | Playwright Chromium 160.0.8195.19 |
| Automation | playwright-core 1.66.0, Node v24.22.3, Linux 6.12.115+ x64 |
| Started (UTC) | 2026-12-11T23:36:40.705Z |
| Scenario | Open the fictional demo, build the schedule, export CSV (4 steps) |

## Normal vs offline

| | normal | offline |
|---|---|---|
| Page loaded | yes (24 ms) | yes (18 ms) |
| navigator.onLine | true | false |
| Visible text (characters) | 17419 | 17419 |
| Elements | 2250 | 2250 |
| Attempts to reach outside | 0 | 0 |
| JavaScript errors | 0 | 0 |
| console.error messages | 0 | 0 |
| Local files that failed | 0 | 0 |
| Scenario steps OK | 4 / 4 | 4 / 4 |
| Downloads | 1 | 1 |
| Observed for (ms) | 10533 | 10523 |

## Findings

- **note** CSP: The page declares a Content Security Policy with connect-src or default-src 'none'. offline-proof checks what the page actually does, not only what the policy says.
- **note** UNCONTACTED_URL_MENTIONS: 1 external host(s) appear as text in the source but were not contacted during this run (www8.cao.go.jp). Usually links or docs; they may also be code paths this run did not exercise.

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
| normal | 1 | click (open demo (fictional 60 households)) | button:has-text("デモを開く") | ok | 852 |  |
| normal | 2 | click (tab: create / result) | button[data-tab]:has-text("作成・結果") | ok | 824 |  |
| normal | 3 | click (build the schedule) | button:has-text("当番表を作る") | ok | 814 |  |
| normal | 4 | download (export CSV) | button:text-is("CSV") | ok | 1922 |  |
| offline | 1 | click (open demo (fictional 60 households)) | button:has-text("デモを開く") | ok | 857 |  |
| offline | 2 | click (tab: create / result) | button[data-tab]:has-text("作成・結果") | ok | 826 |  |
| offline | 3 | click (build the schedule) | button:has-text("当番表を作る") | ok | 816 |  |
| offline | 4 | download (export CSV) | button:text-is("CSV") | ok | 1904 |  |

## Downloads (contents not recorded)

- normal: 当番表.csv, 17119 bytes, sha256 1b31e9319b90118ba5de6e6f2dcdd192d7d588012686a3f93fd7dbdadb78531c (step 4)
- offline: 当番表.csv, 17119 bytes, sha256 1b31e9319b90118ba5de6e6f2dcdd192d7d588012686a3f93fd7dbdadb78531c (step 4)

## External hosts mentioned in the source text

A mention is not a request. It shows where to look if a code path was not exercised.

- www8.cao.go.jp (3x)

## Not verified by this run

- Code paths that did not run: only the scenario steps (4) were exercised. Other buttons, settings, dates, languages or saved data may trigger requests that were not observed.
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
- Scenario SHA-256: `9ebb853cbff95e2e92b0c9849ca36cd64c62882fdf38e4859d7be069b677eeb1`
- Command: `offline-proof releases/toban-v0.2.1/toban.html --scenario scenarios/toban.json --out reports/toban --report all --screenshot`

> Only audit apps you own or have permission to test.
> Request bodies, query strings, form values and downloaded file contents are never written to this report.

---

Disclaimer: offline-proof is provided "as is", without warranty of any kind. Nothing is absolute: browsers, web technology and rules change, and the browser behaviors this tool relies on can change too. A PASS covers only what was observed in this run. The author accepts no liability for any damage, data loss, leaked API keys or other secrets, or any resulting claims.

免責：offline-proof は現状のまま（as is）無保証で提供します。ブラウザ・Web技術・ルールは変わるため、絶対はありません。このツールが前提にしているブラウザの動きも変わることがあります。PASS はこの検査で観測できた範囲だけの結果です。本ツールの利用による損害、データの消失、APIキーなど秘密情報の漏えい、それらに起因する請求について、作者は一切責任を負いません。
