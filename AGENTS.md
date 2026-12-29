# Working on active-md

Read [docs/DESIGN.md](docs/DESIGN.md) before making changes. Treat it as design intent, not proof that a feature exists. §0 defines Version 0.

## Hard rules

- **Safe for untrusted documents:**
  - no `eval`, `new Function` or dynamic code from document content;
  - no network calls, telemetry or third-party scripts;
  - every computation is bounded by the limits in DESIGN §4.10;
  - rendered output is sanitized for untrusted documents.
- **`@vchernoy/calc` stays pure:** no dependencies, no DOM, no Markdown, no LaTeX rendering. It must run in Node and in browsers.
- **The calc language is single assignment and define-before-use** (DESIGN §3). Don't add mutation, loops with reassignment or side effects.
- **Determinism:** no clock and no `Math.random` in evaluation. The same program and inputs give the same values.
- **Never log document text** or reader input.

## Practice

- TypeScript and ESM. Small, reviewable changes; one PR per issue.
- Add meaningful Vitest coverage for every behavior you change. Parser and evaluator changes need tests for errors and source positions, not only for the success path.
- Before pushing, run `npm run typecheck`, `npm test` and `npm run build`, as CI does. For browser changes also run `npm run test:e2e`.
- Keep `docs/` current: update DESIGN.md when behavior or syntax changes.
- Claim a release or an integration only after it is published or merged. Describe unreleased work under "Unreleased" in CHANGELOG.md.

## Docs to update

Syntax is described in several places. When you add or change a directive, attribute or Calc feature, check each one:

- `README.md`, `docs/CALC.md` and `docs/CONTROLS.md` (syntax), `docs/DESIGN.md` (rules and limits).
- `CHANGELOG.md`: an entry under "Unreleased".
- `examples/`: a new example must be listed in `examples/README.md` and render with no errors or warnings (`packages/remark/test/examples.test.ts`).
- `apps/playground/public/llms.txt` and `skills/activemd/SKILL.md`. The examples listed in llms.txt are inlined into llms-full.txt, which must stay under 96 KiB (`apps/playground/test/llms-full.test.ts`).
- Run `npm run check -- file.md` on every new or changed sample (it takes several files), and `npm run release:check` when you bump the version.
- `packages/cli/README.md`: the `activemd` command behind `npm run check`. Authors outside this repository run it as `npx @vchernoy/activemd check page.md` (since 0.38.0). npm shows this file with the package.

## Process

Follow TypeBridge's [CONTRIBUTING.md](https://github.com/vchernoy/typebridge/blob/main/CONTRIBUTING.md) for this repository too:

- issues first;
- independent review, with severities P0–P3;
- CI green before merge;
- squash merges.

Merge a pull request once its checks are green and an independent review has passed. If it conflicts with `main`, resolve the conflicts first and wait for the checks again. This is the maintainer's standing rule for this repository, so a PR on this path needs no separate request to merge. It replaces what CONTRIBUTING.md says about who merges.
