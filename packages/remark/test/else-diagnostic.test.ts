import { describe, expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

const CALC = '```calc\ninput a = 5 in 0..10\n```\n\n';
const render = (body: string) => renderActive(CALC + body);
const messages = (body: string) => render(body).messages.map(m => [m.line, m.severity, m.message]);

// #635: :::else is not a directive. Its fences stay literal text, as before, but the author is told why.
describe(':::else', () => {
  it('warns after a :::when, suggesting the negated condition', () => {
    const r = render(':::when[a > 3]\nBig\n:::\n\n:::else\nSmall\n:::\n');
    expect(r.messages.map(m => [m.line, m.severity, m.message])).toEqual([
      [9, 'warning', 'there is no :::else; add a second :::when with the negated condition, such as :::when[not (a > 3)]'],
    ]);
    expect(r.html).toContain(':::else');
  });

  it('warns without a preceding :::when, with a generic example', () => {
    expect(messages(':::otherwise\nSmall\n:::\n')).toEqual([
      [5, 'warning', 'there is no :::otherwise; add a second :::when with the negated condition, such as :::when[not (condition)]'],
    ]);
  });

  it('does not suggest the condition of a :::when that is not right before it', () => {
    expect(messages(':::when[a > 3]\nBig\n:::\n\nText.\n\n:::elif\nSmall\n:::\n')[0]![2]).toMatch(/such as :::when\[not \(condition\)\]$/);
  });

  it('keeps the condition of :::elif in the suggestion', () => {
    expect(messages(':::when[a > 3]\nBig\n:::\n\n:::elif[a > 1]\nMid\n:::\n')).toEqual([
      [9, 'warning', 'there is no :::elif; add a second :::when with the negated condition, such as :::when[not (a > 3) and (a > 1)]'],
    ]);
  });

  it('leaves other unknown containers silent, since hosts may handle them', () => {
    expect(messages(':::exercise\nDo it.\n:::\n')).toEqual([]);
  });
});
