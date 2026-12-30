import { describe, expect, it } from 'vitest';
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

  it('fails activemd check on broken numeric :value and with --strict on misspelled directives', async () => {
    const divZero = ['```calc', 'rows = [1, 2]', 'n = 0', '```', '', 'Average: :value[sum(rows) / n]'].join('\n');
    expect((await run(['check', '-'], () => divZero)).code).toBe(1);
    expect((await run(['check', '--strict', '-'], () => divZero)).code).toBe(1);

    const misspelled = ['```calc', 'input rate = 5 in 0..20', '```', '', ':slidr[Rate]{input=rate} :valeu[rate] {{rate}}'].join('\n');
    expect((await run(['check', '-'], () => misspelled)).code).toBe(0);
    expect((await run(['check', '--strict', '-'], () => misspelled)).code).toBe(1);
  });
});
