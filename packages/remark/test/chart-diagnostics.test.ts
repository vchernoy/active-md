import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';

describe.each([['bars', 'bar'], ['pie', 'slice']] as const)('%s item diagnostics', (chart, item) => {
  const doc = (bad: string, options = '') =>
    `:::${chart}[Chart]${options}\n::${item}[Good]{value=1}\n::${item}${bad}\n:::\n`;

  it.each([
    ['[Bad]', `each ${item} needs value=`],
    ['[Bad]{value=1 wrong=2}', `each ${item} needs value=`],
    ['[Bad]{value=1 color=9}', `${item} color must be a whole number from 1 to 8`],
    ['[]{value=1}', `each ${item} needs a nonempty bracket label`],
    ['[Bad]{value=nope}', `${item} "Bad": unknown name "nope"`],
    ['[Bad]{value=1 show=nope}', `${item} "Bad" show: unknown name "nope"`],
  ])('positions %s on the actual item and retains a chart-level note', (bad, message) => {
    const result = renderActive(doc(bad));
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toMatchObject({ line: 3, column: 1, severity: 'error' });
    expect(result.messages[0]!.message).toContain(message);
    const dom = new JSDOM(result.html).window.document;
    expect(dom.querySelector('figure')).toBeNull();
    expect(dom.querySelectorAll('.active-error')).toHaveLength(1);
    expect(dom.querySelector('.active-error')!.textContent).toContain(message);
  });

  it('keeps bad chart options at the chart opening', () => {
    const result = renderActive(doc('[Bad]{value=1}', '{wrong=1}'));
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toMatchObject({ line: 1, column: 1 });
  });

  it('reports the first invalid item rather than a later one', () => {
    const result = renderActive(doc('[Bad]{value=nope}').replace('\n:::\n', `\n::${item}[Later]{value=0 color=9}\n:::\n`));
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toMatchObject({ line: 3, column: 1 });
    expect(result.messages[0]!.message).toContain('unknown name "nope"');
  });

  it('does not report an invalid value in a hidden chart', () => {
    const result = renderActive('~~~calc\ninput on = 0 in 0..1\n~~~\n\n::::when[on]\n' + doc('[Bad]{value=nope}') + '::::\n');
    expect(result.messages).toEqual([]);
  });
});
