import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, createSession, parse } from '../src/index.js';

/** Constant assertions (#553): `assert expr`, checked during analysis and never evaluated for readers. */

const program = (text: string, maxSteps = DEFAULT_LIMITS.maxSteps) => parse([{ id: 'calc', text }], { ...DEFAULT_LIMITS, maxSteps });
const messages = (text: string, maxSteps?: number) => program(text, maxSteps).diagnostics
  .map(d => ({ severity: d.severity, message: d.message, line: d.span.line, column: d.span.column }));

describe('assert: passing', () => {
  it('says nothing when the assertion folds to a nonzero constant', () => {
    const text = [
      'cpi = range(1913, 2026)',
      'price = range(1871, 2026)',
      'cape = range(1881, 2026)',
      'brackets = [{ lo: 0, hi: 10 }, { lo: 10, hi: 40 }, { lo: 40, hi: 100 }]',
      'fn twice(n) n * 2',
      'assert len(cpi) == 2026 - 1913 + 1',
      'assert len(cape) == len(price) - 10',
      'assert sum(for i in range(1, len(brackets) - 1) do brackets[i].lo != brackets[i - 1].hi) == 0',
      'assert twice(3) == 6 and pi > 3',
      'assert len(cpi)',
    ].join('\n');
    expect(messages(text)).toEqual([]);
  });

  it('defines no name and is removed before evaluation', () => {
    const p = program('xs = [1, 2]\nassert len(xs) == 2\ny = 1');
    expect([...p.names.keys()]).toEqual(['xs', 'y']);
    expect(p.definitions.map(d => d.name)).toEqual(['y']);
    expect([...createSession(p).allInputValues().keys()]).toEqual([]);
  });

  it('spans the whole statement, a closing parenthesis included (#586 review)', () => {
    const text = 'xs = [1, 2, 3]\nassert (1 == 1)\nassert ((len(xs)) == (3))\nassert (len(xs) ==\n  3)';
    const p = program(text);
    expect(p.diagnostics).toEqual([]);
    expect(p.assertions!.map(s => text.slice(s.start, s.end))).toEqual(['assert (1 == 1)', 'assert ((len(xs)) == (3))', 'assert (len(xs) ==\n  3)']);
  });

  it('can be split over lines and separated by ;', () => {
    expect(messages('a = 2\nassert a ==\n  2; assert a\n  + 1 == 3')).toEqual([]);
  });

  it('accepts a property of inputs that the range analysis proves for every value', () => {
    expect(messages('input x = 1 in 0..10\nassert x >= 0')).toEqual([]);
  });
});

describe('assert: failing', () => {
  it('reports 0 at the expression, with both sides of a comparison', () => {
    expect(messages('cpi = range(1913, 2025)\nassert len(cpi) == 2026 - 1913 + 1')).toEqual([
      { severity: 'error', message: 'assertion failed (the left side is 113, the right side is 114)', line: 2, column: 8 },
    ]);
    expect(messages('a = 1\nassert a > 1 and a < 5')).toEqual([{ severity: 'error', message: 'assertion failed', line: 2, column: 8 }]);
  });

  it('reports an error value at the failing expression', () => {
    expect(messages('assert 1 / 0 == 1')).toEqual([{ severity: 'error', message: 'assertion failed: division by zero', line: 1, column: 8 }]);
    expect(messages('fn f(x) sqrt(x)\nassert f(-1) == 1')[0]).toMatchObject({ severity: 'error', message: expect.stringMatching(/^assertion failed: /), line: 2, column: 8 });
  });

  it('reports an index outside the array with the length analysis\'s wording', () => {
    expect(messages('xs = [1, 2, 3]\nassert xs[5] == 1')).toEqual([
      { severity: 'error', message: 'assertion failed: xs[5] is always outside xs: the index is 5, and xs has 3 elements (indexes 0 to 2)', line: 2, column: 11 },
    ]);
    expect(messages('fn at(xs, y) xs[y - 1871]\nprice = range(1871, 2025)\nassert at(price, 2026) > 0')).toEqual([
      { severity: 'error', message: 'assertion failed: in at(…): xs[y - 1871] is always outside xs: the index is 155, and xs has 155 elements (indexes 0 to 154)', line: 3, column: 8 },
    ]);
  });

  it('needs a constant expression', () => {
    expect(messages('input x = 1 in 0..10\nassert x > 0')).toEqual([
      { severity: 'error', message: 'assert needs a constant expression; this one depends on input "x"', line: 2, column: 8 },
    ]);
    expect(messages('input x = 1\ny = x * 2\nassert y == 2')[0]!.message).toBe('assert needs a constant expression; this one depends on input "x"');
    expect(messages('input xs = [1]\nassert len(xs) > 0')[0]!.message).toBe('assert needs a constant expression; this one depends on input "xs"');
  });

  it('warns when its own budget runs out, without blocking the document', () => {
    const text = 'assert sum(for i in range(1, 300) do sum(for j in range(1, 300) do j)) > 0\ny = 1';
    expect(messages(text, 100_000)).toEqual([
      { severity: 'warning', message: 'the assertion could not be checked within calc limits (100000 steps)', line: 1, column: 1 },
    ]);
    expect(messages(text)).toEqual([]);
    expect(createSession(program(text, 100_000)).get('y')).toEqual({ kind: 'value', value: 1 });
  });

  it('gives each assertion its own budget', () => {
    const one = 'assert sum(for i in range(1, 300) do sum(for j in range(1, 300) do j)) > 0';
    // Each costs about 360,000 steps to run: together far more than the limit, each within it.
    expect(messages([one, one, one, one].join('\n'), 400_000)).toEqual([]);
  });
});

describe('assert: names and scope', () => {
  it('keeps assert a name outside statement starts', () => {
    const p = program('assert = 5\ny = assert + 1\nfn f(assert) assert * 2\nz = f(2)');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('y')).toEqual({ kind: 'value', value: 6 });
    expect(s.get('z')).toEqual({ kind: 'value', value: 4 });
    expect(messages('assert = 5\nassert assert == 5')).toEqual([]);
  });

  it('reads only names defined above it', () => {
    expect(messages('assert y == 1\ny = 1')).toEqual([{ severity: 'error', message: '"y" is used before it is defined (line 2)', line: 1, column: 8 }]);
    expect(messages('assert nope == 1')[0]!.message).toBe('unknown name "nope"');
    expect(messages('fn f(x) x\nassert f == 1')[0]!.message).toBe('"f" is a function; call it as f(…)');
  });

  it('says nothing more over a name with an error', () => {
    expect(messages('y = 1 / \nassert y == 1').filter(d => d.message.startsWith('assert'))).toEqual([]);
  });

  it('rejects an empty or malformed assertion, positioned', () => {
    expect(messages('assert')).toEqual([{ severity: 'error', message: 'assert needs a condition, such as assert len(xs) == 3', line: 1, column: 1 }]);
    expect(messages('assert 1 == 1 2')).toEqual([{ severity: 'error', message: 'unexpected "2" after the assertion', line: 1, column: 15 }]);
    expect(messages('assert {a: 1}')[0]!.message).toContain('record');
    expect(messages('assert [1, 2]')[0]!.message).toContain('array');
  });

  it('never narrows what later code knows', () => {
    const p = program('input x = 5 in 0..10\nassert 1\nbig = x > 3');
    expect(createSession(p).compile('x > 3').constant).toBeUndefined();
    expect(p.diagnostics).toEqual([]);
  });

  it('is only a statement at the top level, not inside a block', () => {
    expect(messages('y = { assert 1; 2 }').some(d => d.severity === 'error')).toBe(true);
  });
});

describe('assert: agrees with evaluation (property)', () => {
  it('passes exactly when the same expression evaluates to nonzero', () => {
    let seed = 553;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const ops = ['==', '!=', '<', '<=', '>', '>='];
    for (let round = 0; round < 60; round++) {
      const n = 1 + rand(6);
      const xs = Array.from({ length: n }, () => rand(9) - 4);
      const i = rand(n + 2);
      const k = rand(9) - 4;
      const expr = rand(2) ? `xs[${i}] ${ops[rand(ops.length)]} ${k}` : `sum(for x in xs if x > ${k} then x) ${ops[rand(ops.length)]} ${k}`;
      const doc = `xs = [${xs.join(', ')}]`;
      const reference = createSession(program(`${doc}\nv = ${expr}`)).get('v');
      const found = messages(`${doc}\nassert ${expr}`);
      if (reference?.kind === 'error') expect(found).toEqual([expect.objectContaining({ severity: 'error', message: expect.stringMatching(/^assertion failed: /) })]);
      else if ((reference as { value: number }).value !== 0) expect(found).toEqual([]);
      else expect(found).toEqual([expect.objectContaining({ severity: 'error', message: expect.stringMatching(/^assertion failed( \(|$)/) })]);
    }
  });
});

it('quotes both sides of a failed string comparison and bounds the preview by Unicode scalars', () => {
  expect(messages('assert "a" == "b"')).toEqual([
    { severity: 'error', message: 'assertion failed (the left side is "a", the right side is "b")', line: 1, column: 8 },
  ]);
  const left = 'a\n"\u202e', right = '🍐'.repeat(65);
  expect(messages(`label = ${JSON.stringify(left)}\nassert label == "${right}"`)).toEqual([
    { severity: 'error', line: 2, column: 8,
      message: String.raw`assertion failed (the left side is "a\n\"\u202e", the right side is "${'🍐'.repeat(64)}"…)` },
  ]);
  expect(messages('assert "" != ""')[0]?.message).toContain('the left side is "", the right side is ""');
  expect(messages('input label = "A"\nassert label == "Z"')[0]?.message).toContain('depends on input "label"');
});
