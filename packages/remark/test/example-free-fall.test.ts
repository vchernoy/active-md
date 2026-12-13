import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createSession, parse } from '@vchernoy/calc';

const source = readFileSync(new URL('../../../examples/free-fall.md', import.meta.url), 'utf8');
const blocks = [...source.matchAll(/```calc\n([\s\S]*?)\n```/g)].map((m, i) => ({ id: `calc-${i}`, text: m[1]! }));

it('free fall: the local Schwarzschild speed agrees with the static observer’s Lorentz factor', () => {
  const program = parse(blocks);
  expect(program.diagnostics).toEqual([]);
  const session = createSession(program);
  const get = (name: string) => {
    const result = session.get(name);
    if (result?.kind !== 'value') throw Error(`${name}: ${JSON.stringify(result)}`);
    return result.value;
  };
  for (const body of [0, 1, 2]) {
    session.set('body', body);
    for (const holeMass of [1, 10, 10_000_000_000]) {
      session.set('holeMass', holeMass);
      expect(get('schwarzschildRadius') / (body === 0 ? 1 : body === 1 ? 1.4 : holeMass)).toBeCloseTo(2.9532500761, 9);
      for (const horizonRatio of [1.001, 1.05, 10]) {
        session.set('horizonRatio', horizonRatio);
        for (const startRatio of [1, 1.1, 10, 100]) {
          session.set('startRatio', startRatio);
          const rs = get('schwarzschildRadius');
          const r0 = get('startRadius');
          const r = get('endRadius');
          // A particle released at rest has conserved energy sqrt(1-rs/r0).
          // A static observer divides it by their local lapse sqrt(1-rs/r).
          const gamma = Math.sqrt(1 - rs / r0) / Math.sqrt(1 - rs / r);
          const speed = get('relBeta');
          expect(r).toBeGreaterThan(rs);
          expect(speed).toBeCloseTo(Math.sqrt(1 - 1 / gamma ** 2), 9);
          expect(speed).toBeLessThan(1);
          expect(get('newtonBeta')).toBeLessThanOrEqual(speed);
          if (startRatio === 1) expect(speed).toBe(0);
        }
      }
    }
  }
});
