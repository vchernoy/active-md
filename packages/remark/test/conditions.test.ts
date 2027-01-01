import { createSession, parse } from '@vchernoy/calc';
import type { Paragraph, Parent, Root } from 'mdast';
import type { ContainerDirective } from 'mdast-util-directive';
import { beforeEach, describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { createConditions, type Conditions } from '../src/conditions.js';
import { checkControlGates } from '../src/control-gates.js';
import { indexDocument } from '../src/document-index.js';
import { createReporter } from '../src/document-report.js';
import { createErrorNotes } from '../src/error-notes.js';
import { createProcessor } from '../src/index.js';
import type { WhenCheck } from '../src/when-check.js';

const note = (value: string): Paragraph => ({ type: 'paragraph', children: [{ type: 'text', value }] });

describe('the conditions of a document', () => {
  let tree: Root, outer: ContainerDirective, inner: ContainerDirective, conditions: Conditions;
  beforeEach(() => {
    tree = createProcessor().parse('before\n\n::::when[a]\n:::when[b]\ntext\n:::\n::::\n\nafter');
    const index = indexDocument(tree);
    [outer, inner] = index.whens as [ContainerDirective, ContainerDirective];
    conditions = createConditions(index);
  });

  it('show a node if every block around it is shown', () => {
    const text = inner.children.at(-1)!;
    expect([tree.children[0]!, outer, inner, text].map(conditions.isVisible)).toEqual([true, true, false, false]);
    conditions.setShown(inner, true);
    expect(conditions.isVisible(text)).toBe(false);
    conditions.setShown(outer, true);
    expect([inner, text].map(conditions.isVisible)).toEqual([true, true]);
    conditions.setShown(inner, false);
    expect([inner, text].map(conditions.isVisible)).toEqual([true, false]);
    expect([tree, outer, inner, text].map(conditions.depth)).toEqual([0, 0, 1, 2]);
  });

  it('keep the expressions of the blocks rendered so far', () => {
    conditions.setExpression(outer, '');
    expect([outer, inner].map(conditions.expressionOf)).toEqual(['', undefined]);
  });

  it('change the tree only when asked, notes first', () => {
    const size = () => [tree.children.length, outer.children.length];
    const before = size();
    conditions.addNote(tree, outer, note('outer'));
    conditions.omit(outer as Parent, inner);
    expect(size()).toEqual(before);
    conditions.insertNotes();
    expect(tree.children[1]).toEqual(note('outer'));
    expect(tree.children[2]).toBe(outer);
    conditions.removeOmitted();
    expect(outer.children).not.toContain(inner);
    // A block can already be gone with a parent that became an error note.
    conditions.removeOmitted();
    expect(size()).toEqual([before[0]! + 1, before[1]! - 1]);
  });
});

describe('error notes', () => {
  const setup = (shown: boolean) => {
    const file = new VFile('');
    const notes = createErrorNotes({ program: parse([{ id: 'c', text: 'bad = nope' }]), isVisible: () => shown, report: createReporter(file) });
    const tree = createProcessor().parse('::edit[Label]{input=bad}\n\n::slider[Other]{input=x}');
    return { file, notes, nodes: tree.children as never as Parameters<typeof notes.showError>[0][] };
  };
  const text = (node: { data?: unknown }) => (node.data as { hChildren: { value: string }[] }).hChildren[0]!.value;

  it('report the problem at the directive, or at the part that has it', () => {
    const { file, notes, nodes } = setup(true);
    notes.showError(nodes[0]!, 'wrong');
    notes.showError(nodes[0]!, 'option', nodes[1]);
    expect(file.messages.map(m => [m.reason, m.line])).toEqual([['wrong', 1], ['option', 3]]);
    expect(text(nodes[0]!)).toBe('⚠ option');
  });

  it('say nothing to the author about a hidden directive, but still replace it', () => {
    const { file, notes, nodes } = setup(false);
    notes.showError(nodes[0]!, 'wrong');
    expect(file.messages).toEqual([]);
    expect(text(nodes[0]!)).toBe('⚠ wrong');
  });

  it('mark a control of a broken declaration without a second error', () => {
    const { file, notes, nodes } = setup(true);
    expect(notes.brokenNote(nodes[1]!, 'x')).toBe(false);
    expect(nodes[1]!.data).toBeUndefined();
    expect(notes.brokenNote(nodes[0]!, 'bad')).toBe(true);
    expect([text(nodes[0]!), nodes[0]!.children, file.messages]).toEqual(['⚠ "bad" has an error', [], []]);
  });
});

describe('gates around controls', () => {
  const check = (source: string, { disabled, maxSteps }: { disabled?: WhenCheck; maxSteps?: number } = {}) => {
    const tree = createProcessor().parse(source);
    const index = indexDocument(tree);
    const program = parse([{ id: 'c', text: 'input n = 1\ninput m = 1\nmore = n + 1' }]);
    const conditions = createConditions(index);
    index.whens.forEach(node => conditions.setExpression(node, String(node.attributes!.is)));
    // As the walk leaves them: every control but the ones named bad is rendered.
    for (const node of index.controls) if (node.attributes?.input !== 'bad') node.data = { hName: 'label' };
    const problems: unknown[] = [];
    checkControlGates({
      file: new VFile(source), program, session: createSession(program), maxSteps, index, conditions,
      disabledCheck: node => (node.attributes?.disabled !== undefined ? disabled : undefined),
      showError: (node, message) => { problems.push(['note', node.position!.start.line, message]); },
      report: (d, place) => { problems.push([d.severity, place!.line, d.message]); },
    });
    return problems;
  };

  it('report a condition that hides the only control of an input it reads', () => {
    const hidden = '::::when{is="1"}\n:::when{is="more > 1"}\n:edit{input=n}\n:::\n::::';
    expect(check(hidden)).toEqual([['error', 2, 'n can hide its own only control: :::when[more > 1] depends on n (including dependencies through definitions)']]);
    expect(check(`${hidden}\n\n:edit{input=n}`)).toEqual([]);
  });

  it('ignore controls that were not rendered', () => {
    expect(check(':::when{is="n"}\n:edit{input=n}\n:::\n\n:edit{input=bad}')).toHaveLength(1);
    expect(check(':::when{is="n"}\n:edit{input=bad}\n:::')).toEqual([]);
  });

  it('turn a control that can lock itself into a note, and only warn about a cycle', () => {
    const disabled: WhenCheck = { expression: 'n > 1', disabledInput: 'n', deps: new Set(['n']) };
    expect(check(':edit{input=n disabled="n > 1"}', { disabled })).toEqual([['note', 1, 'disabled condition for n depends on its own input (including dependencies through definitions)']]);
    const cycle = ':::when{is="n"}\n:edit{input=m}\n:::\n\n:::when{is="m"}\n:edit{input=n}\n:::';
    expect(check(cycle)).toEqual([['warning', expect.any(Number), expect.stringContaining('cycle between control conditions')]]);
  });

  it('stop at the step limit', () => {
    expect(check(':::when{is="n"}\n:edit{input=n}\n:::', { maxSteps: 2 })).toEqual([['error', 1, 'conditional control analysis took too many steps (limit 2)']]);
  });
});
