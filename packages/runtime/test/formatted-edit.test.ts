// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { describe, expect, it, vi } from 'vitest';
import { mount } from '../src/index.js';
import { boxFormat, boxWidth, parseBox, showBox, stepBox } from '../src/formatted-input.js';
import { parseFormat, type Format } from '@vchernoy/calc';

const calc = '```calc\ninput balance = 1500000 in 0..100000000\ninput rate = 2.5 in 0..20\ninput delta = -1200\nresult = balance * 2\n```\n\n';

function setup(md: string, locale = 'en-US', mountLocale = locale) {
  const host = document.createElement('div');
  const rendered = renderActive(md, { locale });
  host.innerHTML = rendered.html;
  document.body.append(host);
  const handle = mount(host, { locale: mountLocale });
  const box = (name: string) => host.querySelector<HTMLInputElement>(`input[data-active-input="${name}"]`)!;
  const type = (name: string, text: string) => {
    const el = box(name);
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  return { host, rendered, box, type, handle };
}

describe('parseBox', () => {
  it('reads each locale\'s grouping, decimal and minus', () => {
    expect(parseBox('1,500,000.25', 'en-US')).toBe(1500000.25);
    expect(parseBox('1 500 000,25', 'ru-RU')).toBe(1500000.25);
    expect(parseBox('1 500 000,25', 'ru-RU')).toBe(1500000.25);
    expect(parseBox('1.500.000,25', 'de-DE')).toBe(1500000.25);
    expect(parseBox('-1,200', 'en-US')).toBe(-1200);
    expect(parseBox('−1 200', 'ru-RU')).toBe(-1200);
    expect(parseBox('1500000', 'ru-RU')).toBe(1500000);
  });
  it.each(['ar-EG', 'fa-IR', 'he-IL', 'hi-IN', 'de-CH', 'fr-FR'])('reads back what it shows in %s', locale => {
    for (const spec of ['int', 'fixed:2']) {
      const box = { format: parseFormat(spec) as Format, digits: spec === 'int' ? 0 : 2, locale };
      for (const value of [0, 7, -1200, 1500000, -98765.43]) {
        const shown = spec === 'int' ? Math.round(value) : value;
        expect(parseBox(showBox(shown, box), locale)).toBe(shown);
      }
    }
  });
  it('reads empty or other text as NaN', () => {
    for (const text of ['', ' ', 'abc', '1,2,3x', '1..2', '--1']) expect(parseBox(text, 'en-US')).toBeNaN();
  });
});

describe('stepBox and boxWidth', () => {
  it('steps by the step, rounded and kept in range', () => {
    expect(stepBox(0.1, 1, '0.2', '', '')).toBe(0.3);
    expect(stepBox(99, 1, '5', '0', '100')).toBe(100);
    expect(stepBox(1, -1, 'any', '0', '')).toBe(0);
    expect(stepBox(2.5, 1, '1', '', '')).toBe(3.5);
    expect(stepBox(0.0000001, 1, '1e-7', '', '')).toBe(0.0000002);
    // Steps count from the current value, not from min, so a start off min's grid stays on its own grid.
    expect(stepBox(1000000, 1, '1000', '1', '100000000')).toBe(1001000);
    expect(stepBox(1000000, -1, '1000', '1', '100000000')).toBe(999000);
  });
  it('fits the widest formatted bound', () => {
    const input = document.createElement('input');
    input.type = 'text';
    input.dataset.activeFormat = 'int';
    const box = boxFormat(input, 'en-US')!;
    expect(boxWidth(box, '0', '100000000', '1,500,000')).toBe('100,000,000'.length + 1);
    // Without both bounds: at least 8, like a plain number box, so a formatted and a plain 1000 are equally wide.
    expect(boxWidth(box, '', '', '1,000')).toBe(8);
    expect(boxWidth(box, '0', '', '1,000')).toBe(8);
    expect(boxWidth(box, '', '', '123,456,789')).toBe(12);
    expect(boxWidth(box, '0', '100', '50')).toBe(4);
  });
});

describe('renderer', () => {
  it('renders a grouped text spin button for format=int', () => {
    const { rendered, box } = setup(calc + '::edit[Balance]{input=balance format=int}');
    expect(rendered.messages).toEqual([]);
    const el = box('balance');
    expect(el.type).toBe('text');
    expect(el.value).toBe('1,500,000');
    expect(el.getAttribute('role')).toBe('spinbutton');
    expect(el.getAttribute('inputmode')).toBe('numeric');
    expect(el.getAttribute('aria-valuenow')).toBe('1500000');
    expect(el.getAttribute('aria-valuemin')).toBe('0');
    expect(el.getAttribute('aria-valuemax')).toBe('100000000');
    expect(el.getAttribute('aria-valuetext')).toBe('1,500,000');
  });
  it('uses the document locale and decimals for fixed:N', () => {
    const { box } = setup(calc + '::edit[Rate]{input=rate format=fixed:2}', 'ru-RU');
    expect(box('rate').value).toBe('2,50');
    expect(box('rate').getAttribute('inputmode')).toBe('decimal');
  });
  it('lets an unbounded box take a minus sign', () => {
    const { box } = setup(calc + '::edit[Delta]{input=delta format=int}');
    expect(box('delta').getAttribute('inputmode')).toBe('text');
    expect(box('delta').value).toBe('-1,200');
  });
  it('keeps plain edits as number boxes', () => {
    expect(setup(calc + '::edit[Balance]{input=balance}').box('balance').type).toBe('number');
  });
  it.each([
    ['format=percent', 'format=int or format=fixed:N'],
    ['format=fixed:0 step=0.5', 'step 0.5 needs more decimals'],
  ])('rejects %s', (attrs, message) => {
    const md = calc.replace('rate = 2.5', 'rate = 2') + `::edit[Rate]{input=rate ${attrs}}`;
    expect(renderActive(md).messages.map(m => m.message).join('\n')).toContain(message);
  });
  it('rejects a start value the format would round', () => {
    expect(renderActive(calc + '::edit[Rate]{input=rate format=int}').messages.map(m => m.message).join('\n')).toContain('rate starts at 2.5');
  });
});

describe('runtime', () => {
  it('accepts grouped text, re-formats on commit and updates results', () => {
    const { host, box, type } = setup(calc + '::edit[Balance]{input=balance format=int}\n\n:value[result]{format=int}');
    type('balance', '2000000');
    expect(box('balance').value).toBe('2,000,000');
    expect(box('balance').getAttribute('aria-valuenow')).toBe('2000000');
    expect(host.querySelector('output[data-active-value="result"]')!.textContent).toBe('4,000,000');
  });
  it('keeps typed digits the format would hide', () => {
    const { box, type } = setup(calc + '::edit[Rate]{input=rate format=fixed:1}');
    type('rate', '3.25');
    expect(box('rate').value).toBe('3.25');
    expect(box('rate').getAttribute('aria-valuenow')).toBe('3.25');
  });
  it('explains text it can\'t read and out-of-range numbers in the box\'s format', () => {
    const { box, type } = setup(calc + '::edit[Balance]{input=balance format=int}');
    type('balance', 'lots');
    expect(box('balance').getAttribute('aria-invalid')).toBe('true');
    expect(box('balance').getAttribute('aria-valuenow')).toBe('1500000');
    type('balance', '200,000,000');
    expect(box('balance').title).toBe('enter a number from 0 to 100,000,000');
    expect(box('balance').value).toBe('200,000,000');
  });
  it('steps with the arrow keys', () => {
    const { box } = setup(calc + '::edit[Rate]{input=rate format=fixed:1 step=0.5}');
    box('rate').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(box('rate').value).toBe('3.0');
    box('rate').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    box('rate').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(box('rate').value).toBe('2.0');
  });
  it('stays in sync with a slider for the same input', () => {
    const { box, host } = setup(calc + '::edit[Balance]{input=balance format=int}\n\n::slider[Balance]{input=balance step=500000}');
    const slider = host.querySelector<HTMLInputElement>('input[type="range"]')!;
    slider.value = '3000000';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(box('balance').value).toBe('3,000,000');
  });
  it('shows a peer\'s value unrounded and keeps it across a remount', () => {
    const md = calc + '::edit[Rate]{input=rate format=fixed:1}\n\n::edit[Rate plain]{input=rate}\n\n:value[rate]';
    const { host, box, handle } = setup(md);
    const plain = host.querySelector<HTMLInputElement>('input[type="number"]')!;
    plain.value = '3.25';
    plain.dispatchEvent(new Event('input', { bubbles: true }));
    expect(box('rate').value).toBe('3.25');
    handle.destroy();
    mount(host, { locale: 'en-US' });
    expect(host.querySelector('output[data-active-value="rate"]')!.textContent).toBe('3.25');
  });
  it('steps a fractional value by a whole step without losing its decimals', () => {
    const { box } = setup(calc + '::edit[Rate]{input=rate format=fixed:1}');
    box('rate').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(box('rate').value).toBe('3.5');
  });
  it('mounts untouched in a locale with its own digits', () => {
    const { box } = setup(calc + '::edit[Balance]{input=balance format=int}', 'ar-EG');
    expect(box('balance').hasAttribute('aria-invalid')).toBe(false);
    box('balance').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(box('balance').getAttribute('aria-valuenow')).toBe('1500001');
  });
  it('shows the value in the mount locale when it differs from the render locale', () => {
    expect(setup(calc + '::edit[Balance]{input=balance format=int}', 'en-US', 'ru-RU').box('balance').value).toBe(new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(1500000));
  });
});

describe('step buttons (#197)', () => {
  const press = (button: Element) => button.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
  const release = (button: Element) => button.dispatchEvent(new Event('pointerup', { bubbles: true }));
  it('adds hidden, untabbable up/down buttons inside the box', () => {
    const { box } = setup(calc + '::edit[Rate]{input=rate format=fixed:1 step=0.5}');
    const wrap = box('rate').parentElement!;
    expect(wrap.className).toBe('active-stepped');
    const stepper = wrap.querySelector('.active-stepper')!;
    expect(stepper.getAttribute('aria-hidden')).toBe('true');
    expect([...stepper.querySelectorAll('button')].map(b => [b.dataset.activeStep, b.tabIndex, b.type])).toEqual([['up', -1, 'button'], ['down', -1, 'button']]);
    expect(wrap.closest('label')!.textContent).toBe('Rate');
  });
  it('steps once per press and keeps focus in the box', () => {
    const { box } = setup(calc + '::edit[Rate]{input=rate format=fixed:1 step=0.5}');
    const up = box('rate').parentElement!.querySelector('[data-active-step="up"]')!;
    press(up); release(up);
    expect(box('rate').value).toBe('3.0');
    expect(document.activeElement).toBe(box('rate'));
    const down = box('rate').parentElement!.querySelector('[data-active-step="down"]')!;
    press(down); release(down); press(down); release(down);
    expect(box('rate').value).toBe('2.0');
    expect(box('rate').getAttribute('aria-valuenow')).toBe('2');
  });
  it('repeats while held and stops at release', () => {
    vi.useFakeTimers();
    try {
      const { box } = setup(calc + '::edit[Rate]{input=rate format=fixed:1 step=0.5}');
      const up = box('rate').parentElement!.querySelector('[data-active-step="up"]')!;
      press(up);
      vi.advanceTimersByTime(400 + 60 * 3);
      release(up);
      vi.advanceTimersByTime(1000);
      expect(box('rate').value).toBe('4.5');
    } finally { vi.useRealTimers(); }
  });
  it('disables the button at a bound, including after a peer changes the value', () => {
    const { box, host } = setup(calc + '::edit[Rate]{input=rate format=fixed:1 step=0.5}\n\n::slider[Rate]{input=rate step=0.5}');
    const [up, down] = box('rate').parentElement!.querySelectorAll('button');
    expect([up!.disabled, down!.disabled]).toEqual([false, false]);
    const slider = host.querySelector<HTMLInputElement>('input[type="range"]')!;
    slider.value = '20';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    expect([up!.disabled, down!.disabled]).toEqual([true, false]);
    slider.value = '0';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    expect([up!.disabled, down!.disabled]).toEqual([false, true]);
  });
  it('removes the buttons on destroy and adds them once on remount', () => {
    const { box, host, handle } = setup(calc + '::edit[Rate]{input=rate format=fixed:1}');
    handle.destroy();
    expect(host.querySelector('.active-stepped, .active-stepper')).toBeNull();
    expect(box('rate').parentElement!.tagName).toBe('LABEL');
    mount(host, { locale: 'en-US' });
    expect(host.querySelectorAll('.active-stepper')).toHaveLength(1);
  });
  it('leaves plain number boxes to the browser', () => {
    expect(setup(calc + '::edit[Rate]{input=rate}').host.querySelector('.active-stepper')).toBeNull();
  });
});

describe('wheel stepping (#269)', () => {
  const wheel = (target: Element, init: WheelEventInit) => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };
  it('steps a focused box, up for a scroll up and down for a scroll down', () => {
    const { box } = setup(calc + '::edit[Rate]{input=rate format=fixed:1 step=0.5}');
    box('rate').focus();
    const up = wheel(box('rate'), { deltaY: -40 });
    expect(up.defaultPrevented).toBe(true);
    expect(box('rate').value).toBe('3.0');
    wheel(box('rate'), { deltaY: 40 });
    wheel(box('rate'), { deltaY: 40 });
    expect(box('rate').value).toBe('2.0');
  });
  it('also steps when the wheel is over the arrows of the focused box', () => {
    const { box } = setup(calc + '::edit[Rate]{input=rate format=fixed:1 step=0.5}');
    box('rate').focus();
    wheel(box('rate').parentElement!.querySelector('.active-stepper')!, { deltaY: -40 });
    expect(box('rate').value).toBe('3.0');
  });
  it('lets the page scroll when the box is not focused', () => {
    const { box } = setup(calc + '::edit[Rate]{input=rate format=fixed:1 step=0.5}');
    const event = wheel(box('rate'), { deltaY: -40 });
    expect(event.defaultPrevented).toBe(false);
    expect(box('rate').value).toBe('2.5');
  });
  it('leaves pinch zoom, horizontal swipes and zero deltas alone', () => {
    const { box } = setup(calc + '::edit[Rate]{input=rate format=fixed:1 step=0.5}');
    box('rate').focus();
    for (const init of [{ deltaY: -40, ctrlKey: true }, { deltaX: 60, deltaY: -10 }, { deltaY: 0 }]) {
      expect(wheel(box('rate'), init).defaultPrevented).toBe(false);
    }
    expect(box('rate').value).toBe('2.5');
  });
  it('removes its wheel listener on destroy', () => {
    const add = vi.spyOn(HTMLElement.prototype, 'addEventListener');
    const remove = vi.spyOn(HTMLElement.prototype, 'removeEventListener');
    try {
      const { box, handle } = setup(calc + '::edit[Rate]{input=rate format=fixed:1 step=0.5}');
      const wrap = box('rate').parentElement!;
      const added = add.mock.calls.find((call, i) => call[0] === 'wheel' && add.mock.contexts[i] === wrap);
      expect(added?.[2]).toEqual({ passive: false });
      handle.destroy();
      expect(remove.mock.calls.some((call, i) => call[0] === 'wheel' && call[1] === added![1] && remove.mock.contexts[i] === wrap)).toBe(true);
    } finally { add.mockRestore(); remove.mockRestore(); }
  });
});
