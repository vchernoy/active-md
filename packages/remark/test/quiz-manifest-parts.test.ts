import { DEFAULT_LIMITS } from '@vchernoy/calc';
import type { Root } from 'mdast';
import { describe, expect, it } from 'vitest';
import { createQuizBudget } from '../src/quiz-budget.js';
import { conditionsOf, enterWhen, type QuizWhen } from '../src/quiz-conditions.js';
import { createQuizDraft } from '../src/quiz-draft.js';
import type { QuizNode } from '../src/quiz-forms.js';
import { captureQuizManifest, type QuizSource } from '../src/quiz-manifest.js';
import { createQuestionEntry } from '../src/quiz-question-entry.js';

type Attributes = NonNullable<QuizNode['attributes']>;
const FORM = { text: 'textDirective', leaf: 'leafDirective', container: 'containerDirective' } as const;
let line = 0;
/** Each node is on a line of its own, and its name is its label. */
const node = (form: keyof typeof FORM, name: string, attributes: Attributes | null = {}, children: readonly QuizNode[] = []): QuizNode => {
  const place = { line: ++line, column: 2, offset: 0 };
  return { type: FORM[form], name, attributes, children, position: { start: place, end: place } };
};
const label = (at: QuizNode): string => at.children?.map(child => (child as { value?: string }).value ?? '').join('') ?? '';
const words = (text: string): QuizNode[] => [{ type: 'text', value: text } as QuizNode];
const title = (text: string): QuizNode => ({ type: 'paragraph', data: { directiveLabel: true }, children: words(text) }) as QuizNode;
const answer = (text: string, attributes?: Attributes) => node('text', 'answer', attributes, words(text));
const choice = (text: string, attributes?: Attributes) => node('leaf', 'choice', attributes, words(text));
const question = (attributes: Attributes | null, ...children: QuizNode[]) => node('container', 'question', attributes, children);
const when = (condition: string, ...children: QuizNode[]) => node('container', 'when', {}, [title(condition), ...children]);
const submit = (attributes?: Attributes) => node('leaf', 'quiz-submit', attributes);
const HERE: QuizSource = { line: 7, column: 3 };
const { maxDefinitions, maxSourceLength } = DEFAULT_LIMITS;

describe('the budget of a quiz', () => {
  const times = (count: number, use: () => unknown) => { for (let i = 0; i < count; i++) use(); };

  it('numbers the questions, up to a limit', () => {
    const budget = createQuizBudget();
    expect([budget.question(), budget.question()]).toEqual([1, 2]);
    times(maxDefinitions - 2, budget.question);
    expect(() => budget.question()).toThrow('quiz manifest exceeds the question limit');
  });

  it('counts the choices apart from the questions', () => {
    const budget = createQuizBudget();
    times(maxDefinitions, budget.question);
    times(maxDefinitions, budget.choice);
    expect(() => budget.choice()).toThrow('quiz manifest exceeds the choice limit');
  });

  it('counts all texts together, and gives each back', () => {
    const budget = createQuizBudget();
    expect([budget.text('ab'), budget.text('')]).toEqual(['ab', '']);
    budget.text('x'.repeat(maxSourceLength - 2));
    expect(budget.text('')).toBe('');
    expect(() => budget.text('x')).toThrow('quiz manifest exceeds the text budget');
  });

  it('limits what the manifest takes as JSON', () => {
    const manifest = (size: number) => ({ version: 1 as const, groups: [{ id: 'x'.repeat(size), source: HERE, conditions: [], questions: [] }] });
    const room = maxSourceLength - JSON.stringify(manifest(0)).length;
    expect(() => createQuizBudget().whole(manifest(room))).not.toThrow();
    expect(() => createQuizBudget().whole(manifest(room + 1))).toThrow('quiz manifest exceeds the serialized budget');
  });
});

describe('the conditions around a quiz', () => {
  const nest = (count: number, read = label): QuizWhen => {
    let block: QuizWhen | undefined;
    for (let depth = 1; depth <= count; depth++) block = enterWhen(when(` c${depth} `), { line: depth, column: 1 }, block, read);
    return block!;
  };

  it('are those of each block from the outside in, as written', () => {
    expect(conditionsOf(undefined)).toEqual([]);
    expect(conditionsOf(nest(3))).toEqual([1, 2, 3].map(depth => ({ expression: `c${depth}`, source: { line: depth, column: 1 } })));
  });

  it('are blank for a block without a label', () => {
    for (const children of [[], [{ type: 'paragraph', children: words('text') }], [{ ...title('x'), type: 'heading' }]]) {
      expect(conditionsOf(enterWhen(node('container', 'when', {}, children), HERE, undefined, label))).toEqual([{ expression: '', source: HERE }]);
    }
  });

  it('are at most 8, and a deeper block keeps nothing', () => {
    expect(conditionsOf(nest(8))).toHaveLength(8);
    const read: string[] = [];
    const deep = nest(10, at => { read.push(label(at)); return ''; });
    expect(read).toHaveLength(8);
    expect([deep.depth, deep.outer, deep.expression]).toEqual([10, undefined, '']);
    for (const count of [9, 10]) expect(() => conditionsOf(nest(count))).toThrow('quiz manifest exceeds the condition depth limit');
  });
});

describe('the entry of a question', () => {
  const entry = (attributes: Attributes | null) => createQuestionEntry(question(attributes), 'question-1', HERE);
  const base = { id: 'question-1', source: HERE, points: 1 }, operation = expect.any(Function);

  it('takes a number unless its type says that it has choices', () => {
    for (const attributes of [{ type: 'number' }, { type: 'text' }, { type: null }, {}, null]) {
      expect(entry(attributes)).toEqual({ question: { ...base, type: 'number', expected: '', tolerance: 0, relative: false }, setAnswer: operation });
    }
    for (const type of ['single', 'multiple']) expect(entry({ type })).toEqual({ question: { ...base, type, choices: [] }, addChoice: operation });
  });

  it('has its fields in the order of the manifest', () => {
    expect([Object.keys(entry({ type: 'number' }).question), Object.keys(entry({ type: 'single' }).question)]).toEqual([
      ['id', 'points', 'source', 'type', 'expected', 'tolerance', 'relative'], ['id', 'points', 'source', 'type', 'choices']]);
  });

  it('has the points of the question, or else those of its answer', () => {
    const points = (own: Attributes, answered: Attributes) => {
      const found = entry(own);
      found.setAnswer!(answer('4', answered), '4');
      return found.question.points;
    };
    expect([points({}, {}), points({ points: '2' }, {}), points({}, { points: '3' }), points({ points: '2' }, { points: '3' }), points({ points: '0' }, { points: '3' })]).toEqual([1, 2, 3, 2, 0]);
    expect(entry({ type: 'single', points: '2.5' }).question.points).toBe(2.5);
  });

  it('takes the last answer, with what it says about the tolerance', () => {
    const found = entry({});
    found.setAnswer!(answer('', { tolerance: '0.5', relative: '', points: '3' }), 'n * 2');
    expect(found.question).toMatchObject({ expected: 'n * 2', tolerance: 0.5, relative: true, points: 3 });
    found.setAnswer!(answer(''), '4');
    expect(found.question).toMatchObject({ expected: '4', tolerance: 0, relative: false, points: 3 });
  });

  it('numbers its choices', () => {
    const found = entry({ type: 'multiple' });
    expect([found.addChoice!(choice('', { correct: '' }), '**A**', { line: 8, column: 1 }), found.addChoice!(choice(''), 'B', { line: 9, column: 1 })]).toEqual(['choice-1', 'choice-2']);
    expect(found.question).toMatchObject({ choices: [{ id: 'choice-1', labelSource: '**A**', correct: true, source: { line: 8, column: 1 } }, { id: 'choice-2', labelSource: 'B', correct: false, source: { line: 9, column: 1 } }] });
  });

  it('has a flag that is set by its name or by true', () => {
    const flags = (value: string | null | undefined) => {
      const attributes = value === undefined ? {} : { relative: value, correct: value };
      const [first, second] = [entry({}), entry({ type: 'single' })];
      first.setAnswer!(answer('', attributes), '');
      second.addChoice!(choice('', attributes), '', HERE);
      return [(first.question as { relative: boolean }).relative, (second.question as { choices: { correct: boolean }[] }).choices[0]!.correct];
    };
    for (const value of ['', null, 'true']) expect(flags(value)).toEqual([true, true]);
    for (const value of [undefined, 'false', 'yes', 'TRUE']) expect(flags(value)).toEqual([false, false]);
  });
});

describe('the manifest in the making', () => {
  it('has a group for each submit that has questions before it', () => {
    const draft = createQuizDraft(label);
    const [first, second, nested, third] = [question({}), question({}), question({}), question({})], [early, end, again, last] = [submit(), submit({ seed: 's' }), submit(), submit({ seed: null })];
    draft.submit(early, HERE, undefined);
    draft.openQuestion(first, HERE, false);
    draft.openQuestion(second, HERE, false);
    draft.openQuestion(nested, HERE, true);
    draft.submit(end, { line: 9, column: 1 }, enterWhen(when('n > 1'), HERE, undefined, label));
    draft.submit(again, HERE, undefined);
    draft.openQuestion(third, HERE, false);
    draft.submit(last, HERE, undefined);
    const { manifest, nodes } = draft.finish();
    expect(manifest.groups.map(({ questions, ...group }) => ({ ...group, questions: questions.map(q => q.id) }))).toEqual([
      { id: 'quiz-1', source: { line: 9, column: 1 }, conditions: [{ expression: 'n > 1', source: HERE }], seed: 's', questions: ['question-1', 'question-2'] },
      { id: 'quiz-2', source: HERE, conditions: [], questions: ['question-4'] },
    ]);
    expect([...nodes]).toEqual([
      [first, { kind: 'question', questionId: 'question-1', number: 1, type: 'number' }], [second, { kind: 'question', questionId: 'question-2', number: 2, type: 'number' }],
      [nested, { kind: 'question', questionId: 'question-3', number: 3, type: 'number' }], [end, { kind: 'submit', groupId: 'quiz-1' }],
      [third, { kind: 'question', questionId: 'question-4', number: 4, type: 'number' }], [last, { kind: 'submit', groupId: 'quiz-2' }],
    ]);
  });

  it('has a control only in a question of its type', () => {
    const draft = createQuizDraft(label);
    const number = draft.openQuestion(question({ type: 'number' }), HERE, false), single = draft.openQuestion(question({ type: 'single' }), HERE, false);
    const [right, wrong, stray] = [answer(' 4 '), answer('5'), answer('6')], [picked, refused, lost] = [choice(' A '), choice('B'), choice('C')];
    draft.addAnswer(right, number); draft.addAnswer(wrong, single); draft.addAnswer(stray, undefined);
    draft.addChoice(picked, HERE, single); draft.addChoice(refused, HERE, number); draft.addChoice(lost, HERE, undefined);
    expect(number.question).toMatchObject({ expected: '4' });
    expect(single.question).toMatchObject({ choices: [{ id: 'choice-1', labelSource: ' A ', source: HERE }] });
    expect([...draft.finish().nodes].slice(2)).toEqual([
      [right, { kind: 'answer', questionId: 'question-1' }], [picked, { kind: 'choice', questionId: 'question-2', choiceId: 'choice-1', type: 'single' }]]);
  });

  it('counts every text that it has: answers, choices, conditions and seeds', () => {
    const fill = (rest: number) => {
      const draft = createQuizDraft(label);
      draft.addAnswer(answer('1234'), draft.openQuestion(question({}), HERE, false));
      draft.addChoice(choice('x'.repeat(rest)), HERE, draft.openQuestion(question({ type: 'single' }), HERE, false));
      draft.submit(submit({ seed: 'seed' }), HERE, enterWhen(when('n'), HERE, enterWhen(when('m'), HERE, undefined, label), label));
    };
    const room = maxSourceLength - '1234seednm'.length;
    expect(() => fill(room)).not.toThrow();
    expect(() => fill(room + 1)).toThrow('quiz manifest exceeds the text budget');
  });

  it('counts a choice before its label', () => {
    const draft = createQuizDraft(label), entry = draft.openQuestion(question({ type: 'single' }), HERE, false);
    for (let i = 0; i < maxDefinitions; i++) draft.addChoice(choice(''), HERE, entry);
    expect(() => draft.addChoice(choice('x'.repeat(maxSourceLength + 1)), HERE, entry)).toThrow('quiz manifest exceeds the choice limit');
  });
});

describe('the capture of a document', () => {
  const capture = (...children: QuizNode[]) => captureQuizManifest({ type: 'root', children } as unknown as Root, label);
  const groups = (...children: QuizNode[]) => {
    const captured = capture(...children);
    return 'problem' in captured ? captured : captured.manifest.groups.map(group => [group.conditions.map(c => c.expression).join(' & '), ...group.questions.map(q => q.id)]);
  };

  it('knows the blocks around each submit, and the question around each control', () => {
    expect(groups(when('a', question({}), when('b', question({}), submit()), question({}), submit()), question({}), submit())).toEqual([['a & b', 'question-1', 'question-2'], ['a', 'question-3'], ['', 'question-4']]);
    const inner = answer('1'), outer = answer('2'), stray = answer('3');
    const captured = capture(question({}, when('a', inner)), stray, question({}, outer), submit());
    expect('nodes' in captured && [inner, outer, stray].map(at => captured.nodes.get(at))).toEqual([{ kind: 'answer', questionId: 'question-1' }, { kind: 'answer', questionId: 'question-2' }, undefined]);
  });

  it('gives a nested question its own controls, and no place in a group', () => {
    const nested = question({ type: 'single' }, choice('B'));
    const captured = capture(question({}, nested, answer('1')), submit());
    expect(captured).toMatchObject({ manifest: { groups: [{ questions: [{ id: 'question-1', expected: '1' }] }] } });
    expect('nodes' in captured && captured.nodes.get(nested.children![0]!)).toEqual({ kind: 'choice', questionId: 'question-2', choiceId: 'choice-1', type: 'single' });
  });

  it('leaves out a submit in a question, and directives in a wrong form or with other names', () => {
    expect(groups(question({}, submit()), submit())).toEqual([['', 'question-1']]);
    expect(groups(node('leaf', 'question'), question({}), node('text', 'quiz-submit'), node('container', 'note', {}, [submit()]))).toEqual([['', 'question-1']]);
    expect(groups(node('leaf', 'when', {}, [title('a'), question({}), submit()]))).toEqual([['', 'question-1']]);
  });

  it('says where a limit was passed, or where the document ends', () => {
    const long = answer('x'.repeat(maxSourceLength + 1)), last = node('leaf', 'other');
    expect(capture(question({}, long), last)).toEqual({ problem: 'quiz manifest exceeds the text budget', source: { line: long.position!.start.line, column: 2 } });
    expect(capture(question({}, answer('"'.repeat(maxSourceLength / 2 + 1))), submit(), last)).toEqual({ problem: 'quiz manifest exceeds the serialized budget', source: { line: last.position!.start.line, column: 2 } });
    const { position: _, ...unplaced } = long;
    expect(capture(question({}, unplaced))).toEqual({ problem: 'quiz manifest exceeds the text budget', source: { line: 1, column: 1 } });
  });

  it('is a problem with whatever it fails on', () => {
    const failing = (thrown: unknown) => captureQuizManifest({ type: 'root', children: [question({}, answer('1'))] } as unknown as Root, () => { throw thrown; });
    expect([failing(new TypeError('no label')), failing('text')]).toMatchObject([{ problem: 'no label' }, { problem: 'quiz manifest capture failed' }]);
  });

  it('can be of a tree deeper than calls can go', () => {
    let tree = question({});
    for (let depth = 0; depth < 50_000; depth++) tree = when('1', tree);
    expect(groups(tree, submit())).toEqual([['', 'question-1']]);
  });
});
