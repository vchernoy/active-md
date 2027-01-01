import type { Parent, Root, RootContent } from 'mdast';
import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { controlName, isControl, isSelection } from '../src/control-nodes.js';
import type { Directive } from '../src/directive-context.js';
import { MAX_WHEN_DEPTH, indexDocument } from '../src/document-index.js';
import { createProcessor } from '../src/index.js';

const parse = (source: string): Root => createProcessor().parse(source);
const all = (node: Parent): RootContent[] => (node.children as RootContent[]).flatMap(child => ('children' in child ? [child, ...all(child as Parent)] : [child]));
const label = (node: object) => { const n = node as Directive; return `${n.name}${n.attributes?.input ?? ''}@${n.position!.start.line}`; };

describe('the index of a document', () => {
  const tree = parse(`:edit{input=a}

::::when[x]
:::when[y]
::slider{input=b}
:::
::::

:::::question{type=number}
Text :answer[1] :value[a]
::::select[S]{input=c}
::option[o]{value=1}
::::
:::::

::quiz-submit[Check]`);
  const index = indexDocument(tree);
  const find = (name: string) => all(tree).find(node => 'name' in node && node.name === name)!;

  it('lists the directives of each kind in document order', () => {
    expect(index.controls.map(label)).toEqual(['edita@1', 'sliderb@5', 'selectc@11']);
    expect(index.whens.map(label)).toEqual(['when@3', 'when@4']);
    expect(index.answers.map(label)).toEqual(['answer@10']);
    expect(index.submits.map(label)).toEqual(['quiz-submit@16']);
    expect(index.problems).toEqual([]);
  });

  it('knows the conditions around a node, outermost first', () => {
    expect(index.enclosing(find('slider'))).toEqual(index.whens);
    expect(index.enclosing(index.whens[1]!)).toEqual([index.whens[0]]);
    expect(index.enclosing(index.whens[0]!)).toEqual([]);
    expect(index.enclosing({})).toEqual([]);
  });

  it('knows what is inside a question, at any depth, and not the question itself', () => {
    expect(['answer', 'value', 'select', 'option'].map(name => index.inQuestion(find(name)))).toEqual([true, true, true, true]);
    expect(['question', 'quiz-submit', 'edit'].map(name => index.inQuestion(find(name)))).toEqual([false, false, false]);
  });

  it('keeps its answers after nodes leave the tree', () => {
    const copy = parse('::::when[x]\n:edit{input=a}\n::::');
    const { controls, whens, enclosing } = indexDocument(copy);
    whens[0]!.children = [];
    expect(enclosing(controls[0]!)).toEqual(whens);
  });
});

it('reports each :::when past the depth limit, and still lists it', () => {
  const depth = MAX_WHEN_DEPTH + 2;
  const fence = (i: number) => ':'.repeat(depth + 3 - i);
  const source = [...Array.from({ length: depth }, (_, i) => `${fence(i)}when[1]`), 'text', ...Array.from({ length: depth }, (_, i) => fence(depth - 1 - i))].join('\n');
  const { whens, problems } = indexDocument(parse(source));
  expect(whens).toHaveLength(depth);
  expect(problems.map(p => [p.message, p.node.position?.start.line])).toEqual([
    ['when nesting exceeds the depth limit (8)', MAX_WHEN_DEPTH + 1], ['when nesting exceeds the depth limit (8)', MAX_WHEN_DEPTH + 2],
  ]);
});

describe('control directives', () => {
  const nodes = (source: string) => all(parse(source)).filter((node): node is Directive => 'name' in node);

  it('are the forms that can become a control', () => {
    const source = ':input[a] :edit{input=b} :checkbox[c]{input=c} :radio[d]{input=d} :value[e]\n\n::slider{input=f}\n\n::select{input=g}\n\n:::radio[h]{input=h}\n:::\n\n:::edit[i]{input=i}\n:::\n\n:::checkboxes[j]\n:::';
    expect(nodes(source).filter(isControl).map(label)).toEqual(['input@1', 'editb@1', 'checkboxc@1', 'sliderf@3', 'radioh@7']);
  });

  it('bind a set of options only as :::checkbox or :::select{multiple}', () => {
    const source = ':::checkbox[a]{input=a}\n:::\n\n:::select[b]{input=b multiple}\n:::\n\n:::select[c]{input=c}\n:::\n\n:::radio[d]{input=d multiple}\n:::\n\n::checkbox[e]{input=e}';
    expect(nodes(source).filter(isSelection).map(label)).toEqual(['checkboxa@1', 'selectb@4']);
  });

  it('name their input in input=, or in the label of :input', () => {
    const source = ':input[ a_b ] :edit[Label]{input=" c "} :edit[d]';
    const file = new VFile(source);
    expect(nodes(source).map(node => controlName(node, file))).toEqual(['a_b', 'c', '']);
  });
});
