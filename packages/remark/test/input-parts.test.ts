import { createSession, parse } from '@vchernoy/calc';
import type { Element, ElementContent } from 'hast';
import { describe, expect, it } from 'vitest';
import { createProcessor, renderActive } from '../src/index.js';
import type { Directive } from '../src/directive-context.js';
import { createDisabledConditions } from '../src/input-disabled.js';
import { numberProperties, textBoxProperties, type NumberControl } from '../src/input-element.js';
import { readBoxFormat } from '../src/input-format.js';
import { inputMarkup, type InputView } from '../src/input-markup.js';
import { readNumberControl, type NumberControlContext } from '../src/input-number.js';
import { elementStep, readRange, showRange, startProblem } from '../src/input-range.js';
import { noInputMessage, readWidget, type ControlAttributes } from '../src/input-target.js';
import { createTextBoxReader } from '../src/input-text.js';
import { createSharedRanges } from '../src/shared-ranges.js';

const program = parse([{ id: 'c', text: 'input n = 3 in 0..10\ninput s = "abc"\ninput ks = [1]\nk = 4' }]);
if (program.diagnostics.length) throw new Error('invalid fixture');
const session = createSession(program);

describe('the input of a control', () => {
  const ctx = { program, arrayInputNames: new Set(['ks']), controlInputs: new Set(['rate', 's']) };

  it.each([
    ['ks', '"ks" is an array input; this control edits one number, so use :::checkbox'],
    ['k', '"k" is not an input, so it can\'t have a control'],
    ['rats', 'unknown input "rats"; did you mean "rate"?'],
    ['zzz', 'unknown input "zzz"'],
  ])('is explained when it is none: %s', (name, message) => {
    expect(noInputMessage(name, ctx)).toBe(message);
  });

  it('has a number box unless widget= says slider', () => {
    expect([undefined, null, 'number', 'slider'].map(raw => readWidget(raw, 'input', { name: 'n' }))).toEqual(['number', 'number', 'number', 'slider']);
  });

  it.each<[string | undefined, string]>([
    ['Slider', 'unknown widget "Slider" (use number or slider)'],
    ['', 'unknown widget "" (use number or slider)'],
    [undefined, 'd takes only the values [1, 2.5]; bind it with :::radio or :::select, not :edit'],
  ])('has no widget for listed values or with an unknown name: %j', (raw, problem) => {
    expect(readWidget(raw, 'edit', { name: 'd', domain: [1, 2.5] })).toEqual({ problem });
  });
});

describe('a text box', () => {
  const box = (value: string, current?: string) => createTextBoxReader({ get: () => (current === undefined ? undefined : { kind: 'string', value: current }) })('edit', {}, { name: 's', default: value });

  it('starts with the current value, or else with the default', () => {
    expect(box('abc')).toEqual({ value: 'abc' });
    expect(box('abc', '')).toEqual({ value: '' });
  });

  it.each(['a\nb', '\r', '\0'])('has a single line without NUL: %j', value => {
    expect(box(value)).toEqual({ problem: 'a text edit needs a single line without NUL' });
    expect(box('a', value)).toEqual(box(value));
    expect(box(value, 'a')).toEqual({ value: 'a' });
  });

  it('gives the first problem', () => {
    const input = { name: 's', default: '\n', choices: ['a'] }, attrs = { min: '1', format: null };
    const read = createTextBoxReader(session);
    expect(read('slider', attrs, input)).toEqual({ problem: 's is a string input; use :edit for text' });
    expect(read('edit', attrs, input)).toEqual({ problem: 's takes only listed strings; bind it with :::radio or :::select' });
    for (const key of ['min', 'max', 'step', 'format']) expect(read('edit', { [key]: null }, { name: 't', default: '\n' })).toEqual({ problem: 'min, max, step and format require a number; use string length constraints in Calc for text' });
  });

  it('is one of 64 in a document, where a refused one does not count', () => {
    const read = createTextBoxReader(session);
    const problems = ['a', '\n', ...Array.from({ length: 63 }, () => 'a'), '\n', 'a'].map(value => {
      const result = read('edit', {}, { name: 't', default: value });
      return 'problem' in result ? result.problem : '';
    });
    expect(problems.filter(Boolean)).toEqual(['a text edit needs a single line without NUL', 'a text edit needs a single line without NUL', 'too many text edits (limit 64)']);
    expect(createTextBoxReader(session)('edit', {}, { name: 't', default: 'a' })).toEqual({ value: 'a' });
  });
});

describe('the range of a control', () => {
  const read = (attrs: ControlAttributes, widget: 'number' | 'slider' = 'number', range: { min: number; max: number } | undefined = { min: 0, max: 10 }) => {
    const evaluated: string[] = [];
    const result = readRange(attrs, widget, { name: 'n', ...(range ? { range } : {}) }, (raw, field) => {
      evaluated.push(field);
      return Number.isNaN(Number(raw)) ? `${field} is wrong` : Number(raw);
    });
    return { result, evaluated };
  };
  const open = (attrs: ControlAttributes, widget?: 'slider') => readRange(attrs, widget ?? 'number', { name: 'n' }, Number);

  it('is that of the input, narrowed by min= and max=', () => {
    expect(read({}).result).toEqual({ lo: 0, hi: 10, step: undefined });
    expect(read({ min: '1', max: '9', step: '0.5' }, 'slider').result).toEqual({ lo: 1, hi: 9, step: 0.5 });
    expect(read({ min: '', max: null }).evaluated).toEqual([]);
  });

  it('can be open for a number box', () => {
    expect(open({})).toEqual({ lo: undefined, hi: undefined, step: undefined });
    expect(open({ max: '5' })).toEqual({ lo: undefined, hi: 5, step: undefined });
  });

  it('is evaluated as a whole before the first problem is given', () => {
    expect(read({ step: 'x', max: 'x', min: 'x' })).toEqual({ result: 'min is wrong', evaluated: ['min', 'max', 'step'] });
    expect(read({ step: 'x', max: 'x', min: '-99' })).toEqual({ result: 'max is wrong', evaluated: ['min', 'max', 'step'] });
    expect(read({ step: 'x', min: '-99' })).toEqual({ result: 'step is wrong', evaluated: ['min', 'step'] });
  });

  it.each<[ControlAttributes, string]>([
    [{ min: '-1', max: '11', step: '0' }, "min -1 is outside n's range 0..10; min and max can only narrow it"],
    [{ min: '20', max: '11', step: '0' }, "max 11 is outside n's range 0..10; min and max can only narrow it"],
    [{ min: '20', step: '0' }, 'min 20 is greater than max 10'],
    [{ min: '6', max: '5', step: '0' }, 'min 6 is greater than max 5'],
    [{ min: '5', max: '5', step: '0' }, 'step must be positive'],
    [{ step: '-1' }, 'step must be positive'],
  ])('gives the first problem: %j', (attrs, message) => {
    expect(read(attrs).result).toBe(message);
  });

  it('has two ends for a slider', () => {
    const message = 'a slider needs a range: give n "in a..b" or min and max';
    expect([open({}, 'slider'), open({ min: '1', step: '0' }, 'slider'), open({ max: '1' }, 'slider')]).toEqual([message, message, message]);
    expect(open({ min: '2', max: '1' }, 'slider')).toBe('min 2 is greater than max 1');
  });

  it('is written with … for an open end', () => {
    expect([showRange({ lo: 0, hi: 1.5 }), showRange({ lo: undefined, hi: 1 }), showRange({ lo: undefined, hi: undefined })]).toEqual(['0..1.5', '…..1', '…..…']);
  });
});

describe('the value that a control starts with', () => {
  const range = (lo?: number, hi?: number, step?: number) => ({ lo, hi, step });

  it('must be in the range and reached by step=', () => {
    expect(startProblem('n', 3, range(0, 10, 0.5), false)).toBeUndefined();
    expect(startProblem('n', 3, range(3, 3), false)).toBeUndefined();
    expect(startProblem('n', 3, range(4, undefined, 2), false)).toBe("n starts at 3, outside this control's range 4..…");
    expect(startProblem('n', 3, range(undefined, 2), true)).toBe("n starts at 3, outside this control's range …..2");
    expect(startProblem('n', 3, range(0, 10, 2), false)).toBe('n starts at 3, but step 2 counts from 0 (0, 2, 4, …) and never reaches it: start the range at 1, or use a step that does');
  });

  it('is where the steps count from if the range has no start, and a box with format= has no steps to miss', () => {
    expect(startProblem('n', 3, range(undefined, 10, 2), false)).toBeUndefined();
    expect(startProblem('n', 3, range(0, 10, 2), true)).toBeUndefined();
  });

  it('decides the step of a slider without step=', () => {
    expect(elementStep('slider', 3, range(0, 10, 7))).toBe(7);
    expect(elementStep('slider', 3, range(0, 10))).toBe(0.1);
    expect(elementStep('slider', 3.05, range(0, 10))).toBe('any');
    expect(elementStep('number', 3, range(0, 10))).toBe('any');
  });
});

describe('the format of a number box', () => {
  const read = (spec: string, start: number, step?: number, locale = 'en-US') => readBoxFormat(spec, 'n', start, step, locale);

  it('shows the value in the locale', () => {
    expect(read('fixed:2', 1234.5, 0.01)).toEqual({ spec: 'fixed:2', kind: 'fixed', text: '1,234.50' });
    expect(read('int', 1234, 1000, 'de-DE')).toEqual({ spec: 'int', kind: 'int', text: '1.234' });
  });

  it.each<[spec: string, start: number, step: number | undefined, message: string]>([
    ['zz', 0.5, 0.5, 'unknown format "zz"'],
    ['int', 0.5, 0.5, 'step 0.5 needs more decimals than format=int shows'],
    ['fixed:2', 1.005, 1, "n starts at 1.005, which format=fixed:2 can't show exactly"],
    ['fixed:7', 1.5e-7, undefined, "n starts at 1.5e-7, which format=fixed:7 can't show exactly"],
    ['fixed:6', 0, 1e-7, 'step 1e-7 needs more decimals than format=fixed:6 shows'],
  ])('must show the step and the start exactly: %s %d %d', (spec, start, step, message) => {
    expect(read(spec, start, step)).toContain(message);
  });

  it('counts the decimals of numbers that are written with an exponent', () => {
    expect(read('fixed:8', -1.5e-7, 5e-8)).toMatchObject({ text: '-0.00000015' });
    expect(read('int', 1e21)).toMatchObject({ kind: 'int' });
    expect(read('int', -1.5e21, 2.5e22)).toMatchObject({ text: '-1,500,000,000,000,000,000,000' });
  });
});

describe('the range that controls share', () => {
  it('is the one of the first control on the page', () => {
    const ranges = createSharedRanges();
    expect(ranges.conflict('n', { lo: 0, hi: 1 })).toBeUndefined();
    expect(ranges.get('n')).toBeUndefined();
    ranges.add('n', { lo: 0, hi: undefined }, false, 7);
    expect(ranges.conflict('n', { lo: 0, hi: undefined })).toBeUndefined();
    expect(ranges.conflict('n', { lo: 0, hi: 1 })).toBe('every control of n must use the same range: 0..… (line 7), not 0..1');
    expect(ranges.conflict('n', { lo: undefined, hi: undefined })).toBe('every control of n must use the same range: 0..… (line 7), not …..…');
    expect(ranges.conflict('m', { lo: 0, hi: 1 })).toBeUndefined();
  });

  it('has no line in the message if the first control has no position', () => {
    const ranges = createSharedRanges();
    ranges.add('n', { lo: 0, hi: 1 }, true, undefined);
    expect(ranges.conflict('n', { lo: 0, hi: 2 })).toBe('every control of n must use the same range: 0..1, not 0..2');
  });

  it('is binary as long as every control is', () => {
    const ranges = createSharedRanges(), ends = { lo: 0, hi: 1 };
    const states = [true, false, true].map((binary, line) => { ranges.add('n', ends, binary, line + 1); return ranges.get('n'); });
    expect(states.map(state => ({ ...state }))).toEqual([false, false, false].map(binary => ({ ...ends, binary, line: 1 })));
    ranges.add('m', ends, true, 1);
    expect(ranges.get('m')?.binary).toBe(true);
  });
});

/** The first directive of a document. */
const directive = (source: string): Directive => {
  const block = createProcessor().parse(source).children[0]!;
  return (block.type === 'paragraph' ? block.children[0] : block) as Directive;
};

describe('the condition of disabled=', () => {
  const conditions = () => createDisabledConditions(createSession(program));
  const read = (disabled: string, shown = true) => conditions().read(directive(`:edit{input=n disabled="${disabled}"}`), 'n', shown);

  it('locks the control unless it is 0', () => {
    expect(read(' n &gt; 5 ')).toEqual({ expression: 'n > 5', locked: false });
    expect(read('n')).toEqual({ expression: 'n', locked: true });
    expect(read('1 / (n - 3)')).toEqual({ expression: '1 / (n - 3)', locked: true, problem: 'disabled: division by zero' });
    expect(conditions().read(directive(':edit{input=n}'), 'n', true)).toBeUndefined();
  });

  it('is not evaluated in a hidden branch, where the control is locked', () => {
    expect(read('1 / (n - 3)', false)).toEqual({ expression: '1 / (n - 3)', locked: true });
  });

  it.each([
    [':input[n]{disabled=""}', 'disabled needs :edit or :slider'],
    [':edit{input=n disabled=" "}', 'disabled needs a numeric condition'],
    [':slider{input=n disabled}', 'disabled needs a numeric condition'],
    [':edit{input=n disabled=nope}', 'disabled: unknown name "nope"'],
    [':edit{input=n disabled=s}', 'disabled: a number is needed here; this is a string'],
  ])('can be refused, and then it is not kept: %s', (source, message) => {
    const all = conditions(), node = directive(source);
    expect(all.read(node, 'n', true)).toBe(message);
    expect(all.checkOf(node)).toBeUndefined();
  });

  it('is kept with what it reads, up to 256 of them', () => {
    const all = conditions(), source = ':edit{input=s disabled="1 / n"}', node = directive(source);
    all.read(node, 's', false);
    expect(all.checkOf(node)).toEqual({ expression: '1 / n', disabledInput: 's', deps: new Set(['n']) });
    for (let i = 0; i < 3; i++) all.read(directive(':edit{input=n disabled=nope}'), 'n', true);
    const results = Array.from({ length: 256 }, () => all.read(directive(source), 's', true));
    expect(results.map(result => typeof result).filter(type => type === 'string')).toHaveLength(1);
    expect(results.at(-1)).toBe('too many disabled conditions (limit 256)');
    expect(all.read(directive(':edit{input=n disabled=nope}'), 'n', true)).toBe('too many disabled conditions (limit 256)');
    expect(all.read(directive(':edit{input=n disabled=""}'), 'n', true)).toBe('disabled needs a numeric condition');
  });
});

describe('the attributes of an <input>', () => {
  const binding = { name: 'n', action: { dataActiveApply: '{ k: 1 }' }, ariaLabel: 'Amount' };
  const number = (control: Partial<NumberControl>, ariaLabel: string | undefined = 'Amount') =>
    numberProperties({ widget: 'number', start: 3, range: { lo: 0, hi: 10, step: undefined }, step: 'any', format: undefined, ...control }, { ...binding, ariaLabel });

  // The order is that of the HTML.
  it('are those of a text box', () => {
    expect(Object.entries(textBoxProperties('abc', binding))).toEqual([['type', 'text'], ['value', 'abc'], ['dataActiveInput', 'n'], ['autoComplete', 'off'], ['ariaLabel', 'Amount'], ['dataActiveApply', '{ k: 1 }']]);
  });

  it('are those of a number box or a slider', () => {
    expect(Object.entries(number({}))).toEqual([['type', 'number'], ['value', '3'], ['dataActiveInput', 'n'], ['dataActiveApply', '{ k: 1 }'], ['min', 0], ['max', 10], ['step', 'any'], ['ariaLabel', 'Amount']]);
    expect(number({ widget: 'slider', step: 0.1 })).toEqual({ ...number({}), type: 'range', step: 0.1 });
    expect(Object.keys(number({ range: { lo: undefined, hi: undefined, step: 1 }, step: 1 }))).toEqual(['type', 'value', 'dataActiveInput', 'dataActiveApply', 'step', 'ariaLabel']);
    expect(Object.keys(numberProperties({ widget: 'number', start: 3, range: { lo: 0, hi: 1, step: 1 }, step: 1, format: undefined }, { ...binding, ariaLabel: undefined }))).not.toContain('ariaLabel');
  });

  it('say in a box with format= what the browser knows of a number box', () => {
    const format = { spec: 'fixed:1', kind: 'fixed', text: '3.0' } as const;
    expect(Object.entries(number({ format }))).toEqual([
      ['type', 'text'], ['value', '3.0'], ['dataActiveInput', 'n'], ['dataActiveApply', '{ k: 1 }'], ['min', 0], ['max', 10], ['step', 1],
      ['role', 'spinbutton'], ['dataActiveFormat', 'fixed:1'], ['ariaValueNow', 3], ['ariaValueText', '3.0'], ['inputMode', 'decimal'], ['ariaValueMin', 0], ['ariaValueMax', 10], ['autoComplete', 'off'], ['ariaLabel', 'Amount'],
    ]);
    expect(number({ format, step: 0.5 }).step).toBe(0.5);
    expect(number({ format: { ...format, kind: 'int' } }).inputMode).toBe('numeric');
    // A phone's number pad may have no minus sign.
    for (const lo of [-1, undefined]) expect(number({ format, range: { lo, hi: undefined, step: undefined } }).inputMode).toBe('text');
    expect(Object.keys(number({ format, range: { lo: undefined, hi: undefined, step: undefined } }))).not.toContain('ariaValueMin');
  });
});

describe('what stands around an <input>', () => {
  const markup = (view: Partial<InputView>) => inputMarkup({ name: 'n', widget: 'number', label: undefined, properties: { type: 'number' }, disabled: undefined, notes: {}, output: undefined, locale: 'en-US', ...view });
  const textOf = (node: ElementContent): string => (node.type === 'text' ? node.value : node.type === 'element' ? node.children.map(textOf).join('') : '');
  const parts = (view: Partial<InputView>) => (markup(view).children as Element[]).map(child => [child.tagName, child.properties.className, textOf(child)]);
  const inputOf = (view: Partial<InputView>) => (markup(view).children as Element[]).find(child => child.tagName === 'input')!.properties;

  it('is a label with the kind of the control', () => {
    expect(markup({ widget: 'text' })).toEqual({ type: 'element', tagName: 'label', properties: { className: ['active-input', 'active-input-text'] }, children: [{ type: 'element', tagName: 'input', properties: { type: 'number' }, children: [] }] });
    expect(parts({ label: '' })).toEqual([['input', undefined, '']]);
  });

  it('has the label, the error of the condition, the notes and the number in this order', () => {
    const view = { label: 'Amount', disabled: { expression: '1 / 0', locked: true, problem: 'disabled: division by zero' }, notes: { help: ' of x ', prefix: '$', suffix: ' % ' }, output: { value: 1234.5, format: 'int' } };
    expect(parts(view)).toEqual([
      ['span', ['active-input-label'], 'Amount'], ['span', ['active-error'], 'disabled: division by zero'], ['span', ['active-edit-prefix'], '$'],
      ['input', undefined, ''], ['span', ['active-edit-suffix'], ' % '], ['span', ['active-edit-help'], ' of x '], ['output', ['active-value'], '1,235'],
    ]);
    expect(Object.entries(inputOf(view))).toEqual([['type', 'number'], ['dataActiveDisabled', '1 / 0'], ['disabled', true], ['dataActiveDisabledDefault', 'true'], ['aria-description', '$ % of x']]);
  });

  it('leaves out blank notes, and keeps a hidden place for the error of the condition', () => {
    const view = { disabled: { expression: 'n', locked: false }, notes: { prefix: ' ', suffix: null, help: 'a' } };
    expect(parts(view)).toEqual([['span', [], ''], ['input', undefined, ''], ['span', ['active-edit-help'], 'a']]);
    expect((markup(view).children[0] as Element).properties).toEqual({ className: [], dataActiveDisabledError: 'true', ariaLive: 'polite', hidden: true });
    expect(inputOf(view)).toEqual({ type: 'number', dataActiveDisabled: 'n', 'aria-description': 'a' });
  });

  it('shows the number of a slider in its format and locale', () => {
    const output = (format: string | undefined) => markup({ output: { value: 1234.5, format }, locale: 'de-DE' }).children[1] as Element;
    expect([output(undefined).properties, textOf(output(undefined))]).toEqual([{ className: ['active-value'], dataActiveValue: 'n', ariaLive: 'polite' }, '1.234,5']);
    expect([output('fixed:2').properties.dataActiveFormat, textOf(output('fixed:2'))]).toEqual(['fixed:2', '1.234,50']);
  });
});

describe('a number box or a slider', () => {
  const read = (directive: string, attrs: ControlAttributes, more: Partial<NumberControlContext> & { current?: number; default?: number; range?: { min: number; max: number } } = {}) => {
    const { current, default: start = 1, range = { min: 0, max: 1 }, ...ctx } = more;
    return readNumberControl(directive, attrs, { kind: 'input', name: 'n', default: start, range } as unknown as Parameters<typeof readNumberControl>[2], {
      session: { get: () => (current === undefined ? undefined : { kind: 'value', value: current }) }, locale: 'de-DE', constantControlValue: Number,
      sharedRanges: createSharedRanges(), toggleNames: new Set(), toggleRangeError: 'the checkbox needs 0 and 1', ...ctx,
    });
  };

  it('has the current value of the input, or else its default', () => {
    expect(read('edit', {})).toEqual({ widget: 'number', start: 1, range: { lo: 0, hi: 1, step: undefined }, step: 'any', format: undefined, binary: false });
    expect(read('edit', {}, { current: 0 })).toMatchObject({ start: 0 });
    expect(read('slider', { widget: 'slider' })).toMatchObject({ widget: 'slider', step: 0.01 });
    expect(read('edit', {}, { session: { get: () => ({ kind: 'error', message: 'broken' }) } })).toMatchObject({ start: 1 });
  });

  it('takes just 0 and 1 if its range and its step say so', () => {
    const binary = (attrs: ControlAttributes, range?: { min: number; max: number }) => read('edit', attrs, range && { range });
    expect(binary({ step: '1' })).toMatchObject({ binary: true });
    expect([binary({}), binary({ step: '0.5' }), binary({ step: '1' }, { min: 0, max: 2 }), binary({ step: '1' }, { min: -1, max: 1 })].map(control => 'binary' in control && control.binary)).toEqual([false, false, false, false]);
  });

  it('has to take just those if its input has a checkbox', () => {
    const toggle = { toggleNames: new Set(['n']) };
    expect(read('edit', { step: '1' }, toggle)).toMatchObject({ binary: true });
    expect(read('edit', {}, toggle)).toEqual({ problem: 'the checkbox needs 0 and 1' });
    expect(read('edit', {}, { toggleNames: new Set(['b']) })).toMatchObject({ binary: false });
  });

  it('has a format only as a box of :edit', () => {
    const big = { default: 1234, range: { min: 0, max: 9999 } };
    expect(read('edit', { format: 'int' }, big)).toMatchObject({ format: { spec: 'int', text: '1.234' } });
    // The others show their number with it.
    expect([read('input', { format: 'int' }, big), read('slider', { widget: 'slider', format: 'int' }, big)]).toMatchObject([{ format: undefined }, { format: undefined }]);
    // The steps of a box with a format start anywhere.
    expect(read('edit', { format: 'int', step: '10' }, big)).toMatchObject({ step: 10 });
    expect(read('input', { format: 'int', step: '10' }, big)).toEqual({ problem: expect.stringContaining('n starts at 1234, but step 10') });
  });

  it('gives the first problem', () => {
    const shared = createSharedRanges();
    shared.add('n', { lo: 0, hi: 9 }, false, 4);
    const all = { sharedRanges: shared, toggleNames: new Set(['n']), default: 5, range: { min: 0, max: 10 } };
    expect([
      { widget: 'dial', min: '-1', max: '2', format: 'int', step: '0.5' }, { min: '-1', max: '2', format: 'int', step: '0.5' }, { max: '2', format: 'int', step: '0.5' },
      { max: '9', format: 'int', step: '0.5' }, { max: '9', format: 'int', step: '1' },
    ].map(attrs => read('edit', attrs, all))).toEqual([
      'unknown widget "dial" (use number or slider)', "min -1 is outside n's range 0..10; min and max can only narrow it", 'every control of n must use the same range: 0..9 (line 4), not 0..2',
      'step 0.5 needs more decimals than format=int shows', 'the checkbox needs 0 and 1',
    ].map(problem => ({ problem })));
    expect(read('edit', { max: '2', format: 'int', step: '0.5' }, { ...all, sharedRanges: createSharedRanges() })).toEqual({ problem: "n starts at 5, outside this control's range 0..2" });
  });
});

const calc = '```calc\ninput n = 3 in 0..10\ninput b = 1 in 0..1\ninput s = "abc"\n```\n\n';
const errors = (source: string) => renderActive(calc + source).messages.map(message => `${message.line}: ${message.message}`);

describe('a control on the page', () => {
  it('has no end or step where min=, max= or step= is blank', () => {
    const plain = ':edit{input=free}';
    const html = (control: string) => renderActive(`\`\`\`calc\ninput free = -3\n\`\`\`\n\n${control}`);
    for (const blank of ['', ' ', '\t']) {
      const shown = html(`:edit{input=free min="${blank}" max="${blank}" step="${blank}"}`);
      expect(shown.messages).toEqual([]);
      expect(shown.html).toBe(html(plain).html);
    }
  });

  it.each([
    [':input[n]', undefined, 'n'],
    [':input[n]{label="Rate"}', 'Rate', undefined],
    [':input[n]{label=""}', undefined, 'n'],
    [':edit{input=n}', undefined, 'n'],
    [':edit[Rate]{input=n}', undefined, 'Rate'],
    ['::edit[Rate]{input=n}', 'Rate', 'Rate'],
    ['::slider[Rate]{input=n}', 'Rate', 'Rate'],
    ['::edit[Name]{input=s}', 'Name', 'Name'],
    [':edit{input=s}', undefined, 's'],
  ])('always has a name for a screen reader, its label in the text or an aria-label: %s', (control, label, ariaLabel) => {
    const { html } = renderActive(calc + control);
    expect([/active-input-label">([^<]*)/.exec(html)?.[1], /<input [^>]*aria-label="([^"]*)"/.exec(html)?.[1]]).toEqual([label, ariaLabel]);
  });

  it('can hide the number of a slider, but the older :input has no output= and no notes', () => {
    const { html, messages } = renderActive(`${calc}:slider{input=n output=none} :input[n]{widget=slider output=none prefix=A} :edit{input=n prefix=B}`);
    expect(messages).toEqual([]);
    expect(html.match(/<output/g)).toHaveLength(1);
    // That of the :input, which is after the first slider.
    expect(html.indexOf('<output')).toBeGreaterThan(html.lastIndexOf('type="range"'));
    expect(html.match(/active-edit-prefix">[^<]*/g)).toEqual(['active-edit-prefix">B']);
  });

  it('shows the number of a slider in the format of the slider, and none beside a box', () => {
    const shown = (control: string) => /<output[^>]*>([^<]*)/.exec(renderActive(calc + control).html)?.[1];
    expect([shown(':slider{input=n}'), shown(':slider{input=n format=fixed:2}'), shown(':edit{input=n format=fixed:2}')]).toEqual(['3', '3.00', undefined]);
  });

  it('is locked by a condition that has no value, which is reported unless the control is hidden', () => {
    const control = ':edit{input=n disabled="1 / 0"}';
    expect(renderActive(calc + control).messages.map(message => message.severity)).toEqual(['error']);
    expect(errors(control)).toEqual(['7: disabled: division by zero']);
    expect(errors(`:::when[0]\n${control}\n:::`)).toEqual([]);
    expect(renderActive(calc + control).html).toMatch(/<span class="active-error" [^>]*>disabled: division by zero<\/span><input [^>]*disabled/);
  });

  it('has only a note if its input has an error of its own', () => {
    const { html, messages } = renderActive('```calc\ninput n = nope\n```\n\n:edit{input=n}');
    expect(messages.map(message => message.line)).toEqual([2]);
    expect(html).toContain('⚠ "n" has an error');
  });
});

describe('a control with several mistakes', () => {
  it('shows the first one in the order of the checks', () => {
    // Each control has the mistakes of the next one, and one that is found earlier.
    const first = '::edit{input=n max=8}\n\n';
    expect([
      'min=nope max=0 step=-1 format=int disabled=""', 'min=9 max=0 step=-1 format=int disabled=""', 'max=2 step=-1 format=int disabled=""',
      'max=2 step=0.5 format=int disabled=""', 'max=8 step=0.5 format=int disabled=""', 'max=8 format=int disabled=""', 'max=8 format=int',
    ].map(attrs => errors(`${first}::edit{input=n ${attrs}}`))).toEqual([
      ['9: min needs a finite numeric constant (unknown name "nope")'], ['9: min 9 is greater than max 0'], ['9: step must be positive'],
      ['9: every control of n must use the same range: 0..8 (line 7), not 0..2'], ['9: step 0.5 needs more decimals than format=int shows'], ['9: disabled needs a numeric condition'], [],
    ]);
    expect(errors('::edit{input=n max=2 step=0.5 format=int}')).toEqual(["7: n starts at 3, outside this control's range 0..2"]);
    expect(errors('::slider{input=n step=2 format=int disabled=""}')).toEqual([expect.stringContaining('7: n starts at 3, but step 2')]);
  });

  it('is compared with a checkbox of its input before its condition is read', () => {
    const toggle = '7: numeric controls sharing a checkbox';
    const checkbox = ':checkbox[On]{input=b} ';
    expect(errors(`${checkbox}:slider{input=b disabled=""}`)).toEqual([expect.stringContaining(toggle)]);
    expect(errors(`${checkbox}:edit{input=b step=0.5 format=int}`)).toEqual(['7: step 0.5 needs more decimals than format=int shows']);
    expect(errors(`${checkbox}:edit{input=b step=1}`)).toEqual([]);
    // Its arrows step by 1, but it takes 0.5 too.
    expect(errors(`${checkbox}:edit{input=b format=int}`)).toEqual([expect.stringContaining(toggle)]);
  });

  it('does not decide the range of its input if its condition is refused', () => {
    expect(errors(':edit{input=n max=5 disabled=""} :edit{input=n max=8} :edit{input=n}')).toEqual([
      '7: disabled needs a numeric condition', '7: every control of n must use the same range: 0..8 (line 7), not 0..10']);
    // A checkbox needs the other controls of its input to take just 0 and 1.
    expect(errors(':edit{input=b disabled=""} :checkbox[On]{input=b}')).toEqual(['7: disabled needs a numeric condition']);
    expect(errors(':edit{input=b} :checkbox[On]{input=b}')).toEqual([expect.stringContaining('7: numeric controls sharing a checkbox')]);
  });

  it('counts as a text box if its condition is refused', () => {
    expect(errors(':edit{input=s disabled=""} '.repeat(3) + ':edit{input=s} '.repeat(62))).toEqual([...Array<string>(3).fill('7: disabled needs a numeric condition'), '7: too many text edits (limit 64)']);
  });
});
