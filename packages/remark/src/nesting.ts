import type { Nodes, Parent, Root, Text } from 'mdast';
import type { Processor } from 'unified';
import type { VFile } from 'vfile';

/**
 * The deepest Markdown nesting that is parsed (#670): quotes, list items, footnotes, `:::` containers, emphasis, links
 * and directive labels, counted together from the page down. The parser and the tree walks after it have no limit of
 * their own: lists overflowed the stack at about 800 levels in Node and 400 on half the stack, and the time grew with
 * the square of the depth. Each level of `:::` or of a quote also costs a pass over the lines in it, so this is less than
 * the 100 of formulas. Real documents rarely nest more than 10 levels; 50 of them need a tenth of Node's stack.
 */
export const MAX_MARKDOWN_DEPTH = 50;

/** The positioned message for Markdown deeper than {@link MAX_MARKDOWN_DEPTH}, reported once per document. */
export const MARKDOWN_TOO_DEEP = `Markdown nests more than ${MAX_MARKDOWN_DEPTH} levels deep; the markers from here on are shown as text`;

type Point = { line: number; column: number; offset: number };

/* The parts of micromark's extension interface used here. */
type State = (code: number | null) => State | undefined;
type Tokenize = (this: Context, effects: Effects, ok: State, nok: State) => State;
type Construct = { name?: string; tokenize: Tokenize; continuation?: Construct; concrete?: boolean };
type Constructs = Record<string, Construct | Construct[] | undefined>;
type Try = (constructs: Constructs | Construct, ok: State, nok: State) => State;
type Effects = { attempt: Try; check: Try };
type Parser = { constructs: { document: Constructs } };
type Context = { now: () => Point; parser: Parser; interrupt?: boolean | undefined };
type Extension = { document?: Constructs; flow?: Constructs };

/** What the source lines of one parse are nested in. */
type Line = {
  /** Levels outside the innermost `:::` container that holds the line. */
  outer: number;
  /** Quotes, list items and footnotes of that container which the line continues or starts. */
  own: number;
  /** Where the last of them started: the parser first checks for one, then reads it again. */
  last?: number;
  /** The `*` or `-` of which the rest of the line is not a thematic break (`* * *`). */
  noBreak?: number;
};

const COLON = 58;
/** Characters that can start a container: `*`, `+`, `-`, digits, `>` and `[` (a footnote). */
const CONTAINER_CODES = [42, 43, 45, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 62, 91];
/** Parents inside a line of text. Paragraphs, headings and table cells hold them, but add no level of their own. */
const INLINE = new Set(['emphasis', 'strong', 'delete', 'link', 'linkReference', 'textDirective']);
const CONTAINERS = new Set(['blockquote', 'listItem', 'footnoteDefinition', 'containerDirective', 'leafDirective']);

/**
 * Makes the parser of `processor` stop at {@link MAX_MARKDOWN_DEPTH}, for any extensions it has by the first parse.
 * Containers are refused while they are read, where the parser knows what is a marker and what is code or text, so
 * nothing is guessed from the source. Nesting inside a line is flattened in the tree, before anything recurses into it.
 */
export function limitNesting(processor: Processor): void {
  const parse = processor.parser;
  if (!parse) return;
  /** The first place that was too deep, in the parse that is running. */
  let refused: Point | undefined;
  let source = '';
  const refuse = (at: Point): void => {
    if (!refused || at.offset < refused.offset) refused = { line: at.line, column: at.column, offset: at.offset };
  };

  const parsers = new WeakMap<Parser, Map<number, Line>>();
  /** The lines of a parse. The first call replaces the parser's containers with the guarded ones. */
  const linesOf = (parser: Parser): Map<number, Line> => {
    let lines = parsers.get(parser);
    if (!lines) {
      parsers.set(parser, lines = new Map());
      parser.constructs.document = Object.fromEntries(Object.entries(parser.constructs.document).map(([code, list]) =>
        [code, [list ?? []].flat().filter(c => c !== install).map(guardContainer)]));
    }
    return lines;
  };
  const lineAt = (parser: Parser, number: number): Line => {
    const lines = linesOf(parser);
    let line = lines.get(number);
    if (!line) lines.set(number, line = { outer: 0, own: 0 });
    return line;
  };

  /**
   * A list item asks whether its line is a thematic break, up to the end of the line: for `- - - … a`, at each marker.
   * What ends the first such run ends the others, so it is asked once.
   */
  const askOnce = (effects: Effects, line: Line): Effects => {
    let marker: number | null = null;
    return {
      ...effects,
      check: (construct, ok, nok) => (construct.name !== 'thematicBreak' ? effects.check(construct, ok, nok) : code => {
        marker = code;
        return line.noBreak === marker ? nok(code) : effects.check(construct, ok, c => { line.noBreak = marker!; return nok(c); })(code);
      }),
    };
  };

  /** A quote, list item or footnote. Its `tokenize` starts one, its `continuation` finds it on the next line. */
  const guardContainer = (construct: Construct): Construct => ({
    ...construct,
    tokenize(effects, ok, nok) {
      const at = this.now();
      const line = lineAt(this.parser, at.line);
      const again = line.last === at.offset;
      const asking = askOnce(effects, line);
      if (line.outer + line.own - (again ? 1 : 0) >= MAX_MARKDOWN_DEPTH)
        return construct.tokenize.call(this, asking, code => { refuse(at); return nok(code); }, nok);
      let marker: number | null = null;
      const start = construct.tokenize.call(this, asking, code => {
        if (!again) line.own++;
        line.last = at.offset;
        // What follows a container of another kind can be a break again: `- > - - -`.
        if (marker !== line.noBreak) delete line.noBreak;
        return ok(code);
      }, nok);
      return code => { marker = code; return start(code); };
    },
    ...(construct.continuation ? {
      continuation: {
        ...construct.continuation,
        tokenize(effects, ok, nok) {
          const line = lineAt(this.parser, this.now().line);
          return construct.continuation!.tokenize.call(this, askOnce(effects, line), code => { line.own++; return ok(code); }, nok);
        },
      },
    } : {}),
  });

  /** A `:::` container. Its lines are parsed as a document of their own, once it is complete. */
  const guardDirective = (construct: Construct): Construct => (construct.concrete ? {
    ...construct,
    tokenize(effects, ok, nok) {
      const at = this.now();
      const { outer, own } = lineAt(this.parser, at.line);
      const depth = outer + own;
      // As if it interrupted a paragraph, which stops after the opening line.
      if (depth >= MAX_MARKDOWN_DEPTH)
        return construct.tokenize.call(Object.assign(Object.create(this) as Context, { interrupt: true }), effects, code => { refuse(at); return nok(code); }, nok);
      const { interrupt } = this;
      return construct.tokenize.call(this, effects, code => {
        if (!interrupt) {
          const lines = linesOf(this.parser);
          const end = this.now();
          // In column 1 nothing of the last line was read: it follows the container.
          const last = end.column > 1 ? end.line : end.line - 1;
          for (let line = at.line + 1; line <= last; line++) lines.set(line, { outer: depth + 1, own: 0 });
        }
        return ok(code);
      }, nok);
    },
  } : construct);

  /** Guards the containers when the first one is read: an extension can't replace the parser's own. */
  const install: Construct = {
    tokenize(effects, ok, nok) {
      linesOf(this.parser);
      return effects.attempt(this.parser.constructs.document, ok, nok);
    },
  };

  /** Parses with guarded extensions. They stand in the processor's data for this parse only: a copy of it copies its data. */
  const parseGuarded = (document: string, file: VFile): ReturnType<typeof parse> => {
    const data = processor.data() as { micromarkExtensions?: Extension[]; fromMarkdownExtensions?: unknown[] };
    const { micromarkExtensions = [], fromMarkdownExtensions = [] } = data;
    data.micromarkExtensions = [...micromarkExtensions.map(extension => {
      const colon = extension.flow?.[COLON];
      return colon ? { ...extension, flow: { ...extension.flow, [COLON]: [colon].flat().map(guardDirective) } } : extension;
    }), { document: Object.fromEntries(CONTAINER_CODES.map(code => [code, install])) }];
    // First: the transforms of other extensions (GFM's links) recurse into the tree.
    data.fromMarkdownExtensions = [{ transforms: [(tree: Root) => flatten(tree, source, refuse)] }, ...fromMarkdownExtensions];
    try { return parse(document, file); } finally { Object.assign(data, { micromarkExtensions, fromMarkdownExtensions }); }
  };

  processor.parser = (document: string, file: VFile) => {
    refused = undefined;
    source = document;
    const tree = parseGuarded(document, file);
    if (refused) {
      const { line, column } = refused as Point;
      const message = file.message(MARKDOWN_TOO_DEEP, { place: { line, column } });
      message.source = 'active-md';
      message.ruleId = 'error';
    }
    return tree;
  };
}

/** Replaces what nests deeper than {@link MAX_MARKDOWN_DEPTH} with its source as text. Doesn't recurse. */
function flatten(tree: Root, source: string, refuse: (at: Point) => void): void {
  const open: { parent: Parent; depth: number }[] = [{ parent: tree, depth: 0 }];
  for (let next = open.pop(); next; next = open.pop()) {
    const { parent, depth } = next;
    parent.children.forEach((node: Nodes, i) => {
      if (!('children' in node)) return;
      const inline = INLINE.has(node.type);
      const level = depth + (inline || CONTAINERS.has(node.type) ? 1 : 0);
      if (level <= MAX_MARKDOWN_DEPTH) { open.push({ parent: node, depth: level }); return; }
      const { position } = node;
      const text: Text = { type: 'text', value: position ? source.slice(position.start.offset, position.end.offset) : '', ...(position ? { position } : {}) };
      parent.children[i] = inline ? text : { type: 'paragraph', children: [text], ...(position ? { position } : {}) };
      if (position) refuse(position.start as Point);
    });
  }
}
