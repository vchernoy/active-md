import { expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse } from '../src/index.js';
import { prepareModules, type ModuleEntry } from '../src/index.js';

const data = (value: unknown): ModuleEntry => ({ name: 'sp500', kind: 'value', value });
const lib = (source: string): ModuleEntry => ({ name: 'finance', kind: 'calc', source });

it('shares an immutable snapshot across documents and resolves dependencies in order', () => {
  const prices = [110, 100, 110];
  const result = prepareModules([
    data({ firstYear: 2020, prices, history: [{ ticker: 'VOO', price: 12 }], samples: [[1], [3, 5]] }),
    lib('import sp500\nfn cost(n) n * sp500.prices[1]\nexport {cost} // }'),
  ]);
  expect(result.diagnostics).toEqual([]);
  if (!result.ok) throw new Error('expected prepared blocks');
  prices[1] = 0;
  for (const id of ['en', 'ru']) {
    const p = parse([...result.blocks, { id, text: `
      input shares = 2
      total = finance.cost(shares)
      check = sp500.prices[2] + sp500.firstYear + sp500.history[0].price + sp500.samples[1][0]
    ` }]);
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('total')).toMatchObject({ value: 200 });
    expect(s.get('check')).toMatchObject({ value: 2145 });
    s.set('shares', 3);
    expect(s.get('total')).toMatchObject({ value: 300 });
  }
  const p = parse([...result.blocks, { id: 'page', text: 'x=1\ny=unknown' }]);
  expect(p.diagnostics[0]?.span).toMatchObject({ block: 'page', line: 2, column: 3 });
});

it('treats quotes, braces, slashes and newlines in values as data', () => {
  const label = '"}\ninput hacked = 42 // \\';
  const result = prepareModules([data({ label }), lib('x = "}"\nexport {x}')]);
  if (!result.ok) throw new Error('expected prepared blocks');
  const p = parse([...result.blocks, { id: 'page', text: 'label = sp500.label' }]);
  expect(p.diagnostics).toEqual([]);
  expect(p.inputs).toHaveLength(0);
  expect(createSession(p).get('label')).toMatchObject({ value: label });
});

it.each([
  [lib('x=1; export {x} }\ninput hacked=1\nmodule second { y=1; export {y}')],
  [lib('x=1; export {x}'), lib('x=1; export {x}')],
  [lib('import sp500\nx=sp500.y; export {x}'), data({ y: 1 })],
  [lib('import finance\nx=1; export {x}')],
  [{ ...lib('x=1; export {x}'), name: 'unsafe { x=1; export {x} }\nmodule m' }],
  [data({ 'field\ninput hacked': 1 })],
  [data({ prices: [{ 'a:1};input p=1': 1 }] })],
  [data({ input: 1 })],
  [data({ prices: [1, '2'] })],
  [data({ prices: [{ a: 1 }, { b: 2 }] })],
  [data({ prices: [] })],
  [data({ x: {} })],
  [data({ x: [1, , 3] })],
  [data({ x: null })],
  [data({ x: NaN })],
  [data({ x: Infinity })],
  [data({ x: false })],
  [data({ x: new Date(0) })],
  [data({ x: '\uD800' })],
  [data({ x: 'я'.repeat(2049) })],
  [data([1, 2])],
])('rejects invalid entries atomically (#%#)', (...entries) => {
  const result = prepareModules(entries);
  expect(result.ok).toBe(false);
  expect(result).not.toHaveProperty('blocks');
  expect(result.diagnostics[0]).toMatchObject({ severity: 'error', span: { block: expect.stringMatching(/^module:/) } });
});

it('never invokes getters or toJSON when converting JSON values', () => {
  let called = false;
  const getter = () => { called = true; return 1; };
  for (const x of [
    { toJSON: getter },
    Object.defineProperty({}, 'x', { enumerable: true, get: getter }),
    Object.defineProperty([1], 0, { enumerable: true, get: getter }),
  ]) expect(prepareModules([data({ x })]).ok).toBe(false);
  expect(called).toBe(false);
});

it('bounds aggregate expansion, depth, definitions and document source', () => {
  const entries = [data({ prices: [1, 2] }), lib('x=1; export {x}')];
  const result = prepareModules(entries);
  if (!result.ok) throw new Error('expected valid registry');
  const maxSourceLength = result.blocks.reduce((n, b) => n + b.text.length, 0);
  const limits = { ...DEFAULT_LIMITS, maxSourceLength };
  expect(prepareModules(entries, limits).ok).toBe(true);
  expect(prepareModules(entries, { ...limits, maxSourceLength: maxSourceLength - 1 }).ok).toBe(false);
  expect(parse([...result.blocks, { id: 'page', text: 'v=1' }], limits).diagnostics[0]?.message).toMatch(/too long/);
  expect(prepareModules(entries, { ...limits, maxDefinitions: 2 }).ok).toBe(false);
  expect(prepareModules(entries, { ...limits, maxDepth: 1 }).ok).toBe(false);
  const cyclic: unknown[] = [];
  cyclic.push(cyclic);
  expect(prepareModules([data({ cyclic })]).ok).toBe(false);
  expect(prepareModules([data({ prices: Array(10_001).fill(1) })]).ok).toBe(false);
});

it('binds an external calculator to reader state without mutating the shared data', () => {
  const modules = prepareModules([
    data({ prices: [100, 125] }),
    lib(`import sp500
      input shares = 1
      gainPerShare = sp500.prices[1] - sp500.prices[0]
      fn gain(n) n * gainPerShare
      profit = gain(shares)
      export {profit, gain}`),
  ]);
  if (!modules.ok) throw new Error('invalid snapshot');
  const p = parse([...modules.blocks, { id: 'page', text: `input n = 2
    module owned = finance with {shares: n}
    current = owned.profit
    example = owned.gain(3)` }]);
  expect(p.diagnostics).toEqual([]);
  const first = createSession(p);
  const second = createSession(p);
  first.set('n', 4);
  expect(first.get('current')).toMatchObject({ value: 100 });
  expect(second.get('current')).toMatchObject({ value: 50 });
  expect(first.get('example')).toMatchObject({ value: 75 });
});
