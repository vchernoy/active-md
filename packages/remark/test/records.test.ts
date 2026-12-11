// Calc records (#298, #316) in documents: bindings, math placeholders, conditions, control
// attributes and labels, with the #216 integration cases and their positioned errors.
import { describe, expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

const calc = '```calc\ninput rate = 5 in 0..20\nstudent = { age: 25, income: 100000 }\nlimits = { lim: 10, live: rate }\n```\n\n';
const render = (md: string) => renderActive(md, { locale: 'en-US' });
const text = (html: string) => html.replace(/<annotation[^>]*>.*?<\/annotation>/gs, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('records in documents', () => {
  it('shows a field in :value, and a whole record is a positioned error', () => {
    expect(text(render(calc + 'Age :value[student.age].').html)).toContain('Age 25');
    const r = render(calc + 'Bad :value[student].');
    expect(r.messages).toMatchObject([{ severity: 'error', message: '"student" is a record { age, income }; use a field, such as student.age', line: 7 }]);
  });

  it('reads nested literals and fields inside {{…}} placeholders (#216)', () => {
    const r = render(calc + '$$ a = {{ { a: { b: 10 } }.a.b }}, i = {{ student.income | int }} $$\n\n$$ {{ { x: 1 }.x }}{{ { y: 2 }.y }} $$');
    expect(r.messages).toEqual([]);
    expect(text(r.html)).toContain('a = 10 , i = 100,000');
    expect(text(r.html)).toMatch(/100,000 12$/);
  });

  it('reports a malformed literal and an unknown field inside a placeholder', () => {
    expect(render(calc + '$$ {{ { a: 1 }.b }} $$').messages[0]?.message).toMatch(/has no field "b"; did you mean "a"\?/);
    expect(render(calc + '$$ {{ { a: 1 b: 2 }.a }} $$').messages[0]?.message).toMatch(/expected "," or "}"/);
  });

  it('accepts a constant projection in a quoted attribute and rejects a live one', () => {
    const ok = render(calc + ':slider[Rate]{input=rate max="{ lim: 10 }.lim"} :slider[Rate]{input=rate max="limits.lim"}');
    expect(ok.messages).toEqual([]);
    expect(ok.html).toMatch(/max="10"/);
    const live = render(calc + ':slider[Rate]{input=rate max="limits.live"}');
    expect(live.messages).toHaveLength(1);
    expect(live.messages[0]).toMatchObject({ severity: 'error', line: 7 });
  });

  it('uses a live projection in when, and rejects a whole record there', () => {
    const r = render(calc + ':::when[limits.live > 3]\nFast\n:::');
    expect(r.messages).toEqual([]);
    expect(r.html).toContain('data-active-when="limits.live > 3"');
    expect(render(calc + ':::when[student]\nx\n:::').messages[0]?.message).toMatch(/"student" is a record/);
  });

  it('recognises a record literal used as an operand or argument inside a placeholder (#300 review)', () => {
    const r = render(calc + '$$ a = {{ 2 * ({ a: 10 }.a) }}, b = {{ min({ a: 10 }.a, 3) }} $$');
    expect(r.messages).toEqual([]);
    expect(text(r.html)).toContain('a = 20 , b = 3');
    const label = render(calc + ':edit[Twice {{ 2 * ({ a: 10 }.a) }}]{input=rate}');
    expect(label.messages).toEqual([]);
    expect(label.html).toContain('aria-label="Twice 20"');
    // A record literal passed to a function (#316).
    const call = render(calc + '```calc\nfn id(x) { x }\n```\n\n$$ {{ id({ a: 10 }).a }} $$');
    expect(call.messages).toEqual([]);
    expect(text(call.html)).toContain('10');
  });

  it('keeps TeX grouping with inner braces as TeX', () => {
    for (const tex of ['\\sqrt{{a^{2}}}', '\\frac{{x_{1}}}{2}', 'x^{{n_{k}}}']) {
      const r = render(`$$ ${tex} $$`);
      expect(r.messages).toEqual([]);
      expect(r.html).not.toContain('katex-error');
    }
  });

  it('a control label rejects a constant field of a record that also holds an input, while an attribute accepts it (#128, #300 review)', () => {
    const doc = '```calc\ninput rate = 5 in 0..20\ninput cap = 50 in 0..1000\nlimits = { max: 100, step: rate }\n```\n\n';
    const label = render(doc + ':edit[Limit {{ limits.max }}]{input=rate}');
    expect(label.messages).toMatchObject([{ severity: 'error', message: expect.stringMatching(/depends on a Calc input/) }]);
    const attribute = render(doc + ':slider[Cap]{input=cap max="limits.max"}');
    expect(attribute.messages).toEqual([]);
    expect(attribute.html).toMatch(/max="100"/);
  });

  it('allows a constant field in a control label', () => {
    const r = render(calc + ':edit[Age {{student.age}}]{input=rate}');
    expect(r.messages).toEqual([]);
    expect(r.html).toContain('aria-label="Age 25"');
  });

  it('passes records through functions in :value, math and when, with positioned errors (#316)', () => {
    const fns = '```calc\nfn yearly(s) { s.income / 12 }\nfn wrap(x) { { value: x } }\n```\n\n';
    const r = render(calc + fns + 'M :value[yearly(student)] $$ {{ wrap(limits.lim).value }} $$\n\n:::when[wrap(rate).value > 3]\nFast\n:::');
    expect(r.messages).toEqual([]);
    expect(text(r.html)).toContain('M 8,333.333');
    expect(r.html).toContain('data-active-when="wrap(rate).value > 3"');
    const bad = render(calc + fns + 'Bad :value[yearly(limits)].');
    expect(bad.messages).toMatchObject([{ severity: 'error', message: 'argument 1 of yearly has no field "income"', line: 12 }]);
    expect(render(calc + fns + 'Whole :value[wrap(1)].').messages[0]?.message).toMatch(/this is a record \{ value \}/);
  });

  it('renders a document whose function reads a name with an error (#320 review)', () => {
    const r = render('```calc\nbad = { q: 1 } + 1\nfn f() { { a: bad, b: 2 } }\nx = f().a.q + 1\n```\n\nX :value[x] B :value[f().b]');
    expect(r.messages.map(m => m.message)).toEqual(['this is a record { q }; use one of its fields, such as .q']);
    expect(text(r.html)).toContain('B 2');
  });

  it('shows the error of a name with an error under with (#331)', () => {
    const r = render('```calc\nbad = { q: 1 } + 1\nx = bad with { q: 2 }\nfn f(s) { bad with { q: s } }\n```\n\nX :value[x] B :value[bad with { q: 2 }] F :value[f(1)] Q :value[(bad with { q: 2 }).q]');
    expect(r.messages.map(m => m.message)).toEqual(['this is a record { q }; use one of its fields, such as .q']);
    expect(text(r.html)).toContain('X ⚠ depends on an error in bad B ⚠ depends on an error in bad F ⚠ depends on an error in bad (in f) Q ⚠ depends on an error in bad');
  });

  it('reads fields of derived records in :value, math and when (#323)', () => {
    const fns = '```calc\nfn older(s) { s with { age: s.age + 1 } }\n```\n\n';
    const r = render(calc + fns + 'A :value[older(student).age] I :value[(student with new { tax: 7 }).tax] $$ {{ (limits with { lim: 20 }).lim }} $$\n\n:::when[(limits with { lim: rate }).lim > 3]\nFast\n:::');
    expect(r.messages).toEqual([]);
    expect(text(r.html)).toContain('A 26 I 7');
    expect(text(r.html)).toContain('20');
    const bad = render(calc + fns + 'Bad :value[student with { agee: 1 }].');
    expect(bad.messages).toMatchObject([{ severity: 'error', message: expect.stringMatching(/"student" has no field "agee"; did you mean "age"\? Use with new/), line: 11 }]);
  });

  it('compares records in :value and when (#327)', () => {
    const r = render(calc + 'Same :value[student == { age: 25, income: 100000 }] Diff :value[student != (student with { age: 26 })]\n\n:::when[limits == { lim: 10, live: rate }]\nEqual\n:::');
    expect(r.messages).toEqual([]);
    expect(text(r.html)).toContain('Same 1 Diff 1');
    expect(r.html).toContain('data-active-when="limits == { lim: 10, live: rate }"');
    const bad = render(calc + 'Bad :value[student == limits].');
    expect(bad.messages).toMatchObject([{ severity: 'error', message: expect.stringMatching(/^records with different fields can't be compared/), line: 7 }]);
  });
});
