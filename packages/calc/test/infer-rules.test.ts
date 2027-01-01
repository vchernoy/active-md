/*
 * The rules that infer each kind of expression in a function's body: what each one asks of its parts, what it gives,
 * and where it reports an error. Whole programs are in functions.test.ts and records-functions.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { parse } from '../src/index.js';
import { showSignature } from '../src/infer.js';

const document = ['input k = 1 in 0..9', 'word = "w"', 'ks = [1, 2]', 'acct = { balance: 10 + k, rates: [1, 2] }', 'rows = [{ price: 1, n: 2 }]', 'fn top(m) max(m)', 'fn price(r) r.price * 2'];

/** The signature of `fn f(a, b) body`, or its errors, each as the text it is at and the message. */
function infer(body: string): string | string[] {
  const text = [...document, `fn f(a, b) ${body}`].join('\n');
  const program = parse([{ id: 'b', text }]);
  const errors = program.diagnostics.filter(d => d.severity === 'error');
  const f = program.functions?.get('f');
  return f ? showSignature(f.signature!) : errors.map(d => `${text.slice(d.span.start, d.span.end)} | ${d.message}`);
}

describe('names', () => {
  it.each([
    ['a + k + pi', '(number, T1) -> number'],
    ['if a then word else b', '(number, string) -> string'],
    ['if a then ks else b', '(number, array) -> array'],
    ['if a then acct else b', '(number, { balance: number, rates: array }) -> { balance: number, rates: array }'],
    ['{ t = a; u = t; u + b }', '(number, number) -> number'],
  ])('%s', (body, signature) => { expect(infer(body)).toBe(signature); });

  it('a parameter hides a name of the document, and a local hides a parameter', () => {
    expect(infer('join(a, "x")')).toBe('(string, T1) -> string');
    expect(infer('{ k = "x"; join(k, a) }')).toBe('(string, T1) -> string');
  });
});

describe('operators', () => {
  it.each([
    ['-a + (not b)', '(number, number) -> number'],
    ['a ?? b', '(number, number) -> number'],
    ['a == b', '(T1, T1) -> number'],
    ['a in b', '(T1, [T1]) -> number'],
    ['if(a, b, 2)', '(number, number) -> number'],
  ])('%s', (body, signature) => { expect(infer(body)).toBe(signature); });

  it.each([
    ['-word + a', ['word | "word" is a string, but a number is needed']],
    ['ks ?? a', ['ks | "ks" is an array; use sum(ks), len(ks), mean(ks), min(ks) or max(ks) to get a number from it']],
    ['a + "x"', ['"x" | a number is needed here; this is a string (to join text, write join("a", "b"); for a number, text(x, "plain"))']],
    ['a == [a]', ['[a] | the two sides of == must have the same type: the right side would have to contain itself']],
    ['word == none', ["none | none stands for a missing number, so it can't take the place of a string"]],
    ['a in 3', ['3 | in needs an array on the right, such as [1, 2, 3]; this value is a number']],
    ['word in ks', ['word in ks | "in" compares a string with an array of numbers; the types can never be equal']],
    ['if a then 1 else word', ['word | the branches of if must have the same type: this branch is a string, but a number is needed']],
    ['if(a, none, word)', ["none | none stands for a missing number, so it can't take the place of a string"]],
  ])('%s', (body, problems) => { expect(infer(body)).toEqual(problems); });
});

describe('arrays and loops', () => {
  it('a loop says how many fields of its state each step copies', () => {
    const loop = (text: string) => { const { body } = parse([{ id: 'b', text: `fn f(a, b) ${text}` }]).functions!.get('f')!; return body.kind === 'block' ? body.result : body; };
    expect(loop('fold s = { u: a, v: { w: 1 } } for x in b do { u: s.u + x, v: { w: 2 } }')).toMatchObject({ kind: 'loop', stateFields: 3 });
    expect(loop('scan s = { u: a } for x in b do { u: s.u + x }')).toMatchObject({ kind: 'loop', stateFields: 1 });
    const plain = loop('fold s = a for x in b do s + x');
    expect(plain.kind).toBe('loop');
    expect(plain).not.toHaveProperty('stateFields');
  });

  it.each([
    ['[a, b, 1]', '(number, number) -> array'],
    ['[a, { x: b }]', '({ x: T1 }, T1) -> [{ x: T1 }]'],
    ['for r in a if b then r.x', '([T2 with { x: T1 }], number) -> [T1]'],
    ['fold s = a for x in b do s + x', '(number, array) -> number'],
    ['scan s = a for x in b do { v: s.v + x }', '({ v: number }, array) -> [{ v: number }]'],
    ['a[b]', '([T1], number) -> T1'],
  ])('%s', (body, signature) => { expect(infer(body)).toBe(signature); });

  it.each([
    ['[a, 1, word]', ['word | every element of an array has the same type: element 3 is a string, but a number is needed']],
    ['[word, none]', ["none | none stands for a missing number, so it can't take the place of a string"]],
    ['for x in acct do x', ['acct | for needs an array after "in", such as [1, 2, 3] or range(1, 10); "acct" is a record']],
    ['fold s = 0 for x in ks do [s]', ['[s] | each step of fold gives the next state, a number like the initial value; this is an array']],
    ['scan s = { v: 1 } for x in ks do { w: x }', ['{ w: x } | each step of scan gives the next state, a record { v } like the initial value; this step has no field "v"']],
    ['k[a]', ['k | only an array can be indexed, such as xs[0]; "k" is a number']],
    ['ks[word]', ['word | "word" is a string, but a number is needed']],
  ])('%s', (body, problems) => { expect(infer(body)).toEqual(problems); });
});

describe('calls', () => {
  it.each([
    ['range(a, b)', '(number, number) -> array'],
    ['isNone(a)', '(number, T1) -> number'],
    ['join(text(a, "plain"), b)', '(number, string) -> string'],
    ['len(a) + sum(b)', '([T1], array) -> number'],
    ['min(a) + max(ks)', '(T1, T2) -> number'],
    ['abs(a) + min(a, b)', '(number, number) -> number'],
    ['price(a) + top(b)', '(T1 with { price: number }, T2) -> number'],
    ['{ sum = a; sum + top(rows[0].n) }', '(number, T1) -> number'],
  ])('%s', (body, signature) => { expect(infer(body)).toBe(signature); });

  it('a function of the document hides a built-in one', () => {
    const program = parse([{ id: 'b', text: 'fn sum(r) r.x\nfn f(a) sum(a)' }]);
    expect(showSignature(program.functions!.get('f')!.signature!)).toBe('(T2 with { x: T1 }) -> T1');
  });

  it.each([
    ['range(a, word)', ['word | "word" is a string, but a number is needed']],
    ['text(a, "loud")', ['"loud" | unknown format "loud" (use auto, int, fixed:N, plain or plain:N without digit grouping, compact or compact:N (1.2K) with N significant digits, percent:N for a fraction or pct:N for a number already in percent, with N from 0 to 15, or 1 to 15 for compact)']],
    ['join(word, k)', ['k | join takes strings, and "k" is a number; use text(k, "plain")']],
    ['sum(k)', ['k | sum needs an array, such as [1, 2, 3], range(1, 10) or for x in … do …; "k" is a number']],
    ['mean(rows)', ['rows | mean needs an array of numbers; "rows" is an array of records { price, n }: use a column, such as mean(for r in rows do r.price)']],
    ['max(word)', ['word | "word" is a string; max takes a number or an array']],
    ['min(acct)', ['acct | "acct" is a record; min takes a number or an array']],
    ['price(k)', ['k | argument 1 of price is a number, but a record with "price" is needed']],
    ['top(rows)', ['rows | top takes min or max of this array, which holds records { price, n }; pass a column, such as for r in … do r.price']],
  ])('%s', (body, problems) => { expect(infer(body)).toEqual(problems); });
});

describe('records', () => {
  it.each([
    ['{ r = { x: a, y: b }; r }', '(T1, T2) -> { x: T1, y: T2 }'],
    ['a.x + a.y.z', '(T2 with { x: number, y: T1 with { z: number } }, T3) -> number'],
    ['acct.balance + a', '(number, T1) -> number'],
    ['a with { x: b }', '(T2 with { x: T1 }, T1) -> T2 with { x: T1 }'],
    ['{ x: a } with new { y: b }', '(T1, T2) -> { x: T1, y: T2 }'],
  ])('%s', (body, signature) => { expect(infer(body)).toBe(signature); });

  it.each([
    ['acct.balanse + a', ['balanse | "acct" has no field "balanse"; did you mean "balance"? It has balance, rates']],
    ['rows.price', ['rows | "rows" is an array of records, not a record; read one element, rows[i].price, or a column, for r in rows do r.price']],
    ['ks.price', ['ks | "ks" is an array, not a record, so it has no field "price"']],
    ['k.x', ['k | "k" is a number, not a record, so it has no field "x"']],
    ['k with { x: 1 }', ['k | "k" is a number, not a record; with needs a record on each side']],
    // A number or a string is reported before an array, whatever side it is on.
    ['word with ks', ['word | "word" is a string, not a record; with needs a record on each side']],
    ['acct with new ks', ['ks | "ks" is an array, not a record; with new needs a record on each side']],
    ['acct with a', ['a | with needs all the fields of "a" to be known here']],
    ['a with new { x: 1 }', ['a | with new needs all the fields of "a" to be known here; it is a parameter, or comes from one, whose other fields depend on the call']],
    ['acct with new { balance: 1 }', ['balance | "acct" already has "balance"; use with to replace it']],
    ['acct with { balanse: 1 }', ['balanse | "acct" has no field "balanse"; did you mean "balance"? Use with new to add a field']],
    ['acct with { balance: word }', ['balance | with can\'t change the type of "balance": the new value is a string, but a number is needed']],
    ['a with { x: a }', ['x | "x" can\'t be set to a value that contains the record itself']],
  ])('%s', (body, problems) => { expect(infer(body)).toEqual(problems); });
});

describe('a whole body', () => {
  it('reports errors in the order the rules find them, and those of the finished types last', () => {
    expect(infer('{ t = word in ks; u = -word; top(rows) + k.x }')).toEqual([
      'word | "word" is a string, but a number is needed',
      'k | "k" is a number, not a record, so it has no field "x"',
      'word in ks | "in" compares a string with an array of numbers; the types can never be equal',
      'rows | top takes min or max of this array, which holds records { price, n }; pass a column, such as for r in … do r.price',
    ]);
  });

  it('a type past the limits is one error, at the name of the function', () => {
    const nested = `${'{ v: '.repeat(66)}a${' }'.repeat(66)}`;
    expect(infer(`{ r = ${nested}; r }`)).toEqual(['f | the types in f are too large (records nested more than 64 levels deep or more than 2000 parts)']);
  });
});
