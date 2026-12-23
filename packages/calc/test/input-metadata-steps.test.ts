/*
 * The constants in input metadata (defaults, ranges, lists) are found with one step budget for the document.
 * Every input used to prepare all the definitions above it again, even with that budget used up (#673).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, pageStepsUsed, parse, withinPage, type InputValue, type Program } from '../src/index.js';
import { inputKey, sameInput } from '../src/record-input.js';

const lines = (count: number, line: (i: number) => string) => Array.from({ length: count }, (_, i) => line(i)).join('\n');
const definitions = (count: number) => lines(count, i => `d${i} = ${i} + 1`);
/** The program and the steps its analysis took. A step refused by a used-up budget counts as one. */
function analyse(text: string, maxSteps = DEFAULT_LIMITS.maxSteps): { program: Program; steps: number } {
  const limits = { ...DEFAULT_LIMITS, maxSteps, maxPageSteps: 1e9 };
  return withinPage(limits, () => {
    const program = parse([{ id: 'b', text }], limits);
    return { program, steps: Math.round(pageStepsUsed() * 1e9) };
  });
}
const errors = (p: Program) => p.diagnostics.map(d => ({ message: d.message, line: d.span.line, column: d.span.column }));

describe('many inputs after many definitions (#673)', () => {
  it.each([
    ['an array input', (i: number) => `input p${i} = [] in ["A"]`],
    ['a record constraint', (i: number) => `input p${i} = {t: "A"} in {t: ["A", "B"]}`],
    ['an array constraint', (i: number) => `input p${i} = [] in array of {t: ["A", "B"], n: [1, 2]}`],
  ])('takes no steps for a list of plain strings in %s', (_, input) => {
    const { program, steps } = analyse(`${definitions(900)}\n${lines(300, input)}`);
    expect(program.diagnostics).toEqual([]);
    expect(steps).toBe(analyse(definitions(900)).steps);
  });

  it.each([
    ['a range', (i: number) => `input p${i} = 1 in 0..1 + 1`],
    ['a range that reads the definitions', (i: number) => `input p${i} = 1 in 0..d899`],
    ['a default', (i: number) => `input p${i} = d${i} - 1`],
    ['a list', (i: number) => `input p${i} = 2 in [1, d0 + 1]`],
    ['a text default', (i: number) => `input p${i} = join("a", "b") in string[..9]`],
  ])('prepares each definition once for %s that needs work', (_, input) => {
    const { program, steps } = analyse(`${definitions(900)}\n${lines(600, input)}`);
    expect(program.diagnostics).toEqual([]);
    // Preparing the definitions for each input takes over 2 million steps.
    expect(steps).toBeLessThan(40_000);
  });

  it('prepares each definition once when inputs and definitions alternate', () => {
    const { program, steps } = analyse(lines(600, i => `e${i} = ${i} + 1\ninput p${i} = 1 in 0..e${i} + 1`));
    expect(program.diagnostics).toEqual([]);
    expect(program.inputs[599]?.range).toEqual({ min: 0, max: 601 });
    expect(steps).toBeLessThan(40_000);
  });

  it('accepts 1,000 definitions with 184 lists of strings', () => {
    const { program } = analyse(`${definitions(1000)}\n${lines(184, i => `input p${i} = "A" in ["A", "B"]`)}`);
    expect(program.diagnostics).toEqual([]);
    expect(program.textInputs).toHaveLength(184);
    expect(program.textInputs?.[183]?.choices).toEqual(['A', 'B']);
  });
});

describe('a used-up budget (#673)', () => {
  const limit = (line: number, column: number) => ({ message: 'the calculation took too many steps (limit 2000)', line, column });

  it('is what every later input reports, without preparing anything', () => {
    const text = (inputs: number) => `${definitions(100)}\ninput big = 1 in 0..sum(range(1, 1900))\n${lines(inputs, i => `input p${i} = 1 in 0..d${i % 100} + 1`)}\nafter = 1`;
    const { program, steps } = analyse(text(300), 2000);
    expect(errors(program)).toEqual([limit(101, 21), ...Array.from({ length: 300 }, (_, i) => limit(102 + i, 19 + `${i}`.length))]);
    expect(program.definitions.at(-1)?.name).toBe('after');
    expect(steps).toBe(analyse(text(1), 2000).steps);
  });

  it('is reported where the definitions themselves use it up, at each place that needed it', () => {
    const { program } = analyse(`${definitions(900)}\ninput a = 1 in 0..d5\ninput b = join("a", "b")\ninput c = 2 in [d5, 2]\ninput d = {t: "x", n: d0} in {t: [join("x", ""), "y"], n: 0..9}`, 2000);
    expect(errors(program)).toEqual([limit(901, 19), limit(902, 11), limit(903, 16), limit(904, 23)]);
  });

  it('leaves plain metadata alone', () => {
    const { program } = analyse(`input big = 1 in 0..sum(range(1, 1900)) + sum(range(1, 1900))
input a = 1 in 0..5
input b = 2 in [1, 2, -3]
input c = "x" in ["x", "y"]
input d = {t: "x", n: 1} in {t: ["x", "y"], n: [1, 2]}
input g = [{t: "x"}] in array[..3] of {t: ["x", "y"]}
input f = ["x"] in ["x", "y"]`, 2000);
    expect(errors(program)).toEqual([limit(1, 21)]);
    expect(program.inputs.map(i => i.name)).toEqual(['a', 'b']);
    expect([program.textInputs, program.recordInputs, program.arrayInputs].map(l => l?.length)).toEqual([1, 1, 2]);
  });
});

describe('duplicates in a list of records', () => {
  it('are found in time that grows with the list, not its square', () => {
    const same = Array.from({ length: 9 }, (_, i) => `f${i}: 1`).join(', ');
    const start = performance.now();
    const { program } = analyse(`xs = for i in range(1, 256) do {${same}, z: i}\n${lines(175, i => `input p${i} = {${same}, z: 1} in xs`)}`);
    expect(program.diagnostics).toEqual([]);
    expect(performance.now() - start).toBeLessThan(2000); // about 0.4 s; comparing all pairs took 2.5
  });

  it('are the values that count as the same input', () => {
    expect(errors(analyse(`input a = {n: 1, t: "x"} in [{n: 1, t: "x"}, {n: 2, t: "x"}, {t: "x", n: 1}]
input b = {n: 0} in [{n: 0}, {n: 0 * -1}]
input c = {n: [1]} in [{n: [1]}, {n: [1, 1]}, {n: [1]}]
input d = {t: "1", u: ""} in [{t: "1", u: ""}, {t: "", u: "1"}, {t: "1,", u: ""}]`).program)).toEqual([
      { message: 'duplicate domain value at position 3', line: 1, column: 62 },
      { message: 'duplicate domain value at position 2', line: 2, column: 30 },
      { message: 'duplicate domain value at position 3', line: 3, column: 47 },
    ]);
    const values: InputValue[][] = [
      [0, -0, 1, -1, 1e21, 0.1, 5e-324, '', '0', '1', '-0', '"', '\\', '\\"', 'a,b', '\u2028', 'é', 'e\u0301', 'null'],
      [[], [0], [-0], [0, 0], [1, 2], [12], [2, 1]], [[], [''], ['', ''], [','], ['","'], ['a', 'b'], ['a","b']],
      [[[]], [[], []], [[1], [2]], [[1, 2]], [[1, 2], []]],
      [{ a: 1, b: '1' }, { b: '1', a: 1 }, { a: 1, b: '1"' }, { a: -0, b: '' }, { a: 0, b: '' }, { a: 1, b: '1,"c":2' }],
      [{ r: { x: 1, y: [1] }, s: '' }, { s: '', r: { y: [1], x: 1 } }, { r: { x: 1, y: [] }, s: '' }, { r: { x: 1, y: [1] }, s: 'y' }],
    ];
    for (const group of values) for (const a of group) for (const b of group)
      expect(inputKey(a) === inputKey(b), JSON.stringify([a, b])).toBe(sameInput(a, b));
  });
});

describe('what an input can read (#673)', () => {
  it('is the definitions above it, with the inputs between them', () => {
    const { program } = analyse(`a = 2
input x = a in 0..a + 1
low = if x >= 0 then 5 else x
input y = low in 0..low * 2
live = x + 1
input z = 1 in 0..live
fn twice(v) v * a
xs = [a, twice(a)]
input w = 4 in xs
input v = 1 in 0..later
later = 3`);
    expect(program.inputs.map(i => [i.name, i.default, i.range, i.domain])).toEqual([
      ['x', 2, { min: 0, max: 3 }, undefined], ['y', 5, { min: 0, max: 10 }, undefined], ['w', 4, { min: 2, max: 4 }, [2, 4]],
    ]);
    expect(errors(program)).toEqual([
      { message: 'the range end depends on "live", which depends on input "x"; input metadata must be a constant', line: 6, column: 19 },
      { message: '"later" is used before it is defined (line 11)', line: 10, column: 19 },
    ]);
  });

  it('keeps the checks of a written list of strings', () => {
    expect(errors(analyse('input a = "x" in ["x", "y", "x"]\ninput b = {t: "x"} in {t: ["y", "y"]}\ninput c = "z" in ["x", "y"]\ninput d = "\u00e9" in ["\u00e9", "e\u0301"]').program)).toEqual([
      { message: 'duplicate domain value at position 3', line: 1, column: 29 },
      { message: 'duplicate domain value at position 2', line: 2, column: 33 },
      { message: 'default is outside the string domain', line: 3, column: 11 },
      expect.objectContaining({ message: expect.stringContaining('domain values 1 and 2 are the same text'), line: 4, column: 24 }),
    ]);
    const many = lines(257, i => `"${i}",`).replaceAll('\n', ' ');
    expect(errors(analyse(`input a = "1" in [${many.slice(0, -1)}]`).program)).toEqual([{ message: 'a domain needs 1..256 values', line: 1, column: 18 }]);
  });
});
