import { describe, expect, it } from 'vitest';
import { evaluate, parse } from '../src/index.js';

const program = (text: string) => parse([{ id: 'b', text }]);
const messages = (text: string) => program(text).diagnostics.map(d => d.message);
const input = (text: string, name = 'x') => program(text).definitions.find(d => d.kind === 'input' && d.name === name);

// #425 item 6: a range bound is a number. A comparison there used to become the bound, 0 or 1, silently.
describe('input range bounds', () => {
  it('rejects a comparison continued onto the next line, with one message', () => {
    for (const [line, op] of [['  == 10', '=='], ['  in [5]', 'in'], ['  not in [5]', 'not in'], ['  > 3', '>'], ['  and 1', 'and']]) {
      const m = messages(`input x = 0 in 0..10\n${line}\ny = x + 1`);
      expect(m.filter(text => !text.startsWith('unknown name'))).toHaveLength(1);
      expect(m[0]).toMatch(new RegExp(`^the range's maximum can't use "${op}": it would be 0 or 1`));
    }
  });

  it('rejects a comparison on the same line, in parentheses, and in the minimum', () => {
    expect(messages('input x = 0 in 0..10 == 10')[0]).toMatch(/^the range's maximum can't use "=="/);
    expect(messages('input x = 0 in 0..(10 == 10)')[0]).toMatch(/^the range's maximum can't use "=="/);
    expect(messages('input x = 0 in (0 < 1)..10')[0]).toMatch(/^the range's minimum can't use "<"/);
    expect(messages('input x = 0 in 0..not 1')[0]).toMatch(/^the range's maximum can't use "not"/);
  });

  it('points at the bound', () => {
    const d = program('input x = 0 in 0..10 == 10').diagnostics[0]!;
    expect(d.span).toMatchObject({ line: 1, column: 19 });
  });

  it('keeps arithmetic, names, conditionals and the next statement working', () => {
    expect(messages('n = 5\ninput x = 3 in 1..2 * n + 1\ninput y = 1 in 0..(if n > 3 then 10 else 5)\nz = x + y')).toEqual([]);
    const r = evaluate(program('input x = 3 in 1..2 * 5\nz = x'));
    expect(r.get('z')).toEqual({ kind: 'value', value: 3 });
    expect(input('input x = 3 in 1..2 * 5')).toMatchObject({ range: { min: 1, max: 10 } });
  });

  it('leaves membership and comparisons in the default and in finite domains alone', () => {
    expect(messages('input x = if 1 in [1] then 1 else 0 in 0..1')).toEqual([]);
    expect(messages('input h = 10 in [10, 15, 20]')).toEqual([]);
  });
});
