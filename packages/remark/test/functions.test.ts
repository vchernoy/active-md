// User functions (fn name(params) { … }, #275) in documents: bindings, math, conditions,
// attributes, labels and charts, and their positioned errors (#284).
import { describe, expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

const calc = '```calc\ninput rate = 5 in 0..20\nfn grow(amount, years) { amount * (1 + rate / 100) ^ years }\nfn double(x) { x * 2 }\n```\n\n';
const render = (md: string) => renderActive(md, { locale: 'en-US' });
const text = (html: string) => html.replace(/<annotation[^>]*>.*?<\/annotation>/gs, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('fn calls in documents', () => {
  it('renders calls in :value and keeps the call as the live binding', () => {
    const r = render(calc + 'Grown :value[grow(1000, 2)]{format=fixed:2}, doubled :value[double(21)].');
    expect(r.messages).toEqual([]);
    expect(text(r.html)).toMatch(/Grown 1,102\.50\s*, doubled 42\s*\./);
    expect(r.html).toContain('data-active-value="grow(1000, 2)"');
    // mount re-parses the document's calc, so the rendered calc must carry the definitions.
    expect(r.html).toMatch(/data-active-calc="[^"]*fn grow\(amount, years\)/);
  });

  it('renders calls in {{…}} math, with a format', () => {
    const r = render(calc + '$$ A = {{ grow(1000, 1) | fixed:2 }} $$');
    expect(r.messages).toEqual([]);
    expect(text(r.html)).toContain('1,050.00');
  });

  it('evaluates a call in a when condition and omits a block a constant call proves false', () => {
    const r = render(calc + ':::when[grow(100, 1) > 104]\nShown\n:::\n\n:::when[double(1) > 5]\nNever shown\n:::');
    expect(r.messages).toEqual([]);
    expect(r.html).toContain('data-active-when="grow(100, 1) > 104"');
    expect(r.html).not.toMatch(/data-active-when="grow\(100, 1\) > 104"[^>]*hidden/);
    expect(r.html).not.toContain('Never shown');
  });

  it('accepts constant calls in input defaults, ranges and numeric control attributes', () => {
    const r = render('```calc\nfn double(x) { x * 2 }\ninput n = double(2) in 0..double(10)\n```\n\n:slider[Years]{input=n step=double(1)}');
    expect(r.messages).toEqual([]);
    const input = r.html.match(/<input[^>]*data-active-input="n"[^>]*>/)![0];
    expect(input).toContain('value="4"');
    expect(input).toContain('max="20"');
    expect(input).toContain('step="2"');
  });

  it('accepts a constant call in a control label', () => {
    const r = render(calc + '```calc\ninput k = 1\n```\n\n:::radio[Pick]{input=k}\n::option[Twice {{double(3)}}]{value=1}\n::option[Other]{value=2}\n:::');
    expect(r.messages).toEqual([]);
    expect(text(r.html)).toContain('Twice 6');
  });

  it('draws chart values from calls', () => {
    const r = render(calc + ':::bars[B]{format=fixed:0}\n::bar[Grown]{value="grow(100, 1)"}\n::bar[Doubled]{value=double(10)}\n:::\n\n:::pie[P]{labels=value}\n::slice[A]{value=double(1)}\n::slice[B]{value=double(3)}\n:::');
    expect(r.messages).toEqual([]);
    expect(text(r.html)).toContain('Grown 105');
    expect(text(r.html)).toContain('Doubled 20');
    expect(r.html).toContain('data-active-chart');
  });

  it('calls a function from a later calc block', () => {
    const r = render(calc + 'Text between.\n\n```calc\nlater = double(rate) + grow(10, 0)\n```\n\n:value[later]');
    expect(r.messages).toEqual([]);
    expect(text(r.html)).toContain('20');
  });
});

describe('fn errors in documents', () => {
  it('positions call errors in bindings', () => {
    const r = render(calc + ':value[double(1, 2)] :value[nope(1)] :value[double]');
    expect(r.messages).toEqual([
      { message: 'double takes 1 argument, got 2', line: 7, column: 1, severity: 'error' },
      { message: 'unknown function "nope"', line: 7, column: 22, severity: 'error' },
      { message: '"double" is a function; call it as double(…)', line: 7, column: 38, severity: 'error' },
    ]);
    expect(r.html.match(/active-error/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('positions a malformed definition at the document line', () => {
    const r = render('Intro.\n\n```calc\nfn f(x) = x\n```');
    expect(r.messages).toEqual([{ message: 'write the body of f without "=": fn f(…) expression', line: 4, column: 9, severity: 'error' }]);
  });

  it('shows an error inside a body as the binding\'s error, naming the function', () => {
    const r = render('```calc\ninput d = 0\nfn inv(x) { 1 / (x - d) }\n```\n\n:value[inv(0)]\n\n$$ {{ inv(0) }} $$');
    expect(text(r.html)).toContain('division by zero (in inv)');
    expect(r.html).toContain('mathcolor="red"');
  });

  it('names the document line of a call in a later calc block, and only the function in a binding (#286)', () => {
    const r = render('```calc\ninput d = 0\nfn inv(x) { 1 / (x - d) }\nfn twice(x) { inv(x) * 2 }\n```\n\nText\n\n```calc\nlate = inv(0)\nnested = twice(0)\n```\n\n:value[late] :value[nested] :value[inv(0)]');
    expect(r.messages.map(m => [m.severity, m.line, m.message])).toEqual([
      ['error', 14, 'division by zero (in inv, called on line 10)'],
      ['error', 14, 'division by zero (in inv, called on line 4)'],
      ['error', 14, 'division by zero (in inv)'],
    ]);
    expect(text(r.html)).toContain('division by zero (in inv, called on line 10) ⚠ division by zero (in inv, called on line 4) ⚠ division by zero (in inv)');
    // The runtime reads the same lines, so its errors match the renderer's.
    expect(r.html).toContain('data-active-calc-lines="[2,10]"');
  });
});
