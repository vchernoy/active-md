// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import type { InputValue } from '@vchernoy/calc';
import { mount } from '../src/index.js';

// #86: checkbox groups bound to array inputs.
const group = ':::checkbox[Extras]{input=extras}\n::option[Insurance]{value=10}\n::option[Gift wrap]{value=5}\n::option[Tracking]{value=20}\n:::';
const reversed = ':::checkbox[Extras again]{input=extras}\n::option[Tracking]{value=20}\n::option[Gift wrap]{value=5}\n::option[Insurance]{value=10}\n:::';
const source = '```calc\ninput extras = [10] in 0..100\ntotal = 50 + sum(extras)\n```\n\n' + group + '\n\n' + reversed +
  '\n\nTotal :value[total], insured :value[sum(for x in extras do x == 10)]\n\n:::when[len(extras) == 0]\nNo extras\n:::';

function fixture(text = source) {
  const root = document.createElement('div');
  const rendered = renderActive(text);
  expect(rendered.messages).toEqual([]);
  root.innerHTML = rendered.html;
  document.body.append(root);
  return root;
}
const groups = (root: HTMLElement) => [...root.querySelectorAll<HTMLFieldSetElement>('fieldset.active-input-checkbox')];
/** Each group's checked values, in its own display order. */
const checked = (root: HTMLElement) => groups(root).map(g => [...g.querySelectorAll<HTMLInputElement>('input')].filter(b => b.checked).map(b => Number(b.value)));
const box = (root: HTMLElement, groupIndex: number, value: number) => groups(root)[groupIndex]!.querySelector<HTMLInputElement>(`input[value="${value}"]`)!;
const outputs = (root: HTMLElement) => [...root.querySelectorAll('output')].map(o => o.textContent);
afterEach(() => { document.body.innerHTML = ''; });

it('updates array functions and indexing when a checkbox selection changes', () => {
  const text = '```calc\ninput extras = [10] in 0..100\nfn choose(xs) for x in xs if x > 10 then x\nchosen = choose(extras)\nhead = if len(chosen) > 0 then chosen[0] else 0\n```\n\n' + group + '\n\n:value[head] :value[sum(chosen)]';
  const root = fixture(text);
  const live = mount(root);
  expect(outputs(root)).toEqual(['0', '0']);
  const tracking = box(root, 0, 20);
  tracking.checked = true;
  tracking.dispatchEvent(new Event('change', { bubbles: true }));
  expect(outputs(root)).toEqual(['20', '20']);
  expect(live.session.get('extras')).toEqual({ kind: 'array', items: [10, 20] });
  expect(live.session.get('chosen')).toEqual({ kind: 'array', items: [20] });
  live.session.set('extras', [5]);
  expect(outputs(root)).toEqual(['0', '0']);
  expect(checked(root)).toEqual([[5]]);
  live.resetInputs();
  expect(checked(root)).toEqual([[10]]);
  expect(outputs(root)).toEqual(['0', '0']);
  live.destroy();
});

it('updates the canonical array, dependent views and the peer group when a box is toggled', () => {
  const root = fixture();
  let events = 0;
  root.addEventListener('change', () => events++);
  const live = mount(root);
  expect(events).toBe(0);
  const changes: string[][] = [];
  live.session.subscribe(changed => changes.push([...changed].sort()));
  box(root, 0, 20).click();
  box(root, 0, 5).click();
  expect(live.session.allInputValues().get('extras')).toEqual([5, 10, 20]);
  expect(checked(root)).toEqual([[10, 5, 20], [20, 5, 10]]);
  expect(outputs(root)).toEqual(['85', '1']);
  box(root, 1, 10).click();
  expect(live.session.allInputValues().get('extras')).toEqual([5, 20]);
  expect(checked(root)).toEqual([[5, 20], [20, 5]]);
  expect(outputs(root)).toEqual(['75', '0']);
  box(root, 0, 5).click();
  box(root, 1, 20).click();
  expect(live.session.allInputValues().get('extras')).toEqual([]);
  expect(root.querySelector<HTMLElement>('[data-active-when]')!.hidden).toBe(false);
  expect(changes.every(names => names.includes('extras'))).toBe(true);
  live.destroy();
});

it('follows public session setters and reset, and matches the server rendering after reset', () => {
  const root = fixture();
  const server = checked(root);
  const live = mount(root);
  expect(live.session.set('extras', [20, 5])).toBeUndefined();
  expect(checked(root)).toEqual([[5, 20], [20, 5]]);
  live.resetInputs();
  expect(live.session.allInputValues().get('extras')).toEqual([10]);
  expect(checked(root)).toEqual(server);
  expect(outputs(root)).toEqual(['60', '1']);
  live.destroy();
});

it('takes its options as the domain of a mounted session', () => {
  const root = fixture();
  const live = mount(root);
  // 30 is within the model range 0..100 but not an option.
  expect(live.session.set('extras', [10, 30])).toBe('choose only available options');
  expect(live.session.set('extras', [10, 10])).toBe('10 is chosen more than once');
  expect(live.session.set('extras', 10)).toBe('"extras" takes an array of numbers');
  expect(live.session.allInputValues().get('extras')).toEqual([10]);
  expect(checked(root)).toEqual([[10], [10]]);
  live.destroy();
});

it('rejects a throwing Proxy through the mounted setter without an exception', () => {
  const root = fixture();
  const live = mount(root);
  const hostile = new Proxy([20], { get(target, key, receiver) { if (key === '0') throw new Error('trap'); return Reflect.get(target, key, receiver); } });
  expect(live.session.set('extras', hostile)).toBe('"extras" takes an array of numbers');
  expect(checked(root)).toEqual([[10], [10]]);
  live.destroy();
});

it.each<[string, unknown, number[]]>([
  ['a typed selection, in any order', [20, 5], [5, 20]],
  ['an empty selection', [], []],
  ['a value that is not an option', [10, 30], [10]],
  ['a legacy numeric snapshot', 10, [10]],
  ['duplicates', [5, 5], [10]],
])('restores %s before the first refresh, without change events', (_, value, expected) => {
  const root = fixture();
  let events = 0;
  root.addEventListener('change', () => events++);
  const live = mount(root, { initialInputs: new Map([['extras', value as InputValue]]) });
  expect(events).toBe(0);
  expect(live.session.allInputValues().get('extras')).toEqual(expected);
  expect(checked(root).map(values => [...values].sort((a, b) => a - b))).toEqual([expected, expected]);
  live.destroy();
});

it('adopts a selection the browser restored, unless the host restored one', () => {
  const root = fixture();
  box(root, 1, 5).checked = true; // as after back/forward navigation
  const live = mount(root);
  expect(live.session.allInputValues().get('extras')).toEqual([5, 10]);
  expect(checked(root)).toEqual([[10, 5], [5, 10]]);
  live.destroy();
  document.body.innerHTML = '';
  const again = fixture();
  box(again, 1, 5).checked = true;
  const hosted = mount(again, { initialInputs: new Map([['extras', [20]]]) });
  expect(hosted.session.allInputValues().get('extras')).toEqual([20]);
  expect(checked(again)).toEqual([[20], [20]]);
  hosted.destroy();
});

it('announces a rejected toggle and puts the boxes back', () => {
  // Nine array inputs of 250 members can't all be full: the document-wide cap rejects the last toggle.
  const options = Array.from({ length: 250 }, (_, i) => `::option[O${i}]{value=${i}}`).join('\n');
  const inputs = Array.from({ length: 9 }, (_, i) => `input a${i} = []`).join('\n');
  const text = '```calc\n' + inputs + '\n```\n\n:::checkbox[Last]{input=a8}\n' + options + '\n:::\n';
  const root = fixture(text);
  const live = mount(root);
  const full = Array.from({ length: 250 }, (_, i) => i);
  for (let i = 0; i < 8; i++) expect(live.session.set(`a${i}`, full)).toBeUndefined();
  const first = root.querySelector<HTMLInputElement>('input[value="0"]')!;
  first.click();
  expect(first.checked).toBe(false);
  expect(live.session.allInputValues().get('a8')).toEqual([]);
  const fieldset = groups(root)[0]!;
  const message = document.getElementById(fieldset.getAttribute('aria-describedby')!)!;
  expect(message.textContent).toContain('array inputs can hold at most 2000 values in one document');
  expect(message.getAttribute('aria-live')).toBe('polite');
  live.session.set('a0', []);
  first.click();
  expect(live.session.allInputValues().get('a8')).toEqual([0]);
  expect(message.textContent).toBe('');
  live.destroy();
  expect(fieldset.hasAttribute('aria-describedby')).toBe(false);
  expect(document.getElementById(message.id)).toBeNull();
});

it('keeps independent mounts of the same document independent, and stops listening after destroy', () => {
  const a = fixture(), b = fixture();
  const first = mount(a), second = mount(b);
  box(a, 0, 20).click();
  expect(first.session.allInputValues().get('extras')).toEqual([10, 20]);
  expect(second.session.allInputValues().get('extras')).toEqual([10]);
  expect(checked(b)).toEqual([[10], [10]]);
  first.destroy();
  box(a, 0, 5).click();
  expect(first.session.allInputValues().get('extras')).toEqual([10, 20]);
  second.destroy();
});

it('shows and hides a :::when that tests membership as boxes toggle (#423)', () => {
  const text = '```calc\ninput extras = [10] in 0..100\n```\n\n' + group + '\n\n:::when[10 in extras]\nInsured\n:::\n\n:::when[20 not in extras]\nNo tracking\n:::\n\nBoth :value[10 in extras and 20 in extras]';
  const root = fixture(text);
  const live = mount(root);
  const shown = () => [...root.querySelectorAll<HTMLElement>('[data-active-when]')].map(w => !w.hidden);
  expect([shown(), outputs(root)]).toEqual([[true, true], ['0']]);
  box(root, 0, 20).click();
  expect([shown(), outputs(root)]).toEqual([[true, false], ['1']]);
  box(root, 0, 10).click();
  expect([shown(), outputs(root)]).toEqual([[false, false], ['0']]);
  live.session.set('extras', []);
  expect([shown(), outputs(root)]).toEqual([[false, true], ['0']]);
  live.destroy();
});

const mixed = source.replace(reversed, reversed.replace(':::checkbox', ':::select').replace('input=extras', 'input=extras multiple size=3'));
it('synchronizes a multiple select with checkbox peers, setters and reset in either display order', () => {
  const root = fixture(mixed);
  const list = root.querySelector('select')!;
  const selection = () => [...list.options].filter(o => o.selected).map(o => Number(o.value));
  const live = mount(root, { initialInputs: new Map([['extras', [99]]]) });
  expect(selection()).toEqual([10]);
  expect(live.session.set('extras', [99])).toContain('available');
  for (const option of list.options) option.selected = option.value !== '10';
  list.dispatchEvent(new Event('change'));
  expect(live.session.allInputValues().get('extras')).toEqual([5, 20]);
  expect(checked(root)).toEqual([[5, 20]]);
  expect(outputs(root)).toEqual(['75', '0']);
  box(root, 0, 10).click();
  expect(selection()).toEqual([20, 5, 10]);
  live.session.set('extras', []);
  expect(selection()).toEqual([]);
  live.resetInputs();
  expect(selection()).toEqual([10]);
  live.destroy();
  expect(list.hasAttribute('aria-describedby')).toBe(false);
});

it('adopts browser-restored list selections unless a valid host snapshot takes precedence', () => {
  for (const hosted of [true, false]) {
    const root = fixture(mixed);
    const list = root.querySelector('select')!;
    list.options[0]!.selected = true;
    const live = mount(root, hosted ? { initialInputs: new Map([['extras', [5]]]) } : {});
    expect(checked(root)).toEqual([hosted ? [5] : [10, 20]]);
    expect([...list.options].map(o => o.selected)).toEqual([!hosted, hosted, !hosted]);
    live.destroy();
  }
});
