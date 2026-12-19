import { expect, it } from 'vitest';
import { parse, parseExpression } from '../src/index.js';
import { showSignature } from '../src/infer.js';

const program = (text: string) => parse([{ id: 'strings', text }]);

it('instantiates generic functions independently and infers string requirements through records', () => {
  const p = program(`input n = 0 in 0..1
fn identity(x) x
fn labels(p) [p.label, "fallback"]
fn choose(a,b) if n then a else b
row = {label: identity("name"), price: identity(10)}
items = labels(row)
chosen = choose(items[0], row.label)
amount = choose(row.price, 0)
matches = chosen == row.label`);
  expect(p.diagnostics).toEqual([]);
  expect(showSignature(p.functions!.get('labels')!.signature!)).toBe('(T1 with { label: string }) -> [string]');
  expect(p.stringArrays?.has('items')).toBe(true);
  expect(p.strings?.has('chosen')).toBe(true);
  expect(p.strings?.has('amount')).toBeFalsy();
  expect(parseExpression(p, 'row.label + 1').diagnostics[0]?.message).toContain('string');
  expect(parseExpression(p, 'items[0] == row.label').diagnostics).toEqual([]);
});

it('keeps string types through loops, updates, nested arrays and membership', () => {
  const p = program(`input n = 0 in 0..1
xs = ["AB", "CD"]
row = {labels: xs, key: xs[n]}
updated = row with {key: "EF"}
grid = [[], row.labels]
ys = for x in grid[1] do if n then updated.key else x
seen = scan last = "" for x in ys do if n then x else last
final = fold last = "" for x in ys do if n then x else last
found = final in seen
absent = final in []
same = updated == row`);
  expect(p.diagnostics).toEqual([]);
  expect(p.stringArrays?.has('ys')).toBe(true);
  expect(p.stringArrays?.has('seen')).toBe(true);
  expect(p.strings?.has('final')).toBe(true);
  expect(p.nestedArrays?.get('grid')).toBe('strings');
});

it('positions a heterogeneous array error at the offending member', () => {
  const p = program('xs = ["VTI", 1]');
  expect(p.diagnostics[0]).toMatchObject({
    severity: 'error', span: { block: 'strings', line: 1, column: 14 },
    message: expect.stringContaining('element 1 is a string, element 2 is a number'),
  });
});

it.each([
  'if 1 then "abc" else 0', '"1" == 1', '"a" < "b"', '"abc" + 1',
  'if "yes" then 1 else 0', 'sum(["a"])', 'min(["b"])', '"a" in [1]',
  'len("a")', '["a"]["0"]', '[[1], ["b"]]', '{x:1} with {x:"bad"}',
  'fold s = "" for x in [1] do x',
])('rejects incompatible types at analysis in %s', expr => {
  const p = program('answer = ' + expr);
  expect(p.diagnostics.find(d => d.severity === 'error')?.message).toContain('string');
});

it.each([
  ['fn equal(a,b) a == b', 'equal(1,"one")'],
  ['fn isVTI(x) x == "VTI"', 'isVTI(1)'],
  ['fn least(xs) min(xs)', 'least("one")'],
  ['fn least(xs) min(xs)', 'least(["one"])'],
  ['fn update(r) r with {ticker:"BND"}', 'update({ticker:1})'],
])('checks function constraints at %s', (fn, call) => {
  const p = program(fn + '\nanswer = ' + call);
  expect(p.diagnostics.find(d => d.severity === 'error')).toMatchObject({
    span: { line: 2 }, message: expect.stringContaining('string'),
  });
});
