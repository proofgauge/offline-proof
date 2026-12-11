# offline-proof report: PASS

**PASS**: No attempt to reach anything outside the target was observed in 2 pass(es) (up to 7220 ms each, with the scenario), and the page worked offline. This covers only what was observed.

No attempt to reach anything outside the target was seen during this run, and the page worked offline. This is evidence for the run described below, not a guarantee for every possible use.

| | |
|---|---|
| Target | releases/agent-noentry-v0.1.1/guide-ja.html (file, opened as file) |
| SHA-256 | `7c542722f644d3fc23ca13a343217cb7b6d0804b070115c48857b8d3d70bb1c2` |
| Browser | Playwright Chromium 160.0.8195.19 |
| Automation | playwright-core 1.66.0, Node v24.22.3, Linux 6.12.115+ x64 |
| Started (UTC) | 2026-12-11T23:33:54.354Z |
| Scenario | Switch between short and long guide (2 steps) |

## Normal vs offline

| | normal | offline |
|---|---|---|
| Page loaded | yes (26 ms) | yes (19 ms) |
| navigator.onLine | true | false |
| Visible text (characters) | 10259 | 10259 |
| Elements | 506 | 506 |
| Attempts to reach outside | 0 | 0 |
| JavaScript errors | 0 | 0 |
| console.error messages | 0 | 0 |
| Local files that failed | 0 | 0 |
| Scenario steps OK | 2 / 2 | 2 / 2 |
| Downloads | 0 | 0 |
| Observed for (ms) | 7220 | 7209 |

## Findings

- **note** CSP: The page declares a Content Security Policy with connect-src or default-src 'none'. offline-proof checks what the page actually does, not only what the policy says.
- **note** UNCONTACTED_URL_MENTIONS: 9 external host(s) appear as text in the source but were not contacted during this run (docs.github.com, cloud.google.com, code.claude.com, docs.aws.amazon.com, docs.stripe.com, ...). Usually links or docs; they may also be code paths this run did not exercise.

## Attempts to reach outside the target (0)

None observed.

## External references declared in the page (0)

None found.

Ordinary links to other sites: 10 (navigation only when clicked; not counted as dependencies).

## JavaScript errors (0)

None.

## Scenario steps

| pass | # | action | selector | status | ms | error |
|---|---|---|---|---|---|---|
| normal | 1 | click (short version) | label[for=m-short] | ok | 561 |  |
| normal | 2 | click (long version) | label[for=m-long] | ok | 520 |  |
| offline | 1 | click (short version) | label[for=m-short] | ok | 552 |  |
| offline | 2 | click (long version) | label[for=m-long] | ok | 522 |  |

## External hosts mentioned in the source text

A mention is not a request. It shows where to look if a code path was not exercised.

- docs.github.com (4x)
- cloud.google.com (2x)
- code.claude.com (2x)
- docs.aws.amazon.com (2x)
- docs.stripe.com (2x)
- git-scm.com (2x)
- github.com (2x)
- learn.chatgpt.com (2x)
- learn.microsoft.com (2x)

## Not verified by this run

- Code paths that did not run: only the scenario steps (2) were exercised. Other buttons, settings, dates, languages or saved data may trigger requests that were not observed.
- Activity after the observation window: offline-proof waited 3000 ms after load, 500 ms after each step and 3000 ms after the last step. Timers that fire later were not seen.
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
- Wait after load: 3000 ms; after each step: 500 ms; load timeout: 30000 ms
- Scenario SHA-256: `a2378231a804e1c53bbb1e26e24e89aa4a8fd3c4aa93588b5a374754e3cbcffb`
- Command: `offline-proof releases/agent-noentry-v0.1.1/guide-ja.html --scenario scenarios/agent-noentry-guide.json --out reports/agent-noentry-guide --report all --screenshot`

> Only audit apps you own or have permission to test.
> Request bodies, query strings, form values and downloaded file contents are never written to this report.

---

Disclaimer: offline-proof is provided "as is", without warranty of any kind. Nothing is absolute: browsers, web technology and rules change, and the browser behaviors this tool relies on can change too. A PASS covers only what was observed in this run. The author accepts no liability for any damage, data loss, leaked API keys or other secrets, or any resulting claims.

免責：offline-proof は現状のまま（as is）無保証で提供します。ブラウザ・Web技術・ルールは変わるため、絶対はありません。このツールが前提にしているブラウザの動きも変わることがあります。PASS はこの検査で観測できた範囲だけの結果です。本ツールの利用による損害、データの消失、APIキーなど秘密情報の漏えい、それらに起因する請求について、作者は一切責任を負いません。
