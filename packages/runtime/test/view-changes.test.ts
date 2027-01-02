// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createViewChanges } from '../src/view-changes.js';
import type { View } from '../src/view.js';

const view = (deps: string[], parent?: HTMLElement): View => {
  const el = document.createElement('div');
  parent?.append(el);
  return { el, deps: new Set(deps), update: () => { throw new Error('looking at a view does not draw it'); } };
};
const branch = (hidden: boolean): HTMLElement => {
  const el = document.createElement('div');
  el.dataset.activeWhen = 'on';
  el.hidden = hidden;
  return el;
};
const names = (...list: string[]) => new Set(list);

describe('views a change reaches', () => {
  it('takes the readers of a changed name, in page order', () => {
    const a = view(['x']), b = view(['y']), c = view(['y', 'x']);
    const changes = createViewChanges([a, b, c], [a, b, c]);
    expect(changes.take(names('x', 'z'), false)).toEqual([a, c]);
    expect(changes.take(names('z'), false)).toEqual([]);
  });

  it('takes at the start only views that the render did not show, also when names changed', () => {
    const shown = view(['x']), control = view(['x']);
    const changes = createViewChanges([control, shown], [shown]);
    expect(changes.take(names('x'), true)).toEqual([control]);
    expect(changes.take(names(), true)).toEqual([]);
  });

  it('takes a view once when its branch appears, whatever changed, and never while it is hidden', () => {
    const on = branch(true);
    const inside = view(['x'], on);
    const changes = createViewChanges([inside], [inside]);
    expect(changes.take(names('x'), false)).toEqual([]);
    on.hidden = false;
    expect(changes.take(names('other'), false)).toEqual([inside]);
    expect(changes.take(names('other'), false)).toEqual([]);
    on.hidden = true;
    expect(changes.take(names('x'), false)).toEqual([]);
    on.hidden = false;
    expect(changes.take(names(), true)).toEqual([inside]);
  });

  it('takes a view that the render hid, if its branch is open at the first look', () => {
    const on = branch(true), stays = branch(true);
    const inside = view([], on), hidden = view([], stays);
    const changes = createViewChanges([inside, hidden], [inside, hidden]);
    on.hidden = false;
    expect(changes.take(names(), true)).toEqual([inside]);
  });

  it('counts a hidden branch around a visible one, but not another hidden element', () => {
    const outer = branch(true), inner = branch(false), plain = document.createElement('div');
    outer.append(inner);
    plain.hidden = true;
    const nested = view(['x'], inner), other = view(['x'], plain);
    expect(createViewChanges([nested, other], [nested, other]).take(names('x'), false)).toEqual([other]);
  });
});
