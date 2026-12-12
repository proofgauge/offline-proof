# Security policy

## Supported versions

Only the latest release receives fixes.

## Reporting a problem

Please do not open a public issue for a security problem. Use GitHub's private vulnerability reporting on the repository ("Security" tab, "Report a vulnerability") if it is available. If it is not available, open an issue that only asks for a private contact, without details.

Please include the offline-proof version, your operating system, the command you ran, and steps to reproduce. Do not include real secrets, API keys, passwords or personal data. Use fake values instead.

## Scope and expectations

- offline-proof opens the target in a browser. By default, requests to anything outside the target are answered or stopped locally and do not leave your machine. `--online live` turns this off for the normal pass; use it only for your own app.
- Only audit apps you own or have permission to test.
- `--url` mode (0.2.0) uses only synthetic test data. By default (`--forward hold`) requests that could carry it after input are stopped inside the browser. Private-network, link-local and cloud-metadata addresses are refused unless `--allow-private` is given. If you find a way to make offline-proof send real data, reach a private address without `--allow-private`, or press a destructive button, please report it.
- Reports are designed not to contain request bodies, query strings, typed values or downloaded file contents. If you find a case where they do, please report it.
- A PASS means no outside attempt was observed in that run. It is not a security guarantee.
