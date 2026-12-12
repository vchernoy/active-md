import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, evaluate, evaluateExpr, parse, parseExpression, type Expr, type Program, type NameResult, type Result } from '../src/index.js';
import { Budget } from '../src/evaluate.js';

// User functions with block bodies (#275, docs/CALC-FUNCTIONS.md).
const prog = (...texts: string[]) => parse(texts.map((text, i) => ({ id: `b${i}`, text })));
const val = (r: NameResult | undefined) => (r?.kind === 'value' ? r.value : r);
const errors = (p: Program) => p.diagnostics.filter(d => d.severity === 'error').map(d => d.message);
const warnings = (p: Program) => p.diagnostics.filter(d => d.severity === 'warning').map(d => d.message);
const expr = (p: Program, name: string): Expr => {
  const def = p.definitions.find(d => d.name === name)!;
  if (def.kind !== 'value') throw new Error('not a value');
  return def.expr;
};
const deps = (p: Program, name: string) => [...p.definitions.find(d => d.name === name)!.deps].sort();

const EXAMPLES = 'fn f1() { 5 }\nfn f2(x) { x + 5 }\nfn f3(x, y) { z = x + y + 1; x^2 - z }';

describe('functions: form and evaluation', () => {
  it('evaluates the three example forms', () => {
    const p = prog(`${EXAMPLES}\na = f1()\nb = f2(3)\nc = f3(1, 2)\nd = f3(f2(1), f1())`);
    expect(errors(p)).toEqual([]);
    const r = evaluate(p);
    expect(['a', 'b', 'c', 'd'].map(n => val(r.get(n)))).toEqual([5, 8, -3, 36 - 12]);
    expect(p.names.get('f3')).toMatchObject({ kind: 'function', index: -1 });
    expect(p.functions?.get('f3')?.params).toEqual(['x', 'y']);
    expect(r.has('f3')).toBe(false);
  });

  it('accepts multiline bodies, nested blocks and calls to earlier functions', () => {
    const p = prog('fn sq(x) { x * x }\nfn hyp(a, b) {\n  s = sq(a) + sq(b)\n  { r = sqrt(s); r }\n}\nh = hyp(3, 4)');
    expect(errors(p)).toEqual([]);
    expect(val(evaluate(p).get('h'))).toBe(5);
  });

  it('works across calc blocks and in host bindings', () => {
    const p = prog('input rate = 5 in 0..20\nfn grow(x) { x * (1 + rate / 100) }', 'total = grow(1000)');
    const s = createSession(p);
    expect(val(s.get('total'))).toBe(1050);
    const c = s.compile('grow(200) > 205');
    expect(c.diagnostics).toEqual([]);
    expect([...c.deps]).toEqual(['rate']);
    // Before preparation too: a call depends on what its function reads.
    expect([...parseExpression(p, 'grow(200)').sourceDeps]).toEqual(['rate']);
    expect([...p.source!.definitions.find(d => d.name === 'total')!.deps]).toEqual(['rate']);
    expect(val(c.evaluate())).toBe(1);
    s.set('rate', 1);
    expect(val(c.evaluate())).toBe(0);
    expect(val(s.get('total'))).toBe(1010);
  });
});

describe('functions: scope', () => {
  it('reads document names where the function is defined, never the caller\'s locals', () => {
    const p = prog('input rate = 5 in 0..20\nfn g(x) { x + rate }\na = { rate = 100; g(1) }');
    expect(errors(p)).toEqual([]);
    expect(deps(p, 'a')).toEqual(['rate']);
    const s = createSession(p);
    expect(val(s.get('a'))).toBe(6);
    s.set('rate', 7);
    expect(val(s.get('a'))).toBe(8);
    expect(val(s.compile('{ rate = 100; g(1) }').evaluate())).toBe(8);
    // The original, unprepared program too: preparation folds the caller's block away.
    expect(val(evaluate(p.source!).get('a'))).toBe(6);
    expect(val(evaluate(p.source!, new Map([['rate', 7]])).get('a'))).toBe(8);
  });

  it('rejects names defined below the function, even if every call comes later', () => {
    const p = prog('fn h(x) { x + later }\nlater = 1\nv = 2');
    expect(errors(p)).toEqual(['"later" is used before it is defined (line 2)']);
    expect(p.diagnostics[0]).toMatchObject({ name: 'h', span: { line: 1, column: 15 } });
  });

  it('lets a parameter shadow a document name, input included', () => {
    const p = prog('input x = 10\nfn f(x) { x * 2 }\na = f(3)');
    expect(errors(p)).toEqual([]);
    expect(val(evaluate(p).get('a'))).toBe(6);
    expect(deps(p, 'a')).toEqual([]);
  });

  it('rejects duplicate parameters and body locals that reuse a parameter', () => {
    expect(errors(prog('fn f(x, x) { x }'))).toEqual(['"x" is already a parameter of f']);
    expect(errors(prog('fn f(x) { x = 2; x }'))).toEqual(['"x" is already a parameter of f']);
    // A nested block may shadow a parameter, as for any outer name.
    expect(errors(prog('fn f(x) { { x = 2; x } + x }\na = f(1)'))).toEqual([]);
  });

  it('allows calls only to functions defined above: no recursion', () => {
    expect(errors(prog('fn f(n) { f(n - 1) }'))).toEqual(['"f" can\'t call itself; a function can call only functions defined above it']);
    expect(errors(prog('fn a(x) { b(x) }\nfn b(x) { x }'))).toEqual(['"b" is defined later (line 2); a function must be defined above its calls']);
    expect(errors(prog('v = f(1)\nfn f(x) { x }'))).toEqual(['"f" is defined later (line 2); a function must be defined above its calls']);
  });
});

describe('functions: diagnostics', () => {
  it('reports malformed definitions with positions', () => {
    const cases: [string, string][] = [
      ['fn (x) { x }', 'expected the function\'s name after "fn"'],
      ['fn f x { x }', 'expected "(" after "fn f"'],
      ['fn f(1) { 1 }', 'expected a parameter name in "fn f(…)"'],
      ['fn f(x) = x', 'write the body of f without "=": fn f(…) expression'],
      ['fn f(x) { x } + 1', 'the body of f must be one block { … }, with nothing after it'],
      ['fn f() {}', 'an empty record has no fields'],
      ['fn = 3', '"fn" is a reserved word'],
      ['fn sqrt(x) { x }', '"sqrt" is a built-in function and can\'t be redefined'],
      ['fn f(if) { 1 }', '"if" is a reserved word'],
      ['a = { fn g() { 1 }; 2 }', 'functions are defined only at the top level of a calc block, not inside { }'],
      ['a = fn + 1', '"fn" is a reserved word'],
      ['f(x) = x * 2', 'to define a function, write "fn f(…) { … }"'],
    ];
    for (const [text, message] of cases) expect(errors(prog(text)), text).toEqual([message]);
    expect(prog('fn f(x) = x').diagnostics[0]).toMatchObject({ span: { line: 1, column: 9 } });
    expect(prog('fn f(x) { x } + 1').diagnostics[0]).toMatchObject({ span: { line: 1, column: 9 } });
  });

  it('checks calls: arity, unknown functions, functions as values and values as functions', () => {
    const base = 'fn f(x, y) { x + y }\nrate = 2\n';
    expect(errors(prog(`${base}a = f(1)`))).toEqual(['f takes 2 arguments, got 1']);
    expect(errors(prog('fn one() { 1 }\na = one(2)'))).toEqual(['one takes 0 arguments, got 1']);
    expect(errors(prog(`${base}a = g(1)`))).toEqual(['unknown function "g"']);
    expect(errors(prog(`${base}a = f`))).toEqual(['"f" is a function; call it as f(…)']);
    expect(errors(prog(`${base}a = rate(2)`))).toEqual(['"rate" is not a function']);
    expect(errors(prog('fn f(x) { x(2) }'))).toEqual(['"x" is a number here, not a function']);
    expect(errors(prog(`${base}input n = 1 in 0..f(1)`))).toEqual(['f takes 2 arguments, got 1']);
    expect(errors(prog('fn f() { 1 }\nf = 2'))).toEqual(['"f" is already defined on line 1; each name is defined once']);
    const p = prog(base);
    expect(parseExpression(p, 'f(1)').diagnostics.map(d => d.message)).toEqual(['f takes 2 arguments, got 1']);
    expect(parseExpression(p, 'f + 1').diagnostics.map(d => d.message)).toEqual(['"f" is a function; call it as f(…)']);
    expect(parseExpression(p, 'nope(1)').diagnostics.map(d => d.message)).toEqual(['unknown function "nope"']);
  });

  it('warns about unused parameters and locals', () => {
    const p = prog('fn f(x, y) { t = 2; x }\na = f(1, 2)');
    expect(errors(p)).toEqual([]);
    expect(warnings(p)).toEqual(['the local "t" is not used by the block\'s result', 'the parameter "y" is not used by f']);
  });

  it('spreads an error in a function definition to its callers', () => {
    const p = prog('fn f(x) { x + missing }\na = f(1) + 1');
    expect(errors(p)).toEqual(['unknown name "missing"']);
    expect(evaluate(p).get('a')).toMatchObject({ kind: 'error', message: 'depends on an error in f' });
  });
  it('bounds how deeply a chain of functions nests, instead of overflowing the stack', () => {
    const chain = (n: number) => {
      const lines = ['input n = 1 in 0..10', 'fn f0(x) { x + 1 }'];
      for (let i = 1; i < n; i++) lines.push(`fn f${i}(x) { { { { { f${i - 1}(x) + 1 } } } } }`);
      return prog([...lines, `v = f${n - 1}(n)`, `w = f${n - 1}(2)`].join('\n'));
    };
    const ok = chain(100);
    expect(errors(ok)).toEqual([]);
    expect(val(evaluate(ok).get('v'))).toBe(101);
    const deep = chain(900);
    expect(errors(deep)[0]).toMatch(/^f125 nests too deeply with the functions it calls \(\d+ levels, limit 1000\)$/);
    expect(deep.diagnostics.find(d => d.name === 'f125')?.span.line).toBe(127);
    expect(evaluate(deep).get('v')?.kind).toBe('error');
    // Calls in unused locals count too: the simplifier still walks them.
    const lines = ['input n = 1', 'fn f0(x) { x }'];
    for (let i = 1; i < 900; i++) lines.push(`fn f${i}(x) { dead = { { { { { f${i - 1}(x) } } } } }; x }`);
    const dead = prog([...lines, 'v = f899(n)'].join('\n'));
    expect(errors(dead)[0]).toMatch(/^f125 nests too deeply with the functions it calls/);
    const shallow = prog([...lines.slice(0, 52), 'v = f49(n)'].join('\n'));
    expect(errors(shallow)).toEqual([]);
    expect(val(evaluate(shallow).get('v'))).toBe(1);
  });
});

describe('functions: call by need and runtime errors', () => {
  it('never evaluates an argument the body does not use', () => {
    const p = prog('input z = 0\nfn first(x, y) { x }\na = first(1, 1/0)\nb = first(1, 1/z)');
    expect(val(evaluate(p).get('a'))).toBe(1);
    expect(val(evaluate(p).get('b'))).toBe(1);
  });

  it('evaluates a used argument once, in the caller\'s scope', () => {
    const p = prog('input n = 3\nfn twice(x) { x + x }\na = { k = n * 2; twice(k + 1) }');
    expect(val(evaluate(p).get('a'))).toBe(14);
  });

  it('reports an error in the body at the body, naming the call', () => {
    const p = prog('input d = 0\nfn inv(x) { 1 / (x - d) }\n\na = inv(0)');
    expect(evaluate(p).get('a')).toEqual({ kind: 'error', message: 'division by zero (in inv, called on line 4)', span: expect.objectContaining({ line: 2, column: 13 }) });
  });

  it('names the document line of the call when the host gives block lines, and only the function in a binding (#286)', () => {
    const blocks = [
      { id: 'b0', text: 'input d = 0\nfn inv(x) { 1 / (x - d) }\nfn twice(x) { inv(x) * 2 }', line: 2 },
      { id: 'b1', text: 'late = inv(0)\nnested = twice(0)', line: 10 },
    ];
    const p = parse(blocks);
    expect(p.diagnostics).toEqual([]);
    const values = evaluate(p);
    expect(values.get('late')).toMatchObject({ kind: 'error', message: 'division by zero (in inv, called on line 10)' });
    // The innermost call is named: inv, called from twice's body on document line 4.
    expect(values.get('nested')).toMatchObject({ kind: 'error', message: 'division by zero (in inv, called on line 4)' });
    // A binding has no document line; the host shows its error where the call is.
    expect(createSession(p).compile('inv(0) + 1').evaluate()).toMatchObject({ kind: 'error', message: 'division by zero (in inv)' });
    // Spans stay block-relative, so hosts keep positioning diagnostics as before.
    expect((values.get('late') as { span: { block: string; line: number } }).span).toMatchObject({ block: 'b0', line: 2 });
    // Without block lines, lines count from 1 in each block.
    expect(evaluate(parse(blocks.map(({ line: _, ...b }) => b))).get('late')).toMatchObject({ message: 'division by zero (in inv, called on line 1)' });
    // A specialised call (constant arguments folded into a copy) keeps its line.
    const folded = parse([{ id: 'b0', text: 'input d = 0\nfn div(x, y) { x / (y - d) }', line: 5 }, { id: 'b1', text: 'q = div(1, 0)', line: 20 }]);
    expect(createSession(folded).get('q')).toMatchObject({ kind: 'error', message: 'division by zero (in div, called on line 20)' });
  });

  it('keeps an error in an argument as the caller\'s own', () => {
    const p = prog('input z = 0\nfn id(x) { x }\na = id(1 / z)');
    expect(evaluate(p).get('a')).toEqual({ kind: 'error', message: 'division by zero', span: expect.objectContaining({ line: 3, column: 8 }) });
  });

  it('stays within the step budget', () => {
    const p = prog('fn a(x) { x + x }\nfn b(x) { a(x) + a(x) }\nfn c(x) { b(x) + b(x) }\ninput n = 1\nv = c(n)');
    expect(val(evaluate(p).get('v'))).toBe(8);
    expect(evaluate(p, new Map(), { ...DEFAULT_LIMITS, maxSteps: 10 }).get('v')).toMatchObject({ kind: 'error', message: expect.stringContaining('too many steps') });
  });
});

describe('functions: static analysis', () => {
  const doc = `input rate = 5 in 0..20\nk = 2\n${EXAMPLES}\nfn g(x) { x * k + rate }\n`;

  it('folds calls whose needed arguments are constant and whose function reads no input', () => {
    const p = prog(`${doc}a = f1()\nb = f2(3)\nc = f3(1, 2)\nd = g(3)\ne = f2(f1())`);
    expect(expr(p, 'a')).toMatchObject({ kind: 'num', value: 5 });
    expect(expr(p, 'b')).toMatchObject({ kind: 'num', value: 8 });
    expect(expr(p, 'c')).toMatchObject({ kind: 'num', value: -3 });
    expect(expr(p, 'e')).toMatchObject({ kind: 'num', value: 10 });
    expect(expr(p, 'd').kind).toBe('call');
    expect(deps(p, 'd')).toEqual(['rate']);
    expect(createSession(p).compile('f3(2, 3) * 2').constant).toBe(-4);
  });

  it('specialises calls with some constant arguments and keeps the rest live', () => {
    const p = prog(`${doc}a = f2(rate)\nb = f3(2, rate)\nc = g(3)\nd = f3(rate, 2)`);
    expect(deps(p, 'a')).toEqual(['rate']);
    // f3(2, rate): x^2 folds to 4; 2 + rate + 1 is not reassociated.
    const b = expr(p, 'b');
    if (b.kind !== 'call' || !b.target) throw new Error('expected a call');
    const body = b.target.body;
    expect(body).toMatchObject({ kind: 'block', result: { kind: 'bin', op: '-', left: { kind: 'num', value: 4 } } });
    expect(body.kind === 'block' && body.defs[0]!.expr).toMatchObject({ kind: 'bin', op: '+', left: { kind: 'bin', left: { kind: 'num', value: 2 }, right: { kind: 'ref', name: 'y' } }, right: { kind: 'num', value: 1 } });
    // g(3): 3 * k folds to 6.
    const c = expr(p, 'c');
    expect(c.kind === 'call' && c.target?.body).toMatchObject({ kind: 'bin', op: '+', left: { kind: 'num', value: 6 }, right: { kind: 'ref', name: 'rate' } });
    const s = createSession(p);
    expect(['a', 'b', 'c', 'd'].map(n => val(s.get(n)))).toEqual([10, 4 - 8, 11, 25 - 8]);
    s.set('rate', 10);
    expect(['a', 'b', 'c', 'd'].map(n => val(s.get(n)))).toEqual([15, 4 - 13, 16, 100 - 13]);
  });

  it('keeps a specialised body in its own scope (hygiene)', () => {
    const p = prog(`${doc}a = { rate = 100; g(3) }\nb = { x = 50; f2(x) + g(1) }`);
    expect(deps(p, 'a')).toEqual(['rate']);
    expect(createSession(p).get('a')).toEqual({ kind: 'value', value: 11 });
    expect(val(evaluate(p).get('b'))).toBe(55 + 7);
    expect(val(evaluate(p.source!).get('a'))).toBe(11);
  });

  it('never treats an input default as a constant inside a function', () => {
    const p = prog(`${doc}input n = 1 in 0..f2(1)\ninput m = 1 in 0..g(1)`);
    expect(p.inputs.find(i => i.name === 'n')?.range).toEqual({ min: 0, max: 6 });
    expect(errors(p)).toEqual(['the range end depends on input "rate"; input metadata must be a constant']);
  });

  it('ignores arguments the prepared body never reads, so such calls fold', () => {
    const p = prog('input rate = 1 in 0..20\nfn first(x, y) { x }\nfn pick(x, y) { if(1, x, y) }\ninput n = first(2, rate)\nv = first(rate, rate)\nw = pick(3, rate * 2)');
    expect(errors(p)).toEqual([]);
    expect(p.inputs.find(d => d.name === 'n')?.default).toBe(2);
    expect(deps(p, 'v')).toEqual(['rate']);
    expect(deps(p, 'w')).toEqual([]);
    expect(expr(p, 'w')).toMatchObject({ kind: 'num', value: 3 });
    // Source validation and source dependencies still see every argument.
    expect([...p.source!.definitions.find(d => d.name === 'w')!.deps]).toEqual(['rate']);
    const binding = parseExpression(p, 'first(1, rate)');
    expect([...binding.sourceDeps]).toEqual(['rate']);
    expect([...binding.deps]).toEqual([]);
    for (let maxSteps = 0; maxSteps < 30; maxSteps++) {
      const limits = { ...DEFAULT_LIMITS, maxSteps };
      expect(evaluate(p, new Map(), limits)).toEqual(evaluate(p.source!, new Map(), limits));
    }
  });

  it('matches the original program at every tight depth limit', () => {
    const chain = 'fn f0(x) { x + 1 }\nfn f1(x) { f0(x) }\nfn f2(x) { f1(x) }\nfn f3(x) { f2(x) }\nfn f4(x) { f3(x) }\n';
    const texts = [
      `${chain}a = f4(1)`,
      `${chain}input n = 1 in 0..9\na = f4(n) + { t = f2(2); t * f1(n) }`,
      'fn sq(x) { x * x }\nfn hyp(a, b) { s = sq(a) + sq(b); { r = sqrt(s); r } }\nh = hyp(3, 4)',
      `${chain}a = if(0, f4(1), 7)`,
      `${chain}fn first(x, y) { x }\na = first(7, f4(1))`,
    ];
    const outcome = (r: NameResult | undefined) => (r?.kind === 'error' ? r.message : r);
    for (const text of texts) {
      for (let maxDepth = 1; maxDepth <= 6; maxDepth++) {
        const limits = { ...DEFAULT_LIMITS, maxDepth };
        // Parsed under the same limits, or under the defaults and evaluated under tighter ones.
        for (const p of [parse([{ id: 'b', text }], limits), parse([{ id: 'b', text }])]) {
          const prepared = evaluate(p, new Map(), limits);
          const source = evaluate(p.source ?? p, new Map(), limits);
          for (const name of ['a', 'h']) expect(outcome(prepared.get(name))).toEqual(outcome(source.get(name)));
        }
        const p = parse([{ id: 'b', text }], limits);
        const binding = parseExpression(p, 'f4(2) + 1', 'binding', limits);
        if (!binding.expr) continue;
        const original = parseExpression(p.source ?? p, 'f4(2) + 1', 'binding', limits).expr!.source ?? binding.expr;
        expect(outcome(evaluateExpr(binding.expr, () => undefined, new Budget(limits.maxSteps, maxDepth * 5))))
          .toEqual(outcome(evaluateExpr(original, () => undefined, new Budget(limits.maxSteps, maxDepth * 5))));
      }
    }
    // The host's limit is checked where evaluation goes, not statically: work never done is fine.
    const tight = { ...DEFAULT_LIMITS, maxDepth: 3 };
    const forced = prog(`${chain}a = f4(1)`);
    expect(errors(forced)).toEqual([]);
    expect(val(evaluate(forced).get('a'))).toBe(2);
    expect(evaluate(forced, new Map(), tight).get('a')).toMatchObject({ kind: 'error', message: 'the calculation is nested too deeply (limit 15)' });
    // Nor does a compiled binding or input metadata report a constant the source can't reach.
    const session = createSession(forced, tight);
    const compiled = session.compile('f4(1)');
    expect(compiled.constant).toBeUndefined();
    expect(compiled.evaluate()).toMatchObject({ kind: 'error', message: 'the calculation is nested too deeply (limit 15)' });
    expect(createSession(forced).compile('f4(1)').constant).toBe(2);
    const metadata = parse([{ id: 'b', text: `${chain}input n = f4(1) in 0..9` }], tight);
    expect(errors(metadata)).toHaveLength(1);
    expect(errors(parse([{ id: 'b', text: `${chain}input n = f4(1) in 0..9` }]))).toEqual([]);
    for (const text of [`${chain}a = if(0, f4(1), 7)`, `${chain}fn first(x, y) { x }\na = first(7, f4(1))`]) {
      const p = parse([{ id: 'b', text }], tight);
      expect(errors(p)).toEqual([]);
      expect(val(evaluate(p, new Map(), tight).get('a'))).toBe(7);
    }
  });

  it('matches the original program at every restrictive step budget', () => {
    const p = prog(`${doc}a = f3(2, rate)\nb = g(f1()) + f2(3)\nc = { rate = 1; g(rate) }`);
    for (let maxSteps = 0; maxSteps < 80; maxSteps++) {
      const limits = { ...DEFAULT_LIMITS, maxSteps };
      for (const rate of [0, 20]) {
        expect(evaluate(p, new Map([['rate', rate]]), limits)).toEqual(evaluate(p.source!, new Map([['rate', rate]]), limits));
      }
      const s = createSession(p, limits);
      const c = s.compile('f3(rate, 1) + g(2)');
      const original = parseExpression(p.source!, 'f3(rate, 1) + g(2)').expr!.source!;
      expect(c.evaluate()).toEqual(evaluateExpr(original, name => s.get(name), new Budget(maxSteps)));
    }
  });

  it('bounds specialisation of deeply nested calls', () => {
    const fns = Array.from({ length: 12 }, (_, i) => i === 0 ? 'fn f0(x, y) { x + y }' : `fn f${i}(x, y) { f${i - 1}(x, y) + f${i - 1}(y, x) }`);
    const p = prog(`input n = 1\n${fns.join('\n')}\nv = f11(2, n)`);
    expect(errors(p)).toEqual([]);
    expect(val(evaluate(p).get('v'))).toBe(2048 * 3);
  });
});

describe('functions: a body that is any expression (#356)', () => {
  it('evaluates an expression body like the right side of =', () => {
    const p = prog('fn foo(a) a + 1\nfn sq(x) x * x\nfn clamp(x, lo, hi) min(max(x, lo), hi)\nfn g(x) (x + 1) * 2\nfn five() 5\nfn h(x) sq(foo(x))\na = foo(2)\nb = sq(3)\nc = clamp(5, 0, 3)\nd = g(1)\nk = five()\nf = h(2)');
    expect(p.diagnostics).toEqual([]);
    const r = evaluate(p);
    expect(['a', 'b', 'c', 'd', 'k', 'f'].map(n => val(r.get(n)))).toEqual([3, 9, 3, 4, 5, 9]);
    // The same result as the braced form, and `;` ends the statement as a newline does.
    expect(val(evaluate(prog('fn foo(a) { a + 1 }\na = foo(2)')).get('a'))).toBe(3);
    expect(val(evaluate(prog('fn foo(a) a + 1; a = foo(2)')).get('a'))).toBe(3);
  });

  it('reads live names and inputs, and an if body evaluates only its branch', () => {
    const p = prog('input n = 2 in 0..10\nrate = 3\nfn cost(q) q * rate + n\nfn safe(x) if(x == 0, 0, 1 / x)\nv = cost(4)\nw = safe(0)');
    expect(errors(p)).toEqual([]);
    expect(deps(p, 'v')).toEqual(['n']);
    const s = createSession(p);
    expect(val(s.get('v'))).toBe(14);
    expect(val(s.get('w'))).toBe(0);
    s.set('n', 5);
    expect(val(s.get('v'))).toBe(17);
  });

  it('accepts a record as the body, without extra braces', () => {
    const p = prog('fn pt(x) { a: x, b: 2 }\nfn norm(p) sqrt(p.a^2 + p.b^2)\nr = pt(3)\ny = pt(3).a\nz = norm(pt(0))\nq = pt(1) == { a: 1, b: 2 }');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect([val(s.get('y')), val(s.get('z')), val(s.get('q'))]).toEqual([3, 2, 1]);
    expect(s.get('r')).toEqual({ kind: 'record', fields: ['a', 'b'] });
    expect(val(evaluate(prog('fn pt(x) { { a: x } }\ny = pt(4).a')).get('y'))).toBe(4);
    // Reading a field the record body doesn't have is the usual type error.
    expect(errors(prog('fn pt(x) { a: x }\ny = pt(1).z'))).toEqual([expect.stringContaining('"z"')]);
  });

  it('keeps the usual checks for an expression body', () => {
    expect(errors(prog('fn f(n) f(n - 1)'))).toEqual(['"f" can\'t call itself; a function can call only functions defined above it']);
    expect(errors(prog('fn f(x) g(x)\nfn g(x) x'))).toEqual(['"g" is defined later (line 2); a function must be defined above its calls']);
    expect(errors(prog('fn f(x) later\nlater = 1'))).toEqual([expect.stringContaining('later')]);
    expect(warnings(prog('fn f(x, y) x + 1\na = f(1, 2)'))).toEqual(['the parameter "y" is not used by f']);
    expect(errors(prog('fn f(x) x(2)'))).toEqual(['"x" is a number here, not a function']);
    expect(errors(prog('fn f(x) 1 / 0\na = f(1)'))).toEqual([]);
    expect(evaluate(prog('fn f(x) 1 / x\na = f(0)')).get('a')).toMatchObject({ kind: 'error', message: expect.stringContaining('division by zero') });
  });

  it('reports a missing, misplaced or malformed body with its position', () => {
    const cases: [string, string, number, number][] = [
      ['fn f(x)', 'fn f(…) needs a body on the same line: an expression or a block { … }', 1, 7],
      ['fn f(x)\n{ x }', 'fn f(…) needs a body on the same line: an expression or a block { … }', 1, 7],
      ['fn f(x)\nx + 1', 'fn f(…) needs a body on the same line: an expression or a block { … }', 1, 7],
      ['fn f(x) = x + 1', 'write the body of f without "=": fn f(…) expression', 1, 9],
      ['fn f(x) x x', 'unexpected "x" after the body of f', 1, 11],
      ['fn f(x) x + ', 'the expression is incomplete', 1, 13],
      ['fn f(x) { x } + 1', 'the body of f must be one block { … }, with nothing after it', 1, 9],
      ['fn f(x) { a: x }.a', 'the body of f must be one block { … }, with nothing after it', 1, 9],
      ['fn f(x) { x } { x }', 'the body of f must be one block { … }, with nothing after it', 1, 15],
    ];
    for (const [text, message, line, column] of cases) {
      const d = prog(text).diagnostics.filter(d => d.severity === 'error');
      expect(d.map(e => e.message), text).toContain(message);
      expect(d.find(e => e.message === message)?.span, text).toMatchObject({ line, column });
    }
    // The statement after a missing body still parses.
    const next = prog('fn f(x)\na = 2');
    expect(val(evaluate(next).get('a'))).toBe(2);
  });
});
