import { describe, expect, it } from 'vitest';
import { Budget } from '../src/budget.js';
import { createSession, evaluateExpr, parse, type Expr } from '../src/index.js';
import { simplifyExpression } from '../src/simplify.js';
import { written } from './expression-helpers.js';

const head = [
  'input k = 1 in 0..9', 'input m = 2', 'c = 4', 'xs = [k, 2, 3]',
  'fn add(a, b) a + b', 'fn rec(a, b) { x: a + 1, y: b }', 'fn pass(r) { r }', 'fn eq(a, b) a == b',
].join('\n');
const program = parse([{ id: 'b', text: head }]);
/** The expression a document writes, simplified against the document above. */
const simplified = (text: string, budget?: Budget) => simplifyExpression(program, written(`${head}\ny = ${text}`).of('y'), budget);
/** An expression in a few words: what is left of it, without spans and costs. */
function text(e: Expr): string {
  switch (e.kind) {
    case 'num': return `${e.value}`;
    case 'str': return JSON.stringify(e.value);
    case 'ref': case 'arrayRef': return e.name;
    case 'neg': return `-${text(e.arg)}`;
    case 'not': return `!${text(e.arg)}`;
    case 'bin': return `(${text(e.left)} ${e.op} ${text(e.right)})`;
    case 'coalesce': return `(${text(e.left)} ?? ${text(e.right)})`;
    case 'if': return `if(${e.args.map(text).join(', ')})`;
    case 'call': return `${e.fn}(${e.args.map(text).join(', ')})`;
    case 'index': return `${text(e.of)}[${text(e.index)}]`;
    case 'array': return `[${e.items.map(text).join(', ')}]`;
    case 'record': return `{${e.fields.map(f => `${f.name}: ${text(f.expr)}`).join(', ')}}`;
    case 'field': return `${text(e.of)}.${e.name}`;
    case 'block': return `{${[...e.defs.map(d => `${d.name} = ${text(d.expr)}`), text(e.result)].join('; ')}}`;
    case 'for': return `for ${e.name} in ${text(e.source)}${e.filter ? ` if ${text(e.filter)}` : ''} do ${text(e.body)}`;
    case 'loop': return `${e.mode} ${e.state} = ${text(e.init)} for ${e.name} in ${text(e.over)} do ${text(e.body)}`;
    default: return e.kind;
  }
}

describe('what is left of each kind of expression', () => {
  it.each<[string, string]>([
    // Names: proven values go in; inputs and the names of a loop stay.
    ['c + k', '(4 + k)'], ['pi > 3', '1'],
    // Operators.
    ['-c', '-4'], ['0 and k', '0'], ['1 or k', '1'], ['2 and k', '(2 and k)'], ['k and 0', '(k and 0)'], ['k > 20', '0'], ['k > 5', '(k > 5)'], ['m > 20', '(m > 20)'],
    ['if 0 then k else if 1 then m else 3', 'm'], ['if k then 1 + 1 else 3', 'if(k, 2, 3)'], ['if 0 then k else if m then 1 else 2', 'if(m, 1, 2)'],
    ['2 ?? k', '2'], ['none ?? k', 'k'], ['k ?? (1 + 1)', '(k ?? 2)'],
    // Calls.
    ['max(1, 2, c)', '4'], ['max(k, 1 + 1)', 'max(k, 2)'], ['log(-1)', 'log(-1)'], ['add(1, 2)', '3'], ['add(k, 2)', 'add(k, 2)'], ['eq(1, 1)', '1'],
    ['len([k, 2])', '2'], ['len([k, m])', 'len([k, m])'], ['len(xs)', '3'], ['join("a", "b")', '"ab"'],
    // Arrays: their parts are simplified, and a closed total or element folds.
    ['sum([1 + 1, k])', 'sum([2, k])'], ['sum([1, 2])', '3'], ['[1, 2, 3][1]', '2'], ['xs[1 + 1]', 'xs[2]'],
    ['sum(for x in [k] if x > 1 + 1 do x + c)', 'sum(for x in [k] if (x > 2) do (x + 4))'],
    ['fold s = 0 for x in [1, 2, 3] do s + x', '6'], ['fold s = c for x in xs do s + x', 'fold s = 4 for x in xs do (s + x)'],
    ['(scan s = 0 for x in [k] do s + 1)[0]', 'scan s = 0 for x in [k] do (s + 1)[0]'],
    // A name of a loop hides the document's.
    ['sum(for c in [k] do c)', 'sum(for c in [k] do c)'], ['fold c = k for x in xs do c', 'fold c = k for x in xs do c'],
    // Blocks: constant locals go in, unused ones go away.
    ['{ a = 1 + 1; b = k; a + b }', '{b = k; (2 + b)}'], ['{ a = k; 3 }', '3'], ['{ c = k; c }', '{c = k; c}'],
    // Fields: only the one that is read.
    ['{ x: k, y: 2 }.y', '2'], ['({ x: k, y: 2 } with { y: m }).y', 'm'], ['({ x: k, y: 2 } with { y: m }).x', 'k'],
    ['rec(k, 7).y', '7'], ['pass({ x: k, y: 5 }).x', 'k'], ['rec(k, m).x', 'rec(k, 0)'],
  ])('%s', (source, left) => { expect(text(simplified(source).expr)).toBe(left); });
});

it('visits a condition once, also in the condition of another `if`', () => {
  let source = 'k';
  for (let i = 0; i < 30; i++) source = `(if ${source} > ${i} then ${i} else k)`;
  expect(text(simplified(`if ${source} > 3 then 1 + 1 else 3`, new Budget(500)).expr)).toMatch(/, 2, 3\)$/);
});

describe('what a simplified expression says of itself', () => {
  it('its live names, and a constant', () => {
    expect(simplified('k + c')).toMatchObject({ deps: new Set(['k']) });
    expect(simplified('k + c').constant).toBeUndefined();
    expect(simplified('c * 2')).toMatchObject({ deps: new Set(), constant: 8 });
  });

  it('keeps the source, what it costs and what it reads for the cases where only the source will do', () => {
    const source = written(`${head}\ny = add(c, 1) + 0 * k`).of('y');
    const { expr } = simplifyExpression(program, source);
    expect(expr.source).toBe(source);
    expect(expr.guards).toEqual(['c', 'k']);
    expect(expr.sourceCost).toBeGreaterThan(5);
    expect(expr.sourceDepth).toBeGreaterThan(2);
    // Only a call can fold nesting away.
    expect(simplified('c + k').expr.sourceDepth).toBeUndefined();
  });

  it('a for sits in an empty block, which costs nothing', () => {
    const def = parse([{ id: 'b', text: `${head}\nys = for x in xs do x + c` }]).arrays!.get('ys')!;
    expect(simplifyExpression(program, def).expr).toMatchObject({ kind: 'block', defs: [], steps: 0, result: { kind: 'for' } });
  });

  it('is the source itself when the budget runs out', () => {
    const source = written(`${head}\ny = c + k + 1 + 2`).of('y');
    const { expr, deps } = simplifyExpression(program, source, new Budget(3));
    expect(expr).toBe(source);
    expect([...deps].sort()).toEqual(['c', 'k']);
  });
});

it('a simplified expression gives the value its source gives', () => {
  const s = createSession(program);
  for (const source of ['add(k, 2) * c', 'rec(k, m).x + 1', 'sum(for x in xs if x > 1 do x * c)', '{ a = k + 1; b = a * 2; b - c }', 'if k > 20 then log(-1) else m', '({ x: k, y: 2 } with { y: m }).y']) {
    const e = written(`${head}\ny = ${source}`).of('y');
    expect(evaluateExpr(simplifyExpression(program, e).expr, name => s.get(name)), source).toEqual(evaluateExpr(e, name => s.get(name)));
  }
});
