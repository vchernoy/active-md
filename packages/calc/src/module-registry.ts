import { createDatasetWriter } from './dataset-writer.js';
import { writeLibrary } from './library-writer.js';
import { createModuleWriter } from './module-writer.js';
import { parse } from './parser.js';
import { InvalidModule, ownValue } from './plain-data.js';
import { DEFAULT_LIMITS, type Diagnostic, type Limits } from './types.js';

/** Ordered, host-selected snapshots. Source is a module body, including its export list. */
export type ModuleEntry =
  | { name: string; kind: 'calc'; source: string }
  | { name: string; kind: 'value'; value: unknown };

export type PreparedModules =
  | { ok: true; blocks: readonly { readonly id: string; readonly text: string }[]; diagnostics: readonly Diagnostic[] }
  | { ok: false; diagnostics: readonly Diagnostic[] };

/**
 * Build isolated local modules for parse([...prepared.blocks, ...document], limits).
 * The host decides what to expose. No paths, resolvers or document-controlled I/O.
 */
export function prepareModules(entries: readonly ModuleEntry[], limits: Limits = DEFAULT_LIMITS): PreparedModules {
  const blocks: { id: string; text: string }[] = [];
  const out = createModuleWriter(limits.maxSourceLength);
  const writeDataset = createDatasetWriter(out, limits);
  // What an error names: the list, then each entry by its number until its name is known.
  let id = 'modules';
  try {
    if (!Array.isArray(entries) || entries.length > limits.maxDefinitions)
      throw new InvalidModule('expected a module list within the definition limit');
    for (let i = 0; i < entries.length; i++) {
      id = `module:#${i + 1}`;
      const entry = ownValue(entries, i);
      if (!entry || typeof entry !== 'object') throw new InvalidModule('expected a module entry');
      const name = out.checkName(ownValue(entry, 'name'));
      id = `module:${name}`;
      out.write(`module ${name} {\n`);
      const kind = ownValue(entry, 'kind');
      if (kind === 'calc') writeLibrary(ownValue(entry, 'source'), out);
      else if (kind === 'value') writeDataset(ownValue(entry, 'value'));
      else throw new InvalidModule('expected a calc or value module');
      out.write('\n}');
      blocks.push(Object.freeze({ id, text: out.take() }));
    }
  } catch (error) {
    const message = error instanceof InvalidModule ? error.message : 'invalid module snapshot';
    return { ok: false, diagnostics: [{ severity: 'error', message, span: { block: id, start: 0, end: 0, line: 1, column: 1 } }] };
  }
  // Share the parser's rules for names, shapes, dependencies, definitions and budgets.
  const { diagnostics } = parse(blocks, limits);
  return diagnostics.some(d => d.severity === 'error')
    ? { ok: false, diagnostics }
    : { ok: true, blocks: Object.freeze(blocks), diagnostics };
}
