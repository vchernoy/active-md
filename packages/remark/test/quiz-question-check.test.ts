import { createSession, parse } from '@vchernoy/calc';
import type { Root } from 'mdast';
import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { indexDocument } from '../src/document-index.js';
import { createProcessor } from '../src/index.js';
import { listInputs } from '../src/program-inputs.js';
import { createQuizInputProblem } from '../src/quiz-inputs.js';
import { checkQuestionContent } from '../src/quiz-question-check.js';
import { labelBindings } from '../src/quiz-question-labels.js';

const program = parse([{ id: 'c', text: `input n = 1 in 0..10
input a = [1, 2] in [1, 2, 3]
input t = "x" in ["x", "y"]
input r = { p: 1 }
total = sum(a)
rows = for i in range(1, 3) do { year: i, value: i * n, picked: i * total }
start = { year: 0, value: 0, picked: 0 }` }]);
if (program.diagnostics.length) throw new Error('invalid fixture');

/** The lines that the check reports, each with the input that a quiz can't read. */
const lines = (content: string, limits?: Parameters<typeof createSession>[1]): string[] => places(content, limits).map(({ line, input }) => `${line}: ${input}`);

function places(content: string, limits?: Parameters<typeof createSession>[1]): { line: number; column: number; input: string | undefined }[] {
  const source = `::::::::question{type=number}\n${content}\n::::::::`;
  const file = new VFile(source);
  const tree: Root = createProcessor().parse(source);
  const inputs = listInputs(program);
  const found: ReturnType<typeof places> = [];
  checkQuestionContent(tree, {
    file, session: createSession(program), limits, index: indexDocument(tree), inputs, inputProblem: createQuizInputProblem(program, inputs),
    report: (d, place) => found.push({ line: place!.line - 1, column: place!.column, input: /input "(\w+)"/.exec(d.message)?.[1] }),
  });
  return found;
}
const block = (name: string, attrs: string, ...children: string[]) => `:::${name}{${attrs}}\n${children.join('\n')}\n:::`;

describe('the content of a question', () => {
  it('is checked only inside a question', () => {
    const tree: Root = createProcessor().parse(':value[total]\n\n:::note\n:value[total]\n:::');
    const inputs = listInputs(program);
    checkQuestionContent(tree, {
      file: new VFile(''), session: createSession(program), limits: undefined, index: indexDocument(tree), inputs,
      inputProblem: () => 'never', report: () => { throw new Error('reported'); },
    });
  });

  it.each([
    [':value[n] :value[total]', ['1: a']],
    [':value[n]{good="total > 1" bad="n > 1"}', ['1: a']],
    [':value[t] :value[r.p]', ['1: t', '1: r']],
    ['$x = {{n}} + {{total}}$', ['1: a']],
    ['$$\n{{total | fixed:1}}\n$$', ['1: a']],
    [':mark[:value[total]]{color=red}', ['1: a']],
    ['**:value[total]** and :value[broken +]', ['1: a']],
    [':meter[M]{value=total min=0 max=9}', ['1: a']],
    // Strange, but what is inside the name of an :input is still content.
    [':input[n :value[total]]', ['1: a']],
    ['::meter[M]{value=total}\n\n::grid[G]{total=9 filled=total}\n\n::circle[C]{r=total}\n\n::rect[R]{width=n height=total}', ['1: a', '3: a', '5: a', '7: a']],
  ])('reads the values that it shows: %s', (content, expected) => {
    expect(lines(content)).toEqual(expected);
  });

  it.each([
    [':edit[E]{input=t} :edit[E]{input=n}', ['1: t']],
    ['::edit[E]{input=t}', ['1: t']],
    [':::select[S {{total}}]{input=t}\n::option[x]{value=x}\n:::', ['1: t']],
    [':::radio[S]{input=a}\n::option[x]{value=x}\n:::', []],
    [':::checkbox[S {{t}}]{input=a}\n::option[One {{t}}]{value=1}\n:::', ['1: a']],
    [':::select[S]{input=a multiple}\n::option[One]{value=1}\n:::', ['1: a']],
    [':::checkbox[S]{input=n}\n:::', []],
    [':slider[L {{total}}]{input=n} ::slider[L]{input=t}', []],
  ])('reads the inputs of its controls, but not their constant labels: %s', (content, expected) => {
    expect(lines(content)).toEqual(expected);
  });

  it.each([
    [':::when[total > 1]\n:value[total]\n:::', ['1: a', '2: a']],
    [':::when[n > 1]\n:value[total]\n:::', ['2: a']],
    [':::note[T :value[total]]\n:value[total]\n:::', ['1: a', '2: a']],
    [':::details[T {{total}}]\n:value[total]\n:::', ['2: a']],
    // The source of what nobody knows is shown as text.
    [':::other[T :value[total]]\n:value[total]\n:::', []],
    [':other[:value[total]]', []],
    ['::other[:value[total]]\n\n::radio[:value[total]]{input=t}', []],
    ['::choice[A :value[total]]', ['1: a']],
    ['::quiz-submit[Check :value[total]]', ['1: a']],
  ])('follows what each container and label shows: %s', (content, expected) => {
    expect(lines(content)).toEqual(expected);
  });

  it.each([
    [block('pie', '', '::slice[A]{value=total}', '::slice[B {{total}} :value[t]]{value=n show="total > 1"}'), ['2: a', '3: a', '3: a', '3: t']],
    [block('bars', '', '::bar[A :value[total]]{value=n}', '::segment[B]{value=total}'), ['2: a', '3: a']],
    [block('line', 'rows=rows limit=3', '::series[A {{total}}]{value=row.value show="total > 1"}'), ['1: a', '2: a', '2: a']],
    [block('numberline', 'min=0 max=9', '::point[P {{total}}]{value=total}', '::range[R]{from=n to=total}'), ['2: a', '3: a']],
    [block('flow', '', '::node[N {{total}}]{id=a active=\'t == "x"\'}', '::edge[E {{n}}]{from=a to=b active="total > 1"}'), ['2: t', '2: a', '3: a']],
    // A pie makes no rows, so its slices are read as written, and their labels as ordinary content: {{total}} is text there.
    [block('pie', 'from=start', '::slice[A {{total}} :value[t]]{value=total}'), ['2: a', '2: t']],
    // An item outside its chart is unknown, so its source is shown.
    ['::slice[A]{value=total}\n\n::series[A :value[total]]{show=total}\n\n::node[A {{total}}]{active=total}', []],
  ])('reads the items of charts: %s', (content, expected) => {
    expect(lines(content)).toEqual(expected);
  });

  it('reads the live title of a chart, but not the constant one of a table', () => {
    expect(lines(':::pie[Sum {{total}}, {{t}} and :value[r.p]]\n::slice[A]{value=n}\n:::')).toEqual(['1: a', '1: t', '1: r']);
    expect(lines(':::table[Sum {{total}} and :value[total]]{}\n::col[A]{value=n}\n:::')).toEqual([]);
  });
});

describe('a chart label', () => {
  const slice = (label: string) => lines(block('pie', '', `::slice[${label}]{value=n}`));
  it.each([
    ['{{n}} :value[total]', 1], ['{{total | int}} {{total}}', 2], ['\\{{total}}', 0],
    // One wrong placeholder makes the whole label literal.
    ['{{n}} {{ :value[total]', 0], ['{{ }total{ }} :value[total]', 0], ['{{missing}} {{total}}', 0], ['{{total | nope}} :value[total]', 0], ['{{t | int}} :value[total]', 0],
    // A :value with its own mistake isn't read, but the others are.
    [':value[total]{zzz=1} :value[total]', 1], [':value[total]{format=nope} :value[total]{format=int}', 1], [':value[t]{format=int} :value[missing] :value[t]', 1],
  ])('%s', (label, count) => {
    expect(slice(label)).toHaveLength(count);
  });

  it('has a problem at its :value, and that of a placeholder at the chart or item', () => {
    expect(places(block('pie', '', '::slice[A {{total}} :value[t]]{value=n}'))).toEqual([{ line: 2, column: 1, input: 'a' }, { line: 2, column: 21, input: 't' }]);
    expect(places(':::pie[A {{total}} :value[t]]\n::slice[A]{value=n}\n:::')).toEqual([{ line: 1, column: 1, input: 'a' }, { line: 1, column: 20, input: 't' }]);
  });

  it('is not read past the limits on its length and placeholders', () => {
    const limits = { maxSourceLength: 20, maxDefinitions: 100, maxSteps: 10_000, maxDepth: 50 };
    const chart = (label: string) => block('pie', '', `::slice[${label}]{value=n}`);
    expect(lines(chart('{{total}}'), limits)).toHaveLength(1);
    expect(lines(chart(`{{total}} ${'long '.repeat(5)}`), limits)).toEqual([]);
    expect(slice('{{1}}'.repeat(255) + ':value[total]')).toHaveLength(1);
    expect(slice('{{1}}'.repeat(256) + ':value[total]')).toEqual([]);
  });

  it('gives the bindings of several texts together', () => {
    expect(labelBindings(['a {{x}} b', '{{ y | int }}'], 2)?.map(b => b.expression)).toEqual(['x', 'y']);
    expect(labelBindings(['plain'], 0)).toEqual([]);
    expect(labelBindings(['{{x}}', '{{y}}'], 1)).toBeUndefined();
    expect(labelBindings(['{{x}}', '{{y'], 9)).toBeUndefined();
  });
});

it('reads at most four short placeholders in a flowchart label', () => {
  const node = (label: string) => lines(block('flow', '', `::node[${label}]{id=a}`));
  expect(node('{{total}}{{n}}{{n}}{{n}}')).toEqual(['2: a']);
  expect(node('{{total}}{{n}}{{n}}{{n}}{{n}}')).toEqual([]);
  expect(node(`{{total}} ${'x'.repeat(70)}`)).toEqual(['2: a']);
  expect(node(`{{total}} ${'x'.repeat(71)}`)).toEqual([]);
  expect(node('{{total}} {{missing}}')).toEqual([]);
});

describe('generated rows', () => {
  const good = 'from=start next="{ year: row.year + 1, value: n, picked: 0 }"';
  it.each([
    // What the rows read is reported once, at the container.
    ['table', 'rows=rows', ['::col[A]{value=row.picked}', '::col[B]{value=total}'], ['1: a']],
    ['table', `${good} until="row.value > total"`, ['::col[A]{value=total}'], ['1: a']],
    ['table', good, ['::col[A {{total}}]{value=row.year}', '::col[B]{value=total good="total > 1" bad="row.year > 1"}'], ['3: a', '3: a']],
    ['table', `${good} sortBy=total`, ['::col[A]{value=row.year}'], ['1: a']],
    ['table', `${good} sortBy="n +" until=""`, ['::col[A]{value=total}'], []],
    ['bars', good, ['::bar[A {{row.year}} {{total}}]{value=row.value show="total > 1"}', '::segment[S]{value=total}'], ['2: a', '2: a', '3: a']],
    ['bars', good, ['::bar[A {{total}} {{]{value=row.value}'], []],
    ['bars', good, ['::bar[A {{missing}} {{total}}]{value="total +"}'], []],
    ['line', `${good} x=total`, ['::series[S]{value=row.value}', '::series[S]{value=total}'], ['1: a', '3: a']],
    ['line', 'from=1 next="row + total"', ['::series[S]{value=row}'], ['1: a']],
    // Attributes that the container itself refuses.
    ['table', 'from=start', ['::col[A]{value=total}'], []],
    ['table', 'rows=""', ['::col[A]{value=total}'], []],
    ['table', `${good} rows=rows`, ['::col[A]{value=total}'], []],
    ['table', 'from="" rows=rows', ['::col[A]{value=total}'], []],
    ['table', 'from=start next="missing"', ['::col[A]{value=total}'], []],
    ['table', good, ['::row[A]{value=total}', 'text :value[total]'], ['3: a']],
  ])('%s{%s} %j', (name, attrs, children, expected) => {
    expect(lines(block(name, attrs, ...children))).toEqual(expected);
  });
});
