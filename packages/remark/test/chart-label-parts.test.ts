import { DEFAULT_LIMITS, createSession, parse, type ScalarResult } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { Paragraph } from 'mdast';
import type { LeafDirective } from 'mdast-util-directive';
import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { joinLabel, sourceLabel, textLabel, type LabelSpan } from '../src/chart-label-content.js';
import { checkPlaceholder, checkValue, hasLiveValue, type CompileLabelExpression, type LiveExpression } from '../src/chart-label-expressions.js';
import { chartLabelSource, readChartLabel, textsAround, type LabelPiece } from '../src/chart-label-source.js';
import { problemSpan, repeatContent, valueSpan } from '../src/chart-label-spans.js';
import { createChartLabelRenderers, type ChartLabelContext } from '../src/chart-labels.js';
import { createControlExpressions } from '../src/control-expressions.js';
import { STRING_OUTPUT_LIMIT, StringOutput } from '../src/generator.js';
import { createProcessor } from '../src/index.js';

const program = parse([{ id: 'c', text: 'input n = 3 in 0..10\nk = 2\nname = "VTI"\nlate = if n > 5 then n else none\nalways = if 1 > 0 then 5 else none\nbad = 1 / (n - 3)' }]);
if (program.diagnostics.length) throw new Error('invalid fixture');

/** The label of `::x[…]`. */
function labelNode(label: string) {
  const file = new VFile(`::x[${label}]`);
  return { file, node: createProcessor().parse(file).children[0] as LeafDirective };
}
const sourceOf = (label: string) => { const { file, node } = labelNode(label); return chartLabelSource(node, file); };
/** A compiler that lists what it compiled and evaluated, in order: each takes steps of the page. */
function setup() {
  const session = createSession(program);
  const log: string[] = [];
  const compile: CompileLabelExpression = expression => {
    log.push(`compile ${expression}`);
    const compiled = session.compileDisplay(expression, 'value', undefined, { missing: true });
    return { ...compiled, evaluate: () => { log.push(`evaluate ${expression}`); return compiled.evaluate(); } };
  };
  const { readsInput } = createControlExpressions({ program, session, options: {}, inputDependent: new Set(['n', 'late', 'bad']) });
  return { log, compile, readsInput };
}
const show = (result: ScalarResult) => (result.kind === 'none' ? '–' : result.kind === 'error' ? `⚠ ${result.message}` : String(result.value));

describe('the source of a chart label', () => {
  it('is the text in the brackets, with the places of its :value directives in it', () => {
    expect(sourceOf('A *b* :value[ n * 2 ]{format=int} c')).toMatchObject({ source: 'A *b* :value[ n * 2 ]{format=int} c', values: [{ kind: 'value', expression: 'n * 2', start: 6, end: 33, node: { attributes: { format: 'int' } } }] });
    expect(sourceOf('**:value[n]**:value[k]').values).toMatchObject([{ expression: 'n', start: 2, end: 11 }, { expression: 'k', start: 13, end: 22 }]);
    // An unknown directive is text, with everything in it.
    expect(sourceOf('3:1 :foo[:value[n]]')).toEqual({ source: '3:1 :foo[:value[n]]', values: [] });
    expect(sourceOf('')).toEqual({ source: '', values: [] });
  });

  it('is split around each :value', () => {
    expect(textsAround(sourceOf('a :value[n]:value[k] b'))).toEqual(['a ', '', ' b']);
    expect(textsAround(sourceOf(':value[n]'))).toEqual(['', '']);
    expect(textsAround(sourceOf('a'))).toEqual(['a']);
  });

  it('is written again if a :value has no position, as a plugin makes it: then it is in its place too', () => {
    const { file, node } = labelNode('3:1 *a* `c` :foo[:value[k]] **b :value[n]{format=int}** d');
    const strong = node.children.find(child => child.type === 'strong')!;
    delete strong.children[1]!.position;
    const label = chartLabelSource(node, file);
    expect(textsAround(label)).toEqual(['3:1 *a* `c` :foo[:value[k]] b ', ' d']);
    expect(label).toMatchObject({ source: '3:1 *a* `c` :foo[:value[k]] b :value[n] d', values: [{ kind: 'value', expression: 'n', node: { attributes: { format: 'int' } } }] });
    // Or the text before it has none, so nobody knows where the label starts.
    const added = labelNode('a :value[n] b');
    delete added.node.children[0]!.position;
    expect(textsAround(chartLabelSource(added.node, added.file))).toEqual(['a ', ' b']);
    // Or text was added after it. An escape in the rest stays one.
    const longer = labelNode('\\{{n}} :value[n] b');
    longer.node.children.push({ type: 'text', value: ' END' });
    const pieces = readChartLabel(chartLabelSource(longer.node, longer.file)).pieces;
    expect(pieces).toEqual(['{{n}} ', expect.objectContaining({ kind: 'value', expression: 'n' }), ' b END']);
    // Without any position the text is the same: the label isn't in the source at all.
    const made = { type: 'leafDirective' as const, name: 'x', children: [
      { type: 'text' as const, value: 'a {{n}} ' }, { type: 'textDirective' as const, name: 'value', children: [{ type: 'text' as const, value: 'n' }] }, { type: 'text' as const, value: ' b' }] };
    expect(textsAround(chartLabelSource(made, file))).toEqual(['a {{n}} ', ' b']);
  });
});

describe('the pieces of a chart label', () => {
  const read = (label: string) => readChartLabel(sourceOf(label));
  const short = (pieces: LabelPiece[]) => pieces.map(piece => (typeof piece === 'string' ? piece : `${piece.kind} ${piece.expression}`));

  it('are text, placeholders and values, in order', () => {
    const { pieces, problem } = read('A {{ n | fixed:1 }} b:value[k]{{name}} ');
    expect(problem).toBeUndefined();
    expect(pieces).toEqual([
      'A ', { kind: 'placeholder', expression: 'n', format: { kind: 'fixed', digits: 1 }, spec: 'fixed:1', hint: '' }, ' b',
      expect.objectContaining({ kind: 'value', expression: 'k' }), { kind: 'placeholder', expression: 'name', hint: '' }, ' ',
    ]);
  });

  it('have the escapes of Markdown resolved in text only', () => {
    expect(read('\\{{n}} \\$5 \\\\{{n}} **b** {{ "\\n" }}').pieces).toEqual(['{{n}} $5 \\', expect.objectContaining({ expression: 'n' }), ' **b** ', expect.objectContaining({ expression: '"\\n"' })]);
  });

  it.each([
    ['{{}}', 'malformed interpolation'],
    ['{{  }}', 'malformed interpolation'],
    ['{{n | int | int}}', 'use one | format separator'],
    ['{{n | }}', 'expected expression | format'],
    ['{{n | nope}}', expect.stringContaining('unknown format "nope"')],
  ])('keep a placeholder that can\'t be read, with its problem: %s', (label, problem) => {
    expect(read(`a ${label} {{k}}`)).toEqual({ pieces: ['a ', expect.objectContaining({ kind: 'placeholder', problem }), ' ', expect.objectContaining({ expression: 'k' })] });
  });

  it('hint at the space that a block needs', () => {
    expect(read('{{{ y = 2; y }}}').pieces).toEqual(['{', expect.objectContaining({ expression: 'y = 2; y', hint: expect.stringContaining('put a space after {{') }), '}']);
  });

  it('end before the text with braces that don\'t close or are no block', () => {
    const malformed = 'malformed interpolation: inner braces must form a Calc block, as in {{ { y = 2; y } }}';
    expect(read('{{n')).toEqual({ pieces: [], problem: 'unclosed interpolation' });
    const late = read('{{k}} :value[n] {{k}} {{n');
    expect([short(late.pieces), late.problem]).toEqual([['placeholder k', ' ', 'value n'], 'unclosed interpolation']);
    const braces = read(':value[n] {{n {x} }} :value[k] {{n');
    expect([short(braces.pieces), braces.problem]).toEqual([['value n'], malformed]);
    // A placeholder doesn't go across a :value.
    expect(read('{{n + :value[k]}}')).toEqual({ pieces: [], problem: 'unclosed interpolation' });
  });
});

describe('the expressions of a chart label', () => {
  it.each([
    ['A', false, []],
    ['A :value[k]', true, []],
    [':value[nope]{x=1} {{n', true, []],
    ['{{k}} {{n}} {{name}}', true, ['compile k', 'compile n']],
    ['{{name}}', true, ['compile name']],
    ['{{late}}', true, ['compile late']],
    // It is always there, but its type is a number that can be missing, which a plain label refuses.
    ['{{always}}', true, ['compile always']],
    ['{{k}} {{1 / 0}} {{nope}}', false, ['compile k', 'compile 1 / 0', 'compile nope']],
    ['{{}} {{n | nope}} {{k}}', false, ['compile k']],
    ['{{n}} {{n', false, []],
    ['\\{{n}}', false, []],
  ])('make it live or not: %s', (label, live, compiled) => {
    const { compile, log } = setup();
    expect(hasLiveValue(sourceOf(label), compile)).toBe(live);
    expect(log).toEqual(compiled);
  });

  const check = (piece: string, locale?: string) => {
    const { compile, log } = setup();
    const found = readChartLabel(sourceOf(piece)).pieces.find(part => typeof part === 'object');
    if (!found) throw new Error('invalid fixture');
    const result = found.kind === 'value' ? checkValue(found, compile) : checkPlaceholder(found, compile, locale);
    return { result: 'compiled' in result ? { expression: result.expression, spec: result.spec, format: result.format } : result, log };
  };
  const auto = { kind: 'auto' };

  it.each([
    ['{{k}}', { text: '2' }],
    ['{{k * 1234.5 | fixed:1}}', { text: '2.469,0' }],
    ['{{always}}', { text: '5' }],
    ['{{n}}', { expression: 'n', spec: undefined, format: auto }],
    ['{{late | int}}', { expression: 'late', spec: 'int', format: { kind: 'int' } }],
    ['{{name}}', { expression: 'name', spec: undefined, format: auto }],
    // Nothing in it has a name, but there is no number to fill in.
    ['{{if 1 > 0 then none else 2}}', { expression: 'if 1 > 0 then none else 2', spec: undefined, format: auto }],
    ['{{name | int}}', { problem: 'format requires a number' }],
    ['{{nope | int}}', { problem: expect.stringContaining('unknown name "nope"') }],
    ['{{{ y = 2; y }}}', { problem: expect.stringMatching(/^unexpected text after the expression \(for a block right inside/) }],
  ])('give a constant as text, a live value or a problem: %s', (piece, expected) => {
    const { result, log } = check(piece, 'de-DE');
    expect(result).toEqual(expected);
    expect(log).toHaveLength(1);
  });

  it('evaluate a {{…}} without a value only for its message', () => {
    expect(check('{{1 / 0}}')).toEqual({ result: { problem: 'division by zero' }, log: ['compile 1 / 0', 'evaluate 1 / 0'] });
  });

  it('compile nothing for a {{…}} that can\'t be read', () => {
    expect(check('{{n | nope}}')).toEqual({ result: { problem: expect.stringContaining('unknown format') }, log: [] });
  });

  it.each([
    [':value[n]', { expression: 'n', spec: undefined, format: auto }],
    // Also a constant: a :value is always a span.
    [':value[k]{format="fixed:1"}', { expression: 'k', spec: 'fixed:1', format: { kind: 'fixed', digits: 1 } }],
    [':value[name]', { expression: 'name', spec: undefined, format: auto }],
    [':value[name]{format=nope}', { problem: 'format requires a number' }],
    [':value[name]{format}', { problem: 'format requires a number' }],
    [':value[nope]{format=nope}', { problem: expect.stringContaining('unknown format "nope"') }],
    [':value[nope]', { problem: expect.stringContaining('unknown name "nope"') }],
    [':value[nope]{good=1 format=nope}', { problem: 'a :value in a chart label accepts only format' }],
  ])('give a :value or the first thing wrong with it: %s', (piece, expected) => {
    const { result, log } = check(piece);
    expect(result).toEqual(expected);
    expect(log).toHaveLength(1);
  });
});

describe('the spans of a chart label', () => {
  const live = (compile: CompileLabelExpression, expression: string, spec?: string): LiveExpression => ({ expression, spec, format: { kind: 'auto' }, compiled: compile(expression) });
  const draw = (expression: string, { shown = true, result, spec }: { shown?: boolean; result?: ScalarResult; spec?: string } = {}) => {
    const { compile, readsInput, log } = setup();
    const value = live(compile, expression, spec);
    const now = shown ? result ?? value.compiled.evaluate() : undefined;
    log.length = 0;
    return { ...valueSpan(value, now, { readsInput, show }), log };
  };
  const spanOf = (className: string[], text: string, properties = {}): ElementContent => ({ type: 'element', tagName: 'span', properties: { className, ...properties }, children: [{ type: 'text', value: text }] });

  it('hold the current value and what the runtime needs to update it', () => {
    expect(draw('n * 2', { spec: 'int' })).toEqual({ element: spanOf(['active-value'], '6', { dataActiveValue: 'n * 2', dataActiveFormat: 'int' }), text: '6', fixedText: undefined, log: [] });
    expect(draw('late').element).toEqual(spanOf(['active-value'], '–', { dataActiveValue: 'late' }));
    expect(draw('if n > 1 then "a" else "b"')).toMatchObject({ element: { properties: { dir: 'auto' } }, text: 'a', fixedText: undefined });
  });

  it('show a problem, and mark the one of too much text', () => {
    expect(draw('bad')).toMatchObject({ element: spanOf(['active-value', 'active-error'], '⚠ division by zero', { dataActiveValue: 'bad' }), fixedText: undefined });
    expect(draw('name', { result: { kind: 'error', message: STRING_OUTPUT_LIMIT } })).toMatchObject({ element: { properties: { className: ['active-value', 'active-error', 'active-text-limit'] } }, text: `⚠ ${STRING_OUTPUT_LIMIT}`, fixedText: undefined });
  });

  it('know the text of a constant string, also where it is hidden', () => {
    // The text that was accepted for the page, which can differ from the string in its line ends.
    expect(draw('name', { result: { kind: 'string', value: 'shown' } })).toMatchObject({ text: 'shown', fixedText: 'shown', log: ['evaluate name'] });
    expect(draw('name', { shown: false })).toEqual({ element: spanOf(['active-value'], '', { dataActiveValue: 'name' }), text: '', fixedText: 'VTI', log: ['evaluate name'] });
    expect(draw('k', { shown: false })).toMatchObject({ text: '', fixedText: undefined, log: [] });
    expect(draw('bad', { shown: false })).toMatchObject({ element: { properties: { className: ['active-value'] } }, text: '', log: [] });
  });

  it('say what is wrong with a :value', () => {
    expect(problemSpan('no')).toEqual({ element: spanOf(['active-error'], '⚠ no'), text: '⚠ no', fixedText: undefined });
  });

  it('count their strings again when the label is repeated', () => {
    const content = [{ type: 'text', value: 'A ' } as const, spanOf(['active-value'], 'é!', { dir: 'auto', dataActiveValue: 'name' }), spanOf(['active-value'], '3', { dataActiveValue: 'n' })];
    const before = structuredClone(content);
    const textOutput = new StringOutput();
    const { copy, problems } = repeatContent(content, textOutput);
    expect([copy, problems, textOutput.retainedBytes]).toEqual([before, [], 3]);
    // A copy: a change of one leaves the other.
    for (const [i, part] of copy.entries()) expect(part).not.toBe(content[i]);
  });

  it('show that a repeated string doesn\'t fit, each in its place', () => {
    const string = (text: string) => spanOf(['active-value'], text, { dir: 'auto', dataActiveValue: text });
    const content = [string('abc'), string(''), string('de')];
    const before = structuredClone(content);
    const textOutput = new StringOutput();
    textOutput.accept({ kind: 'string', value: 'x'.repeat(256 * 1024 - 1) });
    const { copy, problems } = repeatContent(content, textOutput);
    const refused = (expression: string) => spanOf(['active-value', 'active-error', 'active-text-limit'], `⚠ ${STRING_OUTPUT_LIMIT}`, { dataActiveValue: expression });
    expect(copy).toEqual([refused('abc'), before[1], refused('de')]);
    expect(problems).toEqual(['abc', 'de'].map(expression => ({ expression, message: STRING_OUTPUT_LIMIT })));
    expect(content).toEqual(before);
  });
});

describe('the content of a chart label', () => {
  const part = (text: string, fixedText?: string): LabelSpan => ({ element: { type: 'element', tagName: 'span', properties: {}, children: [{ type: 'text', value: text }] }, text, fixedText });
  const text = (value: string) => ({ type: 'text', value });

  it('is the text of a label without live values, which identifies it', () => {
    expect(textLabel('A')).toEqual({ text: 'A', name: 'A', key: 'A', content: [text('A')] });
    expect(textLabel('')).toEqual({ text: '', name: '', key: '', content: [] });
  });

  it('is the source of a label with a problem, which is the same label as a live one with that source', () => {
    const label = sourceLabel(' A {{n ');
    expect(label).toEqual({ text: 'A {{n', name: 'A {{n', key: expect.any(String), content: [text('A {{n')] });
    expect(label.key).not.toBe('A {{n');
    expect(joinLabel('A {{n', [part('3')]).key).toBe(label.key);
  });

  it('is trimmed, and text beside text becomes one node', () => {
    const value = part('3');
    expect(joinLabel('  {{k}} a {{n}} {{k}} ', ['  ', '2', ' a ', value, ' ', '2', ' '])).toEqual({ text: '2 a 3 2', name: '{{k}} a {{n}} {{k}}', key: expect.any(String), content: [text('2 a '), value.element, text(' 2')] });
    expect(joinLabel(' {{n}} ', [' ', value, ' ']).content).toEqual([value.element]);
    expect(joinLabel('  A  ', ['  A  '])).toMatchObject({ text: 'A', content: [text('A')] });
  });

  it('identifies a label that can\'t change by its text, and any other by its source', () => {
    const fixed = joinLabel('{{name}} {{k}}', [part('', 'VTI'), ' ', '2']);
    // Messages name it as it is written in the document, also when its text is known (#392).
    expect(fixed).toMatchObject({ text: ' 2', name: '{{name}} {{k}}', key: 'VTI 2', content: [{}, text(' 2')] });
    expect(joinLabel('{{name}} {{n}}', [part('VTI', 'VTI'), ' ', part('3')]).key).toBe(sourceLabel('{{name}} {{n}}').key);
    expect(joinLabel('{{n}} {{name}}', [part('3'), ' ', part('VTI', 'VTI')]).key).toBe(sourceLabel('{{n}} {{name}}').key);
  });

  it('is empty for a label that is always blank, but not for one that is blank now', () => {
    expect(joinLabel('{{empty}}', [part('', ''), ' ', part('', ' ')])).toMatchObject({ key: '  ', content: [] });
    expect(joinLabel('{{s}}', [part('')]).content).toHaveLength(1);
  });
});

describe('chart labels in a document', () => {
  /** Renders `::x[…]` labels one after another, with `used` label expressions and bytes of Calc text before them. */
  function render(labels: string[], { shown = true, copies, used = 0, bytes = 0, maxSourceLength }: { shown?: boolean; copies?: number; used?: number; bytes?: number; maxSourceLength?: number } = {}) {
    const file = new VFile(labels.map(label => `::x[${label}]`).join('\n'));
    const nodes = createProcessor().parse(file).children as (LeafDirective | Paragraph)[];
    const { compile, readsInput, log } = setup();
    const renderLimits = { labelExpressions: used };
    const textOutput = new StringOutput();
    textOutput.accept({ kind: 'string', value: 'x'.repeat(bytes) });
    const session = { ...createSession(program), compileDisplay: compile as ChartLabelContext['session']['compileDisplay'] };
    const { chartLabel, repeatLabel } = createChartLabelRenderers({
      file, session, renderLimits, textOutput, readsInput, show, options: maxSourceLength ? { limits: { ...DEFAULT_LIMITS, maxSourceLength } } : {}, showsMissing: { missing: true },
      controlLabel: () => { log.push('plain label'); return ' plain '; },
      at: node => node.position && { line: node.position.start.line, column: node.position.start.column },
      report: (d, place) => log.push(`${place?.line}:${place?.column} ${d.severity}: ${d.message.split('. ')[0]}`),
    });
    const results = nodes.map(node => chartLabel(node, shown, copies));
    return { results, texts: results.map(result => result.text), log, used: renderLimits.labelExpressions, bytes: textOutput.retainedBytes - bytes, repeat: () => repeatLabel(results[0]!.content, nodes[0]!) };
  }

  it('are the plain label without a live value', () => {
    const { results, log, used } = render(['A {{k}} :slider[n]']);
    expect(results).toEqual([textLabel('plain')]);
    expect(log).toEqual(['compile k', 'plain label']);
    expect(used).toBe(0);
  });

  it('do everything in the order of the label, up to a problem', () => {
    const { results, log, used, bytes } = render(['{{name}} :value[bad] :value[n]{x=1} {{nope}} {{k}}']);
    expect(results).toEqual([sourceLabel('{{name}} :value[bad] :value[n]{x=1} {{nope}} {{k}}')]);
    expect(log).toEqual([
      'compile name', 'evaluate name', 'evaluate name',
      'compile bad', 'evaluate bad', '1:14 error: chart label: bad: division by zero',
      'compile n', '1:26 error: chart label: a :value in a chart label accepts only format',
      'compile nope', expect.stringContaining('1:1 error: chart label: unknown name "nope"'),
    ]);
    expect([used, bytes]).toEqual([4, 3]);
  });

  it('report braces that don\'t close after the values before them', () => {
    const { log, used } = render([':value[bad] {{k}} {{n']);
    expect(log).toEqual(['compile bad', 'evaluate bad', '1:5 error: chart label: bad: division by zero', '1:1 error: chart label: unclosed interpolation']);
    expect(used).toBe(1);
  });

  it('warn about a control first, and only about the first one', () => {
    const { log, texts } = render([':value[n] :slider[n] :edit[n]', ':value[n] '.repeat(3) + '*:input[n]*'], { maxSourceLength: 35 });
    expect(log).toEqual([
      '1:15 warning: :slider does not run inside a label', 'compile n', 'evaluate n',
      '2:36 warning: :input does not run inside a label', '2:1 error: chart label: label exceeds the source limit',
    ]);
    expect(texts[0]).toBe('3 :slider[n] :edit[n]');
  });

  it('take at most 4,096 characters', () => {
    const fits = `:value[n]${'x'.repeat(4087)}`;
    expect(render([fits, `${fits}y`]).log).toEqual(['compile n', 'evaluate n', '2:1 error: chart label: label exceeds the source limit']);
  });

  it('have 256 expressions in a document, of both kinds together', () => {
    const { log, used, texts } = render(['{{n}} {{k}}', ':value[n] {{nope', ':value[n]', '{{n}} {{nope'], { used: 253 });
    expect(texts).toEqual(['3 2', ':value[n] {{nope', ':value[n]', 'plain']);
    // Nothing of an expression past the limit is compiled.
    expect(log.slice(log.indexOf('2:1 error: chart label: unclosed interpolation') + 1)).toEqual(['3:1 error: chart label: document exceeds 256 label expressions', 'plain label']);
    expect(used).toBe(257);
    expect(render(['{{n}} {{k}}'], { used: 255 }).log).toEqual(['compile n', 'compile n', 'evaluate n', '1:1 error: chart label: document exceeds 256 label expressions']);
  });

  it('count a string once for each copy, and show that one does not fit', () => {
    expect(render(['{{name}} {{n}}'], { copies: 5 }).bytes).toBe(15);
    const { texts, log, bytes } = render(['{{name}} {{n}}'], { bytes: 256 * 1024 - 5, copies: 2 });
    expect(texts).toEqual([`⚠ ${STRING_OUTPUT_LIMIT} 3`]);
    expect(log.filter(line => line.includes('error'))).toEqual([`1:1 error: chart label: name: ${STRING_OUTPUT_LIMIT}`]);
    expect(bytes).toBe(0);
  });

  it('evaluate nothing that they don\'t need in a hidden chart, but report what doesn\'t depend on a value', () => {
    const { results, log, used, bytes } = render([':value[bad] {{n}} {{name}}', ':value[nope]', '{{name}}'], { shown: false });
    expect(results.map(({ text, key }) => [text, key === 'VTI'])).toEqual([['  ', false], [expect.stringContaining('⚠ unknown name'), false], ['', true]]);
    expect(log.filter(line => line.startsWith('evaluate'))).toEqual(['evaluate name', 'evaluate name']);
    expect(log.filter(line => line.includes('error'))).toEqual([expect.stringContaining('2:5 error: chart label: unknown name "nope"')]);
    expect([used, bytes]).toEqual([5, 0]);
  });

  it('are charged again when they are repeated, with a problem at the chart', () => {
    const fits = render(['A {{name}}'], { bytes: 256 * 1024 - 6 });
    expect(fits.repeat()).toEqual(fits.results[0]!.content);
    fits.log.length = 0;
    expect(JSON.stringify(fits.repeat())).toContain(STRING_OUTPUT_LIMIT);
    expect(fits.log).toEqual([`1:1 error: chart label: name: ${STRING_OUTPUT_LIMIT}`]);
  });
});
