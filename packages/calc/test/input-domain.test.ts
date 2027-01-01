import { describe, expect, it } from 'vitest';
import { createInputConstants } from '../src/input-constants.js';
import { checkDomain } from '../src/input-domain.js';
import { parseDocument } from '../src/document-parser.js';
import { createProgramDraft } from '../src/program-draft.js';
import { inputBehind, notConstant, provenConstant } from '../src/proven-constants.js';
import { DEFAULT_LIMITS, MAX_DOMAIN_VALUES, type Definition, type Diagnostic, type Expr, type NameInfo, type Shape, type Span } from '../src/types.js';

const expr = (text: string): Expr => {
  const [s] = parseDocument([{ id: 'c', text: `x = ${text}` }], DEFAULT_LIMITS, undefined).statements;
  if (s?.kind !== 'value') throw new Error(`${text} is no expression`);
  return s.expr;
};
const span: Span = { block: 'c', start: 0, end: 1, line: 1, column: 1 };
/** A program whose inputs are `inputs` and whose values are written. */
function draftOf(inputs: string[], values: Record<string, string>) {
  const draft = createProgramDraft({ firstAt: new Map(), lines: new Map() });
  for (const name of inputs) draft.addInput({ kind: 'input', name, default: 1, span, deps: new Set() }, span);
  for (const [name, text] of Object.entries(values)) draft.addValue({ name, nameSpan: span, span, expr: expr(text) }, new Set([...inputs, ...Object.keys(values)].filter(n => new RegExp(`\\b${n}\\b`).test(text))));
  return draft;
}

describe('the constants of inputs', () => {
  const constants = (maxSteps = DEFAULT_LIMITS.maxSteps) => createInputConstants(draftOf(['a'], { k: '2 + 3', s: '"t"', live: 'a * 2' }), { ...DEFAULT_LIMITS, maxSteps });
  const read = <T>(f: (c: ReturnType<typeof constants>, problems: Diagnostic[]) => T, maxSteps?: number): [T, string[]] => {
    const problems: Diagnostic[] = [];
    return [f(constants(maxSteps), problems), problems.map(d => d.message)];
  };

  it('reads numbers through the definitions above', () => {
    expect(read((c, p) => c.number(expr('k * 2'), 'default', p))).toEqual([10, []]);
    expect(read((c, p) => c.number(expr('{ t = a; t + 1 }'), 'range end', p))).toEqual([undefined, ['the range end depends on input "a" through "t"; input metadata must be a constant']]);
    expect(read((c, p) => c.number(expr('1 / 0'), 'default', p))).toEqual([undefined, [expect.stringContaining('division by zero')]]);
  });

  it('reads strings and lists', () => {
    expect(read((c, p) => c.text(expr('s'), p))).toEqual(['t', []]);
    expect(read((c, p) => c.text(expr('if a > 1 then "x" else "y"'), p))).toEqual([undefined, ['a string default must be constant']]);
    expect(read((c, p) => c.list(expr('[k, -1]'), false, p))).toEqual([{ numbers: [5, -1] }, []]);
    expect(read((c, p) => c.list(expr('["x", s]'), true, p))).toEqual([{ choices: ['x', 't'] }, []]);
    expect(read((c, p) => c.list(expr('[{ n: k }]'), true, p))).toMatchObject([{ choices: [{ n: 5 }] }, []]);
    expect(read((c, p) => c.list(expr('[]'), true, p))).toEqual([{ numbers: [] }, []]);
    expect(read((c, p) => c.list(expr('[a]'), true, p))).toEqual([undefined, ['the domain depends on input "a"; input metadata must be a constant']]);
  });

  it('share one budget, which literals don\'t use', () => {
    const problems: Diagnostic[] = [], c = constants(3);
    for (let i = 0; i < 4; i++) c.number(expr('k * 2 + k * 3'), 'default', problems);
    expect(problems.at(-1)?.message).toBe('the calculation took too many steps (limit 3)');
    problems.length = 0;
    expect([c.number(expr('-4'), 'default', problems), c.text(expr('"x"'), problems), c.list(expr('[1, -2]'), false, problems), c.list(expr('["x"]'), true, problems)]).toEqual([-4, 'x', { numbers: [1, -2] }, { choices: ['x'] }]);
    expect(problems).toEqual([]);
  });
});

describe('the values of a domain', () => {
  const check = (values: readonly unknown[], text = 'xs', record?: { name: string; shape: Shape }) => {
    const problems: Diagnostic[] = [], warnings: Diagnostic[] = [], e = expr(text);
    const found = checkDomain(values.every(v => typeof v === 'number') ? { numbers: values as number[] } : { choices: values as string[] }, e, problems, warnings, record);
    return { found, problems: problems.map(d => d.message), warnings: warnings.map(d => d.message), span: [...problems, ...warnings][0]?.span.start };
  };
  it('are kept in order, with one zero', () => {
    expect(check([3, -0, 1]).found).toEqual({ numbers: [3, 0, 1] });
    expect(check(['b', 'a']).found).toEqual({ choices: ['b', 'a'] });
  });
  it('are some, not too many, and each once', () => {
    expect(check([]).problems).toEqual(['a domain needs at least one value']);
    const many = Array.from({ length: MAX_DOMAIN_VALUES + 1 }, (_, i) => i);
    expect(check(many).problems).toEqual([`a domain can list at most ${MAX_DOMAIN_VALUES} values; this one has ${many.length}`]);
    expect(check(many.map(String)).problems).toEqual([`a domain needs 1..${MAX_DOMAIN_VALUES} values`]);
    expect(check([0, 1, -0])).toMatchObject({ found: undefined, problems: ['the domain lists 0 more than once; each value is listed once'] });
  });
  it('are reported where they are written', () => {
    expect(check([1, 1], '[1, 1]')).toMatchObject({ span: 8 });
    expect(check(['a', 'a'], '["a", "a"]')).toMatchObject({ problems: ['duplicate domain value at position 2'], span: 10 });
    expect(check(['a', 'a'])).toMatchObject({ span: 4 });
  });
  it('have the shape of the record', () => {
    const record = { name: 'r', shape: new Map([['a', 'number' as const]]) };
    expect(check([{ a: 1 }, { a: 2 }], 'xs', record).problems).toEqual([]);
    expect(check([{ a: 1 }, { b: 2 }], 'xs', record).problems).toEqual([expect.stringMatching(/^domain choice 2: /)]);
  });
  it('warn about two strings that look the same', () => {
    expect(check(['é', 'x', 'e\u0301'])).toMatchObject({ problems: [], warnings: [expect.stringMatching(/^domain values 1 and 3 are the same text after Unicode normalization/)] });
  });
});

describe('constants of a program', () => {
  const definitions: Definition[] = ['1', '"t"', 'none', 'a'].map((text, i) => ({ kind: 'value', name: `v${i}`, expr: expr(text), span, deps: new Set(text === 'a' ? ['v4'] : []) }));
  definitions.push({ kind: 'value', name: 'v4', expr: expr('a'), span, deps: new Set(['a', 'v3']) });
  const names = new Map<string, NameInfo>([...definitions.map((d, index) => [d.name, { kind: 'value' as const, span, index }] as const), ['a', { kind: 'input', span, index: -1 }], ['xs', { kind: 'array', span, index: -1 }]]);

  it('are numbers, strings and none', () => {
    expect(['v0', 'v1', 'v2', 'v3', 'a', 'xs', 'nosuch'].map(n => provenConstant(n, names, definitions))).toEqual([{ kind: 'value', value: 1 }, { kind: 'string', value: 't' }, { kind: 'none' }, undefined, undefined, undefined, undefined]);
  });
  it('name the input behind a live value, also in a circle', () => {
    expect(['v3', 'a', 'v0'].map(n => inputBehind(n, names, definitions))).toEqual(['a', 'a', undefined]);
    expect(notConstant('default', new Set(['v3']), expr('v3'), names, definitions)).toBe('the default depends on "v3", which depends on input "a"; input metadata must be a constant');
    expect(notConstant('default', new Set(['a']), expr('{ t = a; t }'), names, definitions)).toBe('the default depends on input "a" through "t"; input metadata must be a constant');
    expect(notConstant('default', new Set(['v0']), expr('v0'), names, definitions)).toContain('"v0", which is not a proven constant');
    expect(notConstant('default', new Set(), expr('1'), names, definitions)).toBe('input metadata needs a finite numeric constant proven within calc limits');
  });
});
