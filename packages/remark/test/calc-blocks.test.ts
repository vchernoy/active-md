import { DEFAULT_LIMITS, prepareModules } from '@vchernoy/calc';
import type { Root } from 'mdast';
import { describe, expect, it } from 'vitest';
import { takeCalcBlocks } from '../src/calc-blocks.js';
import { createProcessor } from '../src/index.js';
import { readModuleSnapshot, type ModuleSnapshot } from '../src/module-snapshot.js';

const take = (source: string, options: Partial<Parameters<typeof takeCalcBlocks>[1]> = {}) => {
  const tree: Root = createProcessor().parse(source);
  return { tree, ...takeCalcBlocks(tree, { source, before: 0, isConditional: () => false, keep: false, ...options }) };
};
const types = (tree: Root) => tree.children.map(node => node.type);

describe('the calc blocks of a page', () => {
  const source = 'Intro\n\n```calc\na = 1\nb = 2\n```\n\n```js\nx\n```\n\n> - ```calc\n>   c = 3\n>\n>     d = 4\n>   ```\n\nEnd';

  it('leave the tree, numbered after the blocks before them', () => {
    const { tree, blocks, problems } = take(source, { before: 2 });
    expect(blocks).toEqual([{ id: 'calc-3', text: 'a = 1\nb = 2', line: 4 }, { id: 'calc-4', text: 'c = 3\n\n  d = 4', line: 13 }]);
    expect(types(tree)).toEqual(['paragraph', 'code', 'blockquote', 'paragraph']);
    expect(problems).toEqual([]);
  });

  it('stay as code for an author', () => {
    const { tree, blocks } = take(source, { keep: true });
    expect(types(tree)).toEqual(['paragraph', 'code', 'code', 'blockquote', 'paragraph']);
    expect(blocks.map(block => block.id)).toEqual(['calc-1', 'calc-2']);
  });

  it('give places in the document, past the indentation that Markdown removed', () => {
    const { placeOf } = take(source);
    const at = (block: string, line: number, column: number) => placeOf({ block, line, column });
    expect(at('calc-1', 2, 5)).toEqual({ line: 5, column: 5 });
    expect(at('calc-2', 1, 1)).toEqual({ line: 13, column: 5 });
    // The two spaces before d belong to the block's text. An empty line has nothing removed.
    expect(at('calc-2', 3, 3)).toEqual({ line: 15, column: 7 });
    expect(at('calc-2', 2, 1)).toEqual({ line: 14, column: 1 });
    // The end of a program can be a line after the last one.
    expect(at('calc-1', 3, 1)).toEqual({ line: 6, column: 1 });
    expect(at('calc-9', 1, 1)).toBeUndefined();
  });

  it('are refused under a condition, and then also leave the tree and take no number', () => {
    const { tree, blocks, problems } = take(source, { isConditional: node => node.value.startsWith('a'), keep: true });
    expect(blocks.map(({ id, text }) => [id, text])).toEqual([['calc-1', 'c = 3\n\n  d = 4']]);
    expect(types(tree)).toEqual(['paragraph', 'code', 'blockquote', 'paragraph']);
    expect(problems).toEqual([{ message: "calc blocks can't be inside :::when; definitions are global, use if()", node: expect.objectContaining({ type: 'code' }) }]);
  });
});

describe('the blocks of the host\'s modules', () => {
  const prepared = prepareModules([{ name: 'data', kind: 'value', value: { price: 15 } }, { name: 'rates', kind: 'calc', source: 'x = 1\nexport {x}' }]);
  if (!prepared.ok) throw new Error('invalid fixture');
  const invalid = { problem: 'Expected a successful public Calc module snapshot from prepareModules' };

  it('come first and keep their module\'s name', () => {
    const modules = readModuleSnapshot(prepared);
    expect(modules).toEqual({
      blocks: prepared.blocks.map(({ text }, i) => ({ id: `calc-${i + 1}`, text, line: 1 })),
      names: new Map([['calc-1', 'data'], ['calc-2', 'rates']]),
    });
    expect(readModuleSnapshot(undefined)).toEqual({ blocks: [], names: new Map() });
  });

  it('are refused if there are more than the page may define', () => {
    expect(readModuleSnapshot(prepared, { ...DEFAULT_LIMITS, maxDefinitions: 2 })).toHaveProperty('blocks');
    expect(readModuleSnapshot(prepared, { ...DEFAULT_LIMITS, maxDefinitions: 1 })).toEqual({ problem: 'too many definitions in the module snapshot' });
  });

  const block = (id: unknown, text: unknown) => Object.freeze({ id, text });
  const frozen = (...blocks: unknown[]) => ({ ok: true, blocks: Object.freeze(blocks) });
  const good = 'module a {\nx = 1\n}';
  it.each<[string, unknown]>([
    ['null', null],
    ['a failed result', prepareModules([{ name: 'bad', kind: 'value', value: null }])],
    ['a list that can change', { ok: true, blocks: [...prepared.blocks] }],
    ['a block that can change', frozen({ id: 'module:a', text: good })],
    ['a missing block', frozen(block('module:a', good), null)],
    ['another kind of ID', frozen(block('calc-1', good))],
    ['an ID that is no string', frozen(block(1, good))],
    ['text that is no string', frozen(block('module:a', 1))],
    ['text of another module', frozen(block('module:b', good))],
    ['text after the module', frozen(block('module:a', `${good}\ny = 2`))],
  ])('are refused for %s', (_, snapshot) => {
    expect(readModuleSnapshot(snapshot as ModuleSnapshot)).toEqual(invalid);
  });
  it('are accepted in the form that the cases above change', () => {
    expect(readModuleSnapshot(frozen(block('module:a', good)) as unknown as ModuleSnapshot)).toHaveProperty('blocks.length', 1);
  });
});
