# offline-proof: beginner guide

**What it does.** You have a web page (an `.html` file) that says "works offline" or "your data never leaves this computer". offline-proof opens it in a real browser, once normally and once with the network switched off, and tells you whether it tried to reach anything outside. You get a report you can read and share.

**Who it is for.** Anyone who made, received or wants to double-check such a page. You do **not** need to know programming, and you do **not** need Git.

**Time needed.** About 10 minutes the first time, about 30 seconds after that.

Prefer the short expert version? See the "Pro / CI" track in the [README](../README.md). Japanese version of this guide: [beginner-ja.md](beginner-ja.md).

## Words used in this guide

| Word | Meaning |
|---|---|
| **Terminal** | A window where you type a command and press Enter. It is called "Command Prompt" or "PowerShell" on Windows and "Terminal" on a Mac. |
| **Node.js** | A free program that lets your computer run tools like this one. You install it once. |
| **npm** | A helper that comes with Node.js. It downloads the small parts a tool needs. |
| **Chromium** | The free browser that Google Chrome and Microsoft Edge are built on. offline-proof uses it to open your page. |
| **Folder path** | The "address" of a file on your computer, such as `C:\Users\me\Desktop\index.html`. |

## Step 1. Install Node.js (once)

1. Go to <https://nodejs.org/> and download the version marked **LTS** (version 20 or newer).
2. Run the installer and keep clicking "Next" with the default choices.
3. To check it worked, open a Terminal (see Step 3) and type `node --version`, then press Enter. You should see a number such as `v22.x.x`. Any number 20 or higher is fine.

## Step 2. Download offline-proof (no Git needed)

1. Open <https://github.com/proofgauge/offline-proof>.
2. Click the green **Code** button, then **Download ZIP**.
3. Unzip it (Windows: right-click the file, **Extract All**. Mac: double-click the file). You get a folder named `offline-proof-main`. Put it somewhere easy, such as your Desktop.

## Step 3. Open a Terminal in that folder

- **Windows:** open the `offline-proof-main` folder in File Explorer. Click the address bar at the top, type `powershell`, and press Enter. A blue window opens, already inside the folder.
- **Mac:** open the **Terminal** app (press Command + Space, type "Terminal", press Enter). Type `cd ` (the letters c, d and one space), then **drag the `offline-proof-main` folder into the window** and press Enter.

## Step 4. Set up (once)

In the Terminal, type this and press Enter. It takes a minute or two.

```sh
npm install
```

Then, **only if you do not have Google Chrome or Microsoft Edge installed**, also run:

```sh
npm run browsers
```

(This downloads Chromium. If Chrome or Edge is installed, offline-proof finds and uses it, so you can skip this.)

## Step 5. Check your page

```sh
npm start
```

offline-proof asks a few questions. Press Enter to accept the answer shown in [brackets].

1. **Language?** Type `1` for English or `2` for Japanese, then Enter.
2. **Which file?** Drag your `.html` file into the Terminal window (or paste its path) and press Enter. Quotes around the path are fine; they are removed for you.
3. **Scenario file?** Press Enter to skip. (A scenario is an optional list of buttons to click. You can add one later.)
4. **Where to save the report?** Press Enter to use `offline-proof-report` inside this folder.

Wait a few seconds. offline-proof prints the result in plain words and the exact location of the report.

**Checking a live website instead (new in 0.2.0).** At question 2, paste the website's address (for example `https://example.com/tool`) instead of a file. offline-proof asks whether you own the site or have permission to test it (type `y`), and where to save the report. It then types a made-up test sentence into the page and watches whether the page sends it anywhere. Nothing real is used, and nothing is actually sent. Type `demo` at question 2 to try it safely first. More: [live-site-en.md](live-site-en.md).

## Step 6. Read the result

Open the file `offline-proof-report/report.html` by double-clicking it. It opens in your browser.

| Result | What it means | What to do |
|---|---|---|
| **PASS** | In this check, the page did not try to reach anything outside, and it still worked offline. | Good. Remember it covers only what was tried (see the limits below). |
| **FAIL** | The page tried to reach something outside, needs a file from the internet (a font or script, for example), or broke without a network. | Open the report. It lists exactly which address or file caused it. Fix it, then run again. |
| **INCONCLUSIVE** | The check could not be finished (for example, it timed out). **This is not a pass.** | Open the report to see why. Try again, or check that the file path is right. |

The report also shows the file's **SHA-256** (a fingerprint that changes if even one byte of the file changes), the browser version, what was not checked, and the exact conditions. That is what lets someone else repeat your check.

## What a PASS does not mean

- It does not prove the page can never reach the network. It only covers what was observed in this run.
- It does not look at your browser itself, extensions or the operating system.
- "No network traffic" is not the same as "no data can leave". A downloaded file or the clipboard can still carry data.

## If something goes wrong

| Message or problem | Try this |
|---|---|
| `'npm' is not recognized` or `command not found: npm` | Node.js is not installed yet, or the Terminal was opened before installing it. Install Node.js, then open a new Terminal. |
| "Cannot find: ..." | The path is wrong. Drag the file into the window again instead of typing it. |
| "no browser found" or a message about Chromium | Run `npm run browsers`, then try again. |
| The window shows a result with exit code 3 | A setting was wrong. Read the line above the result. |

Only check pages you own or have permission to test.

## Next steps

- Want to click through buttons, type sample input and check file output? See [scenario.md](scenario.md).
- Want to check a live website that says it never uploads your data? See [live-site-en.md](live-site-en.md).
- Want to run the check automatically on every change? See "Use in CI" in the [README](../README.md).
