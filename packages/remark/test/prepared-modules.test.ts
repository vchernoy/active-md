import { DEFAULT_LIMITS, parse, prepareModules, type ModuleEntry } from '@vchernoy/calc';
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

it('leaves an empty page if the snapshot is refused, or if any Calc next to it has an error', () => {
  const empty = '<div class="active-doc"></div>';
  const text = '# Title\n\nIntro\n\n:::note\n:value[x] of 3\n:::\n\n```calc\nx = 1\n```\n';
  const refused = JSON.parse(JSON.stringify(modules)) as typeof modules;
  expect(renderActive(text, { modules: refused, showCalc: true })).toEqual({
    html: empty, messages: [{ severity: 'error', message: 'Expected a successful public Calc module snapshot from prepareModules' }],
  });
  expect(renderActive(text.replace('x = 1', 'x = nothing'), { modules, showCalc: true })).toEqual({
    html: empty, messages: [{ severity: 'error', line: 10, column: 5, message: 'unknown name "nothing"' }],
  });
  const deep = prepare({ name: 'prices', kind: 'calc', source: 'x = 1 + 2 * 3\nexport {x}' });
  const { html, program, messages } = renderActive(text, { modules: deep, showCalc: true, limits: { ...DEFAULT_LIMITS, maxDepth: 1 } });
  expect({ html, program }).toEqual({ html: empty });
  expect(messages[0]!.message).toMatch(/^module:prices:2:/);
});

it('never names a host module line or leaks a module-private local in document errors (#783)', () => {
  const rates = prepare({ name: 'rates', kind: 'calc', source: 'low = 2\nw = {\n  inner = 3\n  inner\n}\nexport { low, w }' });
  const localRef = renderActive('# T\n\nfirst\n\nsecond\n\n```calc\nx = inner\n```\n', { modules: rates });
  expect(localRef.messages).toHaveLength(1);
  expect(localRef.messages[0]).toMatchObject({ severity: 'error', line: 8 });
  expect(localRef.messages[0]!.message).toBe('unknown name "inner"');
  expect(localRef.messages[0]!.message).not.toMatch(/line \d+|is local to|calc-1/);

  const conflict = renderActive('# T\n\nfirst\n\nsecond\n\n```calc\nrates = 3\n```\n', { modules: rates });
  const already = conflict.messages.find(m => m.message.includes('already defined'));
  expect(already).toBeDefined();
  expect(already!.message).toBe('"rates" is already defined in module rates; each name is defined once');
  expect(already!.message).not.toMatch(/line \d+|calc-1/);
});

it('keeps the module own line number for errors inside the module itself (#783)', () => {
  const program = parse([
    { id: 'calc-1', text: 'module rates {\n  w = {\n    a = 1\n    a = 2\n    a\n  }\n  export { w }\n}', line: 1, module: 'rates' },
  ]);
  expect(program.diagnostics).toEqual([
    expect.objectContaining({
      severity: 'error',
      message: '"a" is already defined in this block (line 3)',
      span: expect.objectContaining({ block: 'calc-1', line: 4 }),
    }),
  ]);
});


it('names the module of a call that failed inside it, and the line of a call in the document (#783)', () => {
  const rates = prepare(
    { name: 'base', kind: 'calc', source: 'fn inv(x) 1 / x\nexport { inv }' },
    { name: 'rates', kind: 'calc', source: 'import base\nfn half(x) base.inv(x) / 2\nbad = base.inv(0)\nexport { half, bad }' },
    { name: 'plan', kind: 'calc', source: 'import base\ninput n = 0\nq = base.inv(n)\nexport { q }' },
  );
  const messages = renderActive('```calc\nzero = 0\na = rates.half(zero)\nb = base.inv(zero)\nc = plan().q\n```\n\n:value[a] :value[b] :value[c] :value[rates.half(0)]', { modules: rates }).messages.map(m => m.message);
  expect(messages).toEqual([
    'division by zero (in base.inv, called in module rates)',
    'division by zero (in base.inv, called on line 4)',
    'division by zero (in base.inv, called in module plan)',
    'division by zero (in base.inv, called in module rates)',
  ]);
});

it('still names the block of a local of the document when a module has a local of the same name (#783)', () => {
  const rates = prepare({ name: 'rates', kind: 'calc', source: 'w = {\n  inner = 3\n  inner\n}\nexport { w }' });
  const { messages } = renderActive('Intro\n\n```calc\nx = {\n  inner = 2\n  inner\n}\ny = inner\n```', { modules: rates });
  expect(messages.map(m => [m.line, m.message])).toEqual([[8, 'unknown name "inner"; "inner" is local to the block on line 5']]);
});
