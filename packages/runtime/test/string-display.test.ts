// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { expect, it, onTestFinished } from 'vitest';
import { mount } from '../src/index.js';

const doc = (calc: string, directives: string) => '```calc\n' + calc + '\n```\n\n' + directives;
const render = (md: string) => {
  const { html, messages } = renderActive(md, { locale: 'en-US' });
  const root = document.createElement('div');
  root.innerHTML = html;
  return { root, messages };
};

it('shows data as isolated text in standalone outputs and sorted cells on the server and on edits', () => {
  const hostile = '</output><img src=x onerror="run()"> **bold** $x$ {{1}} \r\n \u0000 مرحبا 💰';
  const normalized = hostile.replace('\r\n', '\n').replace('\u0000', '\ufffd');
  const source = (initial: number) => doc(`input flip = ${initial} in 0..1
plans = [{label: "Базовый", price: 20}, {label: ${JSON.stringify(hostile)}, price: 10}]
choice = if flip then plans[1] else plans[0]
`, `:value[choice.label]

:::table[Plans]{rows=plans limit=2 sortBy="if flip then row.price else -row.price" format=fixed:2}
::col[Name]{value=row.label}
::col[Price]{value=row.price}
:::`);
  const { root, messages } = render(source(0));
  expect(messages).toEqual([]);
  const output = root.querySelector('output')!;
  expect(output.dir).toBe('auto');
  expect(output.textContent).toBe('Базовый');
  expect(root.querySelector('tbody tr:last-child th[dir=auto]')?.textContent).toBe(normalized);
  const mounted = mount(root, { locale: 'en-US' });
  onTestFinished(() => mounted.destroy());
  mounted.session.set('flip', 1);
  expect(output.textContent).toBe(normalized);
  expect(root.querySelector('tbody th')?.textContent).toBe(normalized);
  expect(root.querySelector('tbody td')?.textContent).toBe('10.00');
  expect(root.querySelector('img, .katex, strong')).toBeNull();
  const server = render(source(1)).root;
  expect(server.querySelector('output')?.outerHTML).toBe(output.outerHTML);
  expect(server.querySelector('tbody')?.innerHTML).toBe(root.querySelector('tbody')?.innerHTML);
  mounted.session.reset();
  expect(output.textContent).toBe('Базовый');
});

it('diagnoses explicit numeric formats on text and requires a numeric sort key', () => {
  const rows = 'plans = [{label: "Basic"}]';
  const inline = render(doc(rows, ':value[plans[0].label]{format=int}'));
  expect(inline.messages).toContainEqual(expect.objectContaining({ line: 5, severity: 'error', message: expect.stringContaining('format requires a number') }));
  const table = (attrs: string, col: string) => render(doc(rows, `:::table[Title]{rows=plans limit=1${attrs}}
::col[Name]{value=row.label${col}}
:::`));
  expect(table('', ' format=int').messages).toContainEqual(expect.objectContaining({ line: 6, severity: 'error', message: expect.stringContaining('format requires a number') }));
  expect(table(' sortBy=row.label', '').messages).toContainEqual(expect.objectContaining({ line: 5, severity: 'error', message: expect.stringContaining('sortBy') }));
});

it('bounds repeated UTF-8 output across views and reclaims bytes on edits', () => {
  const full = '😀'.repeat(1024);
  const md = doc(`input large = 1 in 0..1
label = if large then "${full}" else "small"`, Array(65).fill(':value[label]').join(' '));
  const { root, messages } = render(md);
  expect(messages).toContainEqual(expect.objectContaining({ severity: 'error', message: expect.stringContaining('256 KiB') }));
  const mounted = mount(root);
  onTestFinished(() => mounted.destroy());
  for (let i = 0; i < 2; i++) {
    expect(root.querySelectorAll('output.active-error')).toHaveLength(1);
    expect(root.querySelectorAll('output[dir=auto]')).toHaveLength(64);
    mounted.session.set('large', 0);
    expect(root.querySelectorAll('output.active-error')).toHaveLength(0);
    expect(root.querySelectorAll('output[dir=auto]')).toHaveLength(65);
    mounted.session.set('large', 1);
  }
});

it('counts already rendered table strings against the same live budget as standalone values', () => {
  const md = doc(`input large = 0 in 0..1
unit = "${'x'.repeat(4096)}"
label = if large then unit else ""
rows = for i in range(1, 64) do {id: i, title: unit}`, `:::table[Names]{rows=rows limit=64}
::col[Name]{value=row.title}
:::

:value[label]`);
  const { root, messages } = render(md);
  expect(messages).toEqual([]);
  expect(root.querySelectorAll('tbody th[dir=auto]')).toHaveLength(64);
  const mounted = mount(root);
  onTestFinished(() => mounted.destroy());
  mounted.session.set('large', 1);
  expect(root.querySelector('output')?.textContent).toContain('256 KiB');
  mounted.session.set('large', 0);
  expect(root.querySelector('output')?.textContent).toBe('');
});

it('retries independent outputs and table cells when another view releases string bytes', () => {
  const md = doc(`input large = 1 in 0..1
unit = "${'x'.repeat(4096)}"
label = if large then unit else "small"
last = "End"
rows = [{label: last}]`, Array(64).fill(':value[label]').join(' ') + `

:value[last]

:::table[Constant]{rows=rows limit=1}
::col[Value]{value=row.label}
:::`);
  const { root } = render(md);
  const last = root.querySelector('output[data-active-value="last"]')!;
  expect(last.textContent).toContain('256 KiB');
  expect(root.querySelector('tbody th')?.textContent).toContain('256 KiB');
  const mounted = mount(root);
  onTestFinished(() => mounted.destroy());
  mounted.session.set('large', 0);
  expect(last.textContent).toBe('End');
  expect(root.querySelector('tbody th')?.textContent).toBe('End');
  expect(root.querySelector('.active-error')).toBeNull();
});
