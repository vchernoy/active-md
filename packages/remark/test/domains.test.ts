import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { parse } from '@vchernoy/calc';
import { renderActive } from '../src/index.js';

/** Controls bound to an input with a finite calc domain (#566), and assertions in a document (#553). */

const calc = (text: string) => '```calc\n' + text + '\n```\n\n';
const doc = calc('input h = 10 in [10, 15, 20]\nyears = 2026 - h');
const radio = (values: number[]) => ':::radio[Horizon]{input=h}\n' + values.map(v => `::option[${v} years]{value=${v}}`).join('\n') + '\n:::\n';
const select = (values: number[], attrs = '') => `:::select[Horizon]{input=h${attrs}}\n` + values.map(v => `::option[${v}]{value=${v}}`).join('\n') + '\n:::\n';

describe('finite domains in ActiveMD', () => {
  it('renders radio and select controls that offer the whole domain, with no message', () => {
    const result = renderActive(doc + radio([10, 15, 20]) + '\n' + select([20, 10, 15]) + '\n:value[years]');
    expect(result.messages).toEqual([]);
    const page = new JSDOM(result.html).window.document;
    expect([...page.querySelectorAll('input[type=radio]')].map(r => [(r as HTMLInputElement).value, (r as HTMLInputElement).checked])).toEqual([['10', true], ['15', false], ['20', false]]);
    expect(page.querySelector('select')!.value).toBe('10');
    expect(page.querySelector('output')!.textContent).toBe('2,016');
  });

  it.each([
    ['radio', radio([10, 12, 20]), 8],
    ['select', select([10, 15, 25]), 9],
  ])('rejects a %s option outside the domain, at the option', (kind, control, line) => {
    const result = renderActive(doc + control);
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toMatchObject({ severity: 'error', line, column: 1 });
    expect(result.messages[0]!.message).toMatch(new RegExp(`^${kind} option (12|25) is not in the calc domain of h, \\[10, 15, 20\\]$`));
    expect(result.html).not.toContain('type="radio"');
    expect(result.html).not.toContain('<select');
  });

  it('warns when a control offers only part of the domain, and still renders it', () => {
    const result = renderActive(doc + radio([10, 20]));
    expect(result.messages).toEqual([{ severity: 'warning', line: 6, column: 1, message: 'radio offers no option for [15] in the calc domain of h; readers can\'t choose it here' }]);
    expect(result.html).toContain('type="radio"');
    expect(renderActive(doc + select([10])).messages[0]!.message).toBe('select offers no option for [15, 20] in the calc domain of h; readers can\'t choose them here');
  });

  it.each([
    [':edit[Horizon]{input=h}', ':edit'],
    [':slider[Horizon]{input=h}', ':slider'],
    [':input[h]', ':input'],
  ])('rejects %s on a domain input for now', (control, kind) => {
    const result = renderActive(doc + control + '\n');
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toMatchObject({ severity: 'error', line: 6 });
    expect(result.messages[0]!.message).toBe(`h takes only the values [10, 15, 20]; bind it with :::radio or :::select, not ${kind}`);
    expect(result.html).not.toContain('type="range"');
    expect(result.html).not.toContain('type="number"');
  });

  it('accepts a numeric checkbox only when 0 and 1 are both in the domain', () => {
    expect(renderActive(calc('input fees = 0 in [0, 1]') + ':checkbox[Fees]{input=fees}\n').messages).toEqual([]);
    const outside = renderActive(calc('input fees = 0 in [0, 2]') + ':checkbox[Fees]{input=fees}\n').messages;
    expect(outside).toHaveLength(1);
    expect(outside[0]!.message).toBe('checkbox option 1 is not in the calc domain of fees, [0, 2]');
    const partial = renderActive(calc('input fees = 0 in [0, 1, 2]') + ':checkbox[Fees]{input=fees}\n').messages;
    expect(partial).toEqual([expect.objectContaining({ severity: 'warning', message: expect.stringContaining('offers no option for [2]') })]);
  });

  it('checks each member of an array input against its domain in checkbox groups and multiple selects', () => {
    const arrays = calc('input extras = [5] in [5, 10, 20]\ntotal = sum(extras)');
    const group = (values: number[]) => ':::checkbox[Extras]{input=extras}\n' + values.map(v => `::option[${v}]{value=${v}}`).join('\n') + '\n:::\n';
    expect(renderActive(arrays + group([5, 10, 20])).messages).toEqual([]);
    expect(renderActive(arrays + group([5, 10, 30])).messages[0]).toMatchObject({ severity: 'error', message: 'checkbox option 30 is not in the calc domain of extras, [5, 10, 20]' });
    expect(renderActive(arrays + group([5, 10])).messages[0]).toMatchObject({ severity: 'warning', message: expect.stringContaining('offers no option for [20]') });
    const list = ':::select[Extras]{input=extras multiple}\n::option[5]{value=5}\n::option[7]{value=7}\n:::\n';
    expect(renderActive(arrays + list).messages[0]).toMatchObject({ severity: 'error', message: 'multiple select option 7 is not in the calc domain of extras, [5, 10, 20]' });
  });

  it('rejects a button that applies a constant outside the domain, at render', () => {
    const ok = renderActive(doc + radio([10, 15, 20]) + '\n::button[Long]{apply="{h: 20}"}\n');
    expect(ok.messages).toEqual([]);
    const bad = renderActive(doc + radio([10, 15, 20]) + '\n::button[Odd]{apply="{h: 12}"}\n');
    expect(bad.messages).toEqual([expect.objectContaining({ severity: 'error', message: 'apply: "h" takes one of [10, 15, 20], not 12' })]);
    expect(bad.html).not.toContain('active-apply');
  });

  it('rejects a quiz seed input with a domain, at the submit', () => {
    const source = calc('input seed = 1 in [1, 3, 5]') + ':::question{type=number}\n:answer[seed + 1]\n:::\n\n::quiz-submit[Check]{seed=seed}';
    expect(renderActive(source).messages).toContainEqual({ severity: 'error', line: 9, column: 1, message: 'a quiz seed input can\'t have a finite domain yet; declare a range, such as in 0..20' });
  });

  it('reports a default outside the domain at the calc line', () => {
    const result = renderActive(calc('input h = 12 in [10, 15, 20]'));
    expect(result.messages).toEqual([{ severity: 'error', line: 2, column: 11, message: 'the default 12 is not in the domain [10, 15, 20]' }]);
  });
});

describe('assertions in ActiveMD', () => {
  it('renders a document whose assertions hold with no message and nothing extra on the page', () => {
    const source = calc('cpi = range(1913, 2026)\nassert len(cpi) == 114\nlast = cpi[len(cpi) - 1]') + ':value[last]\n';
    const result = renderActive(source);
    expect(result.messages).toEqual([]);
    // The runtime's copy of the source has the assertion blanked: it never runs for readers.
    const blocks = JSON.parse(new JSDOM(result.html).window.document.querySelector('.active-doc')!.getAttribute('data-active-calc')!) as string[];
    expect(blocks).toEqual(['cpi = range(1913, 2026)\n                      \nlast = cpi[len(cpi) - 1]']);
    expect(new JSDOM(result.html).window.document.querySelector('output')!.textContent).toBe('2,026');
  });

  it('ships a source that parses cleanly once its assertions are blanked (#586 review)', () => {
    const calcText = 'xs = [1, 2, 3]\nassert (1 == 1)\nassert ((len(xs)) == (3)); n = len(xs)\nassert (len(xs) ==\n  3)\nassert len(xs)\n  == 3\nm = n + 1';
    const result = renderActive(calc(calcText) + ':value[m]\n');
    expect(result.messages).toEqual([]);
    const [shipped] = JSON.parse(new JSDOM(result.html).window.document.querySelector('.active-doc')!.getAttribute('data-active-calc')!) as string[];
    expect(shipped).not.toContain('assert');
    expect(shipped).not.toMatch(/^[\s()]*[()][\s()]*$/m);
    expect(shipped!.split('\n')).toHaveLength(calcText.split('\n').length);
    const reparsed = parse([{ id: 'calc', text: shipped! }]);
    expect(reparsed.diagnostics).toEqual([]);
    expect(reparsed.assertions).toBeUndefined();
    expect([...reparsed.names.keys()]).toEqual(['xs', 'n', 'm']);
  });

  it('reports a failed assertion at its document line', () => {
    const result = renderActive('# Title\n\n' + calc('cpi = range(1913, 2025)\nassert len(cpi) == 114'));
    expect(result.messages).toEqual([{ severity: 'error', line: 5, column: 8, message: 'assertion failed (the left side is 113, the right side is 114)' }]);
  });

  it('reports a live assertion as needing a constant', () => {
    const result = renderActive(calc('input x = 1 in 0..10\nassert x > 1'));
    expect(result.messages).toEqual([{ severity: 'error', line: 3, column: 8, message: 'assert needs a constant expression; this one depends on input "x"' }]);
  });

  it("keeps an assertion's message out of the page, passing or failing (#595)", () => {
    const calcText = 'xs = [1, 2]\nassert len(xs) == 2, "secret one"; n = len(xs)\nassert len(xs) == 3,\n  "secret <img src=x onerror=alert(1)> {{n}} 🍐"\nm = n + 1';
    const result = renderActive(calc(calcText) + ':value[m]\n');
    // A message is text: whoever shows it escapes it, and the page itself never holds it.
    expect(result.messages).toEqual([{ severity: 'error', line: 4, column: 8,
      message: 'assertion failed: secret <img src=x onerror=alert(1)> {{n}} 🍐 (the left side is 2, the right side is 3)' }]);
    expect(result.html).not.toContain('secret');
    const page = new JSDOM(result.html).window.document;
    expect(page.querySelector('img')).toBeNull();
    expect(page.querySelector('output')!.textContent).toBe('3');
    const [shipped] = JSON.parse(page.querySelector('.active-doc')!.getAttribute('data-active-calc')!) as string[];
    expect(shipped).toHaveLength(calcText.length);
    expect(shipped!.split('\n').map(line => line.trim())).toEqual(['xs = [1, 2]', '; n = len(xs)', '', '', 'm = n + 1']);
    expect(parse([{ id: 'calc', text: shipped! }]).diagnostics).toEqual([]);
  });
});

describe('constant apply fields outside a range (#563)', () => {
  const page = (apply: string) => `\`\`\`calc\ninput years = 30 in 1..60\ninput live = 1 in 0..100\nfn preset(n) { {years: n} }\n\`\`\`\n\n::button[Go]{apply="${apply}"}\n`;
  it.each(['{years: 70}', 'preset(70)', 'preset(30) with {years: 70}'])('%s is a positioned error at the button', apply => {
    expect(renderActive(page(apply)).messages).toEqual([expect.objectContaining({ severity: 'error', line: 7, message: 'apply: years: enter a number from 1 to 60' })]);
  });
  it.each(['{years: 60}', 'preset(live)', '{years: live + 70}'])('%s renders the button', apply => {
    const { html, messages } = renderActive(page(apply));
    expect(messages).toEqual([]);
    expect(html).toContain('<button');
  });
});

describe('lists inside a constraint (#578)', () => {
  const group = (kind: string, options: (string | number)[]) => `:::${kind === 'checkbox' ? 'checkbox[Picks]{input=picks' : 'select[Picks]{input=picks multiple'}}\n${options.map(o => `::option[${o}]{value=${o}}`).join('\n')}\n:::\n`;
  const strings = calc('input picks = ["VTI"] in array[..2] of ["VTI", "BND", "BIL"]');
  const numbers = calc('input picks = [10] in array of [10, 15, 20]');

  it.each(['checkbox', 'multiple select'])('checks the options of a %s against the list of its members', kind => {
    expect(renderActive(strings + group(kind, ['VTI', 'BND', 'BIL'])).messages).toEqual([]);
    expect(renderActive(numbers + group(kind, [10, 15, 20])).messages).toEqual([]);
    expect(renderActive(strings + group(kind, ['VTI', 'BND', 'VTX'])).messages).toMatchObject([{ severity: 'error', line: 8, message: `${kind} option "VTX" is not in the calc domain of picks, ["VTI", "BND", "BIL"]` }]);
    expect(renderActive(numbers + group(kind, [10, 12])).messages).toMatchObject([{ severity: 'error', line: 7, message: `${kind} option 12 is not in the calc domain of picks, [10, 15, 20]` }]);
    expect(renderActive(strings + group(kind, ['VTI', 'BND'])).messages).toMatchObject([{ severity: 'warning', line: 5, message: `${kind} offers no option for ["BIL"] in the calc domain of picks; readers can't choose it here` }]);
  });

  it('reports a declaration at its document line, and a constant action outside a list at the button', () => {
    expect(renderActive('# Title\n\n' + calc('input p = {t: "VTX"} in {t: ["VTI", "BND"]}')).messages)
      .toEqual([{ severity: 'error', line: 4, column: 15, message: '"p.t" is outside its string domain' }]);
    const button = (t: string) => renderActive(calc('input rows = [] in array[..3] of {t: ["VTI", "BND"], n: 0..}') + `::button[Add]{apply='{rows: [{t: "${t}", n: 1}]}'}\n`);
    expect(button('BND').messages).toEqual([]);
    expect(button('VTX').messages).toMatchObject([{ severity: 'error', line: 5, message: 'apply: "rows[0].t" is outside its string domain' }]);
  });
});
