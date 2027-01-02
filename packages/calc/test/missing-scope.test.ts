import { expect, it } from 'vitest';
import { inside, isLocal } from '../src/missing-scope.js';
import { MISSING, PRESENT, UNSURE, type Missing } from '../src/missing-values.js';
import { documentScope, left, parts } from './missing-parts.js';

it('a name is the innermost one in scope, then the document\'s, then present', () => {
  const { names } = parts(), root = documentScope();
  names.define('x', MISSING);
  names.define('y', MISSING);
  const at = inside(inside(root, new Map([['x', PRESENT], ['t', MISSING]])), new Map([['t', UNSURE]]));
  expect(['x', 'y', 't', 'other'].map(name => names.read(name, at))).toEqual([PRESENT, MISSING, UNSURE, PRESENT]);
  expect(names.read('x', root)).toBe(MISSING);
  // A document array is read in document scope, whatever hides its name.
  expect(names.readDocument('x')).toBe(MISSING);
  expect(['x', 't', 'y'].map(name => isLocal(name, at))).toEqual([true, true, false]);
  expect(at.problems).toBe(root.problems);
});

it('a block adds its locals to the scope while it is analysed', () => {
  const { names } = parts(), locals = new Map<string, Missing>(), at = inside(documentScope(), locals);
  names.define('t', MISSING);
  expect(names.read('t', at)).toBe(MISSING);
  locals.set('t', PRESENT);
  expect(names.read('t', at)).toBe(PRESENT);
});

it('looking a name up takes a step for each scope', () => {
  const taken = (name: string): number => {
    const { names, steps } = parts(100);
    names.read(name, inside(inside(documentScope(), new Map([['a', MISSING]])), new Map([['b', MISSING]])));
    return 100 - left(steps);
  };
  expect([taken('b'), taken('a'), taken('other')]).toEqual([1, 2, 2]);
});

it('the cause of a name is where its missing number starts', () => {
  const { names } = parts();
  names.blame('b', 'a');
  names.blame('c', 'b');
  names.blame('d', 'd');
  expect(['a', 'b', 'c', 'd'].map(name => names.causeOf(name))).toEqual([undefined, 'a', 'a', undefined]);
});

it('the names of the document are in the order they were defined, and can become unsure', () => {
  const { names } = parts();
  names.define('b', MISSING);
  names.define('a', MISSING);
  names.define('b', UNSURE);
  expect([...names.ofDocument]).toEqual([['b', UNSURE], ['a', MISSING]]);
});
