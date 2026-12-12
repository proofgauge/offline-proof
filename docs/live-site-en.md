# Live website check (`--url`, "canary watch")

New in offline-proof 0.2.0.

**What it answers:** "This website says it runs in my browser and never uploads my text or files. Is that true?"

**Who it is for:** anyone who wants to check a converter, formatter, PDF tool, image tool or AI-free "local" tool on the web *before* pasting real data into it, and site owners who want to prove their own claim.

## Start in 3 steps

1. Install offline-proof as in the [README](../README.md) or the [beginner guide](beginner-en.md) (download, unzip, `npm install`).
2. Try the safe practice run first. It needs no internet: `node dist/cli.js --demo`
3. Check a site you own or may test: `node dist/cli.js --url https://example.com/tool`, then open `offline-proof-report/report.html`.

Prefer questions? Run `npm start` and paste the website address at step 1.

## How it works, in plain words

- A **canary** is a made-up test sentence (and, for file tools, a tiny made-up test file) with a random code in it, such as `opc-k3x9…`. It contains no real data. If that code shows up in anything the page sends, the page sent what you typed.
- **Phase A, page load (information only).** Every website loads its own files, fonts and scripts. offline-proof lists them but they do not decide the result. It also watches a few quiet seconds to learn the page's normal background traffic.
- **Phase B, after the test data is entered (this decides the result).** offline-proof types the canary into the main text box (or picks the test file), presses at most one safe-looking button such as "Convert" (never "Delete", "Buy", "Sign in" …), and simulates leaving the page. It searches every request, header, WebSocket message (a live two-way connection) and beacon (a small "fire and forget" request) for the canary, also when it is base64, hex, URL-encoded, JSON, gzip/brotli-compressed, or only a hash (a fingerprint) of it.
- **Nothing is actually sent (default `--forward hold`).** Requests in Phase B that could carry data are stopped inside the browser. The test still sees exactly what the page *tried* to send. `--forward live` lets them go; use it only on your own site.

## Results

| Result | Exit code | Meaning |
|---|---|---|
| NO_CANARY_LEAK | 0 | The test data was not found in anything sent, and nothing else was sent after typing. Covers only what was tried. |
| CANARY_LEAKED | 1 | The test data (or a hash of it) was found in something the page tried to send. |
| INCONCLUSIVE | 2 | The check could not be done properly: no text box, a login or robot check, the page did not react, a service worker may send on its own, and so on. Never a pass. |
| (usage / refused) | 3 | Wrong option, or a refused address (private network, cloud metadata). |
| POST_INPUT_NETWORK_ACTIVITY | 4 (1 with `--strict`) | The test data was not found, but the page sent something after typing (often analytics, sometimes encrypted data). Check the listed requests. |

## When the automatic way is not enough

- **Your own steps:** `--scenario steps.json` with `{{canary}}` (or `{{canary:json}}`) as a value and `{{canaryFile}}` (or `{{canaryFile:png}}`) as a file. See [scenario.md](scenario.md).
- **A person does the steps:** `--assist` opens a visible browser. You log in, paste the shown test sentence, click, and press Enter in the terminal. Useful for logins and robot checks (CAPTCHAs). Needs a screen.
- **Choose things yourself:** `--selector`, `--file-selector`, `--click`, `--submit-key Enter`, `--no-auto-click`, `--canary text|file|both`, `--canary-format json`.
- **Your own test file:** `--file-canary my-test.pdf`. Use only a made-up file, never a real document.

## What this test cannot see

- Encrypted or custom-encoded data. It is reported as "check needed" (exit 4), never as clean.
- What a server does later, and server-to-server forwarding.
- A service worker's own requests (a service worker is a background script some sites install). Service workers are blocked by default; with `--service-workers allow` an active one makes the result INCONCLUSIVE unless a leak was seen.
- Code paths that were not tried: other buttons, settings, logged-in states, A/B tests, later visits, delayed timers.
- Anything outside the page (browser extensions, the operating system).

The full list is in every report.

## Rules

- Only test websites you own or have permission to test.
- Only the synthetic test data offline-proof generates is used. Do not use real data with `--file-canary`.
- Private-network and cloud-metadata addresses (10.x, 192.168.x, 169.254.169.254 …) are refused unless you add `--allow-private` for your own machines.
- Reports contain the made-up test codes and test-file hashes so others can re-check the result. They never contain request bodies, query values or anything you typed yourself.

The single disclaimer is in the [README](../README.md#disclaimer).
