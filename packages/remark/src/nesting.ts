import type { Root } from 'mdast';
import type { Processor } from 'unified';
import { flattenNesting } from './flatten-nesting.js';
import type { Extension } from './micromark-constructs.js';
import { guardedExtensions } from './nesting-extensions.js';
import { TooDeep } from './nesting-limit.js';

export { MARKDOWN_TOO_DEEP, MAX_MARKDOWN_DEPTH } from './nesting-limit.js';

type Extensions = { micromarkExtensions: Extension[]; fromMarkdownExtensions: unknown[] };

function guard({ micromarkExtensions, fromMarkdownExtensions }: Extensions, source: string, tooDeep: TooDeep): Extensions {
  return {
    micromarkExtensions: guardedExtensions(micromarkExtensions, tooDeep),
    // First: the transforms of other extensions (GFM's links) recurse into the tree.
    fromMarkdownExtensions: [{ transforms: [(tree: Root) => flattenNesting(tree, source, tooDeep)] }, ...fromMarkdownExtensions],
  };
}

/**
 * Makes the parser of `processor` stop at `MAX_MARKDOWN_DEPTH`, for any extensions it has by the first parse.
 * Containers are refused while they are read (`guardedExtensions`). Nesting inside a line is flattened in the tree
 * (`flattenNesting`), before anything recurses into it.
 */
export function limitNesting(processor: Processor): void {
  const parse = processor.parser;
  if (!parse) return;
  /** The extensions that are guarded while a parse runs. An extension can start another parse in it, which guards the same ones. */
  let guarded: Extensions | undefined;
  processor.parser = (source, file) => {
    const tooDeep = new TooDeep();
    // The guards stand in the processor's data for this parse only: a copy of the processor copies its data.
    const data = processor.data() as Partial<Extensions>, outer = guarded;
    const before = { micromarkExtensions: data.micromarkExtensions ?? [], fromMarkdownExtensions: data.fromMarkdownExtensions ?? [] };
    try {
      guarded ??= before;
      Object.assign(data, guard(guarded, source, tooDeep));
      const tree = parse(source, file);
      tooDeep.report(file);
      return tree;
    } finally {
      Object.assign(data, before);
      guarded = outer;
    }
  };
}
