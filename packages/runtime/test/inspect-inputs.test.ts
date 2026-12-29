// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import type { InputValue } from '@vchernoy/calc';
import { inspectInputs, mount } from '../src/index.js';

function render(md: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = renderActive(md, { locale: 'en-US' }).html;
  return root;
}

describe('inspectInputs (#746)', () => {
  it('reads authored defaults without mutating the DOM', () => {
    const root = render([
      '```calc',
      'input amount = 100 in 0..1000',
      'input tier = 10 in [10, 20]',
      'input label = "core" in ["core", "sat"]',
      'input extras = [1] in array[..3] of [1, 2, 3]',
      'input pair = {a: 2, b: 3}',
      '```',
      '',
      ':edit[Amount]{input=amount}',
      '',
      ':::radio[Tier]{input=tier}',
      '::option[Basic]{value=10}',
      '::option[Pro]{value=20}',
      ':::',
      '',
      ':::select[Label]{input=label}',
      '::option[Core]{value=core}',
      '::option[Sat]{value=sat}',
      ':::',
      '',
      ':::checkbox[Extras]{input=extras}',
      '::option[One]{value=1}',
      '::option[Two]{value=2}',
      ':::',
    ].join('\n'));
    const before = root.innerHTML;
    const inspected = inspectInputs(root, { locale: 'en-US' });
    expect(root.innerHTML).toBe(before);
    expect(inspected.accepted).toBe(true);
    expect(inspected.defaults).toEqual(new Map<string, InputValue>([
      ['amount', 100],
      ['tier', 10],
      ['label', 'core'],
      ['extras', [1]],
      ['pair', { a: 2, b: 3 }],
    ]));
    expect(inspected.values).toEqual(inspected.defaults);
  });

  it('validates initialInputs against both Calc and widget domains', () => {
    const root = render([
      '```calc',
      'input tier = 10 in 0..100',
      'input extras = [] in array[..2] of [1, 2, 3]',
      'input note = "ok" in string[1..5]',
      '```',
      '',
      ':::radio[Tier]{input=tier}',
      '::option[Standard]{value=10}',
      '::option[Express]{value=25}',
      ':::',
      '',
      ':::checkbox[Extras]{input=extras}',
      '::option[One]{value=1}',
      '::option[Two]{value=2}',
      ':::',
      '',
      ':edit[Note]{input=note}',
    ].join('\n'));

    const exact = inspectInputs(root, {
      locale: 'en-US',
      initialInputs: new Map<string, InputValue>([
        ['tier', 25],
        ['extras', [1, 2]],
        ['note', 'hello'],
      ]),
    });
    expect(exact.accepted).toBe(true);
    expect(exact.values.get('tier')).toBe(25);
    expect(exact.values.get('extras')).toEqual([1, 2]);
    expect(exact.values.get('note')).toBe('hello');

    // Rejected by radio widget domain even though Calc allows 0..100.
    const badRadio = inspectInputs(root, {
      locale: 'en-US',
      initialInputs: new Map<string, InputValue>([
        ['tier', 50],
        ['extras', [1]],
        ['note', 'hi'],
      ]),
    });
    expect(badRadio.accepted).toBe(false);
    expect(badRadio.values.get('tier')).toBe(10);
    expect(badRadio.values.get('extras')).toEqual([1]);

    // Unsorted checkbox array is normalized, so accepted is false.
    const unsorted = inspectInputs(root, {
      locale: 'en-US',
      initialInputs: new Map<string, InputValue>([
        ['tier', 10],
        ['extras', [2, 1]],
        ['note', 'ok'],
      ]),
    });
    expect(unsorted.accepted).toBe(false);
    expect(unsorted.values.get('extras')).toEqual([1, 2]);

    // Missing or extra keys mark accepted as false.
    expect(inspectInputs(root, {
      locale: 'en-US',
      initialInputs: new Map<string, InputValue>([['tier', 10]]),
    }).accepted).toBe(false);
    expect(inspectInputs(root, {
      locale: 'en-US',
      initialInputs: new Map<string, InputValue>([
        ['tier', 10],
        ['extras', []],
        ['note', 'ok'],
        ['unknown', 1],
      ]),
    }).accepted).toBe(false);
  });

  it.each([
    ['record', 'input pair = {a: 2, b: 3}', 'pair', { a: 4, b: 5 }],
    ['array', 'input items = ["a"] in array[..3] of ["a", "b", "c"]', 'items', ['b', 'c']],
  ] as const)('matches mount for descriptor-safe %s snapshots without invoking getters', (_kind, declaration, name, value) => {
    const rendered = renderActive('```calc\n' + declaration + '\n```', { locale: 'en-US' });
    expect(rendered.messages).toEqual([]);
    const root = document.createElement('div');
    root.innerHTML = rendered.html;
    const before = root.innerHTML;
    const get = vi.fn(() => { throw new Error('snapshot getter must not run'); });
    const candidate = new Proxy(value, { get(target, key, receiver) {
      // Calc reads array length, then validates string-array members through descriptors.
      if (Array.isArray(target) && key === 'length') return Reflect.get(target, key, receiver);
      return get();
    } });
    const initialInputs = new Map<string, InputValue>([[name, candidate as InputValue]]);
    const copy = root.cloneNode(true) as HTMLElement;
    const live = mount(copy, { initialInputs });
    const mountedValues = live.session.allInputValues();
    live.destroy();

    const inspected = inspectInputs(root, { initialInputs });
    expect(inspected.accepted).toBe(true);
    expect(inspected.values).toEqual(mountedValues);
    expect(inspected.values.get(name)).toEqual(value);
    expect(inspected.defaults.get(name)).not.toEqual(value);
    expect(root.innerHTML).toBe(before);
    expect(get).not.toHaveBeenCalled();
  });

  it('throws when no .active-doc element exists', () => {
    expect(() => inspectInputs(document.createElement('div'))).toThrow(/no \.active-doc/);
  });
});
