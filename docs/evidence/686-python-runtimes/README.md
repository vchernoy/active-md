# Reproduce #686 synthetic browser runtime probes

Research only, not a production runner. Read [the findings](../686-python-runtime.md). Do not expose the loopback server publicly or execute untrusted code. The generic JS bridge, worker resource limits and origin security remain unresolved.

Copy this directory into an isolated temporary workspace. The public harness requires no private source, fixtures, test methods or corpus checkout. Aggregate private compatibility measurements in the report are not reproduced by this synthetic harness.

```sh
npm install --no-audit --no-fund pyodide@314.0.8 @micropython/micropython-webassembly-pyscript@1.29.0-6 playwright@1.66.1
npx playwright install chromium
node harness.mjs probe
node harness.mjs warm
node harness.mjs memory
node harness.mjs isolation
node harness.mjs bridge
node harness.mjs bound
node harness.mjs trace
python trace-demo.py
node harness.mjs replay
```

A Chromium installation via independently packaged `@sparticuz/chromium@158.0.1` was used when the normal downloader was unavailable. Install it and prefix harness invocations with `USE_SPARTICUZ=1` if needed. Optional PLAYWRIGHT_ENTRY and CHROMIUM_ENTRY variables allow explicit module paths.

Startup timings and memory observations are environment-specific. The source and recorded replay are original synthetic examples. The replay displays recorded events, not arbitrary execution. No production dependencies or service access.
