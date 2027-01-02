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

it('names the module that an error is in: by its number until its name is known, then by its name', () => {
  const valid = lib('x=1; export {x}');
  const error = (entries: unknown, limits = DEFAULT_LIMITS) => {
    const [d] = prepareModules(entries as ModuleEntry[], limits).diagnostics;
    return `${d!.span.block}: ${d!.message}`;
  };
  const hostError = () => { throw new Error('a secret of the host'); };
  expect(error({ length: 1 })).toBe('modules: expected a module list within the definition limit');
  expect(error([valid, valid], { ...DEFAULT_LIMITS, maxDefinitions: 1 })).toBe('modules: expected a module list within the definition limit');
  expect(error(new Proxy([], { get: hostError }))).toBe('modules: invalid module snapshot');
  expect(error([valid, , valid])).toBe('module:#2: expected an own data property');
  expect(error([valid, null])).toBe('module:#2: expected a module entry');
  expect(error([{ ...valid, name: 'a b' }])).toBe('module:#1: expected a Calc identifier within the source limit');
  expect(error([new Proxy(valid, { getOwnPropertyDescriptor: hostError })])).toBe('module:#1: invalid module snapshot');
  expect(error([{ name: 'm' }], { ...DEFAULT_LIMITS, maxSourceLength: 5 })).toBe('module:m: modules exceed the Calc source limit');
  expect(error([{ name: 'm' }])).toBe('module:m: expected an own data property');
  expect(error([{ name: 'm', kind: 'json' }])).toBe('module:m: expected a calc or value module');
  expect(error([valid, { name: 'm', kind: 'value', value: new Proxy({}, { ownKeys: hostError }) }])).toBe('module:m: invalid module snapshot');
  // The list itself is read again after the module.
  let reads = 0;
  expect(error(new Proxy([valid], { get: (list, key) => (key === 'length' && ++reads > 2 ? hostError() : Reflect.get(list, key)) }))).toBe('module:finance: invalid module snapshot');
});

it('reads each property of a host once, in order, and only those of the kind', () => {
  const reads: string[] = [];
  const watch = <T extends object>(path: string, target: T): T => new Proxy(target, new Proxy({}, {
    get: (_, trap: 'get') => (t: T, ...args: [string, unknown]) => {
      reads.push([path, trap, ...args.slice(0, 1).filter(a => typeof a === 'string')].join(' '));
      return Reflect[trap](t, ...args);
    },
  }));
  const result = prepareModules(watch('list', [
    watch('first', { name: 'd', kind: 'value', value: watch('data', { a: watch('array', [1, 2]), b: watch('record', { c: 3 }) }), source: '}' }),
    watch('second', { name: 'l', kind: 'calc', source: 'x=1; export {x}', value: {} }),
  ] as ModuleEntry[]));
  expect(result).toMatchObject({ ok: true, blocks: [{ id: 'module:d', text: 'module d {\na=[1,2]\nb={c:3}\nexport {a,b}\n}' }, { id: 'module:l', text: 'module l {\nx=1; export {x}\n}' }] });
  const own = 'getOwnPropertyDescriptor';
  expect(reads).toEqual([
    'list get length', 'list get length',
    `list ${own} 0`, `first ${own} name`, `first ${own} kind`, `first ${own} value`, 'data getPrototypeOf', 'data ownKeys',
    `data ${own} a`, 'array get length', 'array ownKeys', `array ${own} 0`, `array ${own} 1`,
    `data ${own} b`, 'record getPrototypeOf', 'record ownKeys', `record ${own} c`,
    'list get length', `list ${own} 1`, `second ${own} name`, `second ${own} kind`, `second ${own} source`,
    'list get length',
  ]);
});

it('gives frozen blocks', () => {
  const result = prepareModules([data({ x: 1 })]);
  if (!result.ok) throw new Error('expected prepared blocks');
  expect([result.blocks, ...result.blocks].every(Object.isFrozen)).toBe(true);
});
