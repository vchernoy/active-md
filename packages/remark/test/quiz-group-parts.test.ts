import type { Root } from 'mdast';
import { describe, expect, it } from 'vitest';
import { quizDirective, type QuizNode } from '../src/quiz-forms.js';
import { validateQuizGroups } from '../src/quiz-groups.js';
import { createOpenGroup } from '../src/quiz-open-group.js';
import { createQuestionTally } from '../src/quiz-question-tally.js';
import { walkWithConditions, type WhenChain } from '../src/quiz-walk.js';

type Attributes = NonNullable<QuizNode['attributes']>;
const FORM = { text: 'textDirective', leaf: 'leafDirective', container: 'containerDirective' } as const;
const node = (form: keyof typeof FORM, name: string, attributes?: Attributes | null, children?: readonly QuizNode[]): QuizNode =>
  ({ type: FORM[form], name, ...(attributes === undefined ? {} : { attributes }), ...(children ? { children } : {}) });
const when = (...children: QuizNode[]) => node('container', 'when', {}, children);
const question = (attributes: Attributes, ...children: QuizNode[]) => node('container', 'question', attributes, children);
const answer = (attributes?: Attributes | null) => node('text', 'answer', attributes);
const choice = (attributes?: Attributes | null) => node('leaf', 'choice', attributes);
const submit = () => node('leaf', 'quiz-submit');

/** Collects what a part reports. */
function problems() {
  const found: { node: QuizNode; message: string }[] = [];
  return { found, fail: (at: QuizNode, message: string) => { found.push({ node: at, message }); }, messages: () => found.map(problem => problem.message) };
}
const validate = (...children: QuizNode[]) => validateQuizGroups({ type: 'root', children } as unknown as Root);

describe('a quiz directive', () => {
  it('has one form', () => {
    const forms = ['text', 'leaf', 'container'] as const;
    const wrong = (name: string) => forms.map(form => quizDirective(node(form, name))?.problem);
    expect(wrong('question')).toEqual(['quiz question must use a :::question container', 'quiz question must use a :::question container', undefined]);
    expect(wrong('quiz-submit')).toEqual(['quiz-submit must use a ::quiz-submit leaf directive', undefined, 'quiz-submit must use a ::quiz-submit leaf directive']);
    expect(wrong('answer')).toEqual([undefined, 'quiz answer must use a :answer text directive', 'quiz answer must use a :answer text directive']);
    expect(wrong('choice')).toEqual(['quiz choice must use a ::choice leaf directive', undefined, 'quiz choice must use a ::choice leaf directive']);
    for (const name of ['question', 'quiz-submit', 'answer', 'choice']) expect(quizDirective(node('leaf', name))?.name).toBe(name);
  });

  it('is no other node, also not one with the name of a property of objects', () => {
    for (const name of ['when', 'Question', 'constructor', '__proto__', 'toString']) expect(quizDirective(node('container', name))).toBeUndefined();
    for (const other of [{ type: 'text' }, { type: 'leafDirective' }, { type: 'paragraph', name: 'answer' }, { type: 'mdxJsxFlowElement', name: 'question' }]) {
      expect(quizDirective(other)).toBeUndefined();
    }
  });
});

describe('the walk of a document', () => {
  const chains = (root: QuizNode) => {
    const seen = new Map<QuizNode, WhenChain>();
    walkWithConditions(root, (at, whens) => { seen.set(at, whens); return undefined; });
    return seen;
  };

  it('goes in source order and gives the children what their parent returned', () => {
    const tree = { type: 'a', children: [{ type: 'b', children: [{ type: 'c' }, { type: 'd' }] }, { type: 'e' }] };
    const visits: string[] = [];
    walkWithConditions<string>(tree, (at, _whens, inside) => { visits.push(`${at.type} in ${inside}`); return at.type === 'd' ? undefined : at.type; });
    expect(visits).toEqual(['a in undefined', 'b in a', 'c in b', 'd in b', 'e in a']);
  });

  it('says whether two nodes have the same :::when blocks around them', () => {
    const [top, first, deep, second, other, last] = Array.from({ length: 6 }, () => answer()) as [QuizNode, QuizNode, QuizNode, QuizNode, QuizNode, QuizNode];
    const seen = chains({ type: 'root', children: [top, when({ type: 'paragraph', children: [first] }, when(deep), second), when(other), last] });
    expect(seen.get(top)).toBe(seen.get(last));
    expect(seen.get(first)).toBe(seen.get(second));
    expect(new Set([top, first, deep, other].map(at => seen.get(at))).size).toBe(4);
  });

  it('knows a block by its type and its name', () => {
    const inside = answer(), around = answer();
    for (const other of [node('leaf', 'when', {}, [inside]), node('container', 'note', {}, [inside]), { type: 'paragraph', name: 'when', children: [inside] }]) {
      const seen = chains({ type: 'root', children: [around, other] });
      expect(seen.get(inside)).toBe(seen.get(around));
    }
  });

  it('can go deeper than calls can', () => {
    let tree: QuizNode = answer();
    for (let depth = 0; depth < 100_000; depth++) tree = when(tree);
    expect(new Set(chains(tree).values()).size).toBe(100_000);
  });
});

describe('the tally of a question', () => {
  const check = (attributes: Attributes | null | undefined, controls: readonly QuizNode[] = []) => {
    const { fail, messages } = problems();
    const tally = createQuestionTally(node('container', 'question', attributes), {}, fail);
    for (const control of controls) tally[control.name === 'answer' ? 'addAnswer' : 'addChoice'](control);
    tally.check();
    return messages();
  };
  const ONE_ANSWER = 'numeric quiz question must contain exactly one :answer control';
  const NO_CHOICES = 'numeric quiz question cannot contain ::choice controls';
  const SOME_CHOICE = 'choice quiz question must contain at least one ::choice control';
  const SOME_CORRECT = 'choice quiz question must mark at least one choice correct';
  const NO_ANSWERS = 'choice quiz question cannot contain :answer controls';
  const POINTS = 'quiz question points must be a finite nonnegative number';
  const POINTS_ONCE = 'quiz question points must be declared only once';
  const BOOLEAN = 'quiz choice correct must be a boolean flag (true or false)';
  const CHOICE_POINTS = 'quiz points belong on the question, not an individual choice';

  it('checks the controls that the type needs', () => {
    expect(check({ type: 'number' }, [answer()])).toEqual([]);
    expect(check({ type: 'number' })).toEqual([ONE_ANSWER]);
    expect(check({ type: 'number' }, [answer(), choice(), answer()])).toEqual([ONE_ANSWER, NO_CHOICES]);
    expect(check({ type: 'single' }, [choice(), choice({ correct: '' })])).toEqual([]);
    expect(check({ type: 'single' }, [choice(), answer()])).toEqual([SOME_CORRECT, NO_ANSWERS]);
    expect(check({ type: 'single' })).toEqual([SOME_CHOICE]);
    expect(check({ type: 'multiple' }, [choice()])).toEqual([]);
    expect(check({ type: 'multiple' }, [answer()])).toEqual([SOME_CHOICE, NO_ANSWERS]);
  });

  it.each([undefined, null, {}, { type: null }, { type: '' }, { type: 'Number' }])('asks for a type that it knows: %j', attributes => {
    expect(check(attributes, [answer()])).toEqual(['quiz question type must be number, single or multiple']);
  });

  it('knows the ways to mark a choice correct', () => {
    for (const correct of ['', null, 'true']) expect(check({ type: 'single' }, [choice({ correct })])).toEqual([]);
    for (const attributes of [undefined, null, {}, { correct: undefined }, { correct: 'false' }]) expect(check({ type: 'single' }, [choice(attributes)])).toEqual([SOME_CORRECT]);
    for (const correct of ['yes', 'True', ' ', '1']) expect(check({ type: 'single' }, [choice({ correct })])).toEqual([BOOLEAN, SOME_CORRECT]);
  });

  it('takes points from the question or from its answer, once', () => {
    expect(check({ type: 'number', points: '2' }, [answer()])).toEqual([]);
    expect(check({ type: 'number' }, [answer({ points: '0.5' })])).toEqual([]);
    expect(check({ type: 'number', points: '2' }, [answer({ points: '2' })])).toEqual([POINTS_ONCE]);
    expect(check({ type: 'number' }, [answer({ points: '1' }), answer({ points: 'x' })])).toEqual([POINTS, POINTS_ONCE, ONE_ANSWER]);
    expect(check({ type: 'multiple', points: '1' }, [choice({ points: '1', correct: 'no' })])).toEqual([CHOICE_POINTS, BOOLEAN]);
  });

  it.each(['0', ' 3 ', '1e3', '0x10', '1e-400'])('accepts points=%j', points => { expect(check({ type: 'number', points }, [answer()])).toEqual([]); });
  it.each(['', ' ', '-1', 'x', 'NaN', 'Infinity', '1e999', null])('refuses points=%j', points => { expect(check({ type: 'number', points }, [answer()])).toEqual([POINTS]); });

  it('reports a problem where it is', () => {
    const { fail, found } = problems();
    const at = node('container', 'question', { type: 'number', points: 'x' }), second = answer({ points: '1' }), extra = choice({ points: '1' });
    const tally = createQuestionTally(at, {}, fail);
    tally.addAnswer(second);
    tally.addChoice(extra);
    expect(found.map(problem => problem.node)).toEqual([extra]);
    tally.check();
    expect(found.slice(1).map(problem => [problem.node === at, problem.message])).toEqual([[true, POINTS], [false, POINTS_ONCE], [true, NO_CHOICES]]);
    expect(found[2]!.node).toBe(second);
  });
});

describe('the open group', () => {
  const EMPTY = 'quiz-submit has an empty question group';
  const BLOCKS = 'quiz question and its submit must share the same enclosing when blocks';
  const LEFT = 'quiz question has no following quiz-submit';

  it('is closed by a submit', () => {
    const { fail, messages } = problems();
    const group = createOpenGroup(fail), whens = {};
    group.add({ node: question({}), whens });
    group.add({ node: question({}), whens });
    group.submit(submit(), whens);
    group.end();
    expect(messages()).toEqual([]);
    group.submit(submit(), whens);
    expect(messages()).toEqual([EMPTY]);
  });

  it('is under the same :::when blocks as its submit, or closed with a problem for each question that is not', () => {
    const { fail, found } = problems();
    const group = createOpenGroup(fail), whens = {};
    const nodes = [question({}), question({}), question({})] as const;
    for (const [index, at] of nodes.entries()) group.add({ node: at, whens: index === 1 ? whens : {} });
    group.submit(submit(), whens);
    group.end();
    expect(found).toEqual([{ node: nodes[0], message: BLOCKS }, { node: nodes[2], message: BLOCKS }]);
    expect(found.map(problem => problem.node === nodes[0] || problem.node === nodes[2])).toEqual([true, true]);
  });

  it('must not stay open at the end', () => {
    const { fail, messages } = problems();
    const group = createOpenGroup(fail);
    group.end();
    expect(messages()).toEqual([]);
    group.add({ node: question({}), whens: {} });
    group.add({ node: question({}), whens: {} });
    group.end();
    expect(messages()).toEqual([LEFT, LEFT]);
  });
});

describe('the problems of all groups', () => {
  it('come in the order of the source, then question by question, then for what is left open', () => {
    const wrongType = question({ type: 'x' }, choice({ correct: 'no' }));
    const unfinished = question({ type: 'number' });
    const stray = answer();
    const found = validate(wrongType, stray, submit(), unfinished, node('text', 'quiz-submit'));
    expect(found.map(problem => problem.message)).toEqual([
      'quiz choice correct must be a boolean flag (true or false)',
      'quiz answer must be inside a question container',
      'quiz-submit must use a ::quiz-submit leaf directive',
      'quiz question type must be number, single or multiple',
      'numeric quiz question must contain exactly one :answer control',
      'quiz question has no following quiz-submit',
    ]);
    expect(found.map(problem => problem.node)).toEqual([wrongType.children![0], stray, node('text', 'quiz-submit'), wrongType, unfinished, unfinished]);
  });

  it('check the place of a control in a wrong form too, without counting it', () => {
    const wrong = node('leaf', 'answer', { points: 'x' });
    expect(validate(question({ type: 'number' }, when(wrong)), submit(), wrong).map(problem => problem.message)).toEqual([
      'quiz answer must use a :answer text directive',
      "quiz answer must share its question's enclosing when blocks",
      'quiz answer must use a :answer text directive',
      'quiz answer must be inside a question container',
      'numeric quiz question must contain exactly one :answer control',
    ]);
  });

  it('count a control in another :::when block', () => {
    expect(validate(question({ type: 'number' }, when(answer())), submit()).map(problem => problem.message)).toEqual(["quiz answer must share its question's enclosing when blocks"]);
  });

  it('give a nested question its own controls and keep it out of the group', () => {
    const inner = question({ type: 'number' }, answer());
    const found = validate(question({ type: 'single' }, inner, choice({ correct: '' }), submit()), when(submit()));
    expect(found.map(problem => problem.message)).toEqual([
      'quiz questions cannot be nested',
      'quiz-submit must be outside question containers',
      'quiz question and its submit must share the same enclosing when blocks',
    ]);
    expect(found[0]!.node).toBe(inner);
  });

  it('check a nested question as any other', () => {
    const inner = question({ points: '-1' });
    const found = validate(question({ type: 'number' }, inner, answer()), submit());
    expect(found.map(problem => problem.message)).toEqual([
      'quiz questions cannot be nested', 'quiz question points must be a finite nonnegative number', 'quiz question type must be number, single or multiple']);
    expect(found.map(problem => problem.node)).toEqual([inner, inner, inner]);
  });

  it('leave what is in a question of the wrong form outside', () => {
    expect(validate(node('leaf', 'question', { type: 'x' }, [answer()])).map(problem => problem.message)).toEqual([
      'quiz question must use a :::question container', 'quiz answer must be inside a question container']);
  });
});
