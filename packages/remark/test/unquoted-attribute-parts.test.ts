import type { Parent } from 'mdast';
import { describe, expect, it, vi } from 'vitest';
import { VFile } from 'vfile';
import { findAttributeBlocks } from '../src/attribute-blocks.js';
import { attributeHint } from '../src/attribute-hint.js';
import { unquoted, withWholeBlock } from '../src/attribute-problems.js';
import { visitDirectiveText, type DirectiveText } from '../src/directive-text.js';
import { failedWhenHint, findFailedWhens } from '../src/failed-when.js';
import * as failedWhenScan from '../src/failed-when.js';
import { createHintReport, MAX_HINTS } from '../src/hint-report.js';
import { createProcessor, renderActive } from '../src/index.js';
import { createSourcePlaces } from '../src/source-places.js';
import { warnUnquotedAttributes } from '../src/unquoted-attributes.js';

const parse = (source: string) => createProcessor().parse(source);

describe('places in the source', () => {
  it('finds the line and the column of an offset', () => {
    const placeOf = createSourcePlaces('ab\n\ncde\n');
    expect([0, 2, 3, 4, 6, 8].map(placeOf)).toEqual([
      { line: 1, column: 1 }, { line: 1, column: 3 }, { line: 2, column: 1 }, { line: 3, column: 1 }, { line: 3, column: 3 }, { line: 4, column: 1 },
    ]);
  });

  it('works for an empty source and for every line ending of Markdown', () => {
    expect(createSourcePlaces('')(0)).toEqual({ line: 1, column: 1 });
    expect(createSourcePlaces('a\r\nb')(3)).toEqual({ line: 2, column: 1 });
    expect(createSourcePlaces('a\rb\r\rcd')(6)).toEqual({ line: 4, column: 2 });
  });
});

describe('the attribute blocks in a text', () => {
  const bodies = (text: string) => findAttributeBlocks(text, 0).map(block => block.body);

  it('finds the block of every directive shape, with its place in the source', () => {
    expect(findAttributeBlocks('a :v{x=1} ::bar[L]{y} :::b-2{}', 100)).toEqual([
      { body: 'x=1', at: 105 }, { body: 'y', at: 119 }, { body: '', at: 129 },
    ]);
  });

  it.each([
    ['a colon after a word, a backslash or a digit', 'a:b{x} \\:b{x} 10:b{x}'],
    ['a name that starts with a digit', ':1{x} ::2[L]{x}'],
    ['a space before the braces', ':b {x} :b[L] {x}'],
    ['a label or a block that never closes', ':b[L{x :b{x'],
    ['a label or a block that closes on another line', ':b[L\n]{x} :b{x\n}'],
    ['no colon, no braces', 'text {x} [L]'],
    ['nothing', ''],
  ])('ignores %s', (_, text) => {
    expect(bodies(text)).toEqual([]);
  });

  it('goes on after a directive that is broken', () => {
    expect(bodies(':a[L :b{x}')).toEqual(['x']);
    expect(bodies(':a{:b{x}')).toEqual([':b{x']);
    expect(bodies(':a{\n:b{x}')).toEqual(['x']);
  });

  it('ends a label at its first ] and a block at its first }', () => {
    expect(bodies(':a[b [c] d]{x} :a[[c]{y} :a{z={1}}')).toEqual(['y', 'z={1']);
  });
});

describe('the problems of an attribute block', () => {
  it.each(['', ' ', '=', '= a', '}', '"', '"a"', 'a', 'a b', 'a=', 'a="', "a='b", 'a="b" c', '.a #b'])('finds none in %j', body => {
    expect(unquoted(body)).toEqual([]);
  });

  it('stops at a quoted value that ends too early: nothing after it is an attribute', () => {
    expect(unquoted('a=1 + 2 b="c "d"" e=3 + 4')).toEqual([
      { key: 'a', value: '1 + 2', at: 0 }, { key: 'b', value: '"c "', at: 8, quote: '"' },
    ]);
  });

  it('reads a cut Calc block to its last brace', () => {
    const source = ':s{max = { a = { b: 1 }; a.b } step=1}';
    const [problem] = unquoted('max = { a = { b: 1 ');
    expect(problem).toEqual({ key: 'max', value: '{ a = { b: 1', at: 0 });
    expect(withWholeBlock(problem!, source, 3)).toEqual({ key: 'max', value: '{ a = { b: 1 }; a.b }', at: 0 });
  });

  it.each([
    ['whose braces never balance', ':s{a={{1}', { key: 'a', value: '{{1', at: 0 }],
    ['whose braces balance on another line', ':s{a={1\n}', { key: 'a', value: '{1', at: 0 }],
    ['that is not in the source', ':s{a=2}', { key: 'a', value: '{1', at: 0 }],
    ['without braces', ':s{a=1 + 2} }', { key: 'a', value: '1 + 2', at: 0 }],
    ['that ended at a quote', ':s{a="{"b"}"}', { key: 'a', value: '"{"', at: 0, quote: '"' }],
  ])('keeps a value %s', (_, source, problem) => {
    expect(withWholeBlock(problem, source, 3)).toEqual(problem);
  });
});

describe('the words of an attribute hint', () => {
  it.each([
    [{ value: 'a + b' }, '`k=a + b` has a space, so the attribute ends early. Put it in quotes: `k="a + b"`'],
    [{ value: 'a<b' }, '`k=a<b` contains a character that is not allowed in an unquoted attribute. Put it in quotes: `k="a<b"`'],
    [{ value: 'a"b' }, '`k=a"b` contains a character that is not allowed in an unquoted attribute. Put it in quotes: `k=\'a"b\'`'],
    [{ value: 'a"b\'c\'' }, '`k=a"b\'c\'` contains a character that is not allowed in an unquoted attribute. Put it in quotes: `k=\'a"b&#39;c&#39;\'`'],
    [{ value: '"a"', quote: '"' }, '`k="a"` ends at the second ", so the attributes are not read. Put the value in the other quotes, `k=\'…\'`, or define the text in a calc block and use its name.'],
    [{ value: "'a'", quote: "'" }, '`k=\'a\'` ends at the second \', so the attributes are not read. Put the value in the other quotes, `k="…"`, or define the text in a calc block and use its name.'],
  ])('for %j', (problem, hint) => {
    expect(attributeHint({ key: 'k', at: 0, ...problem })).toBe(hint);
  });
});

describe('the text that can hold a failed directive', () => {
  const pieces = (source: string, tree = parse(source)) => {
    const found: DirectiveText[] = [];
    visitDirectiveText(tree, source, piece => found.push(piece));
    return found;
  };

  it('is literal text, and never code, HTML, links or titles', () => {
    const source = 'A `:b{x}` *c* [:d{x}](u ":e{x}") <i> ![:f{x}](u)\n\n```\n:g{x}\n```\n\n<https://h.org/:h{x}>\n';
    expect(pieces(source).map(piece => piece.text)).toEqual(['A ', ' ', 'c', ' ', ' ', ' ']);
  });

  it('is the first line of a directive with attributes, its label blank, before what is inside it', () => {
    expect(pieces(':::note[T *u*]{a=b}\nin\n:::\n\n::bar[X]{c=d}\n')).toEqual([
      { text: ':::note[     ]{a=b}', start: 0 },
      { text: 'T ', start: 8 },
      { text: 'u', start: 11 },
      { text: 'in', start: 20, firstLine: 20 },
      { text: '::bar[ ]{c=d}', start: 28 },
      { text: 'X', start: 34 },
    ]);
  });

  it('marks the attributes that a directive parsed without', () => {
    const detached = (source: string) => pieces(source).flatMap(piece => piece.detached ?? []);
    expect(detached('Pick :s[S]{a=b * 2} now')).toEqual([{ body: 'a=b * 2', at: 11 }]);
    expect(detached(':s{}{a=b}')).toEqual([{ body: 'a=b', at: 5 }]);
    // Not right after the directive, after one that has attributes or no name, or not closed on the line.
    for (const source of [':s[S] {a=b * 2}', ':s{a=b}{c=d}', 'At 10:30{a=b * 2}', '*s*{a=b * 2}', ':s[S]{a=b * 2', ':s[S]{a=b * 2\n}']) expect(detached(source)).toEqual([]);
    // A plugin can take out what was between them.
    const source = ':s[S]*x*{a=b * 2}';
    const tree = parse(source);
    (tree.children[0] as Parent).children.splice(1, 1);
    expect(pieces(source, tree).map(piece => [piece.text, piece.detached])).toEqual([['S', undefined], ['{a=b * 2}', undefined]]);
  });

  it('is cut at the end of the line, also in a label that goes on', () => {
    expect(pieces(':s[a\nb]{c=d}').map(piece => piece.text)).toEqual([':s[a', 'a\nb']);
  });

  it('knows where the first line starts in the text of a paragraph', () => {
    const starts = (source: string) => pieces(source).map(piece => [piece.text, piece.firstLine]);
    expect(starts('a *b* c\nd  \ne')).toEqual([['a ', 0], ['b', undefined], [' c\nd', 8], ['e', 12]]);
    expect(starts('# a\n\n> b')).toEqual([['a', undefined], ['b', 7]]);
  });

  it('has no first line where no block can start: in a label, and after the checkbox of a task', () => {
    const starts = (source: string) => pieces(source).filter(piece => piece.firstLine !== undefined).map(piece => source.slice(piece.firstLine).trim());
    expect(starts(':::note[a]\nb\n:::')).toEqual(['b\n:::']);
    expect(starts('- [ ] a')).toEqual([]);
    expect(starts('- [x] a\n  b\n\n  c')).toEqual(['b\n\n  c', 'c']);
    expect(starts('- [a]: b\n  [ ] a')).toEqual([]);
    // The checkbox has a line of its own, and an item or a footnote without one.
    for (const source of ['- [ ]\n  a', '- a', '1. a', '[^1]: a\n\n[^1]']) expect(starts(source)[0]).toMatch(/^a/);
  });

  it('skips nodes without a position, and still looks inside them', () => {
    const source = ':::note{a=b}\nin *c*\n:::\n';
    const tree = parse(source);
    const note = tree.children[0] as Parent;
    delete note.position;
    delete (note.children[0] as Parent).children[0]!.position;
    expect(pieces(source, tree).map(piece => piece.text)).toEqual(['c']);
  });
});

describe('a :::when line that failed to parse', () => {
  const find = (source: string, from = 0, to = source.length) => Array.from(findFailedWhens(source, from, to));

  it('is found at the start of any line, after quote marks and indentation', () => {
    expect(find(':::when[x] y\na\n> \t::::when{.a}}\n')).toEqual([{ at: 0, literal: false }, { at: 18, literal: false }]);
  });

  it.each(['a :::when[x] y', '::when[x] y', ':::when x', ':::whenever[x]', '\\:::when[x]', ' '.repeat(64) + ':::when[x]', ''])('is not %j', source => {
    expect(find(source)).toEqual([]);
  });

  it('is only looked for between two places', () => {
    const source = ':::when[a] b\n:::when[c] d\n:::when[e] f';
    expect(find(source, 13, 26)).toEqual([{ at: 13, literal: false }]);
  });

  it('compares a text if its condition has a quote, also after the end of the text node', () => {
    const literal = (source: string, to?: number) => find(source, 0, to).map(when => when.literal);
    expect(literal(':::when[r == "a]b"]')).toEqual([true]);
    expect(literal(':::when[*r* == "a]b"]', 8)).toEqual([true]);
    // The quote is in the attributes, on the next line, or in a block without a condition.
    expect(literal(':::when[x]{a="b"c}')).toEqual([false]);
    expect(literal(':::when[x] y\n"z"')).toEqual([false]);
    expect(literal(':::when{a="b"c}')).toEqual([false]);
  });

  it('reads the condition to the ] that closes the label', () => {
    const literal = (source: string) => find(source)[0]!.literal;
    // A quote after it is not of the condition.
    for (const after of [' *y* ::z{a=1"b}', ' say "hi"', '] "y"']) expect(literal(`:::when[x]${after}`)).toBe(false);
    expect(literal(':::when[x[1] > 2] "y"')).toBe(false);
    expect(literal(':::when[x\\]] "y"')).toBe(false);
    expect(literal(':::when[x\\\\] "y"')).toBe(false);
    // An open [ hides the end, but not that of a label with attributes.
    expect(literal(':::when[x[1]{a="b"c}')).toBe(false);
    for (const condition of ['r == "a[b"', 'x[1] == "a"', 'x\\] == "a"']) expect(literal(`:::when[${condition}] y`)).toBe(true);
  });

  it('reads matching lines only as the consumer asks for them', () => {
    const line = ':::when[x] y\n';
    const source = line.repeat(10_000);
    // Track accesses to the whole source's lines, without patching String.prototype
    // or relying on a timing threshold. The slice of the search range is separate.
    const slice = vi.fn((from: number, to?: number) => source.slice(from, to));
    const tracked = { length: source.length, slice, indexOf: source.indexOf.bind(source) } as unknown as string;
    const matches = findFailedWhens(tracked, 0, source.length);
    expect(slice.mock.calls.length).toBe(0);
    const iterator = matches[Symbol.iterator]();
    expect(iterator.next().value).toEqual({ at: 0, literal: false });
    expect(slice.mock.calls).toEqual([[0, source.length], [0, line.length - 1]]);
    expect(iterator.next().value).toEqual({ at: line.length, literal: false });
    expect(slice.mock.calls.at(-1)).toEqual([line.length, 2 * line.length - 1]);
    expect(slice).toHaveBeenCalledTimes(3);
  });

  it('has a hint, unless another one on its line says what to fix', () => {
    const string = 'Malformed when condition. Move the string comparison to a named Calc value and use :::when[name].';
    expect(failedWhenHint({ at: 0, literal: true }, false)).toBe(string);
    expect(failedWhenHint({ at: 0, literal: true }, true)).toBe(string);
    expect(failedWhenHint({ at: 0, literal: false }, false)).toBe('Malformed when opener, so its content is always shown. Check the brackets of the condition and the attributes after it.');
    expect(failedWhenHint({ at: 0, literal: false }, true)).toBeUndefined();
  });
});

describe('the report of hints', () => {
  it('adds an error at the place, up to the limit, and then writes no more texts', () => {
    const file = new VFile('');
    const { hasRoom, report } = createHintReport(file);
    expect(hasRoom()).toBe(true);
    let written = 0;
    const results = Array.from({ length: MAX_HINTS + 2 }, (_, i) => report({ line: i + 1, column: 2 }, () => `hint ${++written}`));
    expect(results).toEqual([...Array(MAX_HINTS).fill(true), false, false]);
    expect(written).toBe(MAX_HINTS);
    expect(hasRoom()).toBe(false);
    expect(file.messages).toHaveLength(MAX_HINTS);
    expect(file.messages[2]).toMatchObject({ reason: 'hint 3', line: 3, column: 2, source: 'active-md', ruleId: 'error' });
  });
});

describe('the hints of a document', () => {
  const hints = (source: string) => {
    const file = new VFile(source);
    warnUnquotedAttributes(parse(source), file);
    return file.messages.map(m => `${m.line}:${m.column} ${/^`\w+|when \w+/.exec(m.reason)![0].replace('`', '')}`);
  };

  it('come in the order of the document, whatever they are about', () => {
    const source = ':::when[x] y\n:v{a=1 + 2}\n\n:s[:v{b=1 + 2}]{c=1 + 2} :s[S]{d=1 2}{e=1 + 2}\n\n> :::when[r == "a]b"]\n\n::bar[X]{f=1 + 2}\n';
    expect(hints(source)).toEqual(['1:1 when opener', '2:4 a', '4:7 b', '4:17 c', '4:32 d', '6:3 when condition', '8:10 f']);
  });

  it('begin with the block that belongs to the directive before the text', () => {
    expect(hints(':s[S]{a=b * 2} ::z{c=1 + 2}')).toEqual(['1:7 a', '1:20 c']);
  });

  it('quote each cut block as it is at its own place, also when an earlier one starts alike', () => {
    const file = new VFile(':s{max={ a = { b: 1 }; a.b }}\n\n:s{max={ a = { b: 1 }; a.b + 1 }}');
    warnUnquotedAttributes(parse(String(file)), file);
    expect(file.messages.map(m => /max="[^"]*"/.exec(m.reason)?.[0])).toEqual(['max="{ a = { b: 1 }; a.b }"', 'max="{ a = { b: 1 }; a.b + 1 }"']);
  });

  it('share one limit', () => {
    const attributes = (n: number) => ':v{a=1 + 2}\n\n'.repeat(n);
    const when = ':::when[x] y\n\n';
    expect(hints(attributes(49) + when + attributes(1)).at(-1)).toBe('99:1 when opener');
    expect(hints(attributes(50) + when)).toEqual(hints(attributes(50)));
    expect(hints(when.repeat(49) + attributes(2)).slice(-2)).toEqual(['97:1 when opener', '99:4 a']);
  });

  it('stops taking failed-when lines at the shared cap, even in a single long paragraph', () => {
    const original = failedWhenScan.findFailedWhens;
    let read = 0;
    const scan = vi.spyOn(failedWhenScan, 'findFailedWhens').mockImplementation(function* (...args) {
      for (const match of original(...args)) {
        read++;
        yield match;
      }
    });
    const when = ':::when[x] y\n';
    const many = when.repeat(1000);
    try {
      const messages = renderActive(many).messages.filter(m => m.message.startsWith('Malformed when opener'));
      expect(messages.map(m => [m.line, m.column])).toEqual(Array.from({ length: MAX_HINTS }, (_, i) => [i + 1, 1]));
      expect(read).toBe(MAX_HINTS);

      // Exhaust the shared budget with attribute hints before reaching the
      // malformed paragraph. Do not even start the failed-when search there.
      read = 0;
      scan.mockClear();
      const attributes = ':v{a=1 + 2}\n\n'.repeat(MAX_HINTS);
      expect(hints(attributes + many)).toEqual(hints(attributes));
      expect(read).toBe(0);
      const firstWhen = attributes.length;
      expect(scan.mock.calls.some(([, from]) => from >= firstWhen)).toBe(false);
    } finally {
      scan.mockRestore();
    }
  });

  it('leave out a failed :::when only for a hint in the same text', () => {
    expect(hints(':::when[x]{a=1"b}')).toEqual(['1:12 a']);
    expect(hints(':::when[r == "s"]{a=1"b}')).toEqual(['1:19 a', '1:1 when condition']);
    // The same line, but not the same text: the hint is about another directive.
    expect(hints(':::when[x] *y* ::z{a=1 + 2}')).toEqual(['1:1 when opener', '1:20 a']);
    expect(hints(':::when[x] *y* ::z{a=1"b}')).toEqual(['1:1 when opener', '1:20 a']);
    // The search goes on after a line that has a hint.
    expect(hints(':::when[x]{a=1"b}\n:::when[y] z')).toEqual(['1:12 a', '2:1 when opener']);
  });

  it('have nothing about a :::when where no block can start: nothing is guarded there', () => {
    expect(hints(':::note[:::when[x] y]{a=b - c}\nin\n:::')).toEqual(['1:23 a']);
    expect(hints('- [ ] :::when[x] y\n  :::when[z] y')).toEqual(['2:3 when opener']);
    const messages = (source: string) => renderActive(source).messages.map(m => `${m.line}:${m.column} ${m.message.split(';')[0]}`);
    expect(messages('- [ ] :::when[x] y')).toEqual(['1:7 misplaced :::when in prose']);
    // The hint that is left knows the longer fences of containers in containers too.
    expect(messages('- [ ] :::::when[x]\n  text\n  :::::')).toEqual(['1:7 misplaced :::::when in prose']);
  });
});
