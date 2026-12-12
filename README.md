# offline-proof

**Does your "offline" web app really stay offline?** offline-proof opens a single HTML file, a local folder, or a local web app in a real browser (Chromium), runs it once normally and once with the network switched off, and writes down every attempt the page makes to reach anything outside itself. You get a report that someone else can re-run and check.

New in 0.2.0: it can also check a **live website** that says it never uploads what you type ([`--url`, below](#check-a-live-website-new-in-020)).

It is for people who publish or review apps that promise "works offline", "no network", or "your data never leaves this computer": small tools, single-file HTML apps, PWAs built locally, internal tools. It is free, MIT licensed, needs no account, no API key and no paid service, and sends no telemetry.

## How this was built (Grok Bot scope)

offline-proof was built with **Grok Bot**, xAI's AI assistant, working in its own Linux workspace.

- **Done by Grok Bot:** the code in `src/`, the 115 automated tests (42 for local files: 29 unit and browser tests plus 13 guided-mode tests; 73 for the live website mode: 16 unit, 48 practice-site, 4 compatibility and 5 guided-mode tests), the beginner guided mode (`npm start`) and the beginner guides in English and Japanese, these READMEs, the GitHub Actions CI on Ubuntu, Windows and macOS, and the audit runs in [`reports/`](reports/).
- **Done by the project owner, outside Grok Bot:** the first written specification of what the tool should do, and the review and approval of each step before it was published.
- **Who has used it so far:** the audits below were run by us on **our own** proofgauge HTML files (internal testing, sometimes called "dogfooding"). They are not reports from outside users, and we have no outside adoption to report.

Project home: [proofgauge.github.io](https://proofgauge.github.io/) · GitHub: [github.com/proofgauge](https://github.com/proofgauge) · X: [@proofgauge](https://x.com/proofgauge)

![HTML report of agent-noentry v0.1.1: PASS](docs/report-screenshot.png)

*A real report produced by offline-proof 0.1.0 for [agent-noentry v0.1.1](https://github.com/proofgauge/agent-noentry) ([full HTML report](reports/agent-noentry/report.html)).*

## Choose your track

| | **Beginner** | **Pro / CI** |
|---|---|---|
| For | Anyone who just wants an answer. No Git, no programming. | Developers, reviewers, CI pipelines. |
| How | `npm start` opens a guided wizard that asks 3 questions (which file, optional scenario, where to save) and prints the verdict in plain words. | One command: `node dist/cli.js ./index.html --report all`, plus `--scenario`, exit codes 0/1/2/3, GitHub Actions. |
| Live website | `npm start`, then paste the website address at step 1 (type `demo` to practise first). | `node dist/cli.js --url https://... --report all`, exit codes 0/1/2/3/4. [Guide](docs/live-site-en.md) |
| Read | **[Beginner guide](docs/beginner-en.md)** (download the ZIP, install Node.js, run `npm start`) | The sections below, [scenarios](docs/scenario.md) and [Use in CI](#use-in-ci) |

## Pro / CI: start in 3 steps

You need **Node.js** 20 or newer (Node.js is the program that runs JavaScript outside a browser) and a Chromium-based browser. **Chromium** is the open-source browser that Chrome and Edge are built on. If Google Chrome or Microsoft Edge is already installed, offline-proof can use it.

```sh
git clone https://github.com/proofgauge/offline-proof.git
cd offline-proof
npm install        # also builds the tool
npm run browsers   # downloads Playwright's Chromium (skip if Chrome or Edge is installed)
node dist/cli.js ./path/to/index.html --report all
```

Then open `offline-proof-report/report.html`.

Prefer questions to options? After `npm install`, run `npm start` for the guided wizard (add `--lang en` or `--lang ja` to skip the language question).

Once the package is on npm, the same check will be:

```sh
npx offline-proof ./index.html
npx offline-proof ./index.html --report html
npx offline-proof ./index.html --scenario test.json
```

**npm** is the public catalogue of JavaScript packages, and **npx** runs a package from it. offline-proof 0.2.0 is **not published to npm yet**, so until then use the local commands above (`node dist/cli.js ...`). They do exactly the same thing.

Other targets:

```sh
node dist/cli.js ./dist                      # a folder; opens index.html (or --entry app.html)
node dist/cli.js http://localhost:3000/      # a local server you started yourself
```

Only `localhost` / `127.0.0.1` URLs are accepted here. Remote websites are refused; to check a live website, use `--url` (next section).

## Check a live website (new in 0.2.0)

Many web tools say "runs in your browser, nothing is uploaded". `--url` checks that claim on the live site with a **canary**: a made-up test sentence (and a tiny made-up test file for file tools) carrying a random code. offline-proof types it in, presses at most one safe button such as "Convert", and searches everything the page tries to send for that code, also when it is base64, hex, compressed, inside JSON or only hashed.

```sh
node dist/cli.js --demo                               # safe self-test on built-in practice sites, no internet
node dist/cli.js --url https://example.com/tool       # a site you own or may test
```

- **Phase A (page load)** is listed for information only: every site loads its own files.
- **Phase B (after the test data is entered)** decides the result: NO_CANARY_LEAK (0), CANARY_LEAKED (1), INCONCLUSIVE (2, never a pass), POST_INPUT_NETWORK_ACTIVITY (4, or 1 with `--strict`).
- By default (`--forward hold`) data-carrying requests after input are stopped inside the browser, so nothing is actually sent.
- Private-network and cloud-metadata addresses are refused. Logins and robot checks: `--assist` (you do the steps in a visible browser) or `--scenario` with `{{canary}}`.

Guide, options and the honest "what this test cannot see" list: [docs/live-site-en.md](docs/live-site-en.md).


## What you get

- `report.json`, `report.md`, and (with `--report html` or `--report all`) a self-contained `report.html`.
- `badge.svg`: one small badge with the verdict of that run, for a README.
- A verdict and an **exit code** (the number a script or CI sees when the command ends):

| Verdict | Exit code | Meaning |
|---|---|---|
| PASS | 0 | No attempt to reach outside the target was observed, and the page worked offline. |
| FAIL | 1 | The page tried to reach something outside, depends on an outside file, or broke offline. |
| INCONCLUSIVE | 2 | The check could not finish (timeout, page never loaded, scenario did not fit). Never counted as a pass. |
| usage error | 3 | Wrong option, unreadable scenario, and so on. |

Every report records the **SHA-256** of the audited file (a fingerprint that changes if even one byte changes), the browser and Node.js versions, the operating system, the exact conditions, the scenario used, and a list of what was **not** verified.

## Real results: proofgauge offline tools

All 11 published single-file HTML files of proofgauge (10 tools plus the agent-noentry guide) were audited on 2026-12-12 (JST) with offline-proof 0.1.0, Chromium 160.0.8195.19 on Linux, with an operation scenario for each tool. All 11 reports are in [`reports/`](reports/).

| Tool (release file) | Scenario | Steps OK (normal / offline) | Downloads | Verdict |
|---|---|---|---|---|
| agent-noentry v0.1.1 | demo mode to the last screen, save the report | 4/4 · 4/4 | 1 / 1 | **PASS** |
| agent-noentry v0.1.1 guide (guide-ja.html) | switch short / long guide | 2/2 · 2/2 | – | **PASS** |
| 申告ノート shinkoku-note v0.5.2 | choose paths on the hub, press Save | 4/4 · 4/4 | 0 / 0 (see note) | **PASS** |
| 年金ノート nenkin-note v0.1.2 | open fictional practice family, save to a file | 3/3 · 3/3 | 1 / 1 | **PASS** |
| 副業ノート fukugyo-note v0.1.1 | open fictional practice family, save to a file | 3/3 · 3/3 | 1 / 1 | **PASS** |
| 個人事業ノート kojin-jigyo-note v0.1.1 | open fictional practice family, save to a file | 3/3 · 3/3 | 1 / 1 | **PASS** |
| 医療費ノート iryouhi-note v0.1.3 | open fictional practice family, save to a file | 3/3 · 3/3 | 1 / 1 | **PASS** |
| 年末調整ノート nenmatsu-note v0.1.3 | open fictional practice family, save to a file | 3/3 · 3/3 | 1 / 1 | **PASS** |
| おくやみノート okuyami-note v0.1.0 | open fictional practice family, save to a file | 3/3 · 3/3 | 1 / 1 | **PASS** |
| 明細ノート meisai-note v0.3.0 | open fictional practice family, save | 3/3 · 3/3 | 1 / 1 | **PASS** |
| toban v0.2.1 | open fictional demo, build schedule, export CSV | 4/4 · 4/4 | 1 / 1 | **PASS** |

No outside attempt, JavaScript error, or warning was recorded for any of them. PASS means "nothing was observed in this run", not "nothing can ever happen".

Note on 申告ノート: that release file is a hub page that points to the other notebooks. Pressing 「ファイルに保存」 there did not start a download, and a retry with a download step timed out in both passes (INCONCLUSIVE, exit 2). So for this file the save-to-file path was **not** verified; the hub navigation was.

### Does it catch problems in these real apps?

A passing result is only useful if the tool would have failed a bad app. So each release file was copied, one fault was planted in each copy, and offline-proof was run on every copy (startup only, no scenario). Details: [`reports/planted-control.txt`](reports/planted-control.txt).

| Planted fault | Other 9 tools | agent-noentry and its guide |
|---|---|---|
| none (original file) | PASS, all 9 | PASS, both files |
| external stylesheet (`fonts.example.invalid`) | FAIL, all 9 | FAIL, both files |
| delayed `fetch` after 1 second (`collector.example.invalid`) | FAIL, all 9 | not run by the page (see below) |
| `navigator.sendBeacon` (`stats.example.invalid`) | FAIL, all 9 | not run by the page (see below) |

For the 9 tools that allow inline scripts, all 27 planted copies failed as expected. agent-noentry and its guide allow only their own hashed inline script (`script-src 'sha256-...'`). The browser refused the planted inline scripts before they ran, so they never sent anything, and those 4 copies stayed PASS. Their reports now say so in a note (`CSP_BLOCKED_INLINE_SCRIPT`), and the planted external stylesheet in the same files was still caught. In short, on those two files a fault hidden in a new inline script is stopped by the page itself, but offline-proof does not turn it into FAIL.

## Scenarios: test the buttons, not only startup

Without a scenario, only page startup and a few seconds of idle time are observed. A **scenario** is a JSON file of steps, such as clicking, typing, uploading a sample file, and checking a download.

```json
{
  "name": "Fill the sample and save",
  "steps": [
    { "action": "fill", "selector": "#name", "value": "sample" },
    { "action": "download", "selector": "#save", "expect": { "filename": "*.json", "minBytes": 10 } }
  ]
}
```

```sh
node dist/cli.js ./index.html --scenario scenario.json --report all
```

Actions: `click`, `dblclick`, `hover`, `check`, `uncheck`, `fill`, `select`, `press`, `upload`, `wait`, `waitFor`, `expectVisible`, `expectText`, `navigate` (inside the target only), `reload`, `download`. See [docs/scenario.md](docs/scenario.md) and the real examples in [`reports/scenarios/`](reports/scenarios/).

## Use in CI

```yaml
- run: npm ci
- run: npx playwright-core install --with-deps chromium-headless-shell
- run: node dist/cli.js ./index.html --scenario scenario.json --report all
- uses: actions/upload-artifact@v4
  if: always()
  with: { name: offline-proof-report, path: offline-proof-report }
```

The step fails the job on FAIL (1), INCONCLUSIVE (2), or a usage error (3). `--strict` also fails on warnings.

Add `- run: node dist/cli.js --demo` to confirm that live-website detection works on the runner (it uses only built-in practice sites).

## How it differs from existing tools

| Tool | What it does | Difference |
|---|---|---|
| Playwright network mocking (`page.route`, `routeFromHAR`, `context.setOffline`) | Building blocks for writing your own browser tests | You still have to write the test, decide what counts, and format results. offline-proof is a ready-made check with verdicts, exit codes, reports, SHA-256 and a list of unverified items. |
| Lighthouse (PWA checks) | Checks installability and some offline behavior of a served site | Aimed at PWAs on a server, not at "did this page try to reach outside". offline-proof targets single HTML files opened from disk and local apps, and records attempts even when they fail. |
| Blacklight (The Markup) | Scans public websites for trackers and third-party requests | Built for live public sites and privacy journalism. offline-proof works on local files without internet, compares normal and offline runs, and can drive buttons through a scenario. |
| CSP analyzers / reading the CSP | Check what a Content Security Policy (a browser rule that limits what a page may load or contact) allows | A policy says what *should* be blocked. offline-proof records what the page actually did, including requests the page's own CSP refused. |

Checked on 2026-12-12 (JST): the npm name `offline-proof` was unused (registry returned 404), and no GitHub repository named exactly `offline-proof` was found. Similar names exist for unrelated projects (for example `offline-proofcheck`, a proofreading tool).

## What it can and cannot guarantee

It can show, for one file (identified by SHA-256), one browser and one set of steps:

- whether the page tried to reach anything outside itself over HTTP, HTTPS, WebSocket, EventSource, sendBeacon, and requests refused by its own CSP;
- whether it declares outside scripts, stylesheets, fonts, images or frames;
- whether it loads and keeps working with the network off, compared with the normal run;
- whether JavaScript errors appear only when offline;
- whether the scenario steps, including downloads, succeed in both runs.

It cannot guarantee:

- **Code paths that were not exercised.** Buttons not in the scenario, other data, or timers that fire after the observation window are not seen. Not observing a request does not prove that none exists.
- **Other browsers.** Only Chromium is tested; Firefox and Safari can differ.
- **Attempts that never became requests.** An inline script refused by the page's own CSP never runs, so it sends nothing and is reported only as a note (see the planted-fault results). WebRTC and WebTransport are seen only as API calls.
- **Anything outside the page.** Traffic from the browser itself, extensions, the operating system, or helper programs is out of scope.
- **That no personal data leaves.** Network activity and personal data are different questions: a download or the clipboard can carry data without any network request, and offline-proof does not read request or file contents.

Service workers (scripts that can cache pages for offline use) are blocked by default; use `--service-workers allow` to include them.

By default, outside requests in the normal run are answered locally and never leave your machine (`--online stub`). Reports never contain request bodies, query strings, typed values, or downloaded file contents. Only audit apps you own or are allowed to test.

## More options

`node dist/cli.js --help` lists every option: `--wait`, `--settle`, `--passes`, `--serve`, `--browser`, `--screenshot`, `--badge`, `--strict` and others.

## Development

```sh
npm install
npm test      # builds, then runs unit and end-to-end tests in real Chromium, without internet
```

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and [CHANGELOG.md](CHANGELOG.md). [日本語のREADME](README.ja.md)

## Disclaimer

offline-proof is provided "as is", without warranty of any kind. Nothing is absolute: browsers, web technology and rules change, and the behaviors this tool relies on can change too. A PASS covers only what was observed in that run. Only test websites you own or have permission to test, and only with the synthetic test data offline-proof generates. The author accepts no liability for any damage, data loss, leaked API keys or other secrets, or any resulting claims.
