#!/usr/bin/env node
// Renders a generated report.html in headless Chromium and saves a PNG for the README.
// Usage: node scripts/shot-report.mjs <report.html> <out.png> [width]
import { chromium } from 'playwright-core';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [input, out, width] = process.argv.slice(2);
if (!input || !out) { console.error('Usage: node scripts/shot-report.mjs <report.html> <out.png> [width]'); process.exit(3); }
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: Number(width) || 1100, height: 1400 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(path.resolve(input)).href, { waitUntil: 'load' });
await page.screenshot({ path: out, fullPage: false });
await browser.close();
console.log('saved ' + out);
