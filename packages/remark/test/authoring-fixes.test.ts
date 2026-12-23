import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { renderActive, scanPlaceholders } from '../src/index.js';

/** Small authoring fixes found while converting hand-written pages (#603, #605). */

const doc = (calc: string, body: string) => '```calc\n' + calc + '\n```\n\n' + body + '\n';
const render = (calc: string, body: string) => {
  const result = renderActive(doc(calc, body), { locale: 'en-US' });
  return { ...result, dom: new JSDOM(result.html).window.document, list: result.messages.map(m => `${m.severity}: ${m.message}`) };
};
const texts = (dom: Document, selector: string) => [...dom.querySelectorAll(selector)].map(node => node.textContent);

describe('Markdown backslash escapes in a label with a placeholder (#605)', () => {
  const calc = 'rows = [{y: 1, v: 1}, {y: 2, v: 2}]\nlast = 2025\ninput p = 1\ninput s = 1 in [1, 2]\ninput on = 0';
  // Every ASCII punctuation escape reads the same with and without a placeholder; `\a` is not an escape.
  const escaped = String.raw`\$ \* \_ \[ \] \\ \{ \} \| \# \a`;
  const shown = String.raw`$ * _ [ ] \ { } | # \a`;

  it('prints a chart title the same with and without a placeholder', () => {
    const line = (title: string) => render(calc, `:::line[${title}]{rows=rows limit=5 x=row.y}\n::series[S]{value=row.v}\n:::`);
    const plain = line(String.raw`Pay, \$ per month`);
    const filled = line(String.raw`Pay in {{last | plain}} dollars, \$ per month`);
    expect(plain.list).toEqual([]);
    expect(filled.list).toEqual([]);
    expect(texts(plain.dom, 'figcaption, caption')).toEqual(['Pay, $ per month', 'Pay, $ per month']);
    expect(texts(filled.dom, 'figcaption, caption')).toEqual(['Pay in 2025 dollars, $ per month', 'Pay in 2025 dollars, $ per month']);
  });

  it.each([
    ['a control label', (label: string) => `::edit[${label}]{input=p}`, '.active-input-label'],
    ['a slider label', (label: string) => `::slider[${label}]{input=p min=0 max=5}`, '.active-input-label'],
    ['a group legend', (label: string) => `:::radio[${label}]{input=s}\n::option[A]{value=1}\n::option[B]{value=2}\n:::`, 'legend'],
    ['an option label', (label: string) => `:::radio[R]{input=s}\n::option[${label}]{value=1}\n::option[B]{value=2}\n:::`, 'label:first-of-type'],
    ['a select option label', (label: string) => `:::select[R]{input=s}\n::option[${label}]{value=1}\n::option[B]{value=2}\n:::`, 'option:first-of-type'],
    ['a toggle group legend', (label: string) => `:::checkboxes[${label}]\n::checkbox[On]{input=on}\n:::`, 'legend'],
    ['a table title', (label: string) => `:::table[${label}]{rows=rows limit=5}\n::col[Y]{value=row.y}\n:::`, 'caption'],
    ['a table column header', (label: string) => `:::table[T]{rows=rows limit=5}\n::col[${label}]{value=row.y}\n:::`, 'thead th'],
    ['a line series label', (label: string) => `:::line[T]{rows=rows limit=5}\n::series[${label}]{value=row.v}\n:::`, '.active-chart-label'],
    ['a pie title', (label: string) => `:::pie[${label}]\n::slice[A]{value=1}\n:::`, 'figcaption'],
    ['a pie slice label', (label: string) => `:::pie[T]\n::slice[${label}]{value=1}\n:::`, '.active-chart-label'],
    ['a bar label', (label: string) => `:::bars[T]\n::bar[${label}]{value=1}\n:::`, '.active-chart-label'],
    ['a stacked segment label', (label: string) => `:::bars[T]\n::bar[B]\n::segment[${label}]{value=1}\n:::`, '.active-bars-key .active-chart-label'],
    ['a number line title', (label: string) => `:::numberline[${label}]{min=0 max=10}\n::point[P]{value=1}\n:::`, 'figcaption'],
    ['a flowchart title', (label: string) => `:::flow[${label}]\n::node[N]{id=a}\n:::`, 'figcaption'],
    ['a meter label', (label: string) => `::meter[${label}]{value=p max=5}`, '.active-meter-label'],
  ])('reads escapes in %s the same with a constant placeholder as without one', (_kind, source, selector) => {
    const plain = render(calc, source(`L ${escaped}`));
    const filled = render(calc, source(`L ${escaped} {{last | plain}}`));
    expect(plain.list).toEqual([]);
    expect(filled.list).toEqual([]);
    expect(plain.dom.querySelector(selector)?.textContent).toContain(`L ${shown}`);
    expect(filled.dom.querySelector(selector)?.textContent).toContain(`L ${shown} 2025`);
  });

  it.each([
    ['a chart title with a live placeholder', (label: string) => `:::bars[${label} {{p}}]\n::bar[B]{value=1}\n:::`, 'figcaption', ' 1'],
    ['a chart title with :value', (label: string) => `:::bars[${label} :value[p]]\n::bar[B]{value=1}\n:::`, 'figcaption', ' 1'],
    ['a bar label with a live placeholder', (label: string) => `:::bars[T]\n::bar[${label} {{p}}]{value=1}\n:::`, '.active-chart-label', ' 1'],
    ['a generated bar label', (label: string) => `:::bars[T]{rows=rows limit=5}\n::bar[${label} {{row.y}}]{value=row.v}\n:::`, '.active-chart-label', ' 1'],
    ['a generated bar label without a placeholder', (label: string) => `:::bars[T]{rows=rows limit=5}\n::bar[${label}]{value=row.v}\n:::`, '.active-chart-label', ''],
    ['a flow node label', (label: string) => `:::flow[T]\n::node[${label} {{p}}]{id=a}\n:::`, '.active-flow-text', ' 1'],
    ['a flow node label without a placeholder', (label: string) => `:::flow[T]\n::node[${label}]{id=a}\n:::`, '.active-flow-text', ''],
    ['a flow edge label', (label: string) => `:::flow[T]\n::node[A]{id=a}\n::node[B]{id=b}\n::edge[${label} {{p}}]{from=a to=b}\n:::`, '.active-flow-edge-label, .active-flow-label', ' 1'],
  ])('reads escapes in %s', (_kind, source, selector, value) => {
    const result = render(calc, source(`L ${escaped}`));
    expect(result.list).toEqual([]);
    expect(result.dom.querySelector(selector)?.textContent).toBe(`L ${shown}${value}`);
  });

  it('keeps the generated bar label parts the runtime redraws from free of escapes', () => {
    const result = render(calc, String.raw`:::bars[T]{rows=rows limit=5}` + '\n' + String.raw`::bar[Year \$ {{row.y}}]{value=row.v}` + '\n:::');
    expect(JSON.parse(result.dom.querySelector('figure')!.getAttribute('data-active-row-label')!)).toEqual(['Year $ ', { expression: 'row.y' }]);
  });

  it('keeps both documented spellings of literal braces, and an escaped backslash before a placeholder', () => {
    const label = (text: string) => render(calc, `::edit[${text}]{input=p}`).dom.querySelector('.active-input-label')?.textContent;
    // `\{{` is the documented literal `{{`; `\{\{` is Markdown's own spelling of the same two braces.
    expect(label(String.raw`A \{{last}} {{last | plain}}`)).toBe('A {{last}} 2025');
    expect(label(String.raw`A \{\{last}} {{last | plain}}`)).toBe('A {{last}} 2025');
    expect(label(String.raw`A \{\{last}}`)).toBe('A {{last}}');
    // `\\` is one backslash, so the braces after it open a placeholder, as `\\*` leaves the `*` unescaped in Markdown.
    expect(label(String.raw`A \\{{last | plain}}`)).toBe(String.raw`A \2025`);
    expect(label(String.raw`A \\\{{last}} {{last | plain}}`)).toBe(String.raw`A \{{last}} 2025`);
  });

  it('scans label escapes in one pass and leaves math templates alone', () => {
    expect(scanPlaceholders(String.raw`a \$ \\ \{{x}} {{y}} \* \q`, { escapes: true }).parts)
      .toEqual([String.raw`a $ \ {{x}} `, expect.objectContaining({ source: 'y' }), String.raw` * \q`]);
    expect(scanPlaceholders(String.raw`\$ \{ {{y}} \}`).parts).toEqual([String.raw`\$ \{ `, expect.objectContaining({ source: 'y' }), String.raw` \}`]);
    // A long run of backslashes before every `{{` is counted once, not once per placeholder.
    const long = (String.raw`\\`.repeat(50) + '{{x}} ').repeat(2000);
    const scan = scanPlaceholders(long, { escapes: true });
    expect(scan.matches).toHaveLength(2000);
    expect(scan.parts[0]).toBe('\\'.repeat(50));
  });

  it('shows the dollar signs of the select example', () => {
    const source = readFileSync(fileURLToPath(new URL('../../../examples/select-control.md', import.meta.url)), 'utf8');
    expect(source).toContain(String.raw`::option[Standard - \${{value}}]{value=Standard}`);
    const result = renderActive(source, { locale: 'en-US' });
    expect(texts(new JSDOM(result.html).window.document, 'option')).toEqual(['Standard - $10', 'Express - $25', 'Pickup - $0']);
  });

  it('still shows the label as written when its placeholder fails', () => {
    const result = render(calc, String.raw`::edit[Cost \$ {{nope}}]{input=p}`);
    expect(result.list).toEqual(['error: control label: unknown name "nope"']);
    expect(result.dom.querySelector('.active-input-label')?.textContent).toBe(String.raw`Cost \$ {{nope}}`);
  });
});

describe('{{name | format}} in a directive label inside a table cell (#605)', () => {
  const calc = 'last = 2025\ninput p = 1 in 0..5\ninput on = 0';
  const table = (cell: string) => `| a | b |\n|---|---|\n| x | ${cell} |`;

  it.each([
    [':edit', (label: string) => `:edit[${label}]{input=p}`, 'input[type=number]'],
    [':slider', (label: string) => `:slider[${label}]{input=p}`, 'input[type=range]'],
  ])('%s in a cell takes the escaped pipe as the format separator', (_kind, source, selector) => {
    const inCell = render(calc, table(source(String.raw`Price in {{last \| plain}}`)));
    const outside = render(calc, 'x ' + source('Price in {{last | plain}}'));
    expect(inCell.list).toEqual([]);
    expect(outside.list).toEqual([]);
    expect(inCell.dom.querySelectorAll('td')).toHaveLength(2);
    expect(inCell.dom.querySelector(selector)?.getAttribute('aria-label')).toBe('Price in 2025');
    expect(inCell.dom.querySelector(selector)?.getAttribute('aria-label')).toBe(outside.dom.querySelector(selector)?.getAttribute('aria-label'));
  });

  it('reads a checkbox and a meter label in a cell the same way', () => {
    const result = render(calc, table(String.raw`:checkbox[On in {{last \| plain}}]{input=on} :meter[Level {{last \| plain}}]{value=p max=5}`));
    expect(result.list).toEqual([]);
    expect(result.dom.querySelector('.active-toggle')?.textContent).toBe('On in 2025');
    expect(result.dom.querySelector('.active-meter-label')?.textContent).toBe('Level 2025');
  });

  it('reads an escaped pipe in the label text of a cell as GFM does, with or without a placeholder', () => {
    const result = render(calc, table(String.raw`:edit[A \| B]{input=p} :edit[A \| B {{last \| plain}}]{input=p}`));
    expect(result.list).toEqual([]);
    expect([...result.dom.querySelectorAll('input')].map(input => input.getAttribute('aria-label'))).toEqual(['A | B', 'A | B 2025']);
  });

  it('keeps the meaning of \\| outside a table: no format separator', () => {
    const outside = render(calc, String.raw`x :edit[Price in {{last \| plain}}]{input=p}`);
    expect(outside.list).toEqual(['error: control label: unexpected text after the expression']);
    // A table elsewhere in the document does not change a label outside it.
    const mixed = render(calc, table('y') + '\n\n' + String.raw`x :edit[Price in {{last \| plain}}]{input=p}`);
    expect(mixed.list).toEqual(['error: control label: unexpected text after the expression']);
  });

  it('still reports an unescaped pipe, which GFM reads as the end of the cell', () => {
    const result = render(calc, table(':edit[Price in {{last | plain}}]{input=p}'));
    expect(result.list).toContain('error: edit needs input= naming a declared calc input');
  });
});

describe('one message when the named declaration already failed (#603, #601)', () => {
  const note = (name: string) => `⚠ "${name}" has an error`;

  it('shows a note for a text edit whose string input has an invalid default', () => {
    const result = render('input t = "abcdefgh" in string[1..5]', '::edit[T]{input=t}');
    expect(result.list).toEqual(['error: "t" has string length 8, expected 1..5']);
    expect(texts(result.dom, '.active-error')).toEqual([note('t')]);
    expect(result.dom.querySelector('[data-active-input]')).toBeNull();
  });

  it.each([
    ['a string input with a bad default', 'input t = "abcdefgh" in string[1..5]', 't', '"t" has string length 8, expected 1..5', 'value=a'],
    ['a numeric input with a default outside its range', 'input t = 7 in 1..5', 't', 'the default 7 is outside 1..5', 'value=1'],
    ['a numeric input with a type error', 'input t = 1 * "x"', 't', 'a number is needed here; this is a string', 'value=1'],
    ['a constant with an error', 't = 1 * "x"', 't', 'a number is needed here; this is a string', 'value=1'],
  ])('keeps every control kind quiet for %s', (_kind, calc, name, message, value) => {
    const controls = [
      `::edit[T]{input=${name}}`, `x :edit[T]{input=${name}} y`, `::slider[T]{input=${name}}`, `x :input[${name}] y`,
      `:::radio[R]{input=${name}}\n::option[A]{${value}}\n:::`, `:::select[R]{input=${name}}\n::option[A]{${value}}\n:::`,
      `z :checkbox[C]{input=${name}} w`, `:::checkboxes[G]\n::checkbox[C]{input=${name}}\n:::`,
      `:::checkbox[G]{input=${name}}\n::option[A]{${value}}\n:::`, `:::select[G]{input=${name} multiple}\n::option[A]{${value}}\n:::`,
    ];
    const result = render(calc, controls.join('\n\n'));
    expect(result.list).toEqual([`error: ${message}`]);
    expect(texts(result.dom, '.active-error')).toEqual(controls.map(() => note(name)));
    expect(result.dom.querySelector('[data-active-input]')).toBeNull();
    // The inline checkbox is a note too, not its source text.
    expect(result.html).not.toContain(':checkbox[');
  });

  it('keeps a quiz seed quiet when its input failed', () => {
    const quiz = '::::question{type=number}\nWhat is 2 + 2?\n\n:answer[4]\n::::\n\n::quiz-submit[Check]{seed=s}';
    const broken = renderActive(doc('input s = 7 in 1..5', quiz), { quizManifest: true });
    expect(broken.messages.map(m => m.message)).toEqual(['the default 7 is outside 1..5']);
    const unknown = renderActive(doc('x = 1', quiz), { quizManifest: true });
    expect(unknown.messages.map(m => m.message)).toEqual(['quiz seed must name a declared calc input']);
  });

  it.each([
    ['a radio group', ':::radio[F]{input=f options=funds}\n::option{value=row.k label=row.k}\n:::'],
    ['a select', ':::select[F]{input=g options=funds}\n::option{value=row.n label=row.k}\n:::'],
    ['a checkbox group', ':::checkbox[F]{input=h options=funds}\n::option{value=row.k label=row.k}\n:::'],
    ['a multiple select', ':::select[F]{input=h options=funds multiple}\n::option{value=row.k label=row.k}\n:::'],
  ])('keeps %s quiet when its options= catalogue failed', (_kind, control) => {
    const result = render('funds = [{k: "A", n: 1 * "x"}]\ninput f = "A"\ninput g = 1\ninput h = ["A"]', control);
    expect(result.list).toEqual(['error: a number is needed here; this is a string']);
    expect(texts(result.dom, '.active-error')).toEqual([note('funds')]);
    expect(result.dom.querySelector('[data-active-input]')).toBeNull();
  });

  it('still explains a control or options= that names something valid of the wrong kind', () => {
    const result = render('k = 5\nrows = [1, 2]\ninput f = "A"\ninput a = [1]', [
      '::edit[K]{input=k}', '::edit[K]{input=zz}', '::edit[A]{input=a}', ':::radio[R]{input=k}\n::option[A]{value=1}\n:::',
      'z :checkbox[C]{input=k} w', ':::checkboxes[G]\n::checkbox[C]{input=k}\n:::', ':::checkbox[G]{input=k}\n::option[A]{value=1}\n:::',
      ':::radio[F]{input=f options=k}\n::option{value=row.k label=row.k}\n:::', ':::radio[F]{input=f options=rows}\n::option{value=row.k label=row.k}\n:::',
      ':::radio[F]{input=f options=zz}\n::option{value=row.k label=row.k}\n:::',
    ].join('\n\n'));
    expect(result.list).toEqual([
      'error: "k" is not an input, so it can\'t have a control',
      'error: unknown input "zz"',
      'error: "a" is an array input; this control edits one number, so use :::checkbox',
      'error: radio input= must name a declared calc input',
      'warning: checkbox input= must name a declared numeric calc input',
      'error: checkbox input= must name a declared numeric calc input',
      'error: checkbox input= must name a calc array input, such as input extras = []',
      'error: options= must name a constant array of records',
      'error: options= must name a constant array of records',
      'error: options= must name a constant array of records',
    ]);
  });

  it('says an apply target depends on the failed declaration, as a read of it does', () => {
    const result = render('input t = 7 in 1..5\ninput n = 1', '::button[Go]{apply="{t: 2}"}\n\n::edit[N]{input=n disabled="t > 1"}');
    expect(result.list).toEqual(['error: the default 7 is outside 1..5', 'error: apply: depends on an error in t', 'error: disabled: depends on an error in t']);
  });

  it('renders the control when a later duplicate of its name is what failed', () => {
    const result = render('input n = 1 in 0..5\nn = 2', '::edit[N]{input=n}');
    expect(result.list).toHaveLength(1);
    expect(result.list[0]).toMatch(/^error: /);
    expect(result.dom.querySelector('[data-active-input="n"]')).not.toBeNull();
  });
});

describe('value=NAME on a string option (#603)', () => {
  const calc = 'Single = 1\ninput s = 1 in [1, 2]\nVOO = "Vanguard"\nSPY = "SPY"\nN = 3\ninput t = "VOO"\ninput other = "x"\npick = if s == 1 then "a" else "b"';
  const radio = (options: string[], kind = 'radio') => `:::${kind}[Fund]{input=t}\n${options.join('\n')}\n:::`;
  const hint = 'warning: option value VOO is the literal text "VOO", not the Calc value VOO ("Vanguard"); write value="VOO" if the text is meant';

  it.each(['radio', 'select'])('warns when the text of a %s option names a string constant with another value', kind => {
    const result = render(calc, radio(['::option[One]{value=VOO}', '::option[Two]{value=IVV}'], kind));
    expect(result.list).toEqual([hint]);
    expect(result.messages[0]).toMatchObject({ line: 13, column: 1 });
    // Rendering is unchanged: the option is still the literal text.
    expect([...result.dom.querySelectorAll<HTMLInputElement | HTMLOptionElement>('input, option')].map(o => o.value)).toEqual(['VOO', 'IVV']);
  });

  it('warns in a checkbox group and a multiple select on a string array input', () => {
    const arrays = 'VOO = "Vanguard"\ninput held = ["VOO"]';
    for (const control of [':::checkbox[Funds]{input=held}', ':::select[Funds]{input=held multiple}']) {
      const result = render(arrays, `${control}\n::option[One]{value=VOO}\n:::`);
      expect(result.list).toEqual([hint]);
    }
  });

  it.each([
    ['double quotes', '::option[One]{value="VOO"}'],
    ['single quotes', "::option[One]{value='VOO'}"],
    ['quotes after spaces', '::option[One]{value = "VOO"}'],
  ])('is silenced by %s', (_kind, option) => {
    const result = render(calc, radio([option]));
    expect(result.list).toEqual([]);
    expect(result.dom.querySelector('input')?.value).toBe('VOO');
  });

  it('stays quiet when the constant equals the text, or the name is no string constant', () => {
    // SPY = "SPY" is the common pattern; N is a number, other a string input, pick depends on an input, zz is unknown.
    const options = ['VOO', 'SPY', 'N', 'other', 'pick', 'zz', 'Single'].map((v, i) => `::option[O${i}]{value=${v === 'VOO' ? '"VOO"' : v}}`);
    expect(render(calc, radio(options)).list).toEqual([]);
  });

  it('does not warn for a numeric input, where value=NAME is evaluated', () => {
    const result = render(calc, ':::radio[Status]{input=s}\n::option[One]{value=Single}\n::option[Two]{value=2}\n:::');
    expect(result.list).toEqual([]);
    expect([...result.dom.querySelectorAll('input')].map(o => o.value)).toEqual(['1', '2']);
  });

  it('does not warn for generated options= rows', () => {
    const result = render('VOO = "Vanguard"\nfunds = [{k: "VOO", name: "Vanguard 500"}]\ninput t = "VOO"', ':::radio[Fund]{input=t options=funds}\n::option{value=row.k label=row.name}\n:::');
    expect(result.list).toEqual([]);
  });

  it('trusts a domain that lists the text and not the constant\'s value', () => {
    const control = ':::radio[Fund]{input=t}\n::option[One]{value=VOO}\n::option[Two]{value=IVV}\n:::';
    expect(render('VOO = "Vanguard"\ninput t = "IVV" in ["IVV", "VOO"]', control).list).toEqual([]);
    // With both in the domain the text can still be a slip.
    expect(render('VOO = "Vanguard"\ninput t = "IVV" in ["IVV", "VOO", "Vanguard"]', control).list)
      .toEqual([hint, 'warning: radio offers no option for ["Vanguard"] in the calc domain of t; readers can\'t choose it here']);
    const arrays = render('VOO = "Vanguard"\ninput held = ["VOO"] in ["VOO", "IVV"]', ':::checkbox[Funds]{input=held}\n::option[One]{value=VOO}\n::option[Two]{value=IVV}\n:::');
    expect(arrays.list).toEqual([]);
  });

  it('warns once per option and keeps a domain error first', () => {
    const result = render('VOO = "Vanguard"\ninput t = "IVV" in ["IVV", "Vanguard"]', ':::radio[Fund]{input=t}\n::option[One]{value=VOO}\n::option[Two]{value=IVV}\n:::');
    expect(result.list).toEqual([hint, 'error: radio option "VOO" is not in the calc domain of t, ["IVV", "Vanguard"]']);
  });
});

describe('a checkbox on a string input (#603)', () => {
  const calc = 'input t = "x"\ninput n = 0\ninput a = ["x"]';
  const message = 't is a string input; use :::radio or :::select for a choice';

  it('names the cause inline and shows a note instead of the directive source', () => {
    const result = render(calc, 'a :checkbox[A]{input=t} b');
    expect(result.list).toEqual([`error: ${message}`]);
    expect(result.messages[0]).toMatchObject({ line: 7, column: 3 });
    expect(result.dom.querySelector('.active-error[role=note]')?.textContent).toBe(`⚠ ${message}`);
    expect(result.dom.querySelector('p')?.textContent).toBe(`a ⚠ ${message} b`);
  });

  it('names the cause in a :::checkboxes and a :::controls group', () => {
    for (const group of ['checkboxes', 'controls']) {
      const result = render(calc, `:::${group}[G]\n::checkbox[C]{input=t}\n:::`);
      expect(result.list).toEqual([`error: ${message}`]);
      expect(texts(result.dom, '.active-error')).toEqual([`⚠ ${message}`]);
    }
  });

  it('names the cause for a checkbox group or a multiple select on one string', () => {
    const group = render(calc, ':::checkbox[G]{input=t}\n::option[A]{value=x}\n:::');
    expect(group.list).toEqual(['error: "t" is a string input; a checkbox group needs an array input, so use :::radio or :::select for one string']);
    const list = render(calc, ':::select[G]{input=t multiple}\n::option[A]{value=x}\n:::');
    expect(list.list).toEqual(['error: "t" is a string input; a multiple select needs an array input, so use :::radio or :::select for one string']);
  });

  it('keeps the existing messages for the other wrong names and a working toggle', () => {
    expect(render(calc, 'a :checkbox[A]{input=zz} b').list).toEqual(['warning: checkbox input= must name a declared numeric calc input']);
    expect(render(calc, 'a :checkbox[A]{input=a} b').list).toEqual(['warning: checkbox controls need the :::checkbox container form with ::option children']);
    expect(render(calc, '::slider[S]{input=t}').list).toEqual(['error: t is a string input; use :edit for text']);
    const ok = render(calc, 'a :checkbox[A]{input=n} b');
    expect(ok.list).toEqual([]);
    expect(ok.dom.querySelector('input[type=checkbox]')).not.toBeNull();
  });
});

describe('option values that differ only in Unicode normalization (#603)', () => {
  const composed = '\u00e9', decomposed = 'e\u0301';
  const warning = (kind: string) => `warning: ${kind} options 1 and 2 have values that are the same text after Unicode normalization (NFC) but are stored differently, so a reader can't tell them apart; keep one spelling`;

  it.each(['radio', 'select'])('warns for a %s and still renders both options', kind => {
    const result = render(`input t = "${composed}"`, `:::${kind}[R]{input=t}\n::option[A]{value="${composed}"}\n::option[B]{value="${decomposed}"}\n:::`);
    expect(result.list).toEqual([warning(kind)]);
    expect(result.dom.querySelectorAll('input, option')).toHaveLength(2);
  });

  it('warns for a checkbox group and for generated options', () => {
    const group = render(`input a = ["${composed}"]`, `:::checkbox[R]{input=a}\n::option[A]{value="${composed}"}\n::option[B]{value="${decomposed}"}\n:::`);
    expect(group.list).toEqual([warning('checkbox')]);
    const generated = render(`funds = [{k: "${composed}", n: "A"}, {k: "x", n: "X"}, {k: "e\\u0301", n: "B"}]\ninput t = "x"`, ':::radio[R]{input=t options=funds}\n::option{value=row.k label=row.n}\n:::');
    expect(generated.list).toEqual([warning('radio').replace('1 and 2', '1 and 3')]);
  });

  it('stays quiet for different text, numbers, and exact duplicates (an error already)', () => {
    expect(render('input t = "a"', ':::radio[R]{input=t}\n::option[A]{value=a}\n::option[B]{value=A}\n::option[C]{value="a "}\n:::').list).toEqual([]);
    expect(render('input n = 1', ':::radio[R]{input=n}\n::option[A]{value=1}\n::option[B]{value=2}\n:::').list).toEqual([]);
    expect(render(`input t = "${composed}"`, `:::radio[R]{input=t}\n::option[A]{value="${composed}"}\n::option[B]{value="${composed}"}\n:::`).list).toEqual(['error: radio option values must be unique']);
  });

  it('passes the Calc warning for a look-alike domain through to the document', () => {
    const result = render(`input t = "${composed}" in ["\\u00e9", "e\\u0301"]`, ':value[t]');
    expect(result.list).toHaveLength(1);
    expect(result.list[0]).toMatch(/^warning: domain values 1 and 2 are the same text after Unicode normalization/);
    expect(result.messages[0]).toMatchObject({ line: 2, column: 29 });
  });
});
