import { expect, it } from 'vitest';
import { createSession, parse, parseExpression } from '../src/index.js';

const doc = (text: string) => parse([{ id: 'source', text }]);

it('decodes JSON escapes before comparing Unicode scalar sequences and keeps punctuation inside strings', () => {
  const p = doc(String.raw`a = "\u0041"
b = "\ud83d\ude00"
c = "// ; }]\"\\\n"
assert a == "A"
assert b == "😀"
assert "é" != "e\u0301"
assert "" != " "`);
  expect(p.diagnostics).toEqual([]);
  expect(createSession(p).get('c')).toEqual({kind: 'string', value: '// ; }]"\\\n'});
});

it.each(['"\\q"', '"\\uZZ00"', '"\\uD800"', '"\\uDC00"', '"a\tb"', '"abc', '"x\\'])(
  'locates malformed string %j and resumes on the next line', literal => {
    const p = doc('x = ' + literal + '\ny = 3');
    expect(p.diagnostics[0]).toMatchObject({ severity:'error', span:{block:'source', line:1, column:5} });
    expect(createSession(p).get('y')).toEqual({kind:'value', value:3});
  });

it('bounds decoded UTF-8 bytes', () => {
  const text = '😀'.repeat(1024);
  expect(doc('x = "' + text + '"').diagnostics).toEqual([]);
  expect(doc('x = "' + text + 'a"').diagnostics[0]?.message).toMatch(/4096/);
});

it.each(['"abc"', '["A", "B"]', '{s: "A"}', '[{a: ["B"]}]', '[[{a: "B"}]]'])(
  'accepts string input defaults recursively %s', value => {
    expect(doc('input data = ' + value).diagnostics.some(d => d.severity === 'error')).toBe(false);
  });

it('requires explicit text display and supports generic functions on nested fields', () => {
  const p = doc(`input ru = 0 in 0..1
plans = [{en: "Basic", ru: "Базовый", price: 10}, {en: "Plus", ru: "Плюс", price: 15}]
fn cheaper(a, b) if a.price <= b.price then a else b
best = cheaper(plans[0], plans[1])
label = if ru then best.ru else best.en`);
  expect(p.diagnostics).toEqual([]);
  expect(parseExpression(p,'label').diagnostics[0]?.severity).toBe('error');
  const s = createSession(p);
  expect(s.get('label')).toEqual({kind:'string', value:'Basic'});
  s.set('ru',1);
  expect(s.get('label')).toEqual({kind:'string', value:'Базовый'});
});
