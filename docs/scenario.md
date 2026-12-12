# Scenario files

A scenario is a JSON file that tells offline-proof which buttons to press and what to type, so the check covers more than page startup.

```sh
node dist/cli.js ./index.html --scenario scenario.json
```

```json
{
  "name": "Open the sample and save",
  "settleMs": 800,
  "steps": [
    { "action": "click", "selector": "#demo", "label": "open sample" },
    { "action": "fill", "selector": "#name", "value": "sample" },
    { "action": "download", "selector": "#save", "expect": { "filename": "*.json", "minBytes": 10 } }
  ]
}
```

- `name`: shown in the report.
- `settleMs`: how long to keep watching after each step, in milliseconds. Optional.
- `label`: a short description shown in the report. Optional. Do not put private values in it.

## Actions

| action | fields | what it does |
|---|---|---|
| `click`, `dblclick`, `hover`, `check`, `uncheck` | `selector` | mouse actions on the element |
| `fill` | `selector`, `value` | types into a field. The value is never written to the report |
| `select` | `selector`, `value` | chooses an option |
| `press` | `key`, optional `selector` | presses a key, for example `"Enter"` |
| `upload` | `selector`, `file` | picks a file for a file input. Paths are relative to the scenario file |
| `wait` | `ms` | waits, 0 to 600000 ms |
| `waitFor` | `selector`, optional `state` | waits for `visible`, `hidden`, `attached` or `detached` |
| `expectVisible` | `selector` | fails the step if the element is not visible |
| `expectText` | `selector`, `contains` | fails the step if the text is missing |
| `navigate` | `path` | opens another page inside the target. External URLs are refused |
| `reload` | – | reloads the page |
| `download` | `selector`, optional `expect` | clicks and waits for a file download |

`expect` for downloads can have `filename` (a simple pattern where `*` matches anything, such as `"*.csv"`), `minBytes`, and `contains` (strings that must be in the file). The file is checked locally; its contents are never written to the report.

Any step can set `timeoutMs`.

`selector` uses Playwright selectors, for example `#save`, `button[data-act=savejson]`, or `button:has-text("保存")`.

## How failures are judged

- A step that works normally but fails offline: FAIL.
- A step that fails in both runs: INCONCLUSIVE, because the scenario may not match the app. It is never a pass.
- If a download does not start, the download step times out and the run is INCONCLUSIVE.

Real examples used for the proofgauge tools are in [`reports/scenarios/`](../reports/scenarios/).

## Live website mode (`--url`): canary placeholders

In [`--url` mode](live-site-en.md), a scenario can use the generated test data instead of fixed values:

- `"value": "{{canary}}"` in a `fill` step types the made-up test sentence (`{{canary:json}}`, `{{canary:csv}}` and the other formats choose its shape).
- `"file": "{{canaryFile}}"` in an `upload` step picks a tiny made-up test file (`{{canaryFile:png}}`, `:pdf`, `:csv`, `:json`, `:txt`).

The scenario must use at least one of these, because offline-proof can only watch for test data it generated itself.

```json
{
  "name": "Paste the test sentence and convert",
  "steps": [
    { "action": "fill", "selector": "#input", "value": "{{canary}}" },
    { "action": "click", "selector": "#convert" }
  ]
}
```

The judgement of a `--url` run uses the canary results above, not the normal/offline comparison of local checks.
