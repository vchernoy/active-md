// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

const calc = '```calc\ninput cost = 10 in 0..100\n```\n\n';
const md = calc + ':edit[Cost]{input=cost prefix="$" suffix=" per year" help="Include recurring fees."}\n\n'
  + '::edit[Rate]{input=cost format=fixed:2 suffix="%" help="Use whole percentages."}';

it('renders literal notes in static HTML and keeps them separate from the name and value', () => {
  const { html, messages } = renderActive(calc + ':edit[Cost]{input=cost prefix="<b>" suffix="&amp;" help="**literal** {{cost}}"}');
  expect(messages).toEqual([]);
  document.body.innerHTML = html;
  const box = document.querySelector('input')!;
  expect(box.getAttribute('aria-label')).toBe('Cost');
  expect(box.getAttribute('aria-description')).toBe('<b> & **literal** {{cost}}');
  expect(box.value).toBe('10');
  expect(document.querySelector('label b, label strong')).toBeNull();
  expect(document.querySelector('.active-edit-prefix')?.textContent).toBe('<b>');
  expect(document.querySelector('.active-edit-help')?.textContent).toBe('**literal** {{cost}}');
  expect(renderActive(calc + ':slider{input=cost help="No"}').messages[0]?.message).toContain('slider accepts only');
  expect(renderActive(calc + ':edit{input=cost}').html).not.toMatch(/aria-description|active-edit-/);
});

it('associates each edit with its own units, help and error across repeated mounts', () => {
  const { html, messages } = renderActive(md, { locale: 'en-US' });
  expect(messages).toEqual([]);
  document.body.innerHTML = '<div>' + html + '</div><div>' + html + '</div>';
  const roots = Array.from(document.body.children) as HTMLElement[];
  for (let pass = 0; pass < 2; pass++) {
    const mounts = roots.map(root => mount(root, { locale: 'en-US' }));
    const boxes = Array.from(document.querySelectorAll<HTMLInputElement>('input[data-active-input]'));
    const notes = (box: HTMLInputElement) => box.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)!);
    const ids = boxes.flatMap(box => notes(box).map(n => n.id));
    expect(new Set(ids).size).toBe(14);
    const [plain, formatted] = boxes as [HTMLInputElement, HTMLInputElement];
    expect(notes(plain).map(n => n.textContent)).toEqual(['$', ' per year', 'Include recurring fees.', '']);
    const enter = (text: string) => {
      formatted.value = text;
      formatted.dispatchEvent(new Event('input', { bubbles: true }));
    };
    enter('101');
    expect(notes(formatted).map(n => n.textContent)).toEqual(['%', 'Use whole percentages.', expect.stringContaining('100')]);
    expect(plain.value).toBe('10');
    enter('12.25');
    expect(plain.value).toBe('12.25');
    expect(notes(formatted).at(-1)!.textContent).toBe('');
    expect(boxes[2]!.value).toBe('10');
    for (const handle of mounts) { handle.resetInputs(); handle.destroy(); }
    expect(document.querySelector('[id^=active-edit-note-], [aria-describedby]')).toBeNull();
    expect(formatted.getAttribute('aria-description')).toBe('% Use whole percentages.');
  }
});
