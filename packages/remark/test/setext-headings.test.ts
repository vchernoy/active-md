import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import { renderActive } from '../src/index.js';
import { fasterSetextHeadings } from '../src/setext-headings.js';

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
