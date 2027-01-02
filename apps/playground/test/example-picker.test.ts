// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { enableExamplePicker } from '../src/example-picker';
import { EXAMPLES, findExample } from '../src/examples';

afterEach(() => { vi.unstubAllGlobals(); });

function start(text = '', answer = true) {
  const picker = document.createElement('select');
  picker.add(new Option('Choose…', ''));
  const source = document.createElement('textarea');
  source.value = text;
  const asked: string[] = [], replaced: string[] = [], assigned: string[] = [];
  const ask = (question: string) => { asked.push(question); return answer; };
  vi.stubGlobal('confirm', ask);
  vi.stubGlobal('location', { assign: (address: string) => { assigned.push(address); } });
  enableExamplePicker(picker, { address: { example: findExample('queue-recovery')!, home: '/app/' }, source, mayLeave: ask, replaceText: text => { replaced.push(text); } });
  const choose = (id: string) => { picker.value = id; picker.dispatchEvent(new Event('change')); };
  return { picker, asked, replaced, assigned, choose };
}
const own = findExample('queue-recovery')!.text;

it('lists the examples in their groups below the placeholder', () => {
  const { picker } = start();
  expect(picker.value).toBe('');
  expect([...picker.options].map(option => option.value)).toEqual(['', ...EXAMPLES.map(example => example.id)]);
  const groups = [...picker.children].slice(1) as HTMLOptGroupElement[];
  expect(groups.map(group => group.label)).toEqual([...new Set(EXAMPLES.map(example => example.group))]);
});

it('opens another example at its own address, if the reader may leave', () => {
  const { picker, asked, replaced, assigned, choose } = start('edited');
  choose('free-fall');
  expect(asked).toEqual(['Open another example? Your edits to this one are not saved.']);
  expect(assigned).toEqual(['/app/?example=free-fall']);
  expect(picker.value).toBe('');
  const stay = start('edited', false);
  stay.choose('free-fall');
  expect([...stay.assigned, ...replaced, ...stay.replaced]).toEqual([]);
  expect(stay.picker.value).toBe('');
});

it('restores the text of the example shown, and asks only when there is something to lose', () => {
  for (const [text, questions] of [[own, 0], ['', 0], [' \n', 0], ['mine', 1]] as const) {
    const { asked, replaced, assigned, choose } = start(text);
    choose('queue-recovery');
    expect([text, asked.length, replaced]).toEqual([text, questions, [own]]);
    expect(assigned).toEqual([]);
  }
  const { asked, replaced, choose } = start('mine', false);
  choose('queue-recovery');
  expect(asked).toEqual(['Replace your text with the example?']);
  expect(replaced).toEqual([]);
});

it('does nothing for the placeholder', () => {
  const { asked, replaced, assigned, choose } = start('mine');
  choose('');
  expect([...asked, ...replaced, ...assigned]).toEqual([]);
});
