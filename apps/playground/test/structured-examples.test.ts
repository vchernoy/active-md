// @vitest-environment jsdom
import { mount } from '@vchernoy/active-runtime';
import { renderActive } from '@vchernoy/remark-active';
import { expect, onTestFinished, it } from 'vitest';
import { findExample } from '../src/examples';

function example(id: string) {
  const { html, messages } = renderActive(findExample(id)!.text, { locale: 'en-US' });
  expect(messages).toEqual([]);
  expect(html).not.toContain('active-math-inline');
  const root = document.createElement('div');
  root.innerHTML = html;
  const live = mount(root);
  onTestFinished(() => live.destroy());
  return {
    rowIds() {
      return [...root.querySelectorAll('tbody tr')].map(row => row.firstElementChild!.textContent);
    },
    click(label: string) {
      [...root.querySelectorAll('button')].find(b => b.textContent === label)!.click();
    },
    edit(name: string, value: string) {
      const field = root.querySelector<HTMLInputElement>(`[data-active-input="${name}"]`)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
    },
    value(name: string) {
      const out = root.querySelector(`output[data-active-value="${name}"]`)!;
      return Number(out.textContent!.replaceAll(',', ''));
    },
  };
}

it('keeps matching purchases separate and undoes the last lot down to an empty array', () => {
  const { click, value } = example('portfolio-builder');
  click('Add purchase');
  click('Add purchase');
  expect(value('len(lots)')).toBe(2);
  expect(value('total')).toBe(2000);
  click('Undo last purchase');
  expect(value('total')).toBe(1000);
  click('Undo last purchase');
  expect(value('len(lots)')).toBe(0);
  expect(value('total')).toBe(0);
});

it('preserves the order and repeated weights in a target allocation', () => {
  const { click, value } = example('asset-allocation');
  click('40 / 40 / 20');
  expect([0, 1, 2].map(i => value(`changes[${i}]`))).toEqual([-2000, 1000, 1000]);
});

it('keeps a saved scenario independent from subsequent changes', () => {
  const { click, edit, value } = example('investment-scenarios');
  edit('years', '20');
  click('Save as baseline');
  edit('years', '5');
  expect(value('baseline.years')).toBe(20);
  expect(value('gap')).toBeLessThan(0);
  click('Restore baseline');
  expect(value('gap')).toBe(0);
});

it('rotates and projects the original point', () => {
  const { click, value } = example('matrix-calculator');
  const result = () => [value('result[0]'), value('result[1]'), value('det')];
  click('Rotate 90° counterclockwise');
  expect(result()).toEqual([-2, 3, 1]);
  click('Project onto the x-axis');
  expect(result()).toEqual([3, 0, 0]);
});

it('removes the effect of return order when withdrawals stop', () => {
  const { edit, value } = example('calc-standard-library');
  expect(value('difference')).toBe(900);
  edit('withdrawal', '0');
  expect(value('difference')).toBe(0);
});

it('updates three mortgage terms together and keeps the 20-year override local', () => {
  const { edit, value } = example('mortgage-modules');
  const payments = () => ['short', 'medium', 'long'].map(term => value(term + '.payment'));
  expect(payments()).toEqual([2531.57, 2149.29, 1798.65]);
  edit('amount', '360000');
  edit('annualRate', '0');
  expect(payments()).toEqual([2000, 1500, 1000]);
  expect(value('extra')).toBe(1000);
  expect(value('saved')).toBe(0);
});

it('compounds nominal savings and discounts by the imported annual price factors', () => {
  const { edit, value } = example('real-growth');
  const prices = 1.05 * 1.08 * 1.02;
  for (const rate of [5, 0, 12]) {
    edit('interest', String(rate));
    const nominal = 10000 * (1 + rate / 100) ** 3;
    expect(value('last.cash')).toBeCloseTo(nominal, 2);
    expect(value('last.real')).toBeCloseTo(nominal / prices, 2);
  }
  edit('deposit', '0');
  expect(value('last.real')).toBe(0);
});

it('stores independent drafts, swaps both records atomically and restores all fields', () => {
  const { click, edit, value } = example('compare-offers');
  const payments = () => ['draft', 'a', 'b'].map(slot => value('monthly(' + slot + ')'));
  const original = [2528.27, 2528.27, 3268.33];
  expect(payments()).toEqual(original);
  edit('amount', '360000');
  edit('rate', '0');
  edit('years', '20');
  click('Save as A');
  expect(value('interest(a)')).toBe(0);
  click('Restore B');
  expect(payments()).toEqual([3268.33, 1500, 3268.33]);
  click('Swap A and B');
  expect(payments()).toEqual([3268.33, 3268.33, 1500]);
  click('Restore A');
  edit('amount', '200000');
  click('Save as B');
  expect(payments()).toEqual([1634.17, 3268.33, 1634.17]);
  click('Reset offers');
  expect(payments()).toEqual(original);
});

it('loads a stable lot ID, sorts edits and keeps other lots with the same ticker', () => {
  const { click, edit, value, rowIds } = example('lot-editor');
  expect(rowIds()).toEqual(['2', '1']);
  expect(value('total')).toBe(360);
  click('Load lot');
  edit('price', '125');
  click('Save loaded lot');
  expect(rowIds()).toEqual(['1', '2']);
  expect(value('total')).toBe(460);
  click('Remove loaded lot');
  expect(value('total')).toBe(210);
  expect(rowIds()).toEqual(['2']);
  click('Add as new lot');
  expect(value('editing')).toBe(3);
  expect(value('total')).toBe(460);
  edit('lookup', '1');
  click('Load lot');
  expect(value('editing')).toBe(3);
  edit('lookup', '2');
  click('Load lot');
  click('Remove loaded lot');
  expect(value('total')).toBe(250);
  edit('lookup', '3');
  click('Load lot');
  click('Remove loaded lot');
  expect(value('total')).toBe(0);
  click('Add as new lot');
  expect(value('editing')).toBe(4);
});

it('refuses a ninth purchase without changing the loaded lot or total', () => {
  const { click, value } = example('lot-editor');
  for (let i = 0; i < 6; i++) click('Add as new lot');
  expect(value('editing')).toBe(8);
  expect(value('total')).toBe(810);
  click('Add as new lot');
  expect(value('len(lots)')).toBe(8);
  expect(value('editing')).toBe(8);
  expect(value('total')).toBe(810);
});
