import { expect, it, vi } from 'vitest';
import { createSession, evaluate, parse, DEFAULT_LIMITS, withinPage, pageStepsUsed, inputMembers, type InputValue } from '../src/index.js';

const patch = (...entries: [string, InputValue][]) => new Map(entries);
function make(text: string, limits = DEFAULT_LIMITS) {
  const p = parse([{ id: 'test', text }], limits);
  expect(p.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  return createSession(p, limits);
}
const value = (n: number) => ({ kind: 'value', value: n });

it.each([false, true])('moves capacity from current nondefault arrays in either map order (%s)', reverse => {
  const s = make(Array.from({ length: 9 }, (_, i) => `input x${i} = []`).join('\n') + '\ncount = len(x0) + len(x8)');
  const full = Array.from({ length: 250 }, (_, i) => i);
  for (let i = 0; i < 8; i++) expect(s.set('x' + i, full)).toBeUndefined();
  const before = s.allInputValues();
  const notify = vi.fn();
  s.subscribe(notify);
  expect(s.setMany(patch(['x8', [99]]))).toContain('2000');
  expect(s.allInputValues()).toEqual(before);
  expect(notify).not.toHaveBeenCalled();
  const entries: [string, InputValue][] = [['x8', full], ['x0', []]];
  expect(s.setMany(new Map(reverse ? entries.reverse() : entries))).toBeUndefined();
  expect(s.allInputValues().get('x8')).toEqual(full);
  expect(s.allInputValues().get('x0')).toEqual([]);
  expect(s.get('count')).toEqual(value(250));
  expect(notify).toHaveBeenCalledExactlyOnceWith(new Set(['x0', 'x8']));
});

it.each([false, true])('moves deep array members at capacity between record and array inputs (%s)', reverse => {
  const s = make('input src = [[1]]\ninput dst = {items:[[2]]}\na = len(src)\nb = len(dst.items)');
  const full = Array.from({ length: 8 }, () => Array.from({ length: 249 }, () => 1));
  expect(inputMembers(full)).toBe(2000);
  // Start from nondefault current values (not the small defaults).
  expect(s.set('dst', { items: [] })).toBeUndefined();
  expect(s.set('src', full)).toBeUndefined();
  const notify = vi.fn();
  s.subscribe(notify);
  const entries: [string, InputValue][] = [['dst', { items: full }], ['src', []]];
  expect(s.setMany(new Map(reverse ? entries.reverse() : entries))).toBeUndefined();
  expect(s.get('a')).toEqual(value(0));
  expect(s.get('b')).toEqual(value(8));
  expect(s.allInputValues().get('dst')).toEqual({items: full});
  const before = s.allInputValues();
  expect(s.setMany(patch(['src', [[1]]], ['dst', {items: full}]))).toContain('2000');
  expect(s.allInputValues()).toEqual(before);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(s.setMany(patch(['dst', {items: []}], ['src', [[1]]]))).toBeUndefined();
});

const source = [
  'input n = 1 in 0..9',
  'input choice = 1 in [0, 1, 4]',
  'input label = "a" in ["a", "b"]',
  'input picks = [1] in 0..9',
  'input rec = {qty:1, inner:{xs:[1]}} in {qty:0..9, inner:{xs:array[..2] of 0..5}}',
  'total = n + rec.qty + sum(picks)',
  'cached = for x in picks do x * n',
].join('\n');

it('rejects all invalid target/type/shape/domain cases without touching inputs, cache, budget or listeners', () => {
  const s = make(source);
  expect(s.set('n', 2)).toBeUndefined();
  const before = s.allInputValues(), cached = s.get('cached'), total = s.get('total');
  const notify = vi.fn(); s.subscribe(notify);
  const invalid: [string, InputValue, string][] = [
    ['unknown', 1, 'not an input'], ['total', 1, 'not an input'],
    ['pi', 1, 'not an input'], ['rec.qty', 1, 'not an input'],
    ['n', '3', 'takes a number'], ['n', null as unknown as InputValue, 'missing one'],
    ['n', NaN, 'enter a number'], ['n', Infinity, 'enter a number'], ['n', 10, '0 to 9'],
    ['choice', 3, 'choose one of'], ['label', 2, 'valid string'], ['label', 'c', 'string domain'],
    ['picks', 3, 'array of numbers'], ['picks', [NaN], 'finite number'],
    ['picks', [10], 'choose values'], ['picks', new Array(257).fill(1), 'at most 256'],
    ['rec', {qty: 1}, 'missing data field'], ['rec', {qty:1, inner:{xs:[6]}}, 'outside 0..5'],
    ['rec', {qty:1, inner:{xs:[1,2,3]}}, 'length'], ['rec', {qty:1, inner:{xs:1}}, 'array'],
    ['rec', {qty:1, inner:{xs:[1]}, extra:2}, 'unexpected fields'],
  ];
  withinPage(DEFAULT_LIMITS, () => {
    const used = pageStepsUsed();
    for (const [name, v, problem] of invalid) {
      // Always include a distinct valid earlier edit, even in cases where n itself fails.
      const edits = name === 'n' ? patch(['choice', 4], [name, v]) : patch(['n', 3], [name, v]);
      expect(s.setMany(edits), name).toContain(problem);
      expect(s.allInputValues()).toEqual(before);
      for (const [key, original] of before) expect(s.allInputValues().get(key)).toBe(original);
      expect(s.get('cached')).toBe(cached);
      expect(s.get('total')).toBe(total);
    }
    expect(pageStepsUsed()).toBe(used);
  });
  expect(notify).not.toHaveBeenCalled();
});

it('preflights combined cap and rejects even if every target on its own is valid', () => {
  const s = make(Array.from({ length: 9 }, (_, i) => `input x${i} = []`).join('\n'));
  const full = new Array(250).fill(1);
  const before = s.allInputValues(), changed = vi.fn();
  s.subscribe(changed);
  expect(s.setMany(new Map([...before.keys()].map(name => [name, full])))).toBe('array inputs can hold at most 2000 values in one document');
  expect(s.allInputValues()).toEqual(before);
  expect(changed).not.toHaveBeenCalled();
});

it('stops at the first value that makes the change too large, before it looks at the rest', () => {
  const s = make(Array.from({ length: 10 }, (_, i) => `input x${i} = []`).join('\n'));
  const full = new Array(250).fill(1);
  const values = Array.from({ length: 10 }, (_, i): [string, InputValue] => ['x' + i, i < 9 ? full : 'no array']);
  expect(s.setMany(new Map(values))).toBe('array inputs can hold at most 2000 values in one document');
  // The other eight together are exactly at the limit.
  expect(s.setMany(new Map(values.slice(1)))).toContain('"x9" takes an array');
});

it.each(['set', 'setMany', 'apply'] as const)('counts the members that a host value adds while %s reads it', write => {
  const s = make(Array.from({ length: 9 }, (_, i) => `input x${i} = []`).join('\n'));
  const ones = (n: number): number[] => new Array(n).fill(1);
  for (let i = 0; i < 7; i++) s.set('x' + i, ones(256));
  // Room for 208 more. Reading the value fills it through another input, if the session takes a write now.
  let nested: string | undefined;
  const value = new Proxy(ones(208), { get: (target, key) => {
    if (key === '0') nested = s.set('x8', ones(208));
    return Reflect.get(target, key) as unknown;
  } });
  const outer = write === 'set' ? s.set('x7', value) : write === 'setMany' ? s.setMany(patch(['x7', value])) : s.apply(undefined, { name: 'x7', value });
  // A plain set lets the nested write in, which leaves no room for its own. The others refuse the nested write.
  if (write === 'set') expect([nested, outer]).toEqual([undefined, 'array inputs can hold at most 2000 values in one document']);
  else expect([nested, outer]).toEqual(['an action is already in progress', undefined]);
  expect([...s.allInputValues().values()].reduce<number>((n, v) => n + inputMembers(v), 0)).toBe(2000);
});

it('accepts valid property names and zero values, with own record fields', () => {
  const s = make('input constructor = 1\ninput prototype = 2\ninput __proto__ = 3\ninput rec = {constructor:1, prototype:2, __proto__:3}\n' +
    'total = constructor + prototype + __proto__ + rec.constructor + rec.prototype + rec.__proto__');
  const rec = Object.fromEntries([['constructor', 0], ['prototype', 4], ['__proto__', 5]]);
  expect(s.setMany(patch(['constructor', 0], ['prototype', 1], ['__proto__', 2], ['rec', rec]))).toBeUndefined();
  expect(s.get('total')).toEqual(value(12));
  expect(Object.hasOwn(s.allInputValues().get('rec') as object, '__proto__')).toBe(true);
  expect(s.allInputValues().get('__proto__')).toBe(2);
});

it('copies and freezes all values before host validation, keeps no-ops and uses one dirty union', () => {
  const s = make(source);
  const cached = s.get('cached');
  const seen: unknown[] = [];
  const original = s.allInputValues();
  s.subscribe(names => seen.push([new Set(names), s.get('total'), s.get('cached')]));
  const rec = {qty: 4, inner: {xs:[3]}};
  const picks = [3, 4];
  const check = vi.fn((name: string, v: InputValue) => {
    // Both structured inputs are already captured before this callback can alter the caller's objects.
    if (name === 'n') { rec.qty = 9; picks[0] = 8; }
    if (typeof v === 'object') expect(Object.isFrozen(v)).toBe(true);
    expect(s.allInputValues()).toEqual(original);
    return undefined;
  });
  expect(s.setMany(patch(['picks', picks], ['rec', rec], ['n', 0]), check)).toBeUndefined();
  expect(s.get('total')).toEqual(value(11));
  expect(s.get('cached')).toMatchObject({items:[0, 0]});
  expect(check.mock.calls.map(([name]) => name)).toEqual(['n', 'picks', 'rec']);
  expect(seen).toEqual([[new Set(['n', 'picks', 'rec.qty', 'rec.inner.xs', 'rec', 'total', 'cached']), value(11), s.get('cached')]]);
  const snapshot = s.allInputValues(), kept = s.get('cached'), scalar = s.get('total');
  expect(kept).not.toBe(cached);
  const saved = snapshot.get('rec') as typeof rec;
  for (const item of [saved, saved.inner, saved.inner.xs, snapshot.get('picks')]) expect(Object.isFrozen(item)).toBe(true);
  rec.inner.xs[0] = 5; picks[1] = 9;
  expect(saved).toEqual({qty:4, inner:{xs:[3]}});
  expect(snapshot.get('picks')).toEqual([3,4]);
  expect(s.setMany(patch(['n', 0], ['picks', [3,4]], ['rec', {qty:4,inner:{xs:[3]}}]))).toBeUndefined();
  expect(s.setMany(new Map())).toBeUndefined();
  expect(s.get('cached')).toBe(kept);
  expect(s.get('total')).toBe(scalar);
  expect(s.allInputValues().get('rec')).toBe(saved);
  expect(seen).toHaveLength(1);
  expect(evaluate(s.program, snapshot).get('total')).toEqual(s.get('total'));
});

it('rejects invalid host callbacks or malformed iterators without reentrant writes', () => {
  const s = make(source);
  const before = s.allInputValues(), notify = vi.fn();
  s.subscribe(notify);
  const map = patch(['n', 2]);
  Object.defineProperty(map, Symbol.iterator, { value: function* () {
    expect(s.set('n', 8)).toContain('in progress');
    expect(s.setMany(patch(['choice', 4]))).toContain('in progress');
    expect(s.apply('{n:9}')).toContain('in progress');
    s.reset();
    yield ['n', 2]; yield ['n', 3];
  } });
  expect(s.setMany(map)).toContain('more than once');
  const hostile = patch(['n',2]);
  Object.defineProperty(hostile, Symbol.iterator, { value: function* () { yield ['n',2]; throw Error('iterator'); } });
  expect(s.setMany(hostile)).toBe('invalid input map');
  const inaccessible = new Proxy([1], { get() { throw Error('bad'); } });
  expect(s.setMany(patch(['n', 3], ['picks', inaccessible]))).toContain('array of numbers');
  const getter = [1];
  Object.defineProperty(getter, '0', { get() {
    expect(s.set('n', 8)).toContain('in progress');
    expect(s.setMany(patch(['choice', 4]))).toContain('in progress');
    expect(s.apply('{n:9}')).toContain('in progress');
    s.reset();
    return NaN;
  } });
  expect(s.setMany(patch(['n', 2], ['picks', getter]))).toContain('finite number');
  expect(s.setMany(patch(['n', 4], ['label', 'b']), name => {
    expect(s.set('n', 8)).toContain('in progress');
    expect(s.apply('{n:9}')).toContain('in progress');
    expect(s.setMany(patch(['choice', 4]))).toContain('in progress');
    s.reset();
    return name === 'label' ? 'host refused' : undefined;
  })).toContain('host refused');
  expect(() => s.setMany(patch(['n', 4]), () => { throw Error('validator'); })).toThrow('validator');
  expect(s.allInputValues()).toEqual(before);
  expect(notify).not.toHaveBeenCalled();
  // Existing apply guard also blocks setMany from its validator.
  expect(s.apply('{n:2}', undefined, () => s.setMany(patch(['choice', 4])))).toContain('in progress');
  expect(s.allInputValues()).toEqual(before);
  expect(s.setMany(patch(['n', 0]))).toBeUndefined();
  expect(s.get('n')).toEqual(value(0));
});

it('keeps enclosing batch edits pending even after a rejected transaction, and joins a valid one once', () => {
  const s = make('input a = 1 in 0..9\ninput b = 2 in 0..9\ninput c = 3\ntotal = a+b+c\nxs = [total]');
  const before = s.get('xs'), changed = vi.fn();
  s.subscribe(changed);
  s.batch(() => {
    expect(s.set('a', 4)).toBeUndefined();
    expect(s.setMany(patch(['a', 5], ['b', 99]))).toBeTruthy();
    expect(s.inputValues()).toEqual(new Map([['a', 4], ['b', 2], ['c', 3]]));
    expect(s.get('total')).toEqual(value(6));
    expect(s.get('xs')).toBe(before);
    expect(changed).not.toHaveBeenCalled();
    s.batch(() => expect(s.setMany(patch(['b', 5], ['c', 0]))).toBeUndefined());
    expect(s.inputValues()).toEqual(new Map([['a', 4], ['b', 5], ['c', 0]]));
    expect(s.get('total')).toEqual(value(6));
    expect(changed).not.toHaveBeenCalled();
  });
  expect(s.get('total')).toEqual(value(9));
  expect(changed).toHaveBeenCalledExactlyOnceWith(new Set(['a', 'b', 'c', 'total', 'xs']));
  // An action retains its existing behavior: it settles preceding batch writes first.
  s.batch(() => {
    expect(s.setMany(patch(['a', 1], ['b', 1]))).toBeUndefined();
    expect(s.apply('{c:total}')).toBeUndefined();
  });
  expect(s.get('total')).toEqual(value(4));
  expect(changed).toHaveBeenCalledTimes(3);
});

it('commits inputs even for downstream errors and propagates postcommit listener throws', () => {
  const s = make('input a = 1\ninput b = 2\nratio = 1 / (a-b)');
  const stop = s.subscribe(() => {
    expect(s.get('ratio')?.kind).toBe('error');
    expect(s.inputValues()).toEqual(new Map([['a', 0], ['b', 0]]));
    expect(s.setMany(patch(['a', 3]))).toContain('in progress');
    expect(s.set('a', 3)).toContain('in progress');
    expect(s.apply('{a:3}')).toContain('in progress');
    throw Error('listener');
  });
  expect(() => s.setMany(patch(['a', 0], ['b', 0]))).toThrow('listener');
  stop();
  expect(s.inputValues()).toEqual(new Map([['a', 0], ['b', 0]]));
  expect(s.get('ratio')?.kind).toBe('error');
  expect(s.setMany(patch(['a', 1]))).toBeUndefined();
  expect(s.get('ratio')).toEqual(value(1));
});

it('spends only the ordinary single-pass and page budgets, never rolls back accepted inputs for budget errors', () => {
  const limits = { ...DEFAULT_LIMITS, maxSteps: 2000, maxPageSteps: 5000 };
  const s = make('input a = 0 in 0..5000\ninput b = 0 in 0..5000\nd1 = sum(range(1, a))\nd2 = sum(range(1, b))', limits);
  expect(s.setMany(patch(['a', 800], ['b', 800]))).toBeUndefined();
  expect(s.inputValues()).toEqual(new Map([['a',800], ['b',800]]));
  expect(s.get('d1')).toEqual(value(320400));
  expect(s.get('d2')).toMatchObject({kind:'error',message:'the calculation took too many steps (limit 2000)'});
  const page = make('input n = 200 in 0..5000\ninput free = 1\nxs = range(1, n)\nlight = free + 1', limits);
  const heavy = page.compile('sum(range(1, n)) + sum(range(1, n))');
  page.get('xs');
  withinPage(limits, () => {
    for (let i = 0; i < 20; i++) heavy.evaluate();
    expect(page.setMany(patch(['n', 3], ['free', 7]))).toBeUndefined();
    expect(page.get('light')).toEqual(value(8));
  });
  expect(page.get('xs')).toMatchObject({kind:'array',items:[1,2,3]});
});


it('handles text, string arrays and records of strings without coercion', () => {
  const s = make('input note = "A" in ["A","B"]\ninput tags = ["A"] in array[..2] of ["A","B"]\n' +
    'input rows = [] in array[..2] of {name: ["A","B"], tags: array[..2] of ["A","B"]}');
  expect(s.setMany(patch(['rows', [{name:"B",tags:["A","B"]}]], ['tags', ["B","A"]], ['note', "B"]))).toBeUndefined();
  expect(s.get('note')).toEqual({kind:'string',value:'B'});
  expect(s.get('tags')).toMatchObject({kind:'array',element:'string',items:['B','A']});
  expect(s.get('rows')).toMatchObject({kind:'array',element:'record',items:[{name:'B',tags:['A','B']}]});
  const before = s.allInputValues();
  expect(s.setMany(patch(['note', 'A'], ['rows', [{name:'B',tags:['C']}]]))).toContain('string domain');
  expect(s.allInputValues()).toEqual(before);
});

it('keeps existing apply record writes and setMany record no-op semantics for signed zero', () => {
  const s = make('input r = {x:0}');
  expect(s.apply(undefined, {name:'r',value:{x:-0}})).toBeUndefined();
  const prior = s.allInputValues().get('r') as {x:number};
  expect(Object.is(prior.x, -0)).toBe(true);
  expect(s.setMany(patch(['r', {x:0}]))).toBeUndefined();
  expect(s.allInputValues().get('r')).toBe(prior);
});
