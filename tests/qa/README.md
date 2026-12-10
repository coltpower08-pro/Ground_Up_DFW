# QA scripts

Browser checks run by hand with `playwright-core` and the Chrome already on this machine. They are not part of
`npm test` (vitest only picks up `tests/*.test.ts`).

```
node tests/qa/live-smoke.mjs                  # the live site: loads clean, 3D map draws, first-load size
node tests/qa/live-smoke.mjs http://localhost:4173   # the same checks against `npm run preview`
node tests/qa/shots.mjs <url> <out-dir>       # screenshots used for each build's review
```

Set `CHROME=/path/to/chrome` to use a different browser. On a machine without a GPU add `SWIFTSHADER=1`.
