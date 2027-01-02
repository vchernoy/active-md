import { createSession, parse, type InputConstraint } from '@vchernoy/calc';
import type { ContainerDirective, LeafDirective } from 'mdast-util-directive';
import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { createChoiceOptions, type ChoiceOptionsContext } from '../src/choice-options.js';
import { at, createReporter } from '../src/document-report.js';
import { createProcessor, renderActive } from '../src/index.js';
import { createOptionLineReader } from '../src/option-line.js';
import { literalNameWarning } from '../src/option-literal-name.js';
import type { ChoiceOption, ChoiceValue } from '../src/option-rows.js';
import { checkOptionTexts } from '../src/option-texts.js';
import { labelText } from '../src/plugin-helpers.js';

const program = parse([{ id: 'c', text: `
input n = 3
input t = "a"
VOO = "Vanguard"
same = "same"
k = 4
live = if n > 2 then "x" else "y"
wrong = "a" + 1
rows = [{ v: 1, l: "One" }]
` }]);
const NFC = 'caf\u00e9', NFD = 'cafe\u0301';

/** A `:::select` of a document, with what its options are read with. `calls` has the expensive steps, in order. */
function setup(lines: string, attributes = 'input=t') {
  const file = new VFile(`:::select[Plan]{${attributes}}\n${lines}\n:::`);
  const control = createProcessor().parse(file).children[0] as ContainerDirective;
  const calls: string[] = [];
  const ctx: ChoiceOptionsContext = {
    program, session: createSession(program), file, textInputs: new Map([['t', program.textInputs![0]!]]), at, report: createReporter(file),
    controlLabel: (node, value) => { calls.push(`label ${JSON.stringify(value)}`); return labelText(node, file).replace('BLANK', ' '); },
    constantControlValue: (raw, field) => { calls.push(`${field} ${raw}`); return raw === 'k' ? 4 : Number.isNaN(Number(raw)) ? `${field} is wrong` : Number(raw); },
    brokenNote: (_node, name) => { calls.push(`broken ${name}`); return name === 'wrong'; },
    generatedOptions: (_node, strings) => { calls.push(`generated ${strings ? 'strings' : 'numbers'}`); return { problem: 'from the generator' }; },
  };
  return { control, options: control.children.slice(1) as LeafDirective[], ctx, calls, messages: () => file.messages.map(m => `${m.line}:${m.column} ${m.ruleId}: ${m.reason}`) };
}

describe('a written option', () => {
  const read = (line: string, strings: boolean, listed?: ReadonlySet<string>) => {
    const s = setup(line);
    const option = createOptionLineReader(s.ctx)(s.control.children[1]!, 'radio', strings, listed);
    return { option: typeof option === 'string' ? option : [option.value, option.label, option.node === s.control.children[1]], calls: s.calls, messages: s.messages() };
  };
  const TEXT = 'each option needs a nonempty label and a string value only', NUMBER = 'each option needs a nonempty label and finite numeric value only';

  it('has a number, which can be an expression, and a label that can show it', () => {
    expect(read('::option[Four]{value=k}', false)).toEqual({ option: [4, 'Four', true], calls: ['option value k', 'label 4'], messages: [] });
    expect(read('::option[Zero]{value=-0}', false).option).toEqual([0, 'Zero', true]);
  });

  it('has a text as written, also when it looks like a number or like nothing', () => {
    for (const value of ['4', 'k', '', ' a ']) expect(read(`::option[A]{value="${value}"}`, true)).toEqual({ option: [value, 'A', true], calls: [`label ${JSON.stringify(value)}`], messages: [] });
  });

  it.each(['text', '- item', ':option[A]{value=1}', '::options[A]{value=1}', ':::option[A]{value=1}\n:::'])('is nothing else: %s', line => {
    expect(read(line, false).option).toBe('radio children must be ::option[label]{value=number}');
    expect(read(line, true).option).toBe('radio children must be ::option[label]{value=text}');
  });

  it.each(['::option[A]', '::option{value=1}', '::option[ ]{value=1}', '::option[A]{value=1 extra}', '::option[A]{value=1 label=B}'])('has a label and a value, and no more: %s', line => {
    expect([read(line, false), read(line, true)]).toEqual([NUMBER, TEXT].map(option => ({ option, calls: [], messages: [] })));
  });

  it('has a number that is not blank', () => {
    for (const value of ['""', '" "']) expect(read(`::option[A]{value=${value}}`, false)).toMatchObject({ option: NUMBER, calls: [] });
    expect(read('::option[A]{value=x}', false)).toMatchObject({ option: 'option value is wrong', calls: ['option value x'] });
  });

  it('has a text of up to 4096 bytes, and a longer one is not put in the label', () => {
    expect(read(`::option[A]{value="${'x'.repeat(4096)}"}`, true).option).toHaveLength(3);
    expect(read(`::option[A]{value="${'x'.repeat(4097)}"}`, true)).toMatchObject({ option: 'option needs a valid string up to 4096 UTF-8 bytes', calls: [] });
  });

  it('has a label that is not blank once its value is in it', () => {
    expect(read('::option[BLANK]{value=a}', true).option).toBe('each option needs a nonempty label');
    // Only the label of a text is checked again.
    expect(read('::option[BLANK]{value=1}', false).option).toEqual([1, ' ', true]);
  });

  it('warns at its line about the name of a constant, also if its label is blank then', () => {
    const warning = '2:1 warning: option value VOO is the literal text "VOO", not the Calc value VOO ("Vanguard"); write value="VOO" if the text is meant';
    expect(read('::option[A]{value=VOO}', true)).toEqual({ option: ['VOO', 'A', true], calls: ['label "VOO"'], messages: [warning] });
    expect(read('::option[BLANK]{value=VOO}', true)).toMatchObject({ option: 'each option needs a nonempty label', messages: [warning] });
    expect(read('::option[A]{value=VOO}', true, new Set(['VOO'])).messages).toEqual([]);
    expect(read('::option[A]{value=VOO}', false).messages).toEqual([]);
  });
});

describe('the name of a text constant as an option', () => {
  const warning = (line: string, value: string, listed?: readonly string[]) => {
    const s = setup(line);
    return literalNameWarning(s.options[0]!, value, listed && new Set(listed), s.ctx);
  };
  const about = (name: string) => expect.stringContaining(`option value ${name} is the literal text`);

  it('probably means the value of the constant', () => {
    expect(warning('::option[A]{value=VOO}', 'VOO')).toEqual(about('VOO'));
    expect(warning('::option[A]{ value = VOO }', 'VOO')).toEqual(about('VOO'));
    expect(warning('::option[**A** b]{value=VOO}', 'VOO', ['x'])).toEqual(about('VOO'));
  });

  it.each(['k', 'n', 'nope', 't', 'live', 'wrong', 'same', ''])('is no constant with another text: %j', name => {
    expect(warning(`::option[A]{value=${name || '""'}}`, name)).toBeUndefined();
  });

  it('isn\'t meant by an expression, even if its value is a text', () => {
    expect(setup('').ctx.session.compileDisplay('(VOO)', 'control-attribute').evaluate()).toEqual({ kind: 'string', value: 'Vanguard' });
    expect(warning('::option[A]{value=(VOO)}', '(VOO)')).toBeUndefined();
  });

  it('means the text if it is in quotes', () => {
    for (const block of ['{value="VOO"}', "{value='VOO'}", '{ value = "VOO" }']) expect(warning(`::option[A]${block}`, 'VOO')).toBeUndefined();
  });

  it('means the text if the input takes only that one', () => {
    expect(warning('::option[A]{value=VOO}', 'VOO', ['VOO', 'x'])).toBeUndefined();
    expect(warning('::option[A]{value=VOO}', 'VOO', ['VOO', 'Vanguard'])).toEqual(about('VOO'));
  });

  it('can\'t be told from the text in an option that a plugin made', () => {
    const s = setup('::option[A]{value=VOO}'), option = s.options[0]!;
    expect(literalNameWarning({ ...option, children: [] }, 'VOO', undefined, s.ctx)).toBeUndefined();
    const { position: _, ...unplaced } = option;
    expect(literalNameWarning(unplaced, 'VOO', undefined, s.ctx)).toBeUndefined();
  });
});

describe('the texts of the options', () => {
  const node = (i: number): LeafDirective => ({ type: 'leafDirective', name: 'option', children: [], position: { start: { line: i + 1, column: 1 }, end: { line: i + 1, column: 2 } } });
  const check = (values: readonly ChoiceValue[], constraint?: InputConstraint) => {
    const options: ChoiceOption[] = values.map((value, i) => ({ value, label: 'A', node: node(i) }));
    const { problem, warning } = checkOptionTexts('radio', options, constraint);
    return { problem: problem && [problem.where?.position?.start.line, problem.problem], warning: warning && [warning.where.position?.start.line, /^radio options \d+ and \d+/.exec(warning.message)?.[0]] };
  };
  const NONE = { problem: undefined, warning: undefined };
  const LINE = 'option needs a valid single-line string up to 4096 UTF-8 bytes';

  it('are any different lines, and numbers are not checked', () => {
    expect(check([])).toEqual(NONE);
    expect(check(['', 'a', 'A', ' a'])).toEqual(NONE);
    expect(check([1, 2, 1], { kind: 'string', size: { min: 5, max: 9 } })).toEqual(NONE);
  });

  it.each(['a\nb', 'a\rb', 'a\0', '\ud800', 'x'.repeat(4097)])('are single lines: %j', text => {
    expect(check(['a', text, 'a\n'])).toEqual({ problem: [2, LINE], warning: undefined });
  });

  it('keep to the rule of the input', () => {
    const constraint: InputConstraint = { kind: 'string', size: { min: 1, max: 2 } };
    expect(check(['a', 'ab'], constraint)).toEqual(NONE);
    expect(check(['a', 'abc', ''], constraint)).toEqual({ problem: [2, '"option" has string length 3, expected 1..2'], warning: undefined });
    expect(check(['a', '\nbc'], constraint).problem).toEqual([2, LINE]);
  });

  it('don\'t look the same: the first two that do are named, at the second one', () => {
    expect(check(['x', NFC, 'y', NFD])).toEqual({ problem: undefined, warning: [4, 'radio options 2 and 4'] });
    expect(check([NFD, NFD, NFC, '\u212b', '\u00c5'])).toEqual({ problem: undefined, warning: [3, 'radio options 1 and 3'] });
    expect(check([NFC, NFC])).toEqual(NONE);
    expect(checkOptionTexts('radio', [NFC, NFD].map((value, i) => ({ value, label: '', node: node(i) })), undefined).warning?.message)
      .toBe('radio options 1 and 2 have values that are the same text after Unicode normalization (NFC) but are stored differently, so a reader can\'t tell them apart; keep one spelling');
  });

  it('are compared up to the first problem', () => {
    expect(check([NFC, NFD, 'a\n'])).toEqual({ problem: [3, LINE], warning: [2, 'radio options 1 and 2'] });
    expect(check([NFC, 'a\n', NFD])).toEqual({ problem: [2, LINE], warning: undefined });
  });
});

describe('the options of a control', () => {
  const read = (lines: string, strings: boolean, { attributes, constraint, domain }: { attributes?: string; constraint?: InputConstraint; domain?: readonly ChoiceValue[] } = {}) => {
    const s = setup(lines, attributes);
    const result = createChoiceOptions(s.ctx)(s.control, 'select', strings, constraint, domain);
    const found = !result ? undefined : 'problem' in result ? [result.problem, result.where?.position?.start.line] : result.map(option => option.value);
    return { found, calls: s.calls, messages: s.messages() };
  };
  const option = (value: string) => `::option[A]{value="${value}"}`;

  it('are on the lines after the title', () => {
    expect(read(`${option('2')}\n\n${option('1')}`, false)).toEqual({ found: [2, 1], calls: ['option value 2', 'label 2', 'option value 1', 'label 1'], messages: [] });
  });

  it('are read up to the first line with a problem, which is reported there', () => {
    expect(read([option('1'), option('x'), option('2')].join('\n'), false)).toEqual({ found: ['option value is wrong', 3], calls: ['option value 1', 'label 1', 'option value x'], messages: [] });
  });

  it('are 1 to 256, and too many are not read', () => {
    const lines = (count: number) => read(Array.from({ length: count }, (_, i) => option(`o${i}`)).join('\n'), true);
    expect(lines(0)).toMatchObject({ found: ['select needs 1 to 256 options', undefined], calls: [] });
    expect(lines(256).found).toHaveLength(256);
    expect(lines(257)).toMatchObject({ found: ['select needs 1 to 256 options', undefined], calls: [] });
  });

  it('warn about two that look the same before the problem of a later one', () => {
    const constraint: InputConstraint = { kind: 'string', size: { min: 1, max: 5 } };
    expect(read([NFC, NFD, 'toolong'].map(option).join('\n'), true, { constraint })).toMatchObject({
      found: ['"option" has string length 7, expected 1..5', 4], messages: [expect.stringMatching(/^3:1 warning: select options 1 and 2 have values that are the same text/)],
    });
  });

  it('know which texts the input lists', () => {
    expect(read('::option[A]{value=VOO}', true, { domain: ['VOO'] }).messages).toEqual([]);
    expect(read('::option[A]{value=VOO}', true).messages).toHaveLength(1);
    expect(read('::option[A]{value=1}', false, { domain: [1] }).found).toEqual([1]);
  });

  it('come from an array with options=, unless it has an error of its own', () => {
    const generated = (source: string, strings = true) => read(option('1'), strings, { attributes: `input=t options${source}` });
    expect(generated('=" rows "')).toEqual({ found: ['from the generator', undefined], calls: ['generated strings'], messages: [] });
    expect(generated('=rows', false).calls).toEqual(['generated numbers']);
    expect(generated('=k')).toMatchObject({ found: ['from the generator', undefined], calls: ['broken k', 'generated strings'] });
    expect(generated('=wrong')).toEqual({ found: undefined, calls: ['broken wrong'], messages: [] });
    expect(generated('').calls).toEqual(['broken ', 'generated strings']);
  });

  it('that are generated are checked like written ones, at their template', () => {
    const calc = (texts: readonly string[]) => `\`\`\`calc\ninput s = ${JSON.stringify(texts[0])}\nrows = [${texts.map((v, i) => `{ v: ${JSON.stringify(v)}, l: "L${i}" }`).join(', ')}]\n\`\`\`\n\n`;
    const messages = (...texts: string[]) => renderActive(`${calc(texts)}:::radio[R]{input=s options=rows}\n::option{value=row.v label=row.l}\n:::`).messages.map(m => `${m.line} ${m.severity}: ${m.message}`);
    expect(messages('a', 'b\nc')).toEqual(['7 error: option needs a valid single-line string up to 4096 UTF-8 bytes']);
    expect(messages(NFC, NFD)).toEqual([expect.stringMatching(/^7 warning: radio options 1 and 2 have values that are the same text/)]);
  });
});
