// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createStatusLine } from '../src/status-line';

function start() {
  const line = document.createElement('p');
  const source = document.createElement('textarea');
  return { line, source, status: createStatusLine(line), edit: () => source.dispatchEvent(new Event('input')) };
}

it('shows the last message, as text', () => {
  const { line, status } = start();
  status.say('one');
  status.say('<b>two</b>');
  expect(line.innerHTML).toBe('&lt;b&gt;two&lt;/b&gt;');
});

it('takes a hint away with the first edit', () => {
  const { line, source, status, edit } = start();
  status.sayUntilEdit('hint', source);
  expect(line.textContent).toBe('hint');
  edit();
  expect(line.textContent).toBe('');
  status.say('hint');
  edit();
  expect(line.textContent).toBe('hint');
});

it('keeps what was said after the hint', () => {
  const { line, source, status, edit } = start();
  status.sayUntilEdit('hint', source);
  status.say('later');
  edit();
  expect(line.textContent).toBe('later');
});
