# Working on active-md

Read [docs/DESIGN.md](docs/DESIGN.md) before making changes. Treat it as design intent, not proof that a feature exists. §0 defines Version 0.

## Hard rules

- **Safe for untrusted documents:**
  - no `eval` or `new Function`; document-authored code is limited to the scoped Sculta interpreter below;
  - no network calls, telemetry or third-party scripts, except the same-origin Sculta assets below;
  - every computation is bounded by the limits in DESIGN §4.10;
  - rendered output is sanitized for untrusted documents.
- **`@vchernoy/calc` stays pure:** no dependencies, no DOM, no Markdown, no LaTeX rendering. It must run in Node and in browsers.
- **The calc language is single assignment and define-before-use** (DESIGN §3). Don't add mutation, loops with reassignment or side effects.
- **Determinism:** no clock and no `Math.random` in evaluation. The same program and inputs give the same values.
- **Never log document text** or reader input.

## Playground Sculta exception (#496, #497)

The Playground may opt in at build time (`VITE_SCULTA=on`) to interpret document-authored
Sculta-Pipe scripts in the bounded, import-free Sculta WASM engine in a dedicated worker.
The viewer, pinned engine glue and WASM are bundled site assets loaded from the same origin.
This permits neither JavaScript evaluation of document content nor remote requests or telemetry.
It does not extend to the pure Calc packages or other hosts. See the Playground Sculta and CSP
sections of [docs/DESIGN.md](docs/DESIGN.md), including the worker's separate policy scope.

## Practice

- TypeScript and ESM. Small, reviewable changes; one PR per issue.
- Add meaningful Vitest coverage for every behavior you change. Parser and evaluator changes need tests for errors and source positions, not only for the success path.
- Before pushing, run lint, typecheck, tests and build once the scaffold exists.
- Keep `docs/` current: update DESIGN.md when behavior or syntax changes.
- Don't claim releases, npm publishing or consumer integration before they exist.

## Process

Follow TypeBridge's [CONTRIBUTING.md](https://github.com/vchernoy/typebridge/blob/main/CONTRIBUTING.md) for this repository too:

- issues first;
- independent review, with severities P0–P3;
- CI green before merge;
- squash merges.

Never merge a pull request unless the maintainer explicitly asks you to merge that PR.
