// @vitest-environment jsdom
import { prepareModules } from '@vchernoy/calc';
import { renderActive } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { mount } from '../src/index.js';

it('reuses exactly one snapshot on mount and preserves independent sessions and source lines', () => {
  const prices = [10, 15];
  const modules = prepareModules([
    { name: 'market', kind: 'value', value: { prices } },
    { name: 'fund', kind: 'calc', source: 'import market\nfn cost(n) n * market.prices[1]\nexport {cost}' },
  ]);
  if (!modules.ok) throw new Error('invalid fixture');
  prices[1] = 0;
  const page = [
    'Intro', '', '```calc', 'input n = 2', 'assert market.prices[0] == 10', '```', '',
    '```calc', 'value = fund.cost(n)', '```', '', '::edit[Shares]{input=n}', '', ':value[value]',
  ].join('\n');
  const result = renderActive(page, { modules });
  expect(result.messages).toEqual([]);
  const hosts = [document.createElement('div'), document.createElement('div')];
  for (const host of hosts) {
    host.innerHTML = result.html;
    const doc = host.querySelector<HTMLElement>('.active-doc')!;
    const sources = JSON.parse(doc.dataset.activeCalc!) as string[];
    expect(sources).toHaveLength(4);
    expect(sources.slice(0, 2)).toEqual(modules.blocks.map(b => b.text));
    expect(sources.join('')).not.toContain('assert');
    expect(JSON.parse(doc.dataset.activeCalcLines!)).toEqual([1, 1, 4, 9]);
    expect(host.querySelector('output')?.textContent).toBe('30');
  }
  const [first, second] = hosts.map(host => mount(host));
  expect(first!.program.diagnostics).toEqual([]);
  expect(first!.program.names.get('value')?.span).toEqual(result.program?.names.get('value')?.span);
  const edit = hosts[0]!.querySelector('input')!;
  edit.value = '4';
  edit.dispatchEvent(new Event('input', { bubbles: true }));
  expect(hosts.map(h => h.querySelector('output')?.textContent)).toEqual(['60', '30']);
  expect([...first!.session.allInputValues()]).toEqual([['n', 4]]);
  first!.resetInputs();
  expect(hosts[0]!.querySelector('output')?.textContent).toBe('30');
  first!.destroy();
  second!.destroy();
});

it('never interprets dataset text as Markdown, HTML, a control or an additional Calc block', () => {
  const label = '"><img src=x onerror="bad"><script>bad</script>\n```\n```calc\ninput surprise = 1\n```\n::edit[Oops]{input=surprise}';
  const modules = prepareModules([{ name: 'data', kind: 'value', value: { label } }]);
  if (!modules.ok) throw new Error('invalid fixture');
  const result = renderActive(':value[data.label]', { modules });
  expect(result.messages).toEqual([]);
  const host = document.createElement('div');
  host.innerHTML = result.html;
  expect(host.querySelector('output')?.textContent).toBe(label);
  const live = mount(host);
  expect(live.program.diagnostics).toEqual([]);
  expect(live.program.names.has('surprise')).toBe(false);
  expect(host.querySelector('output')?.textContent).toBe(label);
  expect(host.querySelector('input,img,script,[onerror]')).toBeNull();
  live.destroy();
});

it('names the module, not one of its lines, in an error of a call inside it, as the renderer does (#783)', () => {
  const modules = prepareModules([
    { name: 'base', kind: 'calc', source: 'fn inv(x) 1 / x\nexport { inv }' },
    { name: 'rates', kind: 'calc', source: 'import base\nfn half(x) base.inv(x) / 2\nexport { half }' },
  ]);
  if (!modules.ok) throw new Error('invalid fixture');
  const page = '```calc\ninput n = 0\nx = rates.half(n)\ny = base.inv(n)\n```\n\n::edit[N]{input=n}\n\n:value[x] :value[y]';
  const expected = ['division by zero (in base.inv, called in module rates)', 'division by zero (in base.inv, called on line 4)'];
  const result = renderActive(page, { modules });
  expect(result.messages.map(m => m.message)).toEqual(expected);
  const host = document.createElement('div');
  host.innerHTML = result.html;
  const live = mount(host);
  const shown = () => [...host.querySelectorAll('output')].map(o => o.textContent);
  const edit = host.querySelector('input')!;
  const type = (value: string) => { edit.value = value; edit.dispatchEvent(new Event('input', { bubbles: true })); };
  type('2');
  expect(shown()).toEqual(['0.25', '0.5']);
  type('0');
  expect(shown()).toEqual(expected.map(message => `⚠ ${message}`));
  expect(live.program.names.get('x')?.span).toEqual(result.program?.names.get('x')?.span);
  live.destroy();
});
