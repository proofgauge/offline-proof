# Changelog

All notable changes to offline-proof are listed here.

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
