import { describe, expect, it } from 'vitest';
import { checkAssertion } from '../src/assertion-check.js';
import { Budget } from '../src/budget.js';
import { withinPage } from '../src/page-steps.js';
import { parse } from '../src/parser.js';
import { parseDocument } from '../src/document-parser.js';
import { defineStatements } from '../src/define-statements.js';
import { resolveStatements } from '../src/resolve-statements.js';
import { DEFAULT_LIMITS, type Limits } from '../src/types.js';

const DOCUMENT = 'input a = 1\ninput xs = [1, 2]\nk = 2\ns = "t"\nlive = a + 1\nfn inv(x) 1 / x\nfn slow(n) sum(for i in range(1, n) do sin(i + a * 0))';
const program = parse([{ id: 'c', text: DOCUMENT }]);
function check(text: string, { message, limits = {} }: { message?: string; limits?: Partial<Limits> } = {}) {
  const { statements } = resolveStatements(parseDocument([{ id: 'c', text: `${DOCUMENT}\nassert ${text}` }], DEFAULT_LIMITS, undefined).statements, new Map());
  const [a] = defineStatements(statements, { limits: DEFAULT_LIMITS, lines: new Map(), bindings: undefined, missing: undefined }).assertions;
  return checkAssertion(program, { ...a!, ...(message !== undefined ? { message } : {}) }, { ...DEFAULT_LIMITS, ...limits }).map(d => `${d.severity}: ${d.message}`);
}

describe('checking an assertion', () => {
  it('says nothing when it holds', () => {
    for (const text of ['1', 'k == 2', 's == "t"', 'inv(k) < 1']) expect([text, check(text)]).toEqual([text, []]);
  });

  it('shows the sides of a comparison that fails', () => {
    expect(check('k > 2')).toEqual(['error: assertion failed (the left side is 2, the right side is 2)']);
    expect(check('s != "t"')).toEqual(['error: assertion failed (the left side is "t", the right side is "t")']);
    expect(check('k - 2')).toEqual(['error: assertion failed']);
    expect(check('k > 3 and 1')).toEqual(['error: assertion failed']);
  });

  it('shows a message and a long or an odd string on one line', () => {
    expect(check('0', { message: 'a\nb\u202ec' })).toEqual(['error: assertion failed: a\\nb\\u202ec']);
    expect(check(`s == "${'x'.repeat(70)}"`)).toEqual([`error: assertion failed (the left side is "t", the right side is "${'x'.repeat(64)}"…)`]);
  });

  it('tells an error, with the message before it', () => {
    expect(check('inv(0)')).toEqual([expect.stringMatching(/^error: assertion failed: .*division by zero/)]);
    expect(check('inv(0)', { message: 'why' })).toEqual([expect.stringMatching(/^error: assertion failed: why \(.*division by zero.*\)$/)]);
    expect(check('[1, 2][k]')).toEqual([expect.stringMatching(/^error: assertion failed: this index is always outside the array/)]);
  });

  it('names what makes it live', () => {
    expect(check('a')).toEqual(['error: assert needs a constant expression; this one depends on input "a"']);
    expect(check('live > 0')).toEqual(['error: assert needs a constant expression; this one depends on input "a"']);
    expect(check('sum(xs) > 0')).toEqual(['error: assert needs a constant expression; this one depends on input "xs"']);
  });

  it('warns when the steps run out, here or for the whole page', () => {
    expect(check('slow(500) > 0', { limits: { maxSteps: 50 } })).toEqual(['warning: the assertion could not be checked within calc limits (50 steps)']);
    withinPage({ ...DEFAULT_LIMITS, maxPageSteps: 10 }, () => {
      const budget = new Budget(1000);
      for (let i = 0; i < 20; i++) try { budget.step(); } catch { break; }
      expect(check('slow(500) > 0')).toEqual(['warning: the assertion could not be checked within calc limits (of the whole page)']);
    });
  });
});
