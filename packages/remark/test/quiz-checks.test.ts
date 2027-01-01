import { createSession, parse } from '@vchernoy/calc';
import type { Root } from 'mdast';
import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { indexDocument } from '../src/document-index.js';
import { createReporter } from '../src/document-report.js';
import { createProcessor } from '../src/index.js';
import { labelSource, sourceOf } from '../src/plugin-helpers.js';
import { listInputs } from '../src/program-inputs.js';
import { checkQuizAnswers } from '../src/quiz-answers.js';
import { bindQuizSeeds, createQuizInputProblem } from '../src/quiz-inputs.js';
import { captureQuizManifest } from '../src/quiz-manifest.js';
import { publishQuiz } from '../src/quiz-publish.js';
import { renderQuizNodes } from '../src/quiz-render.js';

const CALC = `input n = 1 in 0..10
input seed = 1 in 0..10
input listed = 1 in [1, 2]
input broken = oops
input a = [1, 2]
input t = "x" in ["x", "y"]
input r = { p: 1 }
total = sum(a)
name = if(t == "x", 1, 2)
field = r.p + n`;

function setup(source: string) {
  const file = new VFile(source);
  const tree: Root = createProcessor().parse(source);
  const program = parse([{ id: 'c', text: CALC }]);
  const inputs = listInputs(program);
  const messages = () => file.messages.map(m => `${m.line} ${m.ruleId}: ${m.reason}`);
  return {
    file, tree, program, inputs, messages, index: indexDocument(tree), session: createSession(program),
    inputProblem: createQuizInputProblem(program, inputs), report: createReporter(file),
  };
}

it('lets a quiz read numbers only, also through definitions', () => {
  const { inputProblem } = setup('');
  const problem = (...names: string[]) => inputProblem(new Set(names));
  expect(problem()).toBeUndefined();
  expect(problem('n', 'seed')).toBeUndefined();
  expect(problem('n', 'total')).toBe('quizzes can\'t read the array input "a" yet');
  expect(problem('name')).toBe('quizzes can\'t read the string input "t" yet');
  expect(problem('field')).toBe('quizzes can\'t read the record input "r" yet');
});

describe('quiz seeds', () => {
  const seeds = (...names: string[]) => {
    const s = setup(names.map(name => `::quiz-submit[Check]{${name}}`).join('\n\n') + '\n\n:edit{input=seed} :edit{input=n}');
    return { found: [...bindQuizSeeds({ ...s, submits: s.index.submits, controls: s.index.controls })], messages: s.messages() };
  };
  it('are the numeric inputs that groups name, each in one group', () => {
    expect(seeds('', 'start=Go')).toEqual({ found: [], messages: [] });
    expect(seeds('seed=seed', 'seed=n', 'seed=n')).toEqual({
      found: ['seed', 'n'],
      messages: ['5 error: each quiz group must use its own seed input', '7 error: quiz seed inputs cannot have reader-editable controls', '7 error: quiz seed inputs cannot have reader-editable controls'],
    });
  });
  it.each(['seed=a', 'seed=total', 'seed=nope', 'seed', 'seed=""'])('can\'t be %s', attribute => {
    expect(seeds(attribute)).toEqual({ found: [], messages: ['1 error: quiz seed must name a declared calc input'] });
  });
  it('can\'t be a list of values, and add nothing to the error of a broken declaration', () => {
    expect(seeds('seed=listed')).toEqual({ found: [], messages: ['1 error: a quiz seed input can\'t have a finite domain yet; declare a range, such as in 0..20'] });
    expect(seeds('seed=broken')).toEqual({ found: [], messages: [] });
  });
});

describe('quiz answers', () => {
  const check = (answer: string) => {
    const s = setup(answer);
    checkQuizAnswers(s.index.answers, s);
    return s.messages();
  };
  it.each([':answer[n * 2]', ':answer[1]{tolerance=0}', ':answer[1]{tolerance=1e-3 relative}', ':answer[1]{relative=true}', ':answer[1]{relative=false}'])('accept %s', answer => {
    expect(check(answer)).toEqual([]);
  });
  it.each(['tolerance', 'tolerance=""', 'tolerance=-1', 'tolerance=x', 'tolerance=Infinity'])('refuse %s', attribute => {
    expect(check(`:answer[1]{${attribute}}`)).toEqual(['1 error: quiz answer tolerance must be a finite nonnegative number']);
  });
  it('report each answer\'s problems in order: attributes, expression, inputs', () => {
    expect(check(':answer[1]\n\n:answer[total]{relative=maybe tolerance=-1}\n\n:answer[nope]')).toEqual([
      '3 error: quiz answer tolerance must be a finite nonnegative number',
      '3 error: quiz answer relative must be a boolean flag (true or false)',
      '3 error: quiz answer: quizzes can\'t read the array input "a" yet',
      '5 error: quiz answer: unknown name "nope"',
    ]);
  });
});

describe('publishing a quiz', () => {
  const question = (answer = '1', attrs = '') => `:::question{type=number${attrs}}\n:answer[${answer}]\n:::`;
  const group = (when: string, attrs = '') => `:::::when[${when}]\n${question('1', attrs)}\n\n${question('1', attrs)}\n\n::quiz-submit[Check]\n:::::`;
  const publish = (source: string, hasErrors?: () => boolean) => {
    const s = setup(source);
    const quiz = captureQuizManifest(s.tree, node => labelSource(node as never, s.file));
    const manifest = publishQuiz(quiz, { ...s, hasErrors: hasErrors ?? (() => s.file.messages.some(m => m.ruleId !== 'warning')) });
    return { ...s, quiz, manifest, messages: s.messages() };
  };

  it('gives the captured manifest if nothing is wrong', () => {
    const { quiz, manifest, messages } = publish(group('n > 1'));
    expect(messages).toEqual([]);
    expect(manifest).toBe('manifest' in quiz && quiz.manifest);
  });

  it('checks nothing in a document that already has an error', () => {
    const { manifest, messages } = publish(group('nope'), () => true);
    expect([manifest, messages]).toEqual([undefined, []]);
  });

  it('checks each condition once, at its first place', () => {
    const { manifest, messages } = publish([group('total > 1'), group('total > 1'), group('nope')].join('\n\n'));
    expect(manifest).toBeUndefined();
    expect(messages).toEqual(['1 error: quiz condition: quizzes can\'t read the array input "a" yet', '25 error: quiz condition: unknown name "nope"']);
  });

  it('refuses points that add up to infinity', () => {
    const { manifest, messages } = publish(group('1', ' points=1e308'));
    expect([manifest, messages]).toEqual([undefined, ['10 error: quiz group point totals must remain finite']]);
  });

  it('reports a quiz that could not be captured', () => {
    const s = setup('');
    expect(publishQuiz({ problem: 'too long', source: { line: 3, column: 1 } }, { ...s, hasErrors: () => false })).toBeUndefined();
    expect(s.messages()).toEqual(['3 error: too long']);
  });

  const restore = (s: { file: VFile }) => (node: Parameters<typeof sourceOf>[0], parent: { children: unknown[] }, index: number) => {
    parent.children.splice(index, 1, { type: 'text', value: sourceOf(node, s.file) });
    return index + 1;
  };
  it('renders the directives of a published quiz as controls, and the others as their source', () => {
    const tags = (s: ReturnType<typeof publish>) => ('nodes' in s.quiz ? s.quiz.nodes : new Map());
    const published = publish(`${question('42')}\n\n::quiz-submit[Check]\n\ntext`);
    renderQuizNodes(published.tree, tags(published), true, restore(published));
    expect(published.index.answers[0]!.data).toMatchObject({ hName: 'input', hProperties: { dataActiveAnswer: 'question-1' }, hChildren: [] });
    expect(published.tree.children.map(node => node.data?.hName)).toEqual(['fieldset', 'div', undefined]);

    const refused = publish(`${question('42')}\n\n::quiz-submit[Check]\n\ntext`);
    renderQuizNodes(refused.tree, tags(refused), false, restore(refused));
    expect(refused.tree.children.slice(0, 2)).toEqual([{ type: 'text', value: question('42') }, { type: 'text', value: '::quiz-submit[Check]' }]);
  });
});
