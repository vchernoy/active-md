import { expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, evaluate, parse } from '../src/index.js';

const program = (text: string) => parse([{ id: 'strings', text }]);

it('propagates empty and nonempty text across names, locals and function calls without numeric coercion', () => {
  const p = program(`fn id(x) x
blank = ""
label = id(blank)
other = { t = "0"; id(t) }
assert label == ""
assert other != blank
assert id(12) == 12`);
  expect(p.diagnostics).toEqual([]);
  for (const [name, value] of [['label', ''], ['other', '0']]) {
    expect(p.definitions.find(d => d.name === name)).toMatchObject({
      kind: 'value', expr: { kind: 'str', value }, deps: new Set(),
    });
  }
});

it('proves the length of a live string array without freezing its contents', () => {
  const p = program(`input side = 0 in 0..1
labels = [if side then "on" else "off", ""]
assert len(labels) == 2
label = labels[0]`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.lengthOf('labels')).toEqual({ min: 2, max: 2 });
  expect(s.get('label')).toEqual({ kind: 'string', value: 'off' });
  s.set('side', 1);
  expect(s.get('label')).toEqual({ kind: 'string', value: 'on' });
});

it('preserves string comparison costs and errors under restrictive step budgets', () => {
  const p = program(`left = "abcdefgh"
match = left == "abcdefgh"
value = if match then "same" else "different"`);
  expect(p.diagnostics).toEqual([]);
  expect(p.definitions.find(d => d.name === 'match')).toMatchObject({ expr: { kind: 'num', value: 1 } });
  for (let maxSteps = 0; maxSteps <= 36; maxSteps++) {
    const limits = { ...DEFAULT_LIMITS, maxSteps };
    expect(evaluate(p, new Map(), limits)).toEqual(evaluate(p.source!, new Map(), limits));
  }
});
