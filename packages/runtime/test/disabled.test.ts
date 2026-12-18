// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

const header = '```calc\ninput enabled = 0 in 0..1\ninput amount = 5 in 0..10\ntwice = amount * 2\n```\n\n';
const fixture = (body: string) => {
  const root = document.createElement('div');
  const rendered = renderActive(header + body);
  root.innerHTML = rendered.html;
  return { root, messages: rendered.messages };
};
const controls = ':checkbox[Use amount]{input=enabled}\n\n:edit[Amount]{input=amount format=int disabled="not enabled"}\n\n::slider[Slide]{input=amount step=1 disabled="not enabled"}\n\n:value[twice]';

it('renders disabled, restores values, follows a checkbox, keeps formulas and respects step bounds', () => {
  const { root, messages } = fixture(controls);
  expect(messages).toEqual([]);
  const [edit, slider] = [...root.querySelectorAll<HTMLInputElement>('[data-active-input="amount"]')];
  expect(edit!.disabled && slider!.disabled).toBe(true);
  const live = mount(root, { initialInputs: new Map([['enabled', 1], ['amount', 10]]) });
  expect(edit!.disabled || slider!.disabled).toBe(false);
  const up = root.querySelector<HTMLButtonElement>('.active-step-up')!;
  const down = root.querySelector<HTMLButtonElement>('.active-step-down')!;
  expect(up.disabled).toBe(true);
  expect(down.disabled).toBe(false);
  const toggle = root.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  toggle.checked = !toggle.checked; toggle.dispatchEvent(new Event('change'));
  expect(edit!.disabled && slider!.disabled && up.disabled && down.disabled).toBe(true);
  edit!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
  expect(live.session.inputValues().get('amount')).toBe(10);
  live.session.set('amount', 8);
  expect(edit!.value).toBe('8');
  expect(slider!.value).toBe('8');
  expect(root.querySelector('[data-active-value="twice"]')!.textContent).toBe('16');
  expect(up.disabled && down.disabled).toBe(true);
  toggle.checked = !toggle.checked; toggle.dispatchEvent(new Event('change'));
  expect(up.disabled || down.disabled).toBe(false);
  live.resetInputs();
  expect(edit!.value).toBe('5');
  expect(edit!.disabled && slider!.disabled).toBe(true);
  live.session.set('enabled', 1);
  live.destroy();
  expect(edit!.disabled).toBe(true);
  expect(root.querySelector('.active-stepper')).toBeNull();
  live.session.set('enabled', 0);
  live.session.set('enabled', 1);
  expect(edit!.disabled).toBe(true);
});

it('disables only the named control and recovers after a condition error', () => {
  const { root, messages } = fixture('::edit[First]{input=amount disabled="1 / enabled - 1"}\n\n:slider[Second]{input=amount}');
  expect(messages[0]?.message).toMatch(/disabled: division by zero/);
  const edit = root.querySelector<HTMLInputElement>('input[type=number]')!;
  const error = root.querySelector<HTMLElement>('[data-active-disabled-error]')!;
  expect(edit.disabled).toBe(true);
  expect(error.textContent).toContain('division by zero');
  const live = mount(root);
  expect(root.querySelector<HTMLInputElement>('input[type=range]')!.disabled).toBe(false);
  live.session.set('enabled', 1);
  expect(edit.disabled).toBe(false);
  expect(error.hidden).toBe(true);
  live.session.set('enabled', 0);
  expect(edit.disabled).toBe(true);
  expect(error.hidden).toBe(false);
  live.destroy();
});

it('preserves a host-disabled input', () => {
  const { root } = fixture(':edit{input=amount disabled=enabled}');
  const edit = root.querySelector('input')!;
  edit.disabled = true;
  const live = mount(root);
  live.session.set('enabled', 1);
  live.session.set('enabled', 0);
  expect(edit.disabled).toBe(true);
  live.destroy();
});

it.each(['amount', 'twice > 0'])('rejects a control gated by its own input via %s', expression => {
  const { root, messages } = fixture(`:edit{input=amount disabled="${expression}"}`);
  expect(messages[0]?.message).toContain('depends on its own input');
  expect(root.querySelector('input')).toBeNull();
});

it('rejects empty or unknown conditions and warns about mutual gates', () => {
  expect(fixture(':edit{input=amount disabled=""}').messages[0]?.message).toMatch(/numeric condition/);
  expect(fixture(':slider{input=amount disabled=unknown}').messages[0]?.message).toMatch(/unknown name/);
  expect(fixture(':edit{input=amount disabled=enabled} :slider{input=enabled disabled=amount}').messages)
    .toContainEqual(expect.objectContaining({ severity: 'warning', message: expect.stringContaining('cycle') }));
});

it('treats any nonzero result as disabled and limits the number of conditions', () => {
  const { root, messages } = fixture(':edit{input=amount disabled="-2"}');
  expect(messages).toEqual([]);
  expect(root.querySelector('input')!.disabled).toBe(true);
  expect(root.querySelector('.active-error')).toBeNull();
  const excessive = fixture(':edit{input=amount disabled=enabled} '.repeat(257));
  expect(excessive.messages.at(-1)?.message).toContain('too many disabled conditions');
});

it.each([':edit', '::slider'])('defers %s conditions while hidden and refreshes on reveal alone', kind => {
  const { root, messages } = fixture([
    '```calc', 'input divisor = 0 in 0..2', '```', '',
    ':::when[enabled]', '', kind + '[Amount]{input=amount disabled="1 / divisor - 1"}', '', ':::',
  ].join('\n'));
  expect(messages).toEqual([]);
  const input = root.querySelector('input')!;
  const error = root.querySelector<HTMLElement>('[data-active-disabled-error]')!;
  const live = mount(root);
  expect(error.textContent).toBe('');
  live.session.set('divisor', 1);
  expect(input.disabled).toBe(true);
  live.session.set('divisor', 0);
  expect(error.textContent).toBe('');
  live.session.set('enabled', 1);
  expect(error.textContent).toContain('division by zero');
  live.session.set('divisor', 1);
  expect(input.disabled).toBe(false);
  expect(error.textContent).toBe('');
  live.session.set('enabled', 0);
  live.session.set('divisor', 2);
  expect(input.disabled).toBe(false);
  live.session.set('enabled', 1);
  expect(input.disabled).toBe(true);
  live.destroy();
});
