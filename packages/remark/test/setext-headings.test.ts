import type { CompileContext } from 'mdast-util-from-markdown';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified, type Processor } from 'unified';
import { describe, expect, it } from 'vitest';
import { remarkActive, renderActive } from '../src/index.js';
import { fasterSetextHeadings } from '../src/setext-headings.js';

type State = (code: number | null) => State | undefined;
type Effects = { enter: (type: string) => void; exit: (type: string) => void; consume: (code: number | null) => void };
type Token = Parameters<CompileContext['enter']>[1];

const markdown = () => unified().use(remarkParse).use(remarkGfm).use(remarkDirective).use(remarkMath);
const unchanged = markdown().freeze();
const faster = markdown().use(function () { fasterSetextHeadings(this); }).freeze();

describe('setext headings (#678)', () => {
  it.each([
    'a\n==\n',
    'a\n--\n',
    'Before\n\ntwo\n*lines*\n===\n\nafter',
    'a\n==\nb\n--\nc\n==\n',
    '[a]: /u\nHeading [a]\n===\n',
    '[a]: /u\n[b]: /v\n---\n',
    '[a]: /u\n===\n',
    '> quoted\n> ===\nnot this\n---\n',
    '- item\n\n  title\n  ---\n',
    ':::note\ntitle\n===\n:::\n',
    'a\r\n===\r\nb\r\n',
    '\n===\n\n---\n',
    'a\n- - -\n',
    '| a |\n|---|\nb\n===\n',
  ])('gives the tree and positions of the parser for %j', source => {
    expect(faster.parse(source)).toEqual(unchanged.parse(source));
  });

  // A plugin used before this one may read `---` or `===` lines itself, as remark-frontmatter does anywhere.
  it.each(['-', '='])('leaves lines of %s to a plugin used before it', marker => {
    const fence = marker.repeat(3);
    // Such a plugin in small: a whole line of three markers is a thematic break of its own.
    const plugin = function (this: Processor) {
      const data = this.data() as { micromarkExtensions?: unknown[]; fromMarkdownExtensions?: unknown[] };
      const tokenize = (effects: Effects, ok: State, nok: State): State => {
        let size = 0;
        const sequence: State = code => {
          if (code === marker.charCodeAt(0)) { effects.consume(code); size++; return sequence; }
          if (size !== 3 || (code !== null && code >= -2)) return nok(code);
          effects.exit('fence');
          return ok(code);
        };
        return code => { effects.enter('fence'); return sequence(code); };
      };
      (data.micromarkExtensions ??= []).push({ flow: { [marker.charCodeAt(0)]: { tokenize } } });
      (data.fromMarkdownExtensions ??= []).push({
        enter: { fence(this: CompileContext, token: Token) { this.enter({ type: 'thematicBreak' }, token); } },
        exit: { fence(this: CompileContext, token: Token) { this.exit(token); } },
      });
    };
    const source = `para\n${fence}\nk: v\n${fence}\n`;
    const expected = unified().use(remarkParse).use(plugin).parse(source);
    expect(expected.children.map(node => node.type)).toEqual(['paragraph', 'thematicBreak', 'paragraph', 'thematicBreak']);
    expect(unified().use(remarkParse).use(plugin).use(remarkActive).parse(source)).toEqual(expected);
  });

  it('keeps the line of an error after such headings', () => {
    expect(renderActive('One\n===\n\nTwo\n---\n\n:value[missing]\n').messages).toMatchObject([{ line: 7, severity: 'error' }]);
  });

  // 13,000 headings took over 20 seconds, and now take about 1. The bound is loose for a slow machine.
  it('parses 64 KB of them without reading the page again for each', () => {
    const source = 'a\n==\n'.repeat(13_000);
    const started = performance.now();
    const tree = faster.parse(source);
    expect(performance.now() - started).toBeLessThan(10_000);
    expect(tree.children).toHaveLength(13_000);
  }, 60_000);
});
