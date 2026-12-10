// Screenshot helper for build reviews. Usage: node tests/qa/shots.mjs <url> <name> [steps.js]
// Loads the game, starts a career, then runs an optional steps module: export default async ({ page, shot, sleep, ui }) => {}.
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { launch, sleep } from './browser.mjs';

const [url = 'http://localhost:4173', name = 'shot', stepsFile] = process.argv.slice(2);
const out = new URL('./out/', import.meta.url).pathname; mkdirSync(out, { recursive: true });
const { browser, context } = await launch({ width: +(process.env.W ?? 1440), height: +(process.env.H ?? 900) });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
await page.goto(url, { waitUntil: 'load', timeout: 60000 });
await page.getByText('Start a new game').waitFor({ timeout: 60000 });
const shot = async (n) => { const p = `${out}${name}-${n}.png`; await page.screenshot({ path: p }); console.log('shot', p); return p; };
/** Run a function against the live game inside the page: (game, engine, store, map) => result. */
const ui = (fn, arg) => page.evaluate(([src, a]) => { const st = window.__groundUp, S = window.__groundUpEngine; const r = (0, eval)(`(${src})`)(st.getState().game, S, st, window.__map3d, a); st.setState({ rev: st.getState().rev + 1 }); return r; }, [fn.toString(), arg]);
if (stepsFile) {
  const steps = (await import(pathToFileURL(stepsFile).href)).default;
  await steps({ page, shot, sleep, ui, context });
} else { await page.getByText('Start a new game').click(); await sleep(4000); await shot('start'); }
if (errors.length) console.log('CONSOLE ERRORS:', errors);
await browser.close();
