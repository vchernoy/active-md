// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

function documentFor(calc: string, controls: string) {
  return renderActive(['```calc', calc, '```', '', controls].join('\n'));
}

it('restores, appends, clears and reuses a typed empty portfolio atomically', () => {
  const { html, messages } = documentFor(`input lots = [] in array[..2] of {fund: 1..2, qty: 0..100}
input edits = 0
fn append(xs, x) for i in range(0, len(xs)) do if i == len(xs) then x else xs[i]
total = sum(for lot in lots do lot.qty)`, `::button[Add]{apply="{lots: append(lots, {fund: 1, qty: 7}), edits: edits + 1}"}
::button[Clear]{apply="{lots: []}"}

:value[total] :value[edits]`);
  expect(messages).toEqual([]);
  const root = document.createElement('div');
  root.innerHTML = html;
  const live = mount(root, { initialInputs: new Map([['lots', [{fund: 1, qty: 7}]]]) });
  const outputs = () => Array.from(root.querySelectorAll('output'), node => node.textContent);
  const [add, clear] = root.querySelectorAll('button');
  expect(outputs()).toEqual(['7','0']);
  add!.click();
  expect(outputs()).toEqual(['14','1']);
  add!.click();
  expect(outputs()).toEqual(['14','1']);
  expect(root.querySelector('.active-input-problem')?.textContent).toBeTruthy();
  clear!.click();
  expect(outputs()).toEqual(['0','1']);
  add!.click();
  expect(outputs()).toEqual(['7','2']);
  live.resetInputs();
  expect(outputs()).toEqual(['0','0']);
  live.destroy();
});

it('does not bind nested inputs to numeric option controls', () => {
  for (const control of ['checkbox[Choose]{input=rows}', 'select[Choose]{input=rows multiple size=2}']) {
    const result = documentFor('input rows = [] in array[..4] of {x: number}', ':::' + control + '\n::option[A]{value=1}\n:::');
    expect(result.messages.length).toBeGreaterThan(0);
    expect(result.html).not.toContain('data-active-input="rows"');
  }
});
