// Live smoke test: the title screen loads with no console errors, the 3D map draws, and the cold-cache
// first load stays under budget. Usage: node tests/qa/live-smoke.mjs [url]
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './browser.mjs';

const URL_ = process.argv[2] ?? 'https://ground-up-dfw.web.app';
const BUDGET_MB = 15;
const out = new URL('./out/', import.meta.url).pathname; mkdirSync(out, { recursive: true });

const { browser, context } = await launch({ width: 1440, height: 900 });
const page = await context.newPage();
const errors = [], failed = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('requestfailed', (r) => failed.push(`${r.url()} (${r.failure()?.errorText})`));

// transferred bytes, from the network layer (compressed size on the wire), cold cache
const cdp = await context.newCDPSession(page);
await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
let bytes = 0, requests = 0; const byType = {}, urlOf = new Map(), biggest = [];
cdp.on('Network.responseReceived', (e) => urlOf.set(e.requestId, { url: e.response.url, type: e.type }));
cdp.on('Network.loadingFinished', (e) => {
  bytes += e.encodedDataLength; requests++;
  const r = urlOf.get(e.requestId); if (!r) return;
  byType[r.type] = (byType[r.type] ?? 0) + e.encodedDataLength; biggest.push([e.encodedDataLength, r.url]);
});

const t0 = Date.now();
await page.goto(URL_, { waitUntil: 'load', timeout: 60000 });
await page.getByText('Start a new game').waitFor({ timeout: 30000 });
const titleMs = Date.now() - t0;
// the model kit and sign-in load in the background after the title is up; give them time to finish
await sleep(9000);
const firstLoad = { bytes, requests, byType: { ...byType } };

const title = await page.evaluate(() => document.querySelector('h1')?.textContent ?? '');
// is the 3D map really drawing? read its own status, then look at the pixels
const map = await page.evaluate(() => {
  const m = window.__map3d, cv = document.querySelector('canvas');
  return { has3d: !!m, quality: m?.quality?.() ?? null, perf: m?.perf?.() ?? null, size: cv ? [cv.width, cv.height] : null, webgl: !!document.createElement('canvas').getContext('webgl2') };
});
await page.screenshot({ path: `${out}live-title.png` });
await page.getByText('Start a new game').click();
await sleep(6000);
const perf = await page.evaluate(() => window.__map3d?.perf?.() ?? null);
const shot = await page.screenshot({ path: `${out}live-map.png` });
// a drawn map has thousands of distinct colours; a blank or failed canvas has a handful
const colours = await page.evaluate(async (b64) => {
  const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
  const c = document.createElement('canvas'); c.width = 360; c.height = 225; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 360, 225);
  const d = x.getImageData(0, 0, 360, 225).data, set = new Set();
  for (let i = 0; i < d.length; i += 4) set.add((d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | (d[i + 2] >> 3));
  return set.size;
}, shot.toString('base64'));

await browser.close();
const mb = (n) => (n / 1048576).toFixed(2);
biggest.sort((a, b) => b[0] - a[0]);
const report = {
  url: URL_, title: title.trim(), titleMs,
  firstLoadMB: +mb(firstLoad.bytes), requests: firstLoad.requests,
  byTypeMB: Object.fromEntries(Object.entries(firstLoad.byType).map(([k, v]) => [k, +mb(v)])),
  biggest: biggest.slice(0, 6).map(([n, u]) => `${mb(n)} MB  ${u.replace(URL_, '')}`),
  map: { ...map, perfInGame: perf, distinctColours: colours },
  consoleErrors: errors, failedRequests: failed,
};
console.log(JSON.stringify(report, null, 2));
const problems = [];
if (!/GROUND UP/i.test(report.title)) problems.push('title screen did not load');
if (errors.length) problems.push(`${errors.length} console error(s)`);
if (!map.has3d) problems.push('3D map did not start');
if (colours < 400) problems.push(`map looks blank (${colours} distinct colours)`);
if (firstLoad.bytes > BUDGET_MB * 1048576) problems.push(`first load ${mb(firstLoad.bytes)} MB is over the ${BUDGET_MB} MB budget`);
console.log(problems.length ? `FAIL: ${problems.join('; ')}` : `PASS: title up in ${titleMs} ms, first load ${mb(firstLoad.bytes)} MB over ${firstLoad.requests} requests, 3D map drawing`);
process.exit(problems.length ? 1 : 0);
