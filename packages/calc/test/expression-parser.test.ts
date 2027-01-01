import { describe, expect, it } from 'vitest';
import { ExprParser, type ParseContext } from '../src/expression-parser.js';
import { tokenize } from '../src/lexer.js';
import { ParseError } from '../src/parse-error.js';
import type { Expr } from '../src/types.js';

const parser = (text: string, context: Partial<ParseContext> = {}): ExprParser => new ExprParser(tokenize('c', text), { maxDepth: 200, ...context });
/** An expression as a list, operator first. */
function show(e: Expr): string {
  switch (e.kind) {
    case 'num': return `${e.value}`;
    case 'str': return JSON.stringify(e.value);
    case 'none': case 'skip': return e.kind;
    case 'ref': case 'arrayRef': return e.name.startsWith('#') ? '#' : e.name;
    case 'bin': return `(${e.op} ${show(e.left)} ${show(e.right)})`;
    case 'coalesce': return `(?? ${show(e.left)} ${show(e.right)})`;
    case 'neg': case 'not': return `(${e.kind} ${show(e.arg)})`;
    case 'if': return `(if ${e.args.map(show).join(' ')})`;
    case 'call': return `${e.fn}(${e.args.map(show).join(' ')})`;
    case 'record': return `{${e.fields.map(f => `${f.name}: ${show(f.expr)}`).join(', ')}}`;
    case 'with': return `(with${e.add ? ' new' : ''} ${show(e.base)} ${show(e.rec)})`;
    case 'field': return `${show(e.of)}.${e.name}`;
    case 'index': return `${show(e.of)}[${show(e.index)}]`;
    case 'array': return `[${e.items.map(show).join(' ')}]`;
    case 'block': return `{${e.defs.map(d => `${d.name} = ${show(d.expr)}; `).join('')}${show(e.result)}}`;
    case 'for': return `(for ${e.name.startsWith('#') ? '#' : e.name} ${show(e.source)}${e.filter ? ` if ${show(e.filter)}` : ''} ${show(e.body)})`;
    case 'loop': return `(${e.mode} ${e.state.startsWith('#') ? '#' : e.state} ${show(e.init)} ${e.name.startsWith('#') ? '#' : e.name} ${show(e.over)} ${show(e.body)})`;
  }
}
const read = (text: string, context?: Partial<ParseContext>): string => {
  const p = parser(text, context);
  const e = p.expr();
  return show(e) + (p.atStatementEnd() ? '' : ' …');
};
const error = (text: string, context?: Partial<ParseContext>): string => {
  try { read(text, context); } catch (e) { if (e instanceof ParseError) return `${e.message} @${e.span.start}`; throw e; }
  throw new Error(`${text} has no error`);
};

describe('operators', () => {
  it.each([
    ['1 + 2 * 3 - 4', '(- (+ 1 (* 2 3)) 4)'],
    ['-2 ^ 2 ^ 3', '(neg (^ 2 (^ 2 3)))'],
    ['not a and b or c', '(or (and (not a) b) c)'],
    ['a not in b', '(not (in a b))'],
    ['r with s == t', '(== (with r s) t)'],
    ['r with new s + 1', '(with new r (+ s 1))'],
    ['a ?? b ?? -1', '(?? (?? a b) (neg 1))'],
    ['-a ?? b', '(?? (neg a) b)'],
    ['+a', 'a'],
    ['a.b[1].c', 'a.b[1].c'],
  ])('%s', (text, shown) => { expect(read(text)).toBe(shown); });

  it('names both readings when "??" meets another operator', () => {
    expect(error('a ?? b + c')).toBe('"??" next to "+" needs parentheses: write (a ?? b) + c or a ?? (b + c) @7');
    expect(error('a * b ?? c')).toBe('"??" next to "*" needs parentheses: write a * (b ?? c) or (a * b) ?? c @6');
    expect(error('a ?? not b')).toContain('write a ?? (not b)');
    expect(error('a ?? -b ^ 2')).toContain('"??" next to "^"');
    expect(error('r with s ?? t')).toContain('can\'t be next to "with"');
  });

  it('goes on over a newline while the next token can continue it', () => {
    expect(read('a\n+ b\n* c\nd')).toBe('(+ a (* b c))');
    expect(read('a\nnot in b')).toBe('(not (in a b))');
    expect(error('a\nnot\nin b')).toBe('write "not in" on one line @2');
    expect(read('a\n- b')).toBe('(- a b)');
    expect(read('xs\n[1]')).toBe('xs');
  });

  it('rejects a chain of comparisons, a missing operand and reserved words', () => {
    expect(error('a < b < c')).toBe('comparisons cannot be chained; use and @6');
    expect(error('a +')).toBe('the expression is incomplete @3');
    expect(error('then')).toBe('"then" is a reserved word @0');
    expect(error('(a')).toBe('expected ")" @2');
  });

  it('bounds the height of a tree that grows without nesting in the text', () => {
    const sum = (n: number) => Array.from({ length: n }, () => '1').join(' + ');
    expect(read(sum(5), { maxDepth: 5 })).toContain('+');
    expect(error(sum(7), { maxDepth: 5 })).toContain('expression is nested too deeply');
    expect(error('((((((1))))))', { maxDepth: 5 })).toContain('expression is nested too deeply');
  });
});

describe('if', () => {
  it('has a word form and a call form', () => {
    expect(read('if a then b else if c then d else e')).toBe('(if a b c d e)');
    expect(read('if(a, b, c)')).toBe('(if a b c)');
    expect(read('if (a) then b else if(c, d, e)')).toBe('(if a b (if c d e))');
  });
  it('says what is missing', () => {
    expect(error('if a b')).toContain('expected "then" after the condition');
    expect(error('if (a) b')).toContain('or if(condition, a, b)');
    expect(error('if a then b')).toContain('expected "else"');
    expect(error('if(a, b)')).toContain('if needs an odd number of arguments');
  });
  it('tells a definition of a reserved word from a branch, with the document line of the if', () => {
    expect(error('if a\nthen = 1', { firstLine: 10 })).toContain('it was read as the then of the if on line 10');
    expect(error('if a\nthen = 1')).toContain('it was read as the then of the if, which');
  });
});

describe('loops', () => {
  it.each([
    ['for x in xs do x + 1', '(for x xs (+ x 1))'],
    ['for x in xs if x then 1', '(for x xs (if x 1 skip))'],
    ['for x in xs if x do 1', '(for x xs if x 1)'],
    ['for { a } in xs { a }', '(for # xs {a = #.a; {a}})'],
    ['fold s = 0 for x in xs do s + x', '(fold s 0 x xs (+ s x))'],
    ['scan { a } = r for _ in xs do { a: a }', '(scan # r # xs {a = #.a; {a: a}})'],
    ['fold + scan', '(+ fold scan)'],
  ])('%s', (text, shown) => { expect(read(text)).toBe(shown); });

  it('skips an element only by the result of a for body', () => {
    expect(read('for x in xs { t = x; if t then t }')).toContain('skip');
    expect(error('for x in xs do 1 + (if x then 1)')).toContain('an element can be skipped only by the result');
    expect(error('for x in xs do fold s = 0 for y in x do if y then 1')).toContain('expected "else"');
    // The body's own rule ends with the body.
    expect(error('(for x in xs do x) + if a then b')).toContain('expected "else"');
  });

  it('checks the names and the words of a loop', () => {
    expect(error('for x of xs do x')).toContain('expected "in" after "for x"');
    expect(error('for x in xs x')).toContain('expected "do"');
    expect(error('for x in { a = xs; a } { x }')).toContain('"{" right after "}" needs it');
    expect(error('for 1 in xs do x')).toContain('expected a name or a pattern { … } after "for"');
    expect(error('fold _ = 0 for x in xs do x')).toContain('the state is read by each step');
    expect(error('fold { a: _ } = r for x in xs do x')).toContain('the state is read by each step');
    expect(error('fold x = 0 for x in xs do x')).toContain('the state and the element need different names:');
    expect(error('fold { a } = r for { a } in xs do a')).toContain('"a" is in both');
    expect(error('for x in xs if x do 1 else 2')).toContain('"else" doesn\'t follow "if … do"');
  });
});

describe('braces', () => {
  it.each([
    ['{ a = 1\n b = a; a + b }', '{a = 1; b = a; (+ a b)}'],
    ['{ x: 1, y: 2, }', '{x: 1, y: 2}'],
    ['{\n x\n : 1 }', '{x: 1}'],
    ['{ { a, b: c } = r; a }', '{a = r.a; c = r.b; a}'],
  ])('%j', (text, shown) => { expect(read(text)).toBe(shown); });

  it.each([
    ['{}', 'an empty record has no fields'],
    ['{ a = 1 }', 'a block must end with an expression; "a = …" is a definition'],
    ['{ ; }', 'a block must end with an expression'],
    ['{ a; b }', 'a block\'s result must be its last statement'],
    ['{ input a = 1; a }', 'inputs are defined only at the top level'],
    ['{ fn f(x) x; 1 }', 'functions are defined only at the top level'],
    ['{ a b }', 'unexpected "b" in the block'],
    ['{ a = 1', 'missing "}" for the block'],
    ['{ x: 1, x: 2 }', 'the field "x" is already in this record'],
    ['{ x: 1; y: 2 }', 'record fields are separated by ","'],
    ['{ x: 1 y: 2 }', 'expected "," or "}" after a record field'],
    ['{ x: 1', 'missing "}" for the record'],
    ['{ [a] = r; a }', 'array patterns are not supported'],
  ])('%j is an error', (text, message) => { expect(error(text)).toContain(message); });

  it('gives document lines only when the host gave one', () => {
    expect(error('{ a = 1\n\n', { firstLine: 5 })).toContain('missing "}" for the block opened on line 5');
    expect(error('{ x: 1,\n x: 2 }', { firstLine: 5 })).toContain('(line 5)');
  });
});

describe('what the host and the document give', () => {
  it('stops an input\'s default before its range, but not inside brackets', () => {
    const p = parser('5 in 0..1');
    expect(show(p.beforeIn())).toBe('5');
    expect(p.peek()).toMatchObject({ value: 'in' });
    expect(show(parser('(a in b)').beforeIn())).toBe('(in a b)');
  });

  it('records the line or the host\'s module of a call, and the locale of text', () => {
    const call = (text: string, context: Partial<ParseContext>) => parser(text, context).expr();
    expect(call('\nf(1)'.trimStart(), { firstLine: 4 })).toMatchObject({ site: 4 });
    expect(call('f(1)', { firstLine: 4, module: 'host' })).toMatchObject({ site: 'host' });
    expect(call('f(1)', {})).not.toHaveProperty('site');
    expect(call('text(1)', { locale: 'de-DE' })).toMatchObject({ locale: 'de-DE' });
    expect(call('sum(1)', { locale: 'de-DE' })).not.toHaveProperty('locale');
  });
});
