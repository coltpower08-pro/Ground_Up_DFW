// Shared launcher for the QA scripts: the Chrome already installed on this machine, driven by playwright-core.
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CANDIDATES = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);
export async function launch({ width = 1440, height = 900, headless = true } = {}) {
  const executablePath = CANDIDATES.find((p) => existsSync(p));
  if (!executablePath) throw new Error('No Chrome found. Set CHROME=/path/to/chrome.');
  const soft = process.env.SWIFTSHADER ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal'];
  const browser = await chromium.launch({ executablePath, headless, args: ['--ignore-gpu-blocklist', '--enable-gpu', ...soft, `--window-size=${width},${height}`] });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  return { browser, context };
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
