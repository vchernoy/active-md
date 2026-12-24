// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

const calc = '```calc\ninput price = 20\ninput days = 2 in 1..7\ninput lock = 0\ntotal = (price + lock * 2) * days\n```\n\n';

it('groups named controls with a labelled read-only output, before and after mounting', () => {
  const result = renderActive(calc + ':::controls[Rental & <img src=x>]\n::checkbox[Add lock]{input=lock}\n' +
    '::edit[Daily rate]{input=price}\n::slider[Days]{input=days step=1}\n\nTotal USD: :value[total]{format=fixed:2}\n:::',
    { locale: 'en-US' });
  expect(result.messages).toEqual([]);
  const root = document.createElement('div');
  root.innerHTML = result.html;
  document.body.replaceChildren(root);
  const group = root.querySelector('fieldset.active-controls')!;
  expect(group.firstElementChild?.tagName).toBe('LEGEND');
  expect(group.firstElementChild?.textContent).toBe('Rental & <img src=x>');
  expect(group.querySelector('img')).toBeNull();
  const total = group.querySelector<HTMLOutputElement>('.active-control-group .active-result > output')!;
  expect(total.labels[0]?.firstChild?.textContent?.trim()).toBe('Total USD:');
  expect(total.value).toBe('40.00');
  expect(total.tabIndex).toBe(-1);
  const live = mount(root);
  group.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
  expect(total.value).toBe('44.00');
  live.session.set('days', 3);
  expect(total.value).toBe('66.00');
  live.destroy();
});

it('updates a chart and labelled output inside a group containing prose and a link', () => {
  const result = renderActive(calc + '::::controls[Rental]\n::edit[Daily rate]{input=price}\n\n'
    + 'Total USD: :value[total]{format=fixed:2}\n\n'
    + ':::pie[Costs]\n::slice[Rental]{value=total}\n::slice[Fixed fee]{value=40}\n:::\n\n'
    + '[Details](/rental)\n::::', { locale: 'en-US' });
  expect(result.messages).toEqual([]);
  const root = document.createElement('div');
  root.innerHTML = result.html;
  document.body.replaceChildren(root);
  const group = root.querySelector('fieldset.active-controls')!;
  const total = group.querySelector<HTMLOutputElement>('.active-result > output')!;
  const shares = () => [...group.querySelectorAll('.active-chart-share')].map(el => el.textContent);
  expect(total.value).toBe('40.00');
  expect(shares()).toEqual(['50%', '50%']);
  expect(group.querySelector('a')?.getAttribute('href')).toBe('/rental');
  const mounted = mount(root, { locale: 'en-US' });
  const price = group.querySelector<HTMLInputElement>('input[data-active-input="price"]')!;
  price.value = '60';
  price.dispatchEvent(new Event('input', { bubbles: true }));
  expect(total.value).toBe('120.00');
  expect(shares()).toEqual(['75%', '25%']);
  mounted.destroy();
});
