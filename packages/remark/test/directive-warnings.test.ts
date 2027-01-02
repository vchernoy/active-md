import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { warnProseDirectives } from '../src/directive-warnings.js';
import { renderActive } from '../src/index.js';
import { run } from '../../cli/src/check.js';

describe('diagnostic accuracy for failing :value and misspelled/misplaced directives (#771)', () => {
  it('reports numeric :value evaluation errors at defaults (division by zero and step limit)', () => {
    const divZero = ['```calc', 'rows = [1, 2]', 'n = 0', '```', '', 'Average: :value[sum(rows) / n]'].join('\n');
    const rendered = renderActive(divZero);
    expect(rendered.messages).toEqual([
      expect.objectContaining({ severity: 'error', message: 'division by zero', line: 6 }),
    ]);

    const hidden = ['```calc', 'n = 0', '```', '', ':::when[n != 0]', 'Average: :value[1 / n]', ':::'].join('\n');
    expect(renderActive(hidden).messages).toEqual([]);
  });

  it('warns on misspelled directives, ActiveMD attributes on unknown directives, misplaced ::name, and {{}} in prose', () => {
    const doc = [
      '```calc',
      'input rate = 5 in 0..20',
      '```',
      '',
      ':slidr[Rate]{input=rate} :valeu[rate] {{rate}}',
      '',
      'Set ::slider[Rate]{input=rate} here.',
      '',
      ':::pies[Budget]',
      '::slice[A]{value=rate}',
      ':::',
    ].join('\n');
    const { messages } = renderActive(doc);
    expect(messages.every(m => m.severity === 'warning')).toBe(true);
    expect(messages.some(m => m.line === 5 && /slidr.*slider/.test(m.message))).toBe(true);
    expect(messages.some(m => m.line === 5 && /valeu.*value/.test(m.message))).toBe(true);
    expect(messages.some(m => m.line === 5 && /\{\{rate\}\}/.test(m.message))).toBe(true);
    expect(messages.some(m => m.line === 7 && /::slider/.test(m.message))).toBe(true);
    expect(messages.some(m => m.line === 9 && /pies.*pie/.test(m.message))).toBe(true);
  });

  it('warns when an unknown directive carries an ActiveMD attribute even without a close name match', () => {
    const doc = ['```calc', 'input x = 1 in 0..10', '```', '', ':widget[X]{input=x}'].join('\n');
    const { messages } = renderActive(doc);
    expect(messages).toEqual([
      expect.objectContaining({ severity: 'warning', line: 5, message: expect.stringContaining('"input"') }),
    ]);
  });

  it('does not warn on ordinary prose colons, ratios, quoted colons, math placeholders, or code spans', () => {
    const safe = [
      '```calc',
      'x = 3',
      '```',
      '',
      'Note:this is prose at 10:30 with ratio 16:9 and "quoted":foo[bar] and `x`:bar[1] and `{{code}}` and `::slider[x]`.',
      '',
      'Formula: $y = {{x}}$',
    ].join('\n');
    expect(renderActive(safe).messages).toEqual([]);

    const quizDoc = [':::question{type=number}', 'What is 2+2?', '', ':answer[4]', ':::', '', '::quiz-submit[Check]'].join('\n');
    expect(renderActive(quizDoc).messages).toEqual([]);
  });

  it('warns inside prose containers, after inline formatting, and caps prose warnings at 50', () => {
    const inside = [
      '```calc',
      'input rate = 5 in 0..20',
      '```',
      '',
      ':::note',
      'Use {{rate}} and **Rate** ::slider[Rate]{input=rate}',
      ':::',
    ].join('\n');
    const msgs = renderActive(inside).messages;
    expect(msgs.some(m => m.line === 6 && /\{\{rate\}\}/.test(m.message))).toBe(true);
    expect(msgs.some(m => m.line === 6 && /::slider/.test(m.message))).toBe(true);

    const flood = '```calc\nx = 1\n```\n\n' + Array.from({ length: 80 }, () => '{{x}}').join(' ');
    expect(renderActive(flood).messages).toHaveLength(50);
  });

  describe('misplaced directives (#912)', () => {
    const messages = (source: string) => renderActive(source).messages.map(m => `${m.line}:${m.column} ${m.message.split(/[;,]/)[0]}`);

    it('has nothing about an opener at the start of its line, after an indentation or a line that ends with a space too', () => {
      for (const source of [':::when[x] y', 'a \n  :::when[x] y', '> a\\* &amp; \n> :::when[x] y', 'a\r\n  :::when[x] y']) expect(messages(source)).toEqual([expect.stringMatching(/^\d:\d Malformed when opener$/)]);
      expect(messages('a \n  ::edit[x] y')).toEqual([]);
    });

    it('has nothing about a failed :::when at the start of a list item or a footnote: it has a hint of its own', () => {
      expect(messages('- :::when[x] y')).toEqual(['1:3 Malformed when opener']);
      expect(messages('1. a\n   - :::when{x} y')).toEqual(['2:6 Malformed when opener']);
      expect(messages('[^1]: :::when[x] y\n\na[^1]')).toEqual(['1:7 Malformed when opener']);
      // Nothing else says what is wrong with the others.
      expect(messages('- ::edit[x] y')).toEqual(['1:3 misplaced ::edit in prose']);
      expect(messages('- ::when[x] y')).toEqual(['1:3 misplaced ::when in prose']);
      expect(messages('- :::WHEN[x] y')).toEqual(['1:3 misplaced :::WHEN in prose']);
      expect(messages('- a :::when[x] y')).toEqual(['1:5 misplaced :::when in prose']);
      expect(messages('- *a* :::when[x] y')).toEqual(['1:7 misplaced :::when in prose']);
      expect(messages('# :::when[x] y')).toEqual(['1:3 misplaced :::when in prose']);
    });

    it('has nothing about an escaped opener, and names the place in the source of the others', () => {
      expect(messages('a \\::::when[x]')).toEqual([]);
      expect(messages('a \\::note[x]')).toEqual([]);
      expect(messages('a &#58;::note[x] &#x3A;::note[x] &colon;::note[x]')).toEqual([]);
      expect(messages('\\*\\*\\* &amp; ::edit[x]')).toEqual(['1:14 misplaced ::edit in prose']);
      expect(messages('> a \n>   b ::edit[x]\n> c :::note[x] ::Edit[y]')).toEqual(['2:7 misplaced ::edit in prose', '3:5 misplaced :::note in prose', '3:16 misplaced ::Edit in prose']);
    });

    it('finds a :::when with attributes in place of its condition', () => {
      expect(messages('- [ ] :::when{x} y')).toEqual(['1:7 misplaced :::when in prose']);
      expect(messages('a :::when{x}')).toEqual(['1:3 misplaced :::when in prose']);
      expect(messages('a :::When{x}')).toEqual(['1:3 misplaced :::When in prose']);
      expect(messages('a :::note{x} :::whenever{x}')).toEqual([]);
    });

    it('has at most 50 of them', () => {
      expect(messages('a ::edit[x] '.repeat(60))).toHaveLength(50);
    });

    it('takes no longer for each line when there are more of them', () => {
      // The tree is made by hand, as the parser takes that long itself. Counting the lines again for each opener took 11 seconds.
      const file = new VFile(':::when[x] y\n'.repeat(30_000));
      const end = String(file.value).length;
      const text = { type: 'text' as const, value: String(file.value), position: { start: { line: 1, column: 1, offset: 0 }, end: { line: 30_001, column: 1, offset: end } } };
      warnProseDirectives({ type: 'root', children: [{ type: 'paragraph', children: [text] }] }, file);
      expect(file.messages).toEqual([]);
    });
  });

  it('fails activemd check on broken numeric :value and with --strict on misspelled directives', async () => {
    const divZero = ['```calc', 'rows = [1, 2]', 'n = 0', '```', '', 'Average: :value[sum(rows) / n]'].join('\n');
    expect((await run(['check', '-'], () => divZero)).code).toBe(1);
    expect((await run(['check', '--strict', '-'], () => divZero)).code).toBe(1);

    const misspelled = ['```calc', 'input rate = 5 in 0..20', '```', '', ':slidr[Rate]{input=rate} :valeu[rate] {{rate}}'].join('\n');
    expect((await run(['check', '-'], () => misspelled)).code).toBe(0);
    expect((await run(['check', '--strict', '-'], () => misspelled)).code).toBe(1);
  });
});
