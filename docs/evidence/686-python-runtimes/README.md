# Reproduce #686 browser runtime study

These are research fixtures, not a production Python runner. Read [the findings](../686-python-runtime.md) first. Do not expose the loopback server publicly or execute untrusted code with these harnesses. The generic JS bridge, worker resource limits and origin security remain unresolved.

Copy this directory into an isolated temporary workspace. With authorized access only, place the exact benchmark corpus checkout (commit `84a0519e5c84adaa3e846280e811315d0fce6cd6`, repository named in #686) at `corpus/`. Do not publish that checkout, generated `cases.json`, `result-*.json`, or raw logs: they can contain private source and test data.

Tested with CPython 3.12.16 and these optional packages:

```sh
python -m pip install Pillow==13.0.0 cryptography==50.0.0 openpyxl==3.1.5 et_xmlfile==2.0.0
python corpus/tools/examples.py check
python capture_runtime_cases.py corpus
npm install --no-audit --no-fund pyodide@314.0.8 @micropython/micropython-webassembly-pyscript@1.29.0-6 playwright@1.66.1
npx playwright install chromium
```

The capture runs the original offline fixtures and selects the first successful case for each example. The original mocked screenshot test may occasionally collide due to its uncontrolled wall clock; rerun if that specific fixture fails. The fixture does not invoke real host GUI/network services.

Use these harness modes for base-runtime measurements before installing optional wheels:

```sh
node harness.mjs probe
node harness.mjs compile
node harness.mjs cases
node harness.mjs microcases
node harness.mjs clock
node harness.mjs warm
node harness.mjs memory
node harness.mjs isolation
node harness.mjs bridge
node harness.mjs bound
node harness.mjs trace
python trace-demo.py
node harness.mjs replay
```

A Chromium installation via the independently packaged `@sparticuz/chromium@158.0.1` was used in the observed environment after the normal browser downloader was unavailable. If using that installation, install the package and prefix harness invocations with `USE_SPARTICUZ=1`. The optional PLAYWRIGHT_ENTRY and CHROMIUM_ENTRY variables allow explicit module paths in a disposable local setup.

Optional wheel setup is an explicit online setup step, separate from offline runtime execution:

```sh
python prepare_wheels.py
python -m pip download --only-binary=:all: --no-deps -d node_modules/pyodide openpyxl==3.1.5 et_xmlfile==2.0.0
```

Official Pyodide wheels are checked against the pinned package lock. Verify the additionally downloaded pure wheels:

- et_xmlfile: SHA-256 `7a91720bc756843502c3b7504c77b8fe44217c85c537d85037f0f536151b2caa`
- openpyxl: SHA-256 `5282c12b107bffeef825f4617dc029afaf41d0ea60823bbb665ef3079dc79de2`

```sh
node harness.mjs packages
node harness.mjs importProbe
WHEELS=1 node harness.mjs smoke
WHEELS=1 FIX_CLOCK=1 node harness.mjs smoke
```

The last run explicitly adjusts only the screenshot mock clock, not any example source. The actual first smoke result and fixture-adjusted result are separate evidence. MicroPython was not run through the CPython-dependent original whole smoke suite; compile/direct/import results are distinct. Startup numbers, timings and memory observations are environment-specific; repeat to characterize your own machine. Generated reports contain private data and must remain local.

The trace source and recorded replay are original synthetic examples. The replay displays recorded events, not arbitrary execution. No production dependencies, renderer integration, service access or user-code execution is proposed by this evidence.
