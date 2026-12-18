// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

function fixture() {
  const root = document.createElement('div');
  const result = renderActive('```calc\ninput x = 1\ninput y = 0\n```\n\n:checkbox[X]{input=x}\n\n' +
    ':::checkboxes[Settings]\n::checkbox[Also X]{input=x}\n::checkbox[Y]{input=y}\n:::\n\n' +
    ':slider[X]{input=x min=0 max=1 step=1 output=none}\n\n:value[x + y]\n\n:::when[x]\nEnabled\n:::');
  expect(result.messages).toEqual([]);
  root.innerHTML = result.html;
  document.body.replaceChildren(root);
  return { root, boxes: [...root.querySelectorAll<HTMLInputElement>('input[type=checkbox]')] };
}

it('synchronizes peers, conditions, numeric snapshots, host writes and reset', () => {
  const { root, boxes } = fixture();
  const state = () => boxes.map(box => box.checked);
  const live = mount(root, { initialInputs: new Map([['x', 0], ['y', 1]]) });
  expect(state()).toEqual([false, false, true]);
  const slider = root.querySelector<HTMLInputElement>('input[type=range]')!;
  expect(slider.value).toBe('0');
  boxes[1]!.click();
  expect(state()).toEqual([true, true, true]);
  expect(live.session.inputValues().get('x')).toBe(1);
  expect(root.querySelector('output')!.textContent).toBe('2');
  expect(slider.value).toBe('1');
  expect(live.session.set('x', 0.5)).toMatch(/0 or 1/);
  expect(live.session.get('x')).toEqual({ kind: 'value', value: 1 });
  expect(live.session.set('x', 0)).toBeUndefined();
  expect(root.querySelector<HTMLElement>('[data-active-when]')!.hidden).toBe(true);
  expect(state()).toEqual([false, false, true]);
  live.resetInputs();
  expect(state()).toEqual([true, true, false]);
  live.destroy();
  boxes[0]!.click();
  expect(live.session.inputValues().get('x')).toBe(1);
});

it('ignores fractional saved values and respects browser restoration and valid snapshots', () => {
  const { root, boxes } = fixture();
  boxes[2]!.checked = true;
  const live = mount(root, { initialInputs: new Map([['x', 0.5]]) });
  expect([...live.session.inputValues().values()]).toEqual([1, 1]);
  live.destroy();
  const next = mount(root, { initialInputs: new Map([['y', 0]]) });
  expect(boxes[2]!.checked).toBe(false);
  next.destroy();
});
