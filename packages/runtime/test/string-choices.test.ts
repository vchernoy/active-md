// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

function fixture(calc: string, ...widgets: string[]) {
  const rendered = renderActive(['```calc\n' + calc + '\n```', ...widgets].join('\n\n'));
  expect(rendered.messages).toEqual([]);
  const root = document.createElement('div');
  root.innerHTML = rendered.html;
  document.body.append(root);
  return root;
}
afterEach(() => { document.body.innerHTML = ''; });

const codes = '::option[Long]{value=001}\n::option[Short]{value=1}\n::option[Other]{value="Фонд A"}\n:::';
const radio = ':::radio[Code]{input=code}\n' + codes;
const select = ':::select[Code]{input=code size=3}\n' + codes;
const selected = (root: HTMLElement) => root.querySelector<HTMLInputElement>('input[type=radio]:checked')?.value;

it('keeps exact strings across radio and listbox peers, restore, actions and reset', () => {
  const root = fixture('input code = "001" in ["001","1","Фонд A"]\ninput previous = ""',
    radio.replace('input=code', 'input=code apply="{previous: code, code: event.value}"'), select, ':value[code]');
  const list = root.querySelector('select')!;
  list.value = '1';
  const live = mount(root, { initialInputs: new Map([['code', 'Фонд A']]) });
  expect(list.value).toBe('Фонд A');
  expect(selected(root)).toBe('Фонд A');
  const short = root.querySelector<HTMLInputElement>('input[value="1"]')!;
  short.click();
  expect(list.value).toBe('1');
  expect(live.session.allInputValues().get('previous')).toBe('Фонд A');
  expect(root.querySelector('output')?.textContent).toBe('1');
  list.value = '001';
  list.dispatchEvent(new Event('change'));
  expect(selected(root)).toBe('001');
  expect(live.session.allInputValues().get('code')).toBe('001');
  expect(live.session.set('code', 1)).toBeDefined();
  expect(live.session.set('code', 'Фонд A')).toBeUndefined();
  expect(selected(root)).toBe('Фонд A');
  live.resetInputs();
  expect(list.value).toBe('001');
  expect(selected(root)).toBe('001');
  live.destroy();
  short.click();
  expect(live.session.allInputValues().get('code')).toBe('001');
});

it('constrains snapshots and atomic host writes to visible string choices even with no Calc domain', () => {
  const root = fixture('input code = "001"\ninput flag = 0', radio, select);
  const list = root.querySelector('select')!;
  list.value = '1';
  const live = mount(root, { initialInputs: new Map([['code', 'missing']]) });
  expect(selected(root)).toBe('1');
  expect(live.session.set('code', 'missing')).toContain('available');
  expect(live.session.apply('{flag:1, code:"missing"}')).toContain('available');
  expect(live.session.allInputValues().get('flag')).toBe(0);
  expect(list.value).toBe('1');
  live.destroy();
});

const checks = ':::checkbox[Codes]{input=codes}\n' + codes;
const multiple = ':::select[Codes]{input=codes multiple size=3}\n' + codes;
it('syncs string checkboxes and multiple select including sorted event values, host writes and reset', () => {
  const root = fixture('input codes = [] in ["001","1","Фонд A"]\ninput count = 0',
    checks.replace('input=codes', 'input=codes apply="{count: len(event.value)}"'), multiple);
  const list = root.querySelector('select')!;
  const boxes = [...root.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  const live = mount(root, { initialInputs: new Map([['codes', ['Фонд A', '1']]]) });
  const values = () => live.session.allInputValues().get('codes');
  expect(values()).toEqual(['1', 'Фонд A']);
  expect(boxes.map(b => b.checked)).toEqual([false, true, true]);
  boxes[0]!.click();
  expect(live.session.allInputValues().get('count')).toBe(3);
  expect(values()).toEqual(['001', '1', 'Фонд A']);
  expect([...list.selectedOptions].map(o => o.value)).toEqual(['001', '1', 'Фонд A']);
  list.options[1]!.selected = false;
  list.dispatchEvent(new Event('change'));
  expect(boxes.map(b => b.checked)).toEqual([true, false, true]);
  expect(values()).toEqual(['001', 'Фонд A']);
  expect(live.session.set('codes', ['1', '1'])).toContain('more than once');
  expect(live.session.set('codes', ['bad'])).toContain('string domain');
  expect(live.session.set('codes', [1])).toBeDefined();
  expect(values()).toEqual(['001', 'Фонд A']);
  live.resetInputs();
  expect(values()).toEqual([]);
  expect(list.selectedOptions).toHaveLength(0);
  expect(boxes.every(b => !b.checked)).toBe(true);
  live.destroy();
});

it('rolls back a rejected list edit without changing the string set or its peers', () => {
  const root = fixture('input codes = ["001"] in array[1..2] of string', checks, multiple);
  const list = root.querySelector('select')!;
  const live = mount(root);
  list.options[0]!.selected = false;
  list.dispatchEvent(new Event('change'));
  expect([...list.options].map(o => o.selected)).toEqual([true, false, false]);
  expect(live.session.allInputValues().get('codes')).toEqual(['001']);
  expect(root.textContent).toContain('last accepted choice');
  live.destroy();
});

it('distinguishes a selected empty string from no selection and preserves whitespace', () => {
  const opts = '\n::option[Blank]{value=""}\n::option[Space]{value=" "}\n:::';
  const root = fixture('input code = "" in ["", " "]', ':::radio[Code]{input=code}' + opts, ':::select[Code]{input=code}' + opts);
  const list = root.querySelector('select')!;
  const live = mount(root);
  expect(selected(root)).toBe('');
  expect(list.options[0]?.value).toBe('');
  list.selectedIndex = 1;
  list.dispatchEvent(new Event('change'));
  expect(selected(root)).toBe(' ');
  expect(live.session.allInputValues().get('code')).toBe(' ');
  list.selectedIndex = 0;
  list.dispatchEvent(new Event('change'));
  expect(selected(root)).toBe('');
  expect(live.session.allInputValues().get('code')).toBe('');
  live.destroy();
});

it('checks the copied host selection without trusting proxy reads or invoking item getters', () => {
  const root = fixture('input codes = ["001"]', checks, multiple);
  const live = mount(root);
  const disguised = new Proxy(['missing'], {
    get(target, key, receiver) { return key === '0' ? '1' : Reflect.get(target, key, receiver); },
  });
  expect(live.session.set('codes', disguised)).toContain('available');
  let reads = 0;
  const accessor = Object.defineProperty(['missing'], '0', { get() { reads++; return '1'; } });
  expect(live.session.set('codes', accessor)).toBeDefined();
  expect(reads).toBe(0);
  const revoked = Proxy.revocable(['1'], {});
  revoked.revoke();
  expect(live.session.set('codes', revoked.proxy)).toBeDefined();
  expect(live.session.allInputValues().get('codes')).toEqual(['001']);
  expect(root.querySelector('select')?.value).toBe('001');
  expect(root.querySelector<HTMLInputElement>('input:checked')?.value).toBe('001');
  live.destroy();
});
