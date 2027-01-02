import { readFileSync } from 'node:fs';
import { parseArguments, type DocumentsRequest, type ExplicitRequest } from './arguments.js';
import { checkExplicit, checkStandard } from './deadline.js';
import type { StandardResult } from './evaluate.js';
import { HELP } from './help.js';
import { parseModules } from './modules.js';
import { readInput, readJson, readMarkdown, withinLimit, type Read } from './read-input.js';
import { reportDocuments, reportError, reportExplicit, type Result } from './report.js';
import { parseScenarios } from './scenarios.js';

export { MAX_TIMEOUT_MS } from './arguments.js';
export { MAX_BYTES, readInput } from './read-input.js';
export type { Result } from './report.js';

function packageVersion(): string {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  return version;
}

/** One document after another; one that can't be read doesn't stop the others. */
async function checkDocuments({ files, strict, timeoutMs }: DocumentsRequest, read: Read, json: boolean): Promise<Result> {
  const results: { file: string; checked: StandardResult }[] = [];
  for (const file of files) {
    const input = await readMarkdown(file, read);
    results.push({ file, checked: 'error' in input ? input : await checkStandard(input.source, timeoutMs) });
  }
  return reportDocuments(results, strict, json);
}

/** Read and parse the JSON file of an option, if it is given; a string says what is wrong with it. */
async function load<T>(file: string | undefined, kind: 'Scenario' | 'Module', parse: (source: string) => T[] | string, read: Read): Promise<T[] | string | undefined> {
  if (file === undefined) return undefined;
  const input = await readJson(file, kind, read);
  return 'error' in input ? input.error : parse(input.source);
}

/** Explicit files opt into a single-document mode. The first input with a problem ends it. */
async function checkWithFiles({ file, scenarioFile, moduleFile, strict, timeoutMs }: ExplicitRequest, read: Read, json: boolean): Promise<Result> {
  const scenarios = await load(scenarioFile, 'Scenario', parseScenarios, read);
  if (typeof scenarios === 'string') return reportError(scenarios, json);
  const entries = await load(moduleFile, 'Module', parseModules, read);
  if (typeof entries === 'string') return reportError(entries, json);
  const text = await readMarkdown(file, read);
  const input = 'error' in text ? text : withinLimit(text.source, 'Markdown');
  if ('error' in input) return reportError(input.error, json);
  return reportExplicit(await checkExplicit({ source: input.source, entries, scenarios, strict }, timeoutMs), strict, json);
}

/** Runs the command with its arguments. `read` gives the text of one file. */
export async function run(args: string[], read: Read = readInput): Promise<Result> {
  const request = parseArguments(args);
  const json = args.includes('--json');
  switch (request.kind) {
    case 'help': return { code: 0, output: HELP };
    case 'version': return { code: 0, output: packageVersion() };
    case 'usage': return reportError(request.usage, json);
    case 'documents': return checkDocuments(request, read, json);
    case 'explicit': return checkWithFiles(request, read, json);
  }
}
