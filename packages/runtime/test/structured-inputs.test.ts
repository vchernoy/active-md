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

it('keeps rows to the listed values on restore, host writes and clicks (#578)', () => {
  const { html, messages } = documentFor(`tickers = ["VTI", "BND"]
input rows = [] in array[..3] of {ticker: tickers, shares: 0..}
input typed = "VTX"
fn append(xs, x) for i in range(0, len(xs)) do if i == len(xs) then x else xs[i]`, `::edit[Ticker]{input=typed}
::button[Add]{apply="{rows: append(rows, {ticker: typed, shares: 1})}"}

:value[len(rows)]`);
  expect(messages).toEqual([]);
  const open = (rows: unknown) => {
    const root = document.createElement('div');
    root.innerHTML = html;
    return { root, live: mount(root, { initialInputs: new Map([['rows', rows]]) as never }) };
  };
  const row = (ticker: string) => ({ ticker, shares: 1 });
  const rejected = open([row('VTI'), row('VTX')]);
  expect(rejected.root.querySelector('output')?.textContent).toBe('0');
  rejected.live.destroy();
  const { root, live } = open([row('VTI')]);
  const count = () => root.querySelector('output')?.textContent;
  expect(count()).toBe('1');
  root.querySelector('button')!.click();
  expect(count()).toBe('1');
  expect(Array.from(root.querySelectorAll('.active-input-problem'), node => node.textContent).join('')).toContain('"rows[1].ticker" is outside its string domain');
  expect(live.session.set('rows', [row('VTX')])).toBe('"rows[0].ticker" is outside its string domain');
  expect(live.session.set('typed', 'BND')).toBeUndefined();
  root.querySelector('button')!.click();
  expect(live.session.allInputValues().get('rows')).toEqual([row('VTI'), row('BND')]);
  live.resetInputs();
  expect(count()).toBe('0');
  live.destroy();
});
