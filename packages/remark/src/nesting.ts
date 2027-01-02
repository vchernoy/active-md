import type { Root } from 'mdast';
import type { Processor } from 'unified';
import { flattenNesting } from './flatten-nesting.js';
import type { Extension } from './micromark-constructs.js';
import { guardedExtensions } from './nesting-extensions.js';
import { TooDeep } from './nesting-limit.js';

export { MARKDOWN_TOO_DEEP, MAX_MARKDOWN_DEPTH } from './nesting-limit.js';

/** Runs `parse` with other extensions in the processor's data. They stand there for this parse only: a copy of it copies its data. */
function withExtensions<T>(processor: Processor, tooDeep: TooDeep, source: string, parse: () => T): T {
  const data = processor.data() as { micromarkExtensions?: Extension[]; fromMarkdownExtensions?: unknown[] };
  const { micromarkExtensions = [], fromMarkdownExtensions = [] } = data;
  data.micromarkExtensions = guardedExtensions(micromarkExtensions, tooDeep);
  // First: the transforms of other extensions (GFM's links) recurse into the tree.
  data.fromMarkdownExtensions = [{ transforms: [(tree: Root) => flattenNesting(tree, source, tooDeep)] }, ...fromMarkdownExtensions];
  try { return parse(); } finally { Object.assign(data, { micromarkExtensions, fromMarkdownExtensions }); }
}

/**
 * Makes the parser of `processor` stop at `MAX_MARKDOWN_DEPTH`, for any extensions it has by the first parse.
 * Containers are refused while they are read (`guardedExtensions`). Nesting inside a line is flattened in the tree
 * (`flattenNesting`), before anything recurses into it.
 */
export function limitNesting(processor: Processor): void {
  const parse = processor.parser;
  if (!parse) return;
  processor.parser = (source, file) => {
    const tooDeep = new TooDeep();
    const tree = withExtensions(processor, tooDeep, source, () => parse(source, file));
    tooDeep.report(file);
    return tree;
  };
}
