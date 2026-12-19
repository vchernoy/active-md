import { expect, it } from 'vitest';
import { createSession, parse, evaluate, structuredInputsRead, arrayInputsRead } from '../src/index.js';

const program = (text: string) => parse([{id:'inputs', text}]);
const source = `VOO = "VOO"
SPY = "SPY"
tickers = [VOO, SPY, "SPYM"]
input ETF500 = VOO in tickers
Black = {col:0, name:"Black"}
Red = {name:"Red", col:1}
input Color = Black in [Black, Red]
input lots = [] in array[..4] of {ticker: string[1..5], count: 1..}
input label = {caption:"Test", tags:["a","b"]} in {caption:string, tags:array[2] of string[1]}
selected = Color.name
ok = ETF500 == SPY`;

it('accepts scalar and record constants with exact structural membership', () => {
  const p = program(source);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  const original = s.allInputValues();
  expect(s.checkApply('{Color:{col:0,name:"Red"}}')).toMatch(/domain/);
  expect(s.apply('{ETF500: SPY, Color: Red}')).toBeUndefined();
  expect(s.get('selected')).toEqual({kind:'string',value:'Red'});
  expect(s.get('ok')).toEqual({kind:'value',value:1});
  expect(s.inputValues().size).toBe(0);
  expect(s.set('Color', {name:'Black',col:1})).toMatch(/domain/);
  expect(s.apply('{Color: Black, ETF500: "bad"}')).toMatch(/domain/);
  expect(s.get('selected')).toEqual({kind:'string',value:'Red'});
  expect(s.set('ETF500','spy')).toMatch(/domain/);
  expect(s.set('Color',{col:0,name:'Black'})).toBeUndefined();
  expect(s.get('selected')).toEqual({kind:'string',value:'Black'});
  expect(evaluate(p,new Map([['ETF500','SPY']])).get('ok')).toEqual({kind:'value',value:1});
  expect(structuredInputsRead(p,['ok'])).toEqual(['ETF500']);
  expect(arrayInputsRead(p,['ok'])).toEqual([]);
  s.reset();
  expect(s.allInputValues()).toEqual(original);
});

it('validates nested text and preserves order, repetitions, and atomicity', () => {
  const s = createSession(program(source));
  expect(s.apply('{lots:[{ticker:ETF500,count:2}], ETF500: SPY}')).toBeUndefined();
  expect(s.allInputValues().get('lots')).toEqual([{ticker:'VOO',count:2}]);
  expect(s.apply('{ETF500:VOO, lots:[{ticker:"",count:2}]}')).toMatch(/length/);
  expect(s.get('ETF500')).toMatchObject({value:'SPY'});
  expect(s.set('label',{caption:'',tags:['😀','😀']})).toBeUndefined();
  expect(s.get('label.tags')).toEqual({kind:'array',element:'string',items:['😀','😀']});
  expect(s.set('label',{caption:'',tags:['a','e\u0301']})).toMatch(/length/);
  expect(s.set('label',{caption:'',tags:['a','\ud800']})).toMatch(/text/);
  expect(s.set('label',{caption:'',tags:['a',1]} as never)).toMatch(/text/);
});

it('checks event.value on a string edit and enforces decoded size limits', () => {
  const s = createSession(program('input ticker="a" in string[1..5]\ninput previous=""'));
  expect(s.apply('{previous: ticker}',{name:'ticker',value:'😀'},undefined,{require:'event.value != ticker',message:'unchanged'})).toBeUndefined();
  expect(s.get('previous')).toMatchObject({value:'a'});
  expect(s.get('ticker')).toMatchObject({value:'😀'});
  expect(s.set('previous', '😀'.repeat(1025))).toMatch(/4096/);
  expect(s.set('ticker', '')).toMatch(/length/);
});

it.each([
  'input x="VOO" in ["VOO","SPY","SPY"]',
  'input x="SPY" in ["VOO"]',
  'input x="SPY" in [1,2]',
  'input x="a" in string[2]',
  'input x="a"\ninput y=x',
  'input x="a"\ninput y="b" in [x,"b"]',
  'input p={a:1,b:"x"} in [{a:1,b:"x"},{b:"x",a:1}]',
  'input p={a:1,b:"x"} in [{a:1,b:"y"}]',
  'input p={a:1,b:"x"} in [{a:1,c:"x"}]',
])('rejects invalid metadata %s', text => {
  expect(program(text).diagnostics.find(d => d.severity === 'error')?.span.block).toBe('inputs');
});

it('checks finite choices per array member and permits repeats in the input', () => {
  const p = program('symbols=["VOO","SPY"]\ninput funds=["VOO"] in symbols');
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.set('funds',['SPY','VOO','SPY'])).toBeUndefined();
  expect(s.set('funds',['IVV'])).toMatch(/domain/);
  expect(s.get('funds')).toEqual({kind:'array',element:'string',items:['SPY','VOO','SPY']});
});

it('resolves string constraints independently of default syntax and preserves existing identifiers', () => {
  expect(program('label="a"\ninput x=label in string[1..5]').diagnostics).toEqual([]);
  expect(program('input x=(if 1 then "A" else "B") in string[1]').diagnostics).toEqual([]);
  expect(program('string=[1,2]\ninput n=1 in string').diagnostics).toEqual([]);
});

it('uses numeric equality inside records and rejects unreachable domain entries', () => {
  expect(program('input p={a:0} in [{a:-0}]').diagnostics).toEqual([]);
  expect(program('input p={a:0} in [{a:-0},{a:0}]').diagnostics[0]?.message).toMatch(/duplicate/);
  expect(program('input p={a:[1]} in [{a:[1]},{a:range(1,257)}]').diagnostics[0]?.message).toMatch(/256/);
});

it('infers empty lists from string and whole-record choices', () => {
  const p = program('input funds=[] in ["A","B"]\ninput t={a:[]} in [{a:[]},{a:["A"]}]');
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.set('funds',['A','B','A'])).toBeUndefined();
  expect(s.set('t',{a:['A']})).toBeUndefined();
  expect(s.get('t.a')).toEqual({kind:'array',element:'string',items:['A']});
});

it('identifies text in numeric domain and host setter diagnostics without echoing host values', () => {
  for (const [domain, kind] of [['["a","b"]', 'an array of strings'], ['ts', 'an array of strings'], ['"a"', 'a string']] as const) {
    expect(program('ts = ["a","b"]\ninput h = 1 in ' + domain).diagnostics).toMatchObject([
      { severity: 'error', span: { line: 2, column: 16 }, message: expect.stringContaining('this is ' + kind) },
    ]);
  }
  const session = createSession(program('input n = 1'));
  expect(session.set('n', 'abc')).toBe('"n" takes a number, not a string');
  expect(session.get('n')).toEqual({ kind: 'value', value: 1 });
});

it('identifies a scalar string used as a row source', () => {
  const session = createSession(program('input name = "A"'));
  expect(session.compileRows({ rows: 'name', cells: ['row'] }).problems).toMatchObject([
    { part: 'rows', diagnostic: { severity: 'error', span: { line: 1, column: 1 }, message: expect.stringContaining('this is a string') } },
  ]);
});

// Look-alike domain values (#603): equal after NFC, different as stored.
const lookAlike = (text: string) => program(text).diagnostics.map(d => ({ severity: d.severity, message: d.message, line: d.span.line, column: d.span.column }));
const sameText = (first: number, second: number) => `domain values ${first} and ${second} are the same text after Unicode normalization (NFC) but are stored differently, so a reader can't tell them apart; keep one spelling`;

it('warns about string domain values that differ only in Unicode normalization, and keeps both', () => {
  const p = program('input t = "\\u00e9" in ["\\u00e9", "x", "e\\u0301"]');
  expect(p.diagnostics.map(d => ({ severity: d.severity, message: d.message, name: d.name, line: d.span.line, column: d.span.column })))
    .toEqual([{ severity: 'warning', message: sameText(1, 3), name: 't', line: 1, column: 39 }]);
  // A warning, not an error: the input is declared and both spellings stay distinct choices.
  expect(p.broken.has('t')).toBe(false);
  expect(p.textInputs?.[0]?.choices).toEqual(['\u00e9', 'x', 'e\u0301']);
  const s = createSession(p);
  expect(s.set('t', 'e\u0301')).toBeUndefined();
  expect(s.get('t')).toEqual({ kind: 'string', value: 'e\u0301' });
});

it('finds look-alike values in a named domain and in the domain of a string array input', () => {
  expect(lookAlike('xs = ["e\\u0301", "\\u00e9"]\ninput t = "\\u00e9" in xs')).toEqual([{ severity: 'warning', message: sameText(1, 2), line: 2, column: 23 }]);
  expect(lookAlike('input held = ["\\u00e9"] in ["\\u00e9", "e\\u0301"]')).toEqual([{ severity: 'warning', message: sameText(1, 2), line: 1, column: 39 }]);
  // Raw characters in the source are compared the same way as escapes.
  expect(lookAlike('input t = "\u00e9" in ["\u00e9", "e\u0301"]')).toEqual([{ severity: 'warning', message: sameText(1, 2), line: 1, column: 24 }]);
});

it('reports one look-alike pair per domain, in linear time', () => {
  expect(lookAlike('input t = "a" in ["a", "\\u00e9", "e\\u0301", "\\u00f1", "n\\u0303"]')).toEqual([{ severity: 'warning', message: sameText(2, 3), line: 1, column: 34 }]);
  const many = Array.from({ length: 254 }, (_, i) => `"v${i}"`);
  expect(lookAlike(`input t = "v0" in [${many.join(', ')}, "\\u00e9", "e\\u0301"]`)).toEqual([expect.objectContaining({ severity: 'warning', message: sameText(255, 256) })]);
});

it('accepts domains without look-alikes and keeps exact duplicates an error', () => {
  // Different text, case, spaces and compatibility forms (NFKC only) are not collisions.
  expect(lookAlike('input t = "a" in ["a", "A", "a ", "\\ufb01", "fi", "\\u00e9", "e"]')).toEqual([]);
  expect(lookAlike('input n = 1 in [1, 2]')).toEqual([]);
  expect(lookAlike('input t = "\\u00e9" in ["\\u00e9", "\\u00e9", "e\\u0301"]')).toEqual([{ severity: 'error', message: 'duplicate domain value at position 2', line: 1, column: 34 }]);
  // The warning is about the domain, so a default outside it doesn't hide it.
  expect(lookAlike('input t = "z" in ["\\u00e9", "e\\u0301"]')).toEqual([
    { severity: 'warning', message: sameText(1, 2), line: 1, column: 29 },
    { severity: 'error', message: 'default is outside the string domain', line: 1, column: 11 },
  ]);
});
