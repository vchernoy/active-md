// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { InputValue } from '@vchernoy/calc';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

function fixture(inputs: string, widgets: string) {
  const rendered = renderActive('```calc\n' + inputs + '\n```\n\n' + widgets);
  expect(rendered.messages).toEqual([]);
  const root = document.createElement('div');
  root.innerHTML = rendered.html;
  document.body.append(root);
  return root;
}
afterEach(() => { document.body.innerHTML = ''; });

it('activates a button only while mounted, once per click, within its document', () => {
  const create = () => fixture('input a = 1\ninput b = 2',
    '::button[Swap]{apply="{a: b, b: a}"}\n\n:edit{input=a disabled="1"}\n\n:value[b]');
  const root = create(), other = create();
  const button = root.querySelector('button')!;
  expect(button.disabled).toBe(true);
  const first = mount(root), second = mount(other);
  const changes: string[][] = [];
  first.session.subscribe(names => { changes.push([...names].sort()); button.click(); });
  button.click();
  expect(changes).toEqual([['a', 'b']]);
  expect(root.querySelector('input')?.value).toBe('2');
  expect(root.querySelector('output')?.textContent).toBe('1');
  expect(other.querySelector('output')?.textContent).toBe('2');
  first.destroy();
  expect(button.disabled).toBe(true);
  expect(root.querySelector('.active-input-problem')).toBeNull();
  button.click();
  expect(changes).toHaveLength(1);
  second.destroy();
});

it('uses the proposed edit once, never cascading through peers, restoration, setters or reset', () => {
  const root = fixture('input stocks = 40 in 0..100\ninput bonds = 50 in 0..100',
    '::slider[Stocks]{input=stocks apply="{bonds: 100 - event.value}"}\n\n' +
    '::edit[Bonds]{input=bonds format=fixed:2 step=1 apply="{stocks: 0}"}');
  const stocks = root.querySelector<HTMLInputElement>('[data-active-input=stocks]')!;
  const bonds = root.querySelector<HTMLInputElement>('[data-active-input=bonds]')!;
  stocks.value = '65';
  const live = mount(root, { initialInputs: new Map([['bonds', 12]]) });
  const values = () => Object.fromEntries(live.session.inputValues());
  expect(values()).toEqual({ stocks: 65, bonds: 12 });
  live.session.set('stocks', 60);
  expect(values()).toEqual({ stocks: 60, bonds: 12 });
  const changes: string[][] = [];
  live.session.subscribe(names => changes.push([...names].sort()));
  stocks.value = '75';
  stocks.dispatchEvent(new Event('input'));
  expect(changes).toEqual([['bonds', 'stocks']]);
  expect(bonds.value).toBe('25.00');
  bonds.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
  expect(values()).toEqual({ stocks: 0, bonds: 26 });
  live.resetInputs();
  expect(values()).toEqual({ stocks: 40, bonds: 50 });
  live.destroy();
});

it('lets an explicit source field override the event value and still reads the old inputs', () => {
  const root = fixture('input x = 2\ninput y = 0',
    '::edit[X]{input=x apply="{x: x, y: event.value - x}"}');
  const live = mount(root);
  const x = root.querySelector('input')!;
  x.value = '7';
  x.dispatchEvent(new Event('input'));
  expect(x.value).toBe('2');
  expect(live.session.inputValues().get('y')).toBe(5);
  live.destroy();
});

const options = '\n::option[Low]{value=1}\n::option[High]{value=3}\n:::';
it.each(['radio', 'select'])('rolls back a %s edit when a later destination violates its widget domain', kind => {
  const root = fixture('input level = 1\ninput n = 0\ninput extras = [1]',
    ':::' + kind + '[Level]{input=level apply="{n: event.value, extras: [2]}"}' + options +
    '\n\n:::checkbox[Extras]{input=extras}' + options + '\n\n:edit{input=n min=0 max=4}');
  const live = mount(root);
  const before = live.session.allInputValues();
  const select = root.querySelector('select');
  if (select) {
    select.value = '3';
    select.dispatchEvent(new Event('change'));
    expect(select.value).toBe('1');
  } else {
    root.querySelector<HTMLInputElement>('input[type=radio][value="3"]')!.click();
    expect(root.querySelector<HTMLInputElement>('input[type=radio]:checked')!.value).toBe('1');
  }
  expect(root.querySelector('.active-input-problem')?.textContent).toContain('extras');
  expect(live.session.apply('{n: 3, level: 2}')).toContain('available option');
  expect(live.session.apply('{level: 3, n: 5}')).toContain('4');
  expect(live.session.allInputValues()).toEqual(before);
  live.destroy();
});

it('atomically validates mounted scalar and selection domains before synchronizing views', () => {
  const root = fixture('input level = 1\ninput n = 0\ninput extras = [1]\ntotal = n + level + sum(extras)',
    ':::select[Level]{input=level}' + options +
    '\n\n:::checkbox[Extras]{input=extras}' + options +
    '\n\n::edit[N]{input=n apply="{level:3}"}\n\n:value[total]');
  const live = mount(root);
  const before = live.session.allInputValues();
  const notify = vi.fn(); live.session.subscribe(notify);
  expect(live.session.setMany(new Map([['n', 4], ['level', 2]]))).toContain('available option');
  expect(live.session.setMany(new Map<string, InputValue>([['n', 4], ['level', 3], ['extras', [2]]]))).toContain('available options');
  expect(live.session.allInputValues()).toEqual(before);
  expect(root.querySelector('select')?.value).toBe('1');
  expect(root.querySelector('output')?.textContent).toBe('2');
  expect(notify).not.toHaveBeenCalled();
  // Host writes are not widget events: this does not fire the edit's apply action.
  expect(live.session.setMany(new Map<string, InputValue>([['extras', [3]], ['n', 4], ['level', 1]]))).toBeUndefined();
  expect(live.session.inputValues()).toEqual(new Map([['level', 1], ['n', 4]]));
  expect(root.querySelector<HTMLInputElement>('input[data-active-input=n]')?.value).toBe('4');
  expect(root.querySelector<HTMLInputElement>('input[type=checkbox][value="3"]')?.checked).toBe(true);
  expect(root.querySelector('output')?.textContent).toBe('8');
  expect(notify).toHaveBeenCalledTimes(1);
  live.destroy();
});

it('uses array and toggle edits as sources without triggering actions on restored selections', () => {
  const root = fixture('input extras = [1]\ninput n = 0\ninput flag = 0',
    ':::checkbox[Extras]{input=extras apply="{n: sum(event.value)}"}' + options +
    '\n\n:checkbox[Flag]{input=flag apply="{extras: [3], n: event.value}"}');
  const high = root.querySelector<HTMLInputElement>('input[value="3"]')!;
  high.checked = true;
  const live = mount(root);
  expect(live.session.inputValues().get('n')).toBe(0);
  high.click();
  expect(live.session.inputValues().get('n')).toBe(1);
  root.querySelector<HTMLInputElement>('input[data-active-input=flag]')!.click();
  expect(high.checked).toBe(true);
  expect(live.session.inputValues().get('n')).toBe(1);
  live.destroy();
});

it('protects quiz seeds even when a host invokes an action directly', () => {
  const rendered = renderActive('```calc\ninput variant = 1 in 1..10\ninput x = 0\n```\n\n' +
    ':::question{type=number}\nQ?\n\n:answer[1]\n:::\n\n::quiz-submit[Check]{seed=variant}', { quizManifest: true });
  const root = document.createElement('div');
  root.innerHTML = rendered.html;
  const live = mount(root, { quiz: rendered.quiz });
  expect(live.session.apply('{x: 2, variant: 3}')).toContain('quiz seed');
  const before = live.session.allInputValues(), notify = vi.fn();
  live.session.subscribe(notify);
  expect(live.session.setMany(new Map([['x', 2], ['variant', 3]]))).toContain('quiz seed');
  expect(live.session.allInputValues()).toEqual(before);
  expect(live.session.inputValues().get('x')).toBe(0);
  expect(notify).not.toHaveBeenCalled();
  expect(live.session.setMany(new Map([['x', 2]]))).toBeUndefined();
  expect(live.session.get('x')).toEqual({kind:'value', value:2});
  expect(notify).toHaveBeenCalledTimes(1);
  live.destroy();
});

it('announces the accepted replacement and updates the stepper bounds', () => {
  const root = fixture('input x = 2 in 0..10', '::edit[X]{input=x format=int step=1 apply="{x: 0}"}');
  const live = mount(root);
  const x = root.querySelector('input')!;
  x.value = '10';
  x.dispatchEvent(new Event('input'));
  expect(x.value).toBe('0');
  expect(x.getAttribute('aria-valuenow')).toBe('0');
  expect(root.querySelector<HTMLButtonElement>('.active-step-up')!.disabled).toBe(false);
  expect(root.querySelector<HTMLButtonElement>('.active-step-down')!.disabled).toBe(true);
  live.destroy();
});

it('applies the proposed list selection, using the previous list in a second field', () => {
  const root = fixture('input picks = [1]\ninput delta = 0',
    ':::select[Items]{input=picks multiple size=2 apply="{delta: sum(event.value) - sum(picks)}"}' + options);
  const live = mount(root);
  const select = root.querySelector('select')!;
  select.options[1]!.selected = true;
  select.dispatchEvent(new Event('change'));
  expect(live.session.allInputValues().get('picks')).toEqual([1, 3]);
  expect(live.session.inputValues().get('delta')).toBe(3);
  live.destroy();
});

it('restores, replaces and resets a record as a single input with live fields', () => {
  const root = fixture('input p = {x:1, y:2}', '::button[Swap]{apply="{p:{x:p.y,y:p.x}}"}\n\n:value[p.x] / :value[p.y]');
  const live = mount(root, { initialInputs: new Map([['p', { x: 5, y: 7 }]]) });
  const visible = () => [...root.querySelectorAll('output')].map(el => el.textContent);
  expect(visible()).toEqual(['5', '7']);
  root.querySelector('button')!.click();
  expect(visible()).toEqual(['7', '5']);
  live.session.reset();
  expect(visible()).toEqual(['1', '2']);
  live.destroy();
});

it('announces a rejected button guard as plain text and clears it on success', () => {
  const root = fixture('input x = 0\ninput y = 2',
    '::button[Run]{apply="{y: x}" require="x" message="Choose <b>one</b>."}');
  const mounted = mount(root);
  const button = root.querySelector('button')!;
  const feedback = document.getElementById(button.getAttribute('aria-describedby')!)!;
  expect(feedback.getAttribute('aria-live')).toBe('polite');
  button.click();
  expect(feedback.textContent).toBe('Choose <b>one</b>. No changes applied.');
  expect(feedback.children).toHaveLength(0);
  expect(mounted.session.inputValues().get('y')).toBe(2);
  mounted.session.set('x', 1);
  button.click();
  expect(feedback.textContent).toBe('');
  expect(mounted.session.inputValues().get('y')).toBe(1);
  mounted.destroy();
});

it('retains a rejected numeric draft and commits both fields after correction', () => {
  const root = fixture('input x = 3\ninput y = 2',
    ':edit[X]{input=x apply="{y: event.value + x}" require="event.value > x" message="Increase X"}');
  const mounted = mount(root);
  const input = root.querySelector('input')!;
  input.value = '2';
  input.dispatchEvent(new Event('input'));
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(input.validationMessage).toBe('Increase X');
  expect(mounted.session.inputValues()).toEqual(new Map([['x', 3], ['y', 2]]));
  input.value = '4';
  input.dispatchEvent(new Event('input'));
  expect(input.validationMessage).toBe('');
  expect(mounted.session.inputValues()).toEqual(new Map([['x', 4], ['y', 7]]));
  mounted.destroy();
});

it('rolls back a rejected selection using the proposed array in require', () => {
  const root = fixture('input extras = [1]\ninput y = 2',
    ':::checkbox[Extras]{input=extras apply="{y: sum(event.value)}" require="len(event.value)" message="Pick one"}\n::option[A]{value=1}\n:::');
  const mounted = mount(root);
  const checkbox = root.querySelector('input')!;
  checkbox.click();
  expect(checkbox.checked).toBe(true);
  expect(root.querySelector('.active-input-problem')?.textContent).toContain('Pick one');
  expect(mounted.session.inputValues().get('y')).toBe(2);
  mounted.destroy();
});
