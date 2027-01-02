import { createSession, parse } from '@vchernoy/calc';
import type { LeafDirective } from 'mdast-util-directive';
import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { createControlExpressions } from '../src/control-expressions.js';
import { createControlLabelRenderer } from '../src/control-labels.js';
import { at, createReporter } from '../src/document-report.js';
import { createProcessor } from '../src/index.js';
import { readLabelConstant, type ConstantLabel } from '../src/label-constants.js';
import type { ChoiceValue } from '../src/option-rows.js';
import { scanPlaceholders } from '../src/placeholder-scan.js';
import { STRING_OUTPUT_LIMIT, StringOutput } from '../src/string-output.js';

const program = parse([{ id: 'c', text: `
input n = 3
input s = "abc"
k = 1234.5
value = 9
name = "**Plan**"
live = n * 0
zero = 0
long = "${'x'.repeat(1000)}"
` }]);
if (program.diagnostics.length) throw new Error('invalid fixture');

const setup = () => {
  const session = createSession(program);
  const { readsInput } = createControlExpressions({ program, session, options: {}, inputDependent: new Set(['n', 's', 'live']) });
  return { session, readsInput, textOutput: new StringOutput() };
};

describe('a constant in a label', () => {
  const read = (source: string, { optionValue, of = 'control', copies = 1 }: Partial<ConstantLabel> = {}) => {
    const ctx = setup();
    const result = readLabelConstant(scanPlaceholders(source).matches[0]!, { source, of, optionValue, copies }, { ...ctx, locale: 'de-DE' });
    return { ...result, bytes: ctx.textOutput.retainedBytes };
  };
  const text = (value: string, bytes = 0) => ({ text: value, bytes });
  const problem = (message: unknown, bytes = 0) => ({ problem: message, bytes });

  it('is a number in the locale and format', () => {
    expect([read('{{k}}'), read('{{ k | fixed:2 }}'), read('{{value}}')]).toEqual([text('1.234,5'), text('1.234,50'), text('9')]);
  });

  it('is a text as it is, which counts as often as the page repeats it', () => {
    expect([read('{{name}}'), read('{{name}}', { copies: 3 }), read('{{k}}', { copies: 3 })]).toEqual([text('**Plan**', 8), text('**Plan**', 24), text('1.234,5')]);
    expect(read('{{long}}', { copies: 263 })).toEqual(problem(STRING_OUTPUT_LIMIT));
  });

  it.each<[string, string]>([
    ['{{ }}', 'malformed interpolation'],
    ['{{k | int | int}}', 'use one | format separator'],
    ['{{nope}}', 'unknown name "nope"'],
    ['{{name | int}}', 'format requires a number'],
    ['{{1 / zero}}', 'division by zero'],
    ['{{n}}', 'interpolation depends on a Calc input. Control labels use constants. Use :value beside the control to show a live result'],
    ['{{s | int}}', 'interpolation depends on a Calc input. Control labels use constants. Use :value beside the control to show a live result'],
    ['{{live}}', 'interpolation depends on a Calc input. Control labels use constants. Use :value beside the control to show a live result'],
  ])('is nothing else: %s', (source, message) => {
    expect(read(source)).toEqual(problem(message));
  });

  it('is explained in the words of a chart for a chart', () => {
    expect(read('{{n}}', { of: 'chart' })).toEqual(problem('interpolation depends on a Calc input. This label uses constants. Use :value beside the chart to show a live result'));
  });

  it('has a hint about a block without a space before it', () => {
    expect(read('{{{ y = 2; y }}}')).toEqual(problem(expect.stringMatching(/ \(for a block right inside \{\{…\}\}, put a space/)));
  });

  describe('can be the value of an option', () => {
    it('as a number, which hides a constant of the document with the same name', () => {
      expect([read('{{value}}', { optionValue: 0 }), read('{{value * 2 | fixed:1}}', { optionValue: 2 })]).toEqual([text('0'), text('4,0')]);
      expect(read('{{value}}', { optionValue: Infinity })).toEqual(problem(expect.any(String)));
    });

    it('as a text on its own, never read as Calc', () => {
      for (const optionValue of ['k', '{{k}}', '']) expect(read('{{ value }}', { optionValue })).toEqual(text(optionValue, optionValue.length));
      // An option is on the page once, whatever its label is.
      expect(read('{{value}}', { optionValue: 'ab', copies: 3 })).toEqual(text('ab', 2));
      expect(read('{{value}}', { optionValue: 'x'.repeat(256 * 1024 + 1) })).toEqual(problem(STRING_OUTPUT_LIMIT));
    });

    it('but not as a text with a format or in an expression', () => {
      expect(read('{{value | int}}', { optionValue: 'a' })).toEqual(problem('a string option cannot have a numeric format'));
      for (const source of ['{{value + 1}}', '{{value + nope}}', '{{ { x = value; x } }}']) expect(read(source, { optionValue: 'a' })).toEqual(problem('use {{value}} alone to show a string option'));
      expect(read('{{k}}', { optionValue: 'a' })).toEqual(text('1.234,5'));
      // A name of its own in a block is no option.
      expect(read('{{ { value = 3; value } }}', { optionValue: 'a' })).toEqual(text('3'));
    });
  });
});

describe('the label of a control', () => {
  const render = (label: string, { optionValue, copies, of, used = 0, maxSourceLength }: { optionValue?: ChoiceValue; copies?: number; of?: 'control' | 'chart'; used?: number; maxSourceLength?: number } = {}) => {
    const file = new VFile(`::edit[${label}]{input=n}`);
    const node = createProcessor().parse(file).children[0] as LeafDirective;
    const ctx = setup(), renderLimits = { labelExpressions: used };
    const limits = { maxSourceLength: maxSourceLength ?? 65536, maxDefinitions: 9, maxDepth: 9, maxSteps: 9 };
    const text = createControlLabelRenderer({ ...ctx, file, options: { limits, locale: 'en-US' }, renderLimits, at, report: createReporter(file) })(node, optionValue, copies, of);
    return { text, used: renderLimits.labelExpressions, bytes: ctx.textOutput.retainedBytes, messages: file.messages.map(m => `${m.line}:${m.column} ${m.ruleId}: ${m.reason}`) };
  };

  it('is plain text without a {{…}}, and as written with one', () => {
    expect(render('**A** `b` 3:1')).toEqual({ text: 'A b 3:1', used: 0, bytes: 0, messages: [] });
    expect(render('**A** {{k}} and \\{{k}} {{name}}')).toEqual({ text: '**A** 1,234.5 and {{k}} **Plan**', used: 2, bytes: 8, messages: [] });
    expect(render('{{name}} {{value}}', { optionValue: 'ab', copies: 2 })).toMatchObject({ text: '**Plan** ab', bytes: 18 });
  });

  it.each<[string, string, number]>([
    ['{{k}} {{', 'unclosed interpolation', 0],
    ['{{k}} {{b {c} }}', 'malformed interpolation: inner braces must form a Calc block, as in {{ { y = 2; y } }}', 0],
    ['{{k}} {{nope}} {{k}}', 'unknown name "nope"', 2],
  ])('stays as written with a problem: %s', (label, message, used) => {
    expect(render(label)).toMatchObject({ text: label, used, messages: [`1:1 error: control label: ${message}`] });
    expect(render(label, { of: 'chart' }).messages).toEqual([`1:1 error: chart label: ${message}`]);
  });

  it('can have 256 expressions together with the other labels of the document', () => {
    expect(render('{{k}}{{k}}', { used: 254 })).toMatchObject({ text: '1,234.51,234.5', used: 256, messages: [] });
    expect(render('{{k}}{{k}}', { used: 255 })).toMatchObject({ text: '{{k}}{{k}}', used: 257, messages: ['1:1 error: control label: document exceeds 256 label expressions'] });
  });

  it('can have 4096 characters, or fewer if the host says so', () => {
    const problem = ['1:1 error: control label: interpolated label exceeds the source limit'];
    const length = (count: number, maxSourceLength?: number) => render(`{{k}}${'x'.repeat(count - 5)}`, maxSourceLength === undefined ? {} : { maxSourceLength }).messages;
    expect([length(4096), length(4097), length(50, 50), length(51, 50)]).toEqual([[], problem, [], problem]);
    expect(render('x'.repeat(5000)).messages).toEqual([]);
  });

  it('warns about a control in it at the place of the control', () => {
    expect(render('{{k}} :value[k] {{nope}}').messages).toEqual([expect.stringMatching(/^1:14 warning: :value does not run inside a label/), '1:1 error: control label: unknown name "nope"']);
  });
});
