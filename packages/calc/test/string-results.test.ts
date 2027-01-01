import { expect, it } from 'vitest';
import { createSession, evaluate, parse, type Expr } from '../src/index.js';
import { Budget } from '../src/budget.js';
import { evaluateDisplay, evaluateExpr } from '../src/evaluate-expression.js';

function session(text: string) {
  const program = parse([{ id: 'strings', text }]);
  expect(program.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  return createSession(program);
}

it('keeps text opaque, including empty text, through live reads, guards and reset', () => {
  const s = session(String.raw`input flag = 0 in 0..1
label = if flag then "\u0000\r\n<name>" else ""
ok = label == ""
labels = [label, "B"]
row = {label: label, valid: ok}`);
  const display = s.compileDisplay('row.label');
  expect(display.string).toBe(true);
  expect(display.evaluate()).toEqual({kind:'string', value:''});
  expect(s.compile('row.label').evaluate().kind).toBe('error');
  expect(s.get('labels')).toEqual({kind:'array', element:'string', items:['', 'B']});
  const seen: string[][] = [];
  s.subscribe(changes => seen.push([...changes]));
  expect(s.apply('{flag: 1}', undefined, undefined, { require: 'ok', message: 'Already set' })).toBeUndefined();
  expect(seen[0]).toContain('label');
  expect(display.evaluate()).toEqual({kind:'string', value:'\0\r\n<name>'});
  expect(evaluate(s.program, s.allInputValues()).get('row.label')).toEqual(display.evaluate());
  expect(s.apply('{flag: 0}', undefined, undefined, { require: 'ok', message: 'Already set' })).toBe('Already set');
  expect(s.checkApply('{flag: label}')).toContain('takes a number');
  expect(seen).toHaveLength(1);
  s.reset();
  expect(display.evaluate()).toEqual({kind:'string', value:''});
});

it('keeps string element type on empty arrays and freezes nested string results', () => {
  const s = session(`input include = 0 in 0..1
words = for word in ["a", "β"] if include do word
rows = [{labels: words, aliases: [["γ"], []]}]
matching = {labels: ["a", "β"], aliases: [["γ"], []]} in rows`);
  expect(s.get('words')).toEqual({kind:'array', element:'string', items:[]});
  expect(s.get('matching')).toEqual({kind:'value', value:0});
  s.set('include', 1);
  expect(s.get('matching')).toEqual({kind:'value', value:1});
  const rows = s.get('rows');
  expect(rows).toEqual({kind:'array', element:'record', items:[{labels:['a','β'], aliases:[['γ'], []]}]});
  if (rows?.kind !== 'array' || rows.element !== 'record') throw new Error('missing record rows');
  expect(Object.isFrozen(rows.items[0]!.labels)).toBe(true);
});

it('charges comparisons before comparing and keeps numeric-only evaluation separate', () => {
  const span = {block:'c', line:1, column:1, start:0, end:2};
  const literal: Expr = {kind:'str', value:'🐘', span};
  const eq: Expr = {kind:'bin', left:literal, right:literal, op:'==', span};
  expect(evaluateDisplay(literal, () => undefined)).toEqual({kind:'string', value:'🐘'});
  expect(evaluateExpr(literal, () => undefined)).toMatchObject({kind:'error', span});
  expect(evaluateExpr(eq, () => undefined, new Budget(6))).toMatchObject({kind:'error', message:expect.stringContaining('steps')});
  expect(evaluateExpr(eq, () => undefined, new Budget(7))).toEqual({kind:'value', value:1});
});

it('charges repeated UTF-8 text per appearance in arrays and in displayed cells', () => {
  const s = session(`label = "${'🐘'.repeat(1024)}"
xs = for i in range(1,64) do label
ys = for i in range(1,65) do {label: label, id: i}`);
  expect(s.get('xs')?.kind).toBe('array');
  expect(s.get('ys')).toMatchObject({kind:'error', message:expect.stringContaining('262144'), span:{line:3}});
  const rows = s.compileRows({rows:'ys', cells:['row.label', 'row.id'], displayColumns:1});
  expect(rows.problems).toEqual([]);
  expect(rows.stringColumns).toEqual(new Set([0]));
  const cells = rows.evaluate(65).cells;
  expect(cells[63]![0]?.kind).toBe('string');
  expect(cells[64]![0]).toMatchObject({kind:'error', message:expect.stringContaining('262144')});
  expect(cells[64]![1]).toEqual({kind:'value', value:65});
  expect(s.compileRows({rows:'ys', cells:['row.id', 'row.label'], displayColumns:1}).problems[0]?.part).toBe(1);
});
