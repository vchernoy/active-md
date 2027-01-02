import type { Nodes, Root } from 'mdast';
import { VFile } from 'vfile';
import { describe, expect, it } from 'vitest';
import { MAX_MARKDOWN_DEPTH as MAX, createProcessor, renderActive } from '../src/index.js';
import { MARKDOWN_TOO_DEEP } from '../src/nesting.js';

const nested = (open: string, close: string, n: number) => open.repeat(n) + 'x' + close.repeat(n);
const tooDeep = (line: number, column: number) => ({ message: MARKDOWN_TOO_DEEP, line, column, severity: 'error' });
const count = (html: string, text: string) => html.split(text).length - 1;

describe('Markdown nesting (#670)', () => {
  // The document with n levels, and where the first level past the limit starts.
  it.each<[string, (n: number) => string, number, number]>([
    ['quotes', n => nested('> ', '', n), 1, 2 * MAX + 1],
    ['quotes without spaces', n => nested('>', '', n), 1, MAX + 1],
    ['bullet lists', n => nested('- ', '', n), 1, 2 * MAX + 1],
    ['starred lists', n => nested('* ', '', n), 1, 2 * MAX + 1],
    ['numbered lists', n => nested('1. ', '', n), 1, 3 * MAX + 1],
    ['a list indented line by line', n => Array.from({ length: n }, (_, i) => `${'  '.repeat(i)}- x`).join('\n'), MAX + 1, 2 * MAX + 1],
    ['footnotes', n => `[^a]\n\n${nested('[^a]: ', '', n)}`, 3, 6 * MAX + 1],
    ['containers', n => nested(':::details[T]\n', '', n), MAX + 1, 1],
    ['containers with longer outer fences', n => Array.from({ length: n }, (_, i) => `${':'.repeat(n - i + 2)}details[T]`).join('\n') + '\nx', MAX + 1, 1],
    ['emphasis', n => nested('*a ', ' a*', n), 1, 3 * MAX + 1],
    ['strong', n => nested('**a ', ' a**', n), 1, 4 * MAX + 1],
    ['strikethrough', n => nested('~~a ', ' a~~', n), 1, 4 * MAX + 1],
    ['emphasis in a table cell', n => `|a|\n|-|\n|${nested('*a ', ' a*', n)}|`, 3, 3 * MAX + 2],
    ['emphasis in a list', n => '- '.repeat(MAX - 10) + nested('*a ', ' a*', n - MAX + 10), 1, 2 * (MAX - 10) + 31],
    ['a list in containers', n => ':::details[T]\n'.repeat(MAX - 10) + nested('- ', '', n - MAX + 10), MAX - 9, 21],
    ['containers in a quote', n => '> :::details[T]\n'.repeat(n - 1) + '> x', MAX, 3],
  ])('%s: renders up to the limit, then shows text and reports the first marker', (_, make, line, column) => {
    const fits = renderActive(make(MAX));
    expect(fits.messages).toEqual([]);
    expect(renderActive(make(MAX + 1)).messages.slice(0, 1)).toEqual([tooDeep(line, column)]);
    for (const n of [MAX + 1, 300]) {
      const { html, messages } = renderActive(`before\n\n${make(n)}\n\n# after`);
      expect(messages.filter(m => m.message === MARKDOWN_TOO_DEEP)).toEqual([tooDeep(line + 2, column)]);
      expect(html).toContain('<p>before</p>');
      expect(html).toContain('after');
    }
  });

  it('keeps the levels within the limit and shows the other markers as written', () => {
    const { html } = renderActive(`${nested('> ', '', MAX + 3)}\n\n${nested('*a ', ' a*', MAX + 2)}`);
    expect(count(html, '<blockquote>')).toBe(MAX);
    expect(html).toContain('<p>> > > x</p>');
    expect(count(html, '<em>')).toBe(MAX);
    expect(html).toContain('<em>a *a *a x a* a* a</em>');
  });

  it('counts the levels a line is in, not the ones above it', () => {
    const deep = nested('- ', '', MAX);
    // Every line starts at the page again, also after a container and in one.
    const lines = [deep, deep, '', nested('> ', '', MAX), nested('>', '', MAX), '', ':::note', nested('- ', '', MAX - 1), nested('- ', '', MAX - 1), ':::', '', nested('1. ', '', MAX)];
    expect(renderActive(lines.join('\n')).messages).toEqual([]);
    expect(renderActive(lines.join('\r\n')).messages).toEqual([]);
    // A container that ends where its list item does.
    expect(renderActive(`${nested('1. ', '', MAX - 1).slice(0, -1)}:::note\n`.repeat(3)).messages).toEqual([]);
  });

  it('reads markers in code, math and text as text', () => {
    const marks = `${'> '.repeat(300)}a\n${'- '.repeat(300)}a\n${':::a\n'.repeat(300)}`;
    const { html, messages } = renderActive(`\`\`\`text\n${marks}\`\`\`\n\n- item\n\n  ~~~\n  ${'>'.repeat(300)}\n  ~~~\n\n      ${'* '.repeat(300)}a\n\ntext ${'> '.repeat(300)}\n\n${'- '.repeat(300)}`);
    expect(messages).toEqual([]);
    expect(html).toContain('<hr>');
  });

  it('takes a time that grows with the size, not with the square of the depth', () => {
    const start = performance.now();
    for (const open of ['> ', '>', '- ', '* ', '1. ']) expect(renderActive(open.repeat(65_536 / open.length) + 'a').messages).toEqual([tooDeep(1, open.length * MAX + 1)]);
    expect(performance.now() - start).toBeLessThan(15_000); // about 2 seconds; before, each threw after seconds or minutes
  });

  it('keeps the positions of what follows', () => {
    const { messages, html } = renderActive(`${nested('> ', '', 100)}\n\n\`\`\`calc\nx = 2\ny = nope\n\`\`\`\n\n:value[x] $z = {{x + 1}}$ :value[nope]`);
    expect(messages.map(m => [m.line, m.column])).toEqual([[1, 2 * MAX + 1], [5, 5], [8, 27]]);
    expect(html).toContain('>2</output>');
    expect(html).toContain('data-active-tex="z = {{x + 1}}"');
  });

  it('limits a processor every time it is used, and its copies', () => {
    const processor = createProcessor();
    const copy = processor();
    for (const p of [processor, processor, copy, copy]) {
      const file = p.processSync(nested('- ', '', MAX + 1));
      expect(file.messages.map(m => [m.reason, m.line, m.column, m.ruleId, m.source])).toEqual([[MARKDOWN_TOO_DEEP, 1, 2 * MAX + 1, 'error', 'active-md']]);
      expect(p.processSync('- a').messages).toEqual([]);
    }
  });

  it('leaves nothing in the data that a copy of a used processor takes', () => {
    let p = createProcessor();
    const pages = ['- a', '> a', '1 a', '[link](u)', '> - *a*', ':::note\n- b\n:::'];
    const expected = pages.map(page => String(p.processSync(page)));
    for (let i = 0; i < 3; i++) {
      p = p();
      expect(pages.map(page => String(p.processSync(page)))).toEqual(expected);
      expect(p.processSync(nested('- ', '', MAX + 1)).messages).toHaveLength(1);
    }
  });

  describe('with an extension that works on the tree while the processor parses', () => {
    /** A processor whose first parse runs `transform`. */
    const extended = (transform: (tree: Root) => void) => {
      const processor = createProcessor().freeze();
      const data = processor.data() as { fromMarkdownExtensions: unknown[] };
      let ran = false;
      data.fromMarkdownExtensions = [...data.fromMarkdownExtensions, { transforms: [(tree: Root) => {
        if (ran) return;
        ran = true;
        transform(tree);
      }] }];
      return processor;
    };
    const messages = (file: VFile) => file.messages.map(m => [m.reason, m.line, m.column]);

    it('limits another parse that the extension starts', () => {
      const plain = '> b\n\n- c\n\n:::note\nd\n:::', deep = nested('- ', '', MAX + 1), trees: Root[] = [];
      const outer = new VFile(`> a\n\n${deep}`), inner = new VFile(deep);
      const processor = extended(() => { trees.push(processor.parse(plain), processor.parse(inner)); });
      trees.push(processor.parse(outer), processor.parse(plain));
      const expected = createProcessor().parse(plain);
      expect([trees[0], trees[3]]).toEqual([expected, expected]);
      expect([messages(outer), messages(inner)]).toEqual([[[MARKDOWN_TOO_DEEP, 3, 2 * MAX + 1]], [[MARKDOWN_TOO_DEEP, 1, 2 * MAX + 1]]]);
    });

    it('takes one that is added after a parse', () => {
      const processor = createProcessor().freeze(), data = processor.data() as { fromMarkdownExtensions: unknown[] };
      processor.parse('- a');
      data.fromMarkdownExtensions = [...data.fromMarkdownExtensions, { transforms: [(tree: Root) => { tree.children.length = 0; }] }];
      expect(processor.parse('- a').children).toEqual([]);
    });

    it('gives it a tree within the limit, so that it can recurse into it', () => {
      const depth = (node: Nodes): number => ('children' in node ? Math.max(0, ...node.children.map(depth)) + (node.type === 'emphasis' ? 1 : 0) : 0);
      let seen: number | undefined;
      extended(tree => { seen = depth(tree); }).parse(nested('*a ', ' a*', MAX + 5));
      expect(seen).toBe(MAX);
    });
  });

  it.each([
    ['- > - - -', ['list', 'listItem', 'blockquote', 'thematicBreak']],
    ['* > * * *', ['list', 'listItem', 'blockquote', 'thematicBreak']],
    ['- 1. - - -', ['list', 'listItem', 'list', 'listItem', 'thematicBreak']],
    ['* 1. * * *', ['list', 'listItem', 'list', 'listItem', 'thematicBreak']],
    ['- * - - -', ['list', 'listItem', 'list', 'listItem', 'thematicBreak']],
    ['- - * * *', ['list', 'listItem', 'list', 'listItem', 'thematicBreak']],
  ])('keeps a thematic break after containers of another kind: %s', (page, expected) => {
    const types: string[] = [];
    const visit = (node: Nodes): void => { types.push(node.type); if ('children' in node) node.children.forEach(visit); };
    visit(createProcessor().parse(page));
    expect(types).toEqual(['root', ...expected]);
  });

  it('leaves the tree of a page within the limit as it was', () => {
    const tree = createProcessor().parse('> - *a [**b**](c)*\n>   1. d\n\n:::note\n- e\n:::');
    const types: string[] = [];
    const visit = (node: Nodes): void => { types.push(node.type); if ('children' in node) node.children.forEach(visit); };
    visit(tree);
    expect(types.join(' ')).toBe('root blockquote list listItem paragraph emphasis text link strong text list listItem paragraph text containerDirective list listItem paragraph text');
  });
});
