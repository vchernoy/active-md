import { parse } from '@vchernoy/calc';
import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { indexDocument } from '../src/document-index.js';
import { parseDocument } from '../src/document-program.js';
import { createProcessor } from '../src/index.js';
import { listInputs } from '../src/program-inputs.js';

const program = (calc: string, page = '', modules = new Map<string, string>()) => {
  const file = new VFile(page);
  const { controls } = indexDocument(createProcessor().parse(file));
  return parseDocument({ file, blocks: [{ id: 'calc-1', text: calc }], modules, controls, options: {} });
};

describe('the program of a document', () => {
  const calc = 'input a = [3, 1] in [1, 2, 3]\ninput b = [3, 1] in [1, 2, 3]\ninput n = 1\nfirst = a[0]\nother = b[0]';
  const group = (input: string) => `:::checkbox[Pick]{input=${input}}\n::option[One]{value=1}\n:::`;

  it('sorts an array from the first formula on, if a control selects its members', () => {
    const { program: result, selections } = program(calc, group('a'));
    expect(selections).toEqual(['a']);
    expect(result.arrayInputs?.map(input => input.default)).toEqual([[1, 3], [3, 1]]);
  });

  it('names as selections only arrays that the program has', () => {
    const page = [group('n'), group('missing'), group('b'), group('b'), ':::select[S]{input=a}\n:::'].join('\n\n');
    expect(program(calc, page).selections).toEqual(['b']);
    expect(program(calc).selections).toEqual([]);
  });

  it('marks the blocks of a module, so a page can read what it exports', () => {
    const text = 'module rates {\nx = 7\nexport {x}\n}';
    const blocks = [{ id: 'calc-1', text }, { id: 'calc-2', text: 'y = rates.x' }];
    const result = parseDocument({ file: new VFile(''), blocks, modules: new Map([['calc-1', 'rates']]), controls: [], options: {} });
    expect(result.program.diagnostics).toEqual([]);
    expect(parse([{ ...blocks[0]!, module: 'rates' }, blocks[1]!]).definitions.map(d => d.name)).toEqual(result.program.definitions.map(d => d.name));
  });

  it('obeys the host\'s limits', () => {
    const limits = { maxSourceLength: 65536, maxDefinitions: 2, maxSteps: 1000, maxDepth: 20 };
    const { program: result } = parseDocument({ file: new VFile(''), blocks: [{ id: 'calc-1', text: calc }], modules: new Map(), controls: [], options: { limits } });
    expect(result.diagnostics.some(d => d.severity === 'error')).toBe(true);
  });
});

it('lists inputs by kind, and every name that one can change', () => {
  const { program: result } = program('input n = 1\ninput a = [1, 2]\ninput t = "x" in ["x", "y"]\ninput r = { p: 1, q: "s" }\ndirect = n + 1\nthrough = direct * 2\nmembers = sum(a)\nfield = r.p\nchosen = t == "x"\nfixed = 3\nalsoFixed = fixed + 1');
  const inputs = listInputs(result);
  expect([...inputs.arrays]).toEqual(['a']);
  expect([...inputs.texts.keys()]).toContain('t');
  expect(inputs.numbers.has('n')).toBe(true);
  expect(inputs.single).toEqual(new Set([...inputs.numbers, ...inputs.texts.keys()]));
  for (const name of ['n', 'a', 't', 'direct', 'through', 'members', 'field', 'chosen']) expect([name, inputs.dependent.has(name)]).toEqual([name, true]);
  for (const name of ['fixed', 'alsoFixed']) expect([name, inputs.dependent.has(name)]).toEqual([name, false]);
});
