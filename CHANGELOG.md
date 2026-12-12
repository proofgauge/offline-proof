# Changelog

All notable changes to offline-proof are listed here.

## 0.2.0 - 2026-12-13

Live website mode ("canary watch"). The local-file check is unchanged.

- `--url <address>`: opens a live web page, enters a made-up test sentence and/or a tiny made-up test file (the canary), and watches whether the page tries to send it anywhere: requests, headers, beacons, form posts, WebSocket messages, workers.
- Finds the canary also when it is URL-encoded, JSON-escaped, UTF-16, base64 (any alignment), hex, gzip / deflate / brotli compressed, nested up to 3 levels, inside multipart uploads, or only a SHA-256 / SHA-1 / MD5 hash. A hash counts as a leak.
- Two phases: page load (information only) and after input (decides the result). Background traffic seen before typing is not counted against the page.
- Results: NO_CANARY_LEAK (0), CANARY_LEAKED (1), INCONCLUSIVE (2), POST_INPUT_NETWORK_ACTIVITY (4, or 1 with `--strict`). A page that does not react to input is INCONCLUSIVE, never a pass.
- `--forward hold` (default) stops data-carrying requests after input inside the browser, so nothing is sent. Held page navigations get an empty local answer, so the page stays open.
- Refuses private-network, link-local and cloud-metadata addresses, also after redirects (`--allow-private` to override for your own machines).
- Auto-click presses at most one safe-looking button near the input; "Delete", "Buy", "Sign in" and similar are never pressed.
- `--scenario` with `{{canary}}` / `{{canaryFile}}` placeholders, `--assist` for a person doing the steps in a visible browser, `--selector`, `--click`, `--submit-key`, `--file-canary`.
- Detects robot checks, login walls and likely consent banners, and reports service-worker and worker blind spots honestly.
- Reports: JSON, Markdown, self-contained bilingual HTML (no JavaScript) with a timeline, and an SVG badge. Every report has a "what this test cannot see" section.
- `--demo`: self-test on 16 built-in practice sites, no internet needed. `--demo-serve` keeps them running for trying `--url`.
- Guided mode: paste a website address (or `demo`) at step 1.
- The disclaimer gained one sentence: only test websites you own or have permission to test, with synthetic test data only.
- A remote URL given as the local target is still refused (exit 3); the message now points to `--url`.
- 73 new tests (115 in total). Not published to npm.

## 0.1.0 - 2026-12-12

First release.

- Audits a single HTML file, a local folder, or a local URL (`localhost` / `127.0.0.1`) in Chromium.
- Runs a normal pass and an offline pass and compares them.
- Records attempts to reach outside the target over HTTP, HTTPS, WebSocket and EventSource, plus sendBeacon, WebRTC and WebTransport API calls, and requests refused by the page's own Content Security Policy.
- Detects external scripts, stylesheets, fonts, images, frames and connection hints declared in the page.
- Records JavaScript errors and console errors.
- Scenarios (JSON) for clicks, typing, uploads, checks and downloads, so sample input through file output can be checked offline.
- JSON, Markdown and self-contained HTML reports, plus an SVG verdict badge.
- Exit codes for CI: 0 PASS, 1 FAIL, 2 INCONCLUSIVE, 3 usage error.
- Records the SHA-256 of the audited file, browser and runtime versions, and the conditions of the run.
- Removes query strings, request bodies, typed values, e-mail addresses and download contents from reports.
- Notes when the page's own Content Security Policy refused an inline script, so the reader knows that code did not run.
- Guided mode for beginners (`npm start`, `--interactive` / `-i`, `--lang en|ja`): asks 3 questions, runs the full audit with all reports, and explains the verdict in plain words.
- Beginner guides in English and Japanese (`docs/beginner-en.md`, `docs/beginner-ja.md`) that need no Git, and a Beginner / Pro entry choice at the top of both READMEs.
- Reports for 11 proofgauge offline tools, and a planted-fault control run, in `reports/`.
- Not published to npm.
