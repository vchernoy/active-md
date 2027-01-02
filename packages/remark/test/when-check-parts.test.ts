import { describe, expect, it } from 'vitest';
import { parse, type Program } from '@vchernoy/calc';
import { checkWhenControls } from '../src/when-check.js';
import { findCycles } from '../src/when-cycles.js';
import { gatesOfInputs } from '../src/when-gates.js';
import { inputDependencies, inputNames } from '../src/when-inputs.js';
import { StepsExhausted, WhenSteps } from '../src/when-steps.js';

const program = (...lines: string[]): Program => {
  const parsed = parse([{ id: 'c', text: lines.join('\n') }]);
  if (parsed.diagnostics.length) throw new Error(parsed.diagnostics[0]!.message);
  return parsed;
};
const many = () => new WhenSteps(10_000);
/** How many steps `run` takes: it must end with exactly that many, and not with one less. */
function cost(run: (steps: WhenSteps) => unknown): number {
  for (let limit = 0; ; limit++) {
    try { run(new WhenSteps(limit)); return limit; } catch (error) { if (!(error instanceof StepsExhausted)) throw error; }
  }
}

describe('the steps of the analysis', () => {
  it('end with an error that says where it was', () => {
    const steps = new WhenSteps(2);
    steps.take();
    steps.moveTo(4);
    steps.take();
    expect(() => steps.take()).toThrow(StepsExhausted);
    expect(() => steps.take()).toThrow(expect.objectContaining({ at: 4 }));
  });
});

describe('the gates of an input', () => {
  const gates = (controls: [string, ...number[]][], steps = many()) => [...gatesOfInputs(controls.map(([name, ...ancestors]) => ({ name, ancestors })), new Set(['a', 'b']), steps)].map(([name, conditions]) => [name, ...conditions]);

  it('are around each of its controls', () => {
    expect(gates([['a', 0, 1, 2], ['b', 3], ['a', 2, 1]])).toEqual([['a', 2, 1], ['b', 3]]);
    expect(gates([['a', 0], ['a'], ['a', 0]])).toEqual([['a']]);
  });

  it('leave out a control of a name that is no input', () => {
    expect(gates([['zz', 0], ['a', 1]])).toEqual([['a', 1]]);
  });

  it('take a step for each control and each condition around it', () => {
    expect(cost(steps => gates([['a', 0, 1], ['zz', 0, 1], ['b']], steps))).toBe(5);
  });
});

describe('the inputs that an expression depends on', () => {
  const p = program('input a = 1', 'input b = 1', 'input t = "x"', 'input ks = []', 'v = a + 1', 'w = v + len(ks)', 'k = 2');

  it('are numbers, texts and arrays', () => {
    expect([...inputNames(p)]).toEqual(['a', 'b', 't', 'ks']);
  });

  it('are found through definitions', () => {
    const inputsOf = inputDependencies(p, many());
    const names = (...reads: string[]) => [...inputsOf(new Set(reads))];
    expect(names('w')).toEqual(['a', 'ks']);
    expect(names('b', 'v', 'a')).toEqual(['b', 'a']);
    expect(names('t', 'ks')).toEqual(['t', 'ks']);
    expect([names('k'), names(), names('nope')]).toEqual([[], [], []]);
  });

  it('are followed once for the same names', () => {
    const before = cost(steps => inputDependencies(p, steps));
    const first = cost(steps => inputDependencies(p, steps)(new Set(['w']))) - before;
    const twice = cost(steps => { const inputsOf = inputDependencies(p, steps); return inputsOf(new Set(['w'])) === inputsOf(new Set(['w'])); }) - before;
    // One for the name, and two for its inputs.
    expect([first, twice]).toEqual([3, 4]);
    // The array, each of the six definitions, what they read, and the inputs behind that.
    expect(before).toBe(1 + 6 + 3 + 3);
  });
});

describe('the cycles between conditions', () => {
  const cycles = (graph: number[][], steps = many()) => findCycles(graph.map(edges => new Set(edges)), steps);

  it('are found where they close', () => {
    expect(cycles([[1], [0]])).toEqual([1]);
    expect(cycles([[1], [2], [0], [1]])).toEqual([2]);
    expect(cycles([[1, 2], [0], [0]])).toEqual([1, 2]);
  });

  it('are none in a graph that only joins again', () => {
    expect(cycles([[1, 2], [3], [3], []])).toEqual([]);
    expect(cycles([])).toEqual([]);
  });

  it('are found in a chain that is longer than the JS stack', () => {
    const length = 200_000;
    expect(cycles(Array.from({ length }, (_, i) => [(i + 1) % length]), new WhenSteps(Infinity))).toEqual([length - 1]);
  });

  it('take a step for each condition, and one for each edge and end of it once', () => {
    expect(cost(steps => cycles([[1], [2], []], steps))).toBe(3 + 2 + 3);
  });

  it('end the steps at the condition that was looked at', () => {
    const at = (limit: number) => { try { cycles([[1], [2], [0]], new WhenSteps(limit)); } catch (error) { return (error as StepsExhausted).at; } return undefined; };
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(at)).toEqual([0, 0, 1, 2, 2, 1, 0, 1, undefined]);
  });
});

describe('the check of all conditions', () => {
  const p = program('input a = 1', 'input b = 1', 'v = a + 1');
  const when = (...reads: string[]) => ({ expression: reads.join(' + '), deps: new Set(reads) });
  const check = (...args: Parameters<typeof checkWhenControls> extends [unknown, ...infer Rest] ? Rest : never) => checkWhenControls(p, ...args).map(({ index, severity, message }) => `${index} ${severity}: ${message}`);

  it('reports a condition that can hide its own only control', () => {
    const own = '0 error: a can hide its own only control: :::when[v] depends on a (including dependencies through definitions)';
    expect(check([when('v')], [{ name: 'a', ancestors: [0] }])).toEqual([own]);
    expect(check([when('v')], [{ name: 'a', ancestors: [0] }, { name: 'a', ancestors: [] }])).toEqual([]);
    expect(check([when('b')], [{ name: 'a', ancestors: [0] }])).toEqual([]);
  });

  it('takes no steps for conditions that no control is inside', () => {
    expect(check([when('v')], [{ name: 'a', ancestors: [] }], 1)).toEqual([]);
  });

  it('lets any other error through: it is a bug, not a long document', () => {
    const broken = { expression: 'v', get deps(): ReadonlySet<string> { throw new TypeError('bug'); } };
    expect(() => check([broken], [{ name: 'a', ancestors: [0] }])).toThrow(TypeError);
  });

  it('reports a control that can disable itself, and not that it hides itself too', () => {
    const disabled = { ...when('v'), disabledInput: 'a' };
    const message = '0 error: disabled condition for a depends on its own input (including dependencies through definitions)';
    expect(check([disabled], [{ name: 'a', ancestors: [0] }])).toEqual([message]);
    // Also when nothing hides the control.
    expect(check([disabled], [{ name: 'a', ancestors: [] }])).toEqual([message]);
  });

  it('warns about a cycle after the errors', () => {
    const cycle = '1 warning: cycle between control conditions and their inputs; some controls may become inaccessible';
    const controls = [{ name: 'a', ancestors: [1] }, { name: 'b', ancestors: [0] }];
    expect(check([when('a'), when('b')], controls)).toEqual([cycle]);
    expect(check([when('a'), when('b', 'a')], controls)).toEqual([expect.stringMatching(/^1 error: a can hide/), cycle]);
  });

  it('has only the message about the steps when they end, at the condition it was at', () => {
    const blocks = [when('a'), when('v'), when('b')], controls = [{ name: 'a', ancestors: [0, 1] }];
    const limited = (limit: number) => check(blocks, controls, limit);
    const needed = Array.from({ length: 100 }, (_, limit) => limit).find(limit => !limited(limit)[0]?.includes('too many'))!;
    const at = Array.from({ length: needed }, (_, limit) => limited(limit)).map(([message, ...rest]) => {
      expect([message?.replace(/^\d /, ''), rest]).toEqual([expect.stringMatching(/^error: conditional control analysis took too many steps \(limit \d+\)$/), []]);
      return Number(message![0]);
    });
    // The controls and definitions, each condition in turn, and the search for cycles, which takes a step before it moves on.
    expect(at.join('')).toBe('00000000000000111111222220011012');
  });
});
