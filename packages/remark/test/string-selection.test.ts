import { createSession, evaluate, parse } from '@vchernoy/calc';
import { expect, it } from 'vitest';
import { normalizeSelection } from '../src/selection.js';

const parseBound = (text: string) =>
  parse([{ id: 'selection', text }], undefined, new Map([['picks', normalizeSelection]]));

it('normalizes only bound arrays, including reads before the first interaction', () => {
  const p = parseBound(`input picks = ["2", "10", "01"]
input lots = ["2", "10", "2"]
first = picks[0]`);
  expect(p.diagnostics).toEqual([]);
  const session = createSession(p);
  const values = () => session.allInputValues().get('picks');
  expect(values()).toEqual(['01', '10', '2']);
  expect(session.allInputValues().get('lots')).toEqual(['2', '10', '2']);
  const host = Object.freeze(['z', 'a', 'A']);
  expect(evaluate(p, new Map([['picks', host]])).get('first')).toEqual({kind:'string',value:'A'});
  expect(session.set('picks', host)).toBeUndefined();
  expect(values()).toEqual(['A', 'a', 'z']);
  expect(session.apply('{lots: [], picks: ["a", "a"]}')).toMatch(/more than once/);
  expect(values()).toEqual(['A', 'a', 'z']);
  expect(session.allInputValues().get('lots')).toEqual(['2', '10', '2']);
});

it('locates the repeated option in the default before sorting', () => {
  const p = parseBound('input picks = ["z", "a", "z"]');
  expect(p.diagnostics[0]).toMatchObject({message: expect.stringMatching(/more than once/),span: {column:26}});
});

it('never calls an older numeric-only binding on strings', () => {
  const p = parse([{id:'a',text:'input picks = ["A"]'}], undefined,
    new Map([['picks', () => { throw new Error('called'); }]]));
  expect(p.diagnostics[0]?.message).toContain('selection controls require');
});
