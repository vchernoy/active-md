import type { Nodes, Root } from 'mdast';
import { VFile } from 'vfile';
import { describe, expect, it, vi } from 'vitest';
import { guardContainer } from '../src/container-guard.js';
import { guardDirective } from '../src/directive-guard.js';
import { flattenNesting } from '../src/flatten-nesting.js';
import { constructsOf, type Construct, type Context, type Effects, type State } from '../src/micromark-constructs.js';
import { NestedLine, NestedLines } from '../src/nested-lines.js';
import { guardedExtensions } from '../src/nesting-extensions.js';
import { MARKDOWN_TOO_DEEP, MAX_MARKDOWN_DEPTH as MAX, TooDeep } from '../src/nesting-limit.js';

const STAR = 42, DASH = 45, QUOTE = 62;
const place = (line: number, column: number, offset: number) => ({ line, column, offset });
const reported = (tooDeep: TooDeep) => {
  const file = new VFile('');
  tooDeep.report(file);
  return file.messages.map(({ reason, line, column, ruleId, source }) => ({ reason, line, column, ruleId, source }));
};
const at = (line: number, column: number) => [{ reason: MARKDOWN_TOO_DEEP, line, column, ruleId: 'error', source: 'active-md' }];

describe('TooDeep', () => {
  it('reports the first place in the document, whatever the order, and nothing without one', () => {
    const tooDeep = new TooDeep();
    expect(reported(tooDeep)).toEqual([]);
    for (const p of [place(3, 1, 30), place(1, 5, 4), place(2, 1, 20)]) tooDeep.add(p);
    expect(reported(tooDeep)).toEqual(at(1, 5));
  });

  it('keeps the place as it was: the parser goes on with its point', () => {
    const point = place(1, 5, 4), tooDeep = new TooDeep();
    tooDeep.add(point);
    point.line = 9;
    expect(reported(tooDeep)).toEqual(at(1, 5));
  });
});

describe('NestedLine', () => {
  it('counts a container once, although the parser checks for it and then reads it', () => {
    const line = new NestedLine(2);
    line.start(0, DASH);
    line.start(0, DASH);
    expect(line.depth).toBe(3);
    line.start(2, DASH);
    line.continue();
    expect(line.depth).toBe(5);
  });

  it('has room up to the limit, and for the last container when it is read again', () => {
    const line = new NestedLine(MAX - 1);
    expect(line.fits(0)).toBe(true);
    line.start(0, DASH);
    expect([line.fits(0), line.fits(2)]).toEqual([true, false]);
  });

  it('remembers what is no thematic break until a container with another marker starts', () => {
    const line = new NestedLine();
    expect([line.isNoBreak(DASH), line.isNoBreak(null)]).toEqual([false, false]);
    line.setNoBreak(DASH);
    line.start(0, DASH);
    expect([line.isNoBreak(DASH), line.isNoBreak(STAR)]).toEqual([true, false]);
    line.start(2, QUOTE);
    expect(line.isNoBreak(DASH)).toBe(false);
  });
});

describe('NestedLines', () => {
  it('starts the lines of a container anew, one level deeper', () => {
    const lines = new NestedLines();
    for (const line of [1, 2, 3, 4]) lines.at(line).continue();
    lines.contain(2, 3, 7);
    expect([1, 2, 3, 4, 5].map(line => lines.at(line).depth)).toEqual([1, 8, 8, 1, 0]);
  });
});

/** Runs a construct at a place, the way the parser does. */
function read(construct: Construct, code: number, { point = place(1, 1, 0), end = point, interrupt, check }: { point?: ReturnType<typeof place>; end?: ReturnType<typeof place>; interrupt?: boolean; check?: Effects['check'] } = {}) {
  const now = vi.fn(() => end).mockReturnValueOnce(point);
  const ok = vi.fn<State>(), nok = vi.fn<State>();
  const context: Context = { now, parser: { constructs: { document: {} } }, interrupt };
  construct.tokenize.call(context, { attempt: vi.fn(), check: check ?? vi.fn() }, ok, nok)(code);
  return ok.mock.calls.length ? 'read' : nok.mock.calls.length ? 'refused' : 'nothing';
}
const container: Construct = { name: 'list', tokenize: (_effects, ok) => ok };

describe('guardContainer', () => {
  it('counts a container when it starts and when it goes on, and refuses one that is too deep', () => {
    const lines = new NestedLines(), tooDeep = new TooDeep();
    const guarded = guardContainer({ ...container, continuation: container }, lines, tooDeep);
    expect(read(guarded, DASH)).toBe('read');
    expect(read(guarded.continuation!, 32, { point: place(2, 1, 10) })).toBe('read');
    expect([1, 2].map(line => lines.at(line).depth)).toEqual([1, 1]);
    lines.contain(3, 3, MAX - 1);
    expect(read(guarded, DASH, { point: place(3, 4, 23) })).toBe('refused');
    expect(reported(tooDeep)).toEqual(at(3, 4));
    expect(lines.at(3).depth).toBe(MAX);
  });

  it('neither counts nor reports what is no container', () => {
    const lines = new NestedLines(), tooDeep = new TooDeep();
    const guarded = guardContainer({ tokenize: (_effects, _ok, nok) => nok }, lines, tooDeep);
    expect(guarded.continuation).toBeUndefined();
    expect(read(guarded, DASH)).toBe('refused');
    lines.contain(2, 2, MAX);
    expect(read(guarded, DASH, { point: place(2, 1, 10) })).toBe('refused');
    expect([lines.at(1).depth, reported(tooDeep)]).toEqual([0, []]);
  });

  it('asks once for a line and a marker whether the rest is a thematic break', () => {
    const asked = vi.fn();
    const check: Effects['check'] = (construct, _ok, nok) => code => { asked((construct as Construct).name, code); return nok(code); };
    const asking = (name: string): Construct => ({ tokenize: (effects, ok, nok) => effects.check({ name, tokenize: () => nok }, nok, ok) });
    const lines = new NestedLines(), tooDeep = new TooDeep();
    const list = guardContainer(asking('thematicBreak'), lines, tooDeep), other = guardContainer(asking('blankLine'), lines, tooDeep);
    for (const offset of [0, 2, 4]) expect(read(list, DASH, { point: place(1, offset + 1, offset), check })).toBe('read');
    expect(asked.mock.calls).toEqual([['thematicBreak', DASH]]);
    read(list, STAR, { point: place(1, 7, 6), check });
    read(list, DASH, { point: place(2, 1, 10), check });
    for (const offset of [12, 14]) read(other, DASH, { point: place(2, offset, offset), check });
    expect(asked.mock.calls.slice(1)).toEqual([['thematicBreak', STAR], ['thematicBreak', DASH], ['blankLine', DASH], ['blankLine', DASH]]);
  });
});

describe('guardDirective', () => {
  const guard = (construct: Construct, lines: NestedLines, tooDeep = new TooDeep()) => guardDirective(construct, () => lines, tooDeep);
  const colons: Construct = { ...container, concrete: true };

  it('puts the lines after the opening one a level deeper, up to where the container ends', () => {
    const depths = (end: ReturnType<typeof place>) => {
      const lines = new NestedLines();
      lines.at(2).continue();
      expect(read(guard(colons, lines), 58, { point: place(2, 3, 10), end })).toBe('read');
      return [1, 2, 3, 4, 5].map(line => lines.at(line).depth);
    };
    expect(depths(place(4, 4, 30))).toEqual([0, 1, 2, 2, 0]);
    expect(depths(place(4, 1, 27))).toEqual([0, 1, 2, 0, 0]);
  });

  it('leaves the lines as they are while it only looks if a paragraph ends, and for :name and ::name', () => {
    const lines = new NestedLines();
    read(guard(colons, lines), 58, { end: place(4, 4, 30), interrupt: true });
    expect(lines.at(2).depth).toBe(0);
    expect(guard(container, lines)).toBe(container);
  });

  it('refuses one that is too deep after reading only its first line', () => {
    const lines = new NestedLines(), tooDeep = new TooDeep();
    lines.contain(2, 2, MAX - 1);
    const interrupts: unknown[] = [];
    const guarded = guard({ concrete: true, tokenize(_effects, ok) { interrupts.push(this.interrupt); return ok; } }, lines, tooDeep);
    expect(read(guarded, 58, { point: place(2, 1, 10), end: place(4, 4, 30) })).toBe('refused');
    expect([interrupts, lines.at(3).depth, reported(tooDeep)]).toEqual([[true], 0, at(2, 1)]);
  });
});

describe('guardedExtensions', () => {
  it('covers every character that can start a container, and the colon of each extension', () => {
    const directive: Construct = { ...container, concrete: true }, other: Construct = { ...container };
    const [first, second, added] = guardedExtensions([{ flow: { 58: directive, 35: other } }, { flow: { 58: [other, directive] } }], new TooDeep());
    expect(constructsOf(first!.flow![58])[0]!.tokenize).not.toBe(directive.tokenize);
    expect(first!.flow![35]).toBe(other);
    expect(constructsOf(second!.flow![58]).map(({ tokenize }) => tokenize === container.tokenize)).toEqual([true, false]);
    expect(Object.keys(added!.document!).map(code => String.fromCharCode(Number(code))).join('')).toBe('*+-0123456789>[');
  });

  it('guards the containers of a parser once, when it reads the first one', () => {
    const quote: Construct = { name: 'blockQuote', tokenize: container.tokenize }, footnote: Construct = { name: 'footnote', tokenize: container.tokenize };
    const text = { flow: { 35: container } };
    const extensions = guardedExtensions([text], new TooDeep());
    expect(extensions[0]).toBe(text);
    const install = extensions.at(-1)!.document![QUOTE] as Construct;
    const document = { [QUOTE]: [install, quote], 91: [install, footnote], 35: undefined };
    const parser = { constructs: { document } as Context['parser']['constructs'] };
    const attempt = vi.fn((_constructs: unknown, ok: State) => ok);
    const context: Context = { now: () => place(1, 1, 0), parser };
    for (let i = 0; i < 2; i++) install.tokenize.call(context, { attempt, check: vi.fn() }, vi.fn(), vi.fn());
    const guarded = parser.constructs.document;
    expect(Object.values(guarded).map(entry => constructsOf(entry).map(({ name }) => name))).toEqual([[], ['blockQuote'], ['footnote']]);
    expect(constructsOf(guarded[QUOTE])[0]).not.toBe(quote);
    expect(attempt.mock.calls.map(([constructs]) => constructs === guarded)).toEqual([true, true]);
  });
});

describe('flattenNesting', () => {
  const nest = (type: string, n: number, inner: object): object => {
    let node = inner;
    for (let i = n; i > 0; i--) node = { type, children: [node], position: { start: place(1, i, i - 1), end: place(1, 99, 98) } };
    return node;
  };
  const flat = (...children: object[]) => {
    const tree = { type: 'root', children } as Root, tooDeep = new TooDeep();
    flattenNesting(tree, '#'.repeat(50) + 'x'.repeat(50), tooDeep);
    return { tree, messages: reported(tooDeep) };
  };
  const innermost = (tree: Root) => {
    let node: Nodes = tree;
    while ('children' in node && node.children.length) node = node.children[0]!;
    return node;
  };

  it('keeps a tree within the limit, and shows a deeper part as its source', () => {
    const text = { type: 'text', value: 'inner' };
    const fits = flat(nest('emphasis', MAX, text));
    expect([innermost(fits.tree), fits.messages]).toEqual([text, []]);
    const deep = flat(nest('emphasis', MAX + 1, text));
    expect(innermost(deep.tree)).toEqual({ type: 'text', value: 'x'.repeat(48), position: { start: place(1, MAX + 1, MAX), end: place(1, 99, 98) } });
    expect(deep.messages).toEqual(at(1, MAX + 1));
  });

  it('puts a paragraph in place of a block, and counts no level for a list or a paragraph', () => {
    const block = flat(nest('blockquote', MAX, { type: 'listItem', children: [] }));
    expect(innermost(block.tree)).toEqual({ type: 'text', value: '' });
    expect(JSON.stringify(block.tree)).toContain('"type":"paragraph"');
    expect(block.messages).toEqual([]);
    expect(flat(nest('list', 300, nest('paragraph', 300, nest('strong', MAX, { type: 'text', value: '' })))).messages).toEqual([]);
  });
});
