# Contributing

Thank you for helping. Bug reports, fixes and new test cases are welcome.

## Set up

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Run `npm run browsers` to download Chromium, unless Google Chrome or Edge is installed.

## Test

```sh
npm test
```

This builds the TypeScript code and runs the unit tests and the end-to-end tests. The end-to-end tests start the real command-line tool in headless Chromium. They do not need the internet: outside addresses use the reserved `.invalid` domain and are stopped before anything could leave the machine.

## Pull requests

- Keep changes small and explain what problem they solve.
- Add a test for a bug fix or a new check. Include both a case that should pass and a case that should fail when that makes sense.
- Do not mark a test as passing unless it was run.
- Keep the rules about verdicts: a timeout, a page that did not load, or a failed scenario must never become PASS.
- Reports must not contain request bodies, query strings, typed values, credentials or downloaded file contents. Add a test if you change what is recorded.
- Do not add telemetry, accounts, or paid or external AI services.
- Update `CHANGELOG.md` for user-visible changes.

## Reporting results

If you share a report, include the command, the scenario, and the SHA-256 of the audited file so others can reproduce it. Only audit apps you own or have permission to test.
