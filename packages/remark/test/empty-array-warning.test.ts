import { renderActive } from '@vchernoy/remark-active';
import { describe, expect, it } from 'vitest';

/** `mean`, `min` or `max` of an array that can be empty (#547): a render warning at the calc line, like an index. */

const render = (calc: string, body: string) => {
  const { html, messages } = renderActive(`\`\`\`calc\ninput n = 3 in 0..5\nxs = range(1, n)\n${calc}\n\`\`\`\n\n${body}`, { locale: 'en-US' });
  return { html, messages: messages.map(m => `${m.severity} ${m.line}:${m.column} ${m.message}`) };
};
const WARNING = 'warning 4:7 xs can be empty; mean needs at least one element (guard it: if len(xs) == 0 then none else mean(xs))';

describe('a mean of an array that can be empty', () => {
  it('is one warning, at the calc line, however often the page shows it', () => {
    const { html, messages } = render('avg = mean(xs)', 'A :value[avg], :value[mean(xs)] and $a = {{avg}}$, :value[avg + 1].');
    expect(messages).toEqual([WARNING]);
    expect(html).not.toContain('active-error');
  });

  it('is silent when calc guards it', () => {
    expect(render('avg = if len(xs) == 0 then 0 else mean(xs)', 'A :value[avg].').messages).toEqual([]);
  });

  it('checks calc blocks only, like the index checks: an expression in the page says nothing', () => {
    expect(render('top = 1', ':value[top] :value[mean(xs)] :value[xs[0]]').messages).toEqual([]);
    expect(render('top = 1', ':value[top]\n\n:::when[len(xs) > 0]\n:value[mean(xs)]\n:::').messages).toEqual([]);
  });
});
