import { describe, expect, it } from 'vitest';
import { createTypeScopes } from '../src/infer-scopes.js';
import { ARR, NUM, STR } from '../src/infer-types.js';

describe('the names of a function body', () => {
  it('finds the innermost one, and the outer one again after the scope', () => {
    const scopes = createTypeScopes();
    expect(scopes.lookup('x')).toBeUndefined();
    scopes.enter([['x', NUM], ['y', STR]]);
    scopes.enter([['x', ARR]]);
    expect([scopes.lookup('x'), scopes.lookup('y'), scopes.lookup('z')]).toEqual([ARR, STR, undefined]);
    scopes.leave();
    expect(scopes.lookup('x')).toBe(NUM);
  });

  it('knows a local that is not defined yet, and keeps the first definition of a repeated one', () => {
    const scopes = createTypeScopes();
    scopes.enter([['x', NUM]]);
    scopes.enter([['x', null]]);
    expect(scopes.lookup('x')).toBeNull();
    scopes.define('x', STR);
    scopes.define('x', ARR);
    expect(scopes.lookup('x')).toBe(STR);
    scopes.leave();
    expect(scopes.lookup('x')).toBe(NUM);
  });

  it('lets the last of two parameters with one name win', () => {
    const scopes = createTypeScopes();
    scopes.enter([['x', NUM], ['x', STR]]);
    expect(scopes.lookup('x')).toBe(STR);
  });
});
