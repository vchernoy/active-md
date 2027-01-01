import { parse, type ArrayNormalizer, type Limits, type Program } from '@vchernoy/calc';
import type { VFile } from 'vfile';
import type { CalcBlock } from './calc-blocks.js';
import { controlName, isSelection } from './control-nodes.js';
import type { Directive } from './directive-context.js';
import { normalizeSelection } from './selection.js';

export type DocumentProgramContext = {
  file: VFile;
  /** The blocks of the host's modules, then those of the page. */
  blocks: readonly CalcBlock[];
  /** The module that a block comes from, by the block's ID. */
  modules: ReadonlyMap<string, string>;
  controls: readonly Directive[];
  options: { limits?: Limits; locale?: string };
};

/**
 * Parses all the Calc of a document as one program. An array input that has a selection control holds a set, and that
 * applies from the first formula on, even if the control comes later. `selections` are the names of those inputs: they
 * stay sets on the page, even if no control for them could be rendered.
 */
export function parseDocument({ file, blocks, modules, controls, options }: DocumentProgramContext): { program: Program; selections: string[] } {
  const bindings = new Map<string, ArrayNormalizer>(controls.filter(isSelection).map(node => [controlName(node, file), normalizeSelection]));
  const sources = blocks.map(block => {
    const module = modules.get(block.id);
    return module === undefined ? block : { ...block, module };
  });
  const program = parse(sources, options.limits, bindings, options.locale);
  return { program, selections: [...bindings.keys()].filter(name => program.names.get(name)?.kind === 'array') };
}
