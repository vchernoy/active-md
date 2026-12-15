import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createSession, parse } from '@vchernoy/calc';

const source = readFileSync(new URL('../../../examples/free-fall.md', import.meta.url), 'utf8');
const blocks = [...source.matchAll(/```calc\n([\s\S]*?)\n```/g)].map((m, i) => ({ id: `calc-${i}`, text: m[1]! }));

it('free fall: a 1–10,000 m solar drop agrees closely with inverse-square gravity', () => {
  const session = createSession(parse(blocks));
  session.set('planet', 5);
  const gm = 1.3271244e20; // m³/s²
  const radius = 695_700_000; // m
  for (const height of [1, 20, 1000, 10_000]) {
    session.set('h', height);
    const v = session.get('v');
    const t = session.get('t');
    if (v?.kind !== 'value' || t?.kind !== 'value') throw Error('Missing solar short-drop output');
    const start = radius + height;
    const exactSpeed = Math.sqrt(2 * gm * height / (radius * start));
    const angle = Math.atan(Math.sqrt(height / radius));
    const exactTime = start ** 1.5 / Math.sqrt(2 * gm) * (angle + Math.sqrt(radius * height) / start);
    const toleranceScale = Math.max(1, height / 1000);
    expect(Math.abs(v.value / exactSpeed - 1)).toBeLessThan(toleranceScale * 1e-6);
    expect(Math.abs(t.value / exactTime - 1)).toBeLessThan(toleranceScale * 2e-6);
  }
});

it('free fall: the local Schwarzschild speed agrees with the static observer’s Lorentz factor', () => {
  const program = parse(blocks);
  expect(program.diagnostics).toEqual([]);
  const session = createSession(program);
  expect(session.set('startRatio', 0.5)).toBe('enter a number from 1 to 1000000');
  expect(session.get('startRatio')).toEqual({ kind: 'value', value: 10 });
  const get = (name: string) => {
    const result = session.get(name);
    if (result?.kind !== 'value') throw Error(`${name}: ${JSON.stringify(result)}`);
    return result.value;
  };
  // A black hole needs a positive mass: zero would have no horizon, so 0/0 in every speed (#445).
  expect(session.set('holeMass', 0)).toBe('enter a number from 1 to 100000000000');
  expect(session.set('holeMass', 0.5)).toBeTypeOf('string');
  const targets = [
    { body: 0, mass: 1, radius: 695700 },
    { body: 1, mass: 1.4, radius: 12 },
    { body: 2, mass: null, radius: null },
    { body: 3, mass: 0.6, radius: 8500 },
    { body: 4, mass: 0.05, radius: 70000 },
  ];
  for (const { body, mass, radius } of targets) {
    session.set('body', body);
    for (const holeMass of [1, 10, 10_000_000_000, 100_000_000_000]) {
      expect(session.set('holeMass', holeMass)).toBeUndefined();
      expect(get('bodyMass')).toBe(mass ?? holeMass);
      expect(get('schwarzschildRadius') / (mass ?? holeMass)).toBeCloseTo(2.9532500761, 9);
      for (const horizonRatio of [1.001, 1.05, 10]) {
        session.set('horizonRatio', horizonRatio);
        for (const startRatio of [1, 1.1, 10, 100, 1000, 1_000_000]) {
          expect(session.set('startRatio', startRatio)).toBeUndefined();
          const rs = get('schwarzschildRadius');
          const r0 = get('startRadius');
          const r = get('endRadius');
          expect(r).toBe(radius ?? horizonRatio * rs);
          // A particle released at rest has conserved energy sqrt(1-rs/r0).
          // A static observer divides it by their local lapse sqrt(1-rs/r).
          const gamma = Math.sqrt(1 - rs / r0) / Math.sqrt(1 - rs / r);
          const speed = get('relBeta');
          expect(r).toBeGreaterThan(rs);
          expect(speed).toBeCloseTo(Math.sqrt(1 - 1 / gamma ** 2), 9);
          expect(speed).toBeLessThan(1);
          expect(get('newtonBeta')).toBeLessThanOrEqual(speed);
          if (startRatio === 1) {
            expect([speed, get('newtonBeta'), get('constantBeta')]).toEqual([0, 0, 0]);
            expect(r0).toBe(r);
          }
        }
      }
    }
  }
});
