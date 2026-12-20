import { DEFAULT_LIMITS, prepareModules, type ModuleEntry } from '@vchernoy/calc';
import { expect, it } from 'vitest';
import { renderActive, type RenderOptions } from '../src/index.js';

const prepare = (...entries: ModuleEntry[]) => {
  const modules = prepareModules(entries);
  if (!modules.ok) throw new Error('invalid fixture');
  return modules;
};
const modules = prepare({ name: 'data', kind: 'value', value: { price: 15 } });
const page = 'Intro\n\n```calc\nx = data.price\n```\n\n:value[x]';

it('keeps host modules opt-in and out of visible source blocks', () => {
  expect(renderActive(page).messages.some(m => m.severity === 'error')).toBe(true);
  const result = renderActive(page, { modules, showCalc: true });
  expect(result.messages).toEqual([]);
  expect(result.html.match(/<pre>/g)).toHaveLength(1);
  expect(result.html).toContain('>15</output>');
  const plain = page.replace('data.price', '3');
  expect(renderActive(plain, { modules: prepare() }).html).toBe(renderActive(plain).html);
  expect(renderActive(page).messages.some(m => m.severity === 'error')).toBe(true);
});

it('preserves page positions and fails a conflicting document without embedding either source', () => {
  for (const text of ['x = missingValue', 'data = 3']) {
    const result = renderActive(page.replace('x = data.price', text), { modules });
    expect(result.messages[0]).toMatchObject({ severity: 'error', line: 4 });
    expect(result.program).toBeUndefined();
    expect(result.html).not.toContain('data-active-calc');
  }
});

it('reports module positions separately from Markdown lines', () => {
  const big = prepare({ name: 'prices', kind: 'calc', source: 'x = 1 + 2 * 3\nexport {x}' });
  const result = renderActive('Intro', { modules: big, limits: { ...DEFAULT_LIMITS, maxDepth: 1 } });
  expect(result.messages[0]).toMatchObject({ severity: 'error', message: expect.stringMatching(/^module:prices:2:/) });
  expect(result.messages[0]?.line).toBeUndefined();
  expect(result.html).not.toContain('data-active-calc');
});

it('counts host and page against the same definition and source limits', () => {
  const maxSourceLength = modules.blocks[0]!.text.length + 'x = data.price'.length;
  expect(renderActive(page, { modules, limits: { ...DEFAULT_LIMITS, maxSourceLength } }).messages).toEqual([]);
  for (const cap of [{ maxSourceLength: maxSourceLength - 1 }, { maxDefinitions: 3 }]) {
    const result = renderActive(page, { modules, limits: { ...DEFAULT_LIMITS, ...cap } });
    expect(result.messages.some(m => m.severity === 'error')).toBe(true);
    expect(result.html).not.toContain('data-active-calc');
    expect(result.html).not.toContain('module data');
  }
});

it('does not fall back to the page if a JavaScript caller passes a failed snapshot', () => {
  const failed = prepareModules([{ name: 'bad', kind: 'value', value: null }]);
  for (const bad of [failed, null, JSON.parse(JSON.stringify(modules)), { ok: true, blocks: [{ id: 'module:x', text: 'x = 2' }] }]) {
    const result = renderActive(page.replace('data.price', '5'), { modules: bad } as RenderOptions);
    expect(result.messages[0]?.severity).toBe('error');
    expect(result.html).not.toContain('data-active-calc');
    expect(result.html).not.toContain('<output');
  }
});
