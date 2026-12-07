// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

const text = readFileSync(new NodeURL('../../../examples/monitor.md', import.meta.url), 'utf8');

/** The bold lead of each shown verdict block of one group (sharpness or link). */
function shown(root: HTMLElement, variable: string): string[] {
  return [...root.querySelectorAll<HTMLElement>('[data-active-when]')]
    .filter(block => new RegExp(`\\b${variable}\\b`).test(block.dataset.activeWhen!) && !block.hidden)
    .map(block => block.querySelector('strong')!.textContent!.replace(/[:.]$/, ''));
}

const cases: [number, number, number, number, number, string, string][] = [
  // preset, diagonal, refresh, depth, crisp → sharpness verdict, link verdict
  [3, 27, 60, 8, 200, 'Sharp', 'DisplayPort 1.2 is enough'],
  [4, 27, 120, 8, 200, 'Crisp', 'You need DisplayPort 2.1 at UHBR20'],
  [1, 27, 60, 8, 200, 'Coarse', 'DisplayPort 1.2 is enough'],
  // A threshold below 140: Full HD at 20 inches is about 110 PPI, crisp by the reader's own goal.
  [1, 20, 60, 8, 100, 'Crisp', 'DisplayPort 1.2 is enough'],
  [1, 27, 60, 8, 100, 'Coarse', 'DisplayPort 1.2 is enough'],
  // QHD at 27 inches is about 109 PPI: below 140.
  [2, 27, 144, 10, 200, 'Coarse', 'You need DisplayPort 1.4'],
  [2, 20, 144, 10, 200, 'Sharp', 'You need DisplayPort 1.4'],
  [3, 27, 120, 8, 200, 'Sharp', 'You need DisplayPort 2.1'],
  [6, 32, 144, 10, 200, 'Crisp', 'Beyond even the fastest DisplayPort link'],
];

it.each(cases)('monitor example: preset %i, %s in, %s Hz, %s-bit, crisp from %s → exactly one verdict each', async (preset, diagonal, refresh, depth, crisp, sharpness, link) => {
  const root = document.createElement('div');
  const rendered = renderActive(text);
  expect(rendered.messages).toEqual([]);
  root.innerHTML = rendered.html;
  const live = mount(root, { initialInputs: new Map([['preset', preset], ['diagonal', diagonal], ['refresh', refresh], ['depth', depth], ['crisp', crisp]]) });
  await live.settled();
  expect([...live.session.inputValues()]).toEqual([['preset', preset], ['diagonal', diagonal], ['refresh', refresh], ['depth', depth], ['crisp', crisp]]);
  expect(shown(root, 'ppi')).toEqual([sharpness]);
  expect(shown(root, 'needed')).toEqual([link]);
  live.destroy();
});
