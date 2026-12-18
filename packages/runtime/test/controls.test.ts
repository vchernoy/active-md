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
