// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createLiveLabels } from '../src/live-labels.js';
import type { View } from '../src/view.js';

function value(name: string): View {
  const el = document.createElement('output');
  el.dataset.activeValue = name;
  return { el, deps: new Set([name]), update: () => {} };
}

it('finds the live values inside labels, and makes a view follow them', () => {
  const a = value('a'), b = value('b'), elsewhere = value('c');
  const label = document.createElement('span');
  label.append('Total ', a.el, ' of ', b.el);
  const live = createLiveLabels([a, b, elsewhere]);
  expect(live.deps([label, null, undefined])).toEqual(['a', 'b']);
  const chart: View = { el: document.createElement('figure'), deps: new Set(), update: () => {} };
  expect(live.follow(chart, [label, undefined])).toBe(chart);
  expect([a.readers, b.readers, elsewhere.readers]).toEqual([[chart], [chart], undefined]);
});

it('ignores a value that belongs to another scope', () => {
  const label = document.createElement('span');
  label.append(value('other').el);
  expect(createLiveLabels([]).deps([label])).toEqual([]);
});
