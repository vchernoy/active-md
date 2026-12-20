// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

const fixture = (source: string, ...directives: string[]) => {
  const { html, messages } = renderActive(['```calc\n' + source + '\n```', ...directives, ':value[code]'].join('\n\n'));
  expect(messages).toEqual([]);
  document.body.innerHTML = html;
  return document.querySelector<HTMLInputElement>('input[type=text]')!;
};
const enter = (input: HTMLInputElement, text: string) => {
  input.value = text;
  input.dispatchEvent(new Event('input'));
};
const shown = () => document.querySelector('output')?.textContent;
afterEach(() => { document.body.innerHTML = ''; });

it('preserves raw text, keeps invalid drafts accessible, syncs peers and clears errors on reset', () => {
  const edit = fixture('input code = "001" in string[1..3]', ':edit[Code]{input=code help="Use a code"}', '::edit[Copy]{input=code}');
  const peer = document.querySelectorAll('input')[1]!;
  const live = mount(document.body, { initialInputs: new Map([['code', ' 1 ']]) });
  expect([edit.value, peer.value, shown()]).toEqual([' 1 ', ' 1 ', ' 1 ']);
  enter(edit, '😀😀😀');
  expect(peer.value).toBe('😀😀😀');
  enter(edit, '😀😀😀Z');
  expect(edit.value).toBe('😀😀😀Z');
  expect(shown()).toBe('😀😀😀');
  expect(edit.getAttribute('aria-invalid')).toBe('true');
  const description = () => edit.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)!.textContent);
  expect(description()).toEqual(['Use a code', expect.stringContaining('last accepted value')]);
  enter(peer, '1');
  expect(edit.value).toBe('1');
  expect(edit.checkValidity()).toBe(true);
  enter(edit, '');
  expect(edit.checkValidity()).toBe(false);
  live.resetInputs();
  expect([edit.value, peer.value, shown()]).toEqual(['001', '001', '001']);
  expect(edit.checkValidity()).toBe(true);
  expect(description()).toEqual(['Use a code', '']);
  live.destroy();
  expect(edit.hasAttribute('aria-describedby')).toBe(false);
});

it('does not run apply on restore, intermediate IME text, cancelled composition, trailing input or reset', () => {
  const edit = fixture('input code = ""\ninput count = 0\ninput previous = ""',
    '::edit{input=code apply="{code:event.value, previous:code, count:count+1}"}');
  edit.value = '001';
  const live = mount(document.body);
  const count = () => live.session.inputValues().get('count');
  expect([shown(), count()]).toEqual(['001', 0]);
  edit.dispatchEvent(new Event('compositionstart'));
  enter(edit, 'x');
  expect([shown(), count()]).toEqual(['001', 0]);
  edit.value = '字';
  edit.dispatchEvent(new Event('compositionend'));
  expect([shown(), count(), live.session.allInputValues().get('previous')]).toEqual(['字', 1, '001']);
  edit.dispatchEvent(new Event('input'));
  edit.dispatchEvent(new Event('compositionstart'));
  edit.dispatchEvent(new Event('compositionend'));
  expect(count()).toBe(1);
  live.resetInputs();
  enter(edit, '字');
  expect([shown(), count()]).toEqual(['字', 1]);
  enter(edit, '');
  expect([shown(), count()]).toEqual(['', 2]);
  live.destroy();
  enter(edit, 'ignored');
  expect(count()).toBe(2);
});

it('honors disabled, guards, and atomic validation of single-line strings', () => {
  const edit = fixture('input code = "A"\ninput locked = 1\ninput count = 0',
    `::edit{input=code disabled=locked apply="{count:count+1}" require='event.value != "Z"' message="Unknown code"}`);
  const live = mount(document.body);
  expect(edit.disabled).toBe(true);
  enter(edit, 'B');
  expect(shown()).toBe('A');
  live.session.set('locked', 0);
  enter(edit, 'Z');
  expect(edit.validationMessage).toContain('Unknown code');
  expect(shown()).toBe('A');
  for (const value of ['a\nb', '\r', '\0']) {
    expect(live.session.set('code', value)).toContain('single line');
    expect(live.session.apply('{count:1, code:' + JSON.stringify(value) + '}')).toContain('single line');
    expect(live.session.inputValues().get('count')).toBe(0);
  }
  enter(edit, '<img src=x>');
  expect(document.querySelector('img')).toBeNull();
  expect(shown()).toBe('<img src=x>');
  expect(live.session.inputValues().get('count')).toBe(1);
  live.destroy();
});

it('respects string choices when a text edit shares the same input', () => {
  const edit = fixture('input code = "001"', ':edit{input=code}',
    ':::select[Code]{input=code}\n::option[Long]{value=001}\n::option[Short]{value=1}\n:::');
  const live = mount(document.body);
  const select = document.querySelector('select')!;
  enter(edit, '01');
  expect(edit.validationMessage).toContain('available');
  expect(select.value).toBe('001');
  enter(edit, '1');
  expect(select.value).toBe('1');
  select.value = '001';
  select.dispatchEvent(new Event('change'));
  expect(edit.value).toBe('001');
  live.destroy();
});

it('uses the visible field label and scalar limits in reader feedback, preserving host diagnostics', () => {
  const edit = fixture('input code = "A" in string[1..3]', ':edit[Fund ticker]{input=code}');
  const live = mount(document.body);
  expect(live.session.set('code', 'ABCD')).toBe('"code" has string length 4, expected 1..3');
  enter(edit, 'ABCD');
  expect(edit.validationMessage).toBe('Fund ticker needs 1 to 3 characters');
  expect(edit.title).toBe(edit.validationMessage);
  expect(document.body.textContent).toContain('Fund ticker needs 1 to 3 characters. Results use the last accepted value.');
  enter(edit, '😀😀😀');
  expect(shown()).toBe('😀😀😀');
  enter(edit, 'a'.repeat(4097));
  expect(edit.validationMessage).toBe('Fund ticker needs valid text of up to 4096 UTF-8 bytes');
  live.destroy();
});

it('keeps a custom rejection message', () => {
  const edit = fixture('input code = "A" in string[1]', '::edit[Fund]{input=code apply="{code:event.value}" require="0" message="Fund unavailable"}');
  const live = mount(document.body);
  enter(edit, 'B');
  expect(edit.validationMessage).toBe('Fund unavailable');
  live.destroy();
});
