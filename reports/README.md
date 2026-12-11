# Real audit reports

These are real runs of offline-proof 0.1.0 on the published single-file releases of proofgauge's own offline tools. Nothing here is simulated.

- Date: 2026-12-12 (JST). Browser: Playwright Chromium 160.0.8195.19. OS: Linux x64. Node v24.22.3.
- Each tool was run with a scenario (operation steps) in [`scenarios/`](scenarios/), in a normal pass and an offline pass.
- The release files were unpacked into a local folder named `releases/`, and the scenarios were copied to `scenarios/`, so the recorded commands use relative paths. The release files themselves are not included here; each report records the SHA-256 of the audited file so the same file can be identified.
- The existing proofgauge repositories were not modified.

| Folder | Audited file | Verdict |
|---|---|---|
| [agent-noentry](agent-noentry/report.html) | agent-noentry v0.1.1, agent-noentry.html | PASS |
| [agent-noentry-guide](agent-noentry-guide/report.html) | agent-noentry v0.1.1, guide-ja.html | PASS |
| [shinkoku-note](shinkoku-note/report.html) | 申告ノート v0.5.2 | PASS (hub navigation only) |
| [shinkoku-note-save-download](shinkoku-note-save-download/report.html) | 申告ノート v0.5.2, save step waiting for a download | INCONCLUSIVE |
| [nenkin-note](nenkin-note/report.html) | 年金ノート v0.1.2 | PASS |
| [fukugyo-note](fukugyo-note/report.html) | 副業ノート v0.1.1 | PASS |
| [kojin-jigyo-note](kojin-jigyo-note/report.html) | 個人事業ノート v0.1.1 | PASS |
| [iryouhi-note](iryouhi-note/report.html) | 医療費ノート v0.1.3 | PASS |
| [nenmatsu-note](nenmatsu-note/report.html) | 年末調整ノート v0.1.3 | PASS |
| [okuyami-note](okuyami-note/report.html) | おくやみノート v0.1.0 | PASS |
| [meisai-note](meisai-note/report.html) | 明細ノート v0.3.0 | PASS |
| [toban](toban/report.html) | toban v0.2.1 | PASS |

Each folder has `report.json`, `report.md`, `report.html`, `badge.svg`, and screenshots of the page at the end of the normal and offline passes.

## 申告ノート and saving

The v0.5.2 申告ノート release file is a hub page that points to the other notebooks. In `shinkoku-note`, the scenario pressed 「ファイルに保存」 as a click; the click succeeded but no download started. In `shinkoku-note-save-download`, the same button was used as a download step, and no download arrived within 10 seconds in either pass, so the result is INCONCLUSIVE (exit code 2), not PASS. The save-to-file function of this file was therefore not verified. No outside communication was observed in either run.

## Planted-fault control

[`planted-control.txt`](planted-control.txt) is the output of [`scripts/planted-control.mjs`](../scripts/planted-control.mjs). Each release file was copied and one fault was planted per copy: a delayed `fetch`, an external stylesheet, or `navigator.sendBeacon`. The planted addresses use the reserved `.invalid` domain and never leave the machine. These runs observed startup only (no scenario).

- All 11 original files: PASS.
- The 9 tools that allow inline scripts: all 27 planted copies FAIL.
- agent-noentry and its guide: the planted external stylesheet fails, but the planted inline scripts are refused by the page's own hash-based Content Security Policy and never run, so those 4 copies stay PASS. The reports mark this with the note `CSP_BLOCKED_INLINE_SCRIPT`.
