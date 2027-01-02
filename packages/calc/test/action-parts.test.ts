/** The parts of the check of an action: `event`, the guard, the fields and their constants. action-check.ts puts them together. */
import { describe, expect, it } from 'vitest';
import { createActionCheck } from '../src/action-check.js';
import { createConstantCheck } from '../src/action-constants.js';
import { actionEvent } from '../src/action-event.js';
import { fieldProblem, missingProblem, readFields, targetProblem, typeProblem, type ActionFields } from '../src/action-fields.js';
import { guardCondition } from '../src/action-guard.js';
import { createInputStore } from '../src/input-store.js';
import { parse } from '../src/parser.js';
import { createSessionResults } from '../src/session-results.js';
import { DEFAULT_LIMITS, type FieldType } from '../src/types.js';

const DOCUMENT = `input n = 1 in 0..9
input pick = 10 in [10, 15]
input name = "a" in ["a", "b"]
input xs = [1] in 0..3
input r = { a: 1, at: { x: 2 } }
input bad = nosuch
fixed = 20
twice = fixed * 2
live = n + 1
gap = if n > 3 then none else 1
fn both(p) { n: p, pick: p }`;

function parts(text = DOCUMENT) {
  const program = parse([{ id: 'c', text }]), inputs = createInputStore(program);
  const asked: string[] = [], results = createSessionResults(program, inputs, DEFAULT_LIMITS);
  const result = (name: string) => { asked.push(name); return results.scalar(name); };
  const fields = (action: string, source?: string): ActionFields => {
    const read = readFields(program, action, actionEvent(program, inputs, source), DEFAULT_LIMITS);
    if (typeof read === 'string') throw new Error(read);
    return read;
  };
  return { program, inputs, asked, result, fields };
}

describe('the event of an action', () => {
  const typeOf = (source?: string, text?: string) => { const { program, inputs } = parts(text); return actionEvent(program, inputs, source); };
  it('has the type of the input that the reader edits', () => {
    expect(['n', 'name', 'xs'].map(name => typeOf(name).type.get('value'))).toEqual(['number', 'string', 'array']);
    expect(typeOf('r').type.get('value')).toBeInstanceOf(Map);
    expect(typeOf('n')).not.toHaveProperty('conflict');
  });

  it('can\'t be read without an edit, or beside a document name', () => {
    expect(typeOf()).toMatchObject({ type: new Map([['value', 'number']]), conflict: 'event.value is available only for an input edit' });
    expect(typeOf('a', 'input a = 1\nevent = 2').conflict).toBe('apply: "event" conflicts with a document name');
    expect(typeOf(undefined, 'event = 2').conflict).toBe('apply: "event" conflicts with a document name');
  });
});

describe('the guard of an action', () => {
  const { program, inputs } = parts();
  const check = (require: string, { message = 'Not now.', source, limits = DEFAULT_LIMITS }: { message?: string; source?: string; limits?: typeof DEFAULT_LIMITS } = {}) => guardCondition(program, { require, message }, actionEvent(program, inputs, source), limits);

  it('is an expression for a number', () => {
    expect(check('event.value > live', { source: 'n' })).toMatchObject({ kind: 'bin' });
  });

  it.each([
    [' ', 'require and message must both be nonempty'],
    ['n >', 'require: the expression is incomplete'],
    ['name', expect.stringMatching(/^require: a number is needed here/)],
    ['event.value', 'require: event.value is available only for an input edit'],
    ['gap', expect.stringMatching(/^require: "gap" can be missing/)],
  ])('"%s": %s', (require, problem) => { expect(check(require)).toEqual(problem); });

  it('needs a message, and a text within the limit, which is checked first', () => {
    expect(check('1', { message: ' ' })).toBe('require and message must both be nonempty');
    const limits = { ...DEFAULT_LIMITS, maxSourceLength: 3 };
    expect(check('n>1', { limits })).toMatchObject({ kind: 'bin' });
    expect(check('    ', { limits })).toBe('require expression is too long');
  });
});

describe('the fields of an action', () => {
  const { program, inputs, fields } = parts();

  it('have their own expressions when the action is written as a record', () => {
    const record = fields('{ n: 1, name: "b" }'), call = fields('both(1)');
    expect([...record.types]).toEqual([['n', 'number'], ['name', 'string']]);
    expect([...record.written!]).toMatchObject([['n', { kind: 'num' }], ['name', { kind: 'str' }]]);
    expect([[...call.types.keys()], call.written]).toEqual([['n', 'pick'], undefined]);
  });

  it.each([['{ n: }', expect.any(String)], ['1', 'apply needs a nonempty record of input values'], ['{ n: nosuch }', expect.stringContaining('unknown name "nosuch"')]])('can\'t be read from %s', (text, problem) => {
    expect(readFields(program, text, actionEvent(program, inputs, undefined), DEFAULT_LIMITS)).toEqual(problem);
  });

  it('go to inputs that the action may write', () => {
    const problem = (name: string, ...kept: string[]) => targetProblem(program, inputs, name, new Set(kept));
    expect(problem('n', 'xs')).toBeUndefined();
    expect(problem('n', 'n')).toBe('"n" is a protected input');
    expect(problem('bad')).toBe('depends on an error in bad');
    expect(problem('live')).toBe('"live" is not an input');
    expect(problem('Name')).toBe('"Name" is not an input; did you mean "name"?');
  });

  it.each<[FieldType, FieldType, string | undefined]>([
    ['number', 'number', undefined], ['number', 'string', '"x" takes a number'], ['string', 'array', '"x" takes a string'],
    ['array', 'empty', undefined], ['array', 'number', '"x" takes an array of numbers'], ['strings', 'array', '"x" takes an array of strings'],
    [new Map([['a', 'number']]), 'number', '"x" takes a record'], [new Map([['a', 'number']]), new Map([['a', 'number']]), undefined],
    [new Map([['a', 'number']]), new Map([['b', 'number']]), '"x" takes a matching record: only one has "a"'],
  ])('have the type of their input: %o from %o', (expected, given, problem) => { expect(typeProblem('x', expected, given)).toBe(problem); });

  it('are checked in turn, the name before the type', () => {
    const first = (text: string, ...kept: string[]) => fieldProblem(program, inputs, fields(text).types, new Set(kept));
    expect(first('{ n: 1, xs: [] }')).toBeUndefined();
    expect(first('{ n: "a", live: 1 }')).toBe('"n" takes a number');
    expect(first('{ live: 1, n: "a" }')).toBe('"live" is not an input');
    expect(first('{ n: "a" }', 'n')).toBe('"n" is a protected input');
  });

  it('always have a value', () => {
    const missing = (text: string) => missingProblem(program, text, fields(text));
    expect(missing('{ n: gap ?? 1 }')).toBeUndefined();
    expect(missing('{ name: "a", n: gap }')).toMatch(/"gap" can be missing.* the input "n" needs a value/);
    expect(missing('both(gap)')).toContain('the input "n" needs a value');
    expect(missing('{ n: gap + 1 }')).toContain('gap');
  });

  it('are not analysed where nothing mentions a missing number', () => {
    const { program, fields } = parts('input n = 1');
    expect(program.optional).toBeUndefined();
    expect(missingProblem(program, '{ n: 1 }', fields('{ n: 1 }'))).toBeUndefined();
    expect(missingProblem(program, '{ n: none }', fields('{ n: none }'))).toContain('the input "n" needs a value');
  });
});

describe('a constant field', () => {
  const check = (action: string, source?: string) => { const { program, inputs, result, fields, asked } = parts(); return { problem: createConstantCheck(program, inputs, result)(fields(action, source)), asked }; };

  it.each([
    ['{ pick: 12 }', '"pick" takes one of [10, 15], not 12'], ['{ pick: fixed }', '"pick" takes one of [10, 15], not 20'],
    ['{ n: 10 }', 'n: enter a number from 0 to 9'], ['{ name: "c" }', '"name" is outside its string domain'],
    ['{ xs: [1, 4] }', 'xs: choose values from 0 to 3'], ['both(11)', 'n: enter a number from 0 to 9'],
    ['{ n: 1, pick: 11, name: "c" }', '"pick" takes one of [10, 15], not 11'],
  ])('that its input refuses: %s', (action, problem) => { expect(check(action).problem).toBe(problem); });

  it('that its input takes is fine, and one that isn\'t known yet or has an error waits', () => {
    for (const action of ['{ n: 9, pick: 15, name: "b", xs: [], r: { a: 0, at: { x: 0 } } }', '{ n: live * 100 }', '{ n: 1 / 0 }']) expect(check(action).problem).toBeUndefined();
    expect(check('{ n: event.value + 100 }', 'n').problem).toBeUndefined();
  });

  it('asks only for results that no input changes', () => {
    expect(check('{ n: live, pick: twice }')).toEqual({ problem: '"pick" takes one of [10, 15], not 40', asked: ['twice'] });
  });

  it('shares its steps with the other fields of the action, and not with the next action', () => {
    const { program, inputs, result, fields } = parts(), refused = createConstantCheck(program, inputs, result);
    const costly = fields('{ n: sum(for i in range(1, 9000) do i * i) * 0, pick: 12 }'); // more steps than there are
    expect(refused(costly)).toBeUndefined();
    expect(refused(fields('{ pick: 12 }'))).toBe('"pick" takes one of [10, 15], not 12');
  });

  it('lists the constant definitions once, when a field first reads a name', () => {
    const { program, inputs, result, fields } = parts();
    let listed = 0;
    const watched = { ...program, get definitions() { listed++; return program.definitions; } };
    const refused = createConstantCheck(watched, inputs, result);
    refused(fields('{ n: 1 }'));
    expect(listed).toBe(0);
    for (const action of ['{ n: fixed }', '{ n: live }']) refused(fields(action));
    expect(listed).toBe(1);
  });
});

describe('the check of an action', () => {
  const { program, inputs, result } = parts();
  const check = createActionCheck(program, inputs, { ...DEFAULT_LIMITS, maxSourceLength: 60 }, result);

  it('gives the expression, and the condition with its message', () => {
    expect(check('{ n: 1 }')).toEqual({ expr: expect.objectContaining({ kind: 'record' }), guard: undefined });
    expect(check('{ pick: event.value }', 'n', undefined, { require: 'event.value > 1', message: 'More.' })).toMatchObject({ expr: { kind: 'record' }, guard: { condition: { kind: 'bin' }, message: 'More.' } });
  });

  it('tells the first problem: the length, the guard, the text, the edited input, the fields, missing numbers, constants', () => {
    const guard = { require: '', message: 'm' };
    const kept = new Set(['n']);
    expect([
      check(`{ nosuch: 1 }${' '.repeat(60)}`, 'n', kept, guard), check('{ nosuch: }', 'n', kept, guard), check('{ n: nosuch }', 'n', kept),
      check('{ live: 1, pick: 1 }', 'n', kept), check('{ pick: 1, name: gap }', 'xs', kept), check('{ pick: 1, xs: [gap] }', 'xs', kept), check('{ pick: 1 }', 'xs', kept),
    ]).toEqual([
      'apply expression is too long', 'require and message must both be nonempty', expect.stringContaining('unknown name "nosuch"'),
      '"n" is a protected input', '"name" takes a string', expect.stringContaining('the input "xs" needs a value'), '"pick" takes one of [10, 15], not 1',
    ]);
  });
});
