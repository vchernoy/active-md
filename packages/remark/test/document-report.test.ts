import { DEFAULT_LIMITS, createSession, pageStepsUsed, parse, withinPage, type Diagnostic } from '@vchernoy/calc';
import { expect, it } from 'vitest';
import { VFile } from 'vfile';
import { at, createCalcReporter, createDirectiveReporter, createReporter } from '../src/document-report.js';
import { STRING_OUTPUT_LIMIT } from '../src/generator.js';

const messages = (file: VFile) => file.messages.map(m => [m.reason, m.line, m.column, m.ruleId, m.source]);

it('adds a message at a place or for the whole document, with the severity as its rule', () => {
  const file = new VFile('text');
  const report = createReporter(file);
  report({ message: 'first', severity: 'error' }, at({ position: { start: { line: 2, column: 3 } } }));
  report({ message: 'second', severity: 'warning' }, at({}));
  expect(messages(file)).toEqual([['first', 2, 3, 'error', 'active-md'], ['second', undefined, undefined, 'warning', 'active-md']]);
});

it('reports the limit on text once per document', () => {
  const file = new VFile('text');
  const report = createReporter(file);
  const limit = (prefix: string) => report({ message: prefix + STRING_OUTPUT_LIMIT, severity: 'error' }, undefined);
  limit('');
  limit('control label: ');
  report({ message: 'other', severity: 'error' }, undefined);
  expect(file.messages.map(m => m.reason)).toEqual([STRING_OUTPUT_LIMIT, 'other']);
  const next = new VFile('text');
  createReporter(next)({ message: STRING_OUTPUT_LIMIT, severity: 'error' }, undefined);
  expect(next.messages).toHaveLength(1);
});

it('makes the step limit of the page a warning, but only once the page has used its steps', () => {
  const message = 'in {{x}}: the page took too many steps (limit 10)';
  const file = new VFile('text');
  const report = createReporter(file);
  const problem = () => { report({ message, severity: 'error' }, undefined); report({ message: 'other', severity: 'error' }, undefined); };
  const limits = { ...DEFAULT_LIMITS, maxPageSteps: 10 };
  withinPage(limits, () => {
    problem();
    const session = createSession(parse([]), limits);
    for (let i = 0; i < 10 && pageStepsUsed() < 1; i++) session.compile('sum(range(1, 20))').evaluate();
    expect(pageStepsUsed()).toBeGreaterThanOrEqual(1);
    problem();
  });
  expect(file.messages.map(m => m.ruleId)).toEqual(['error', 'error', 'warning', 'error']);
});

it('reports a part without a position at the directive that is being rendered', () => {
  const file = new VFile('text');
  const { report, within } = createDirectiveReporter(createReporter(file));
  const node = (line: number) => ({ position: { start: { line, column: 1 } } });
  const reportAt = (message: string, where: Parameters<typeof at>[0]) => report({ message, severity: 'error' }, at(where));
  expect(within(node(2), () => { reportAt('a line of the document', node(3)); reportAt('a line of a plugin', {}); return 'result'; })).toBe('result');
  within({}, () => reportAt('in a directive of a plugin', {}));
  expect(() => within(node(4), () => { throw new Error('stop'); })).toThrow('stop');
  within(node(5), () => {
    within(node(6), () => reportAt('in a directive inside another', {}));
    within({}, () => reportAt('in one without a position inside another', {}));
    reportAt('after those', {});
  });
  reportAt('after the directives', {});
  expect(file.messages.map(m => [m.reason, m.line])).toEqual([
    ['a line of the document', 3], ['a line of a plugin', 2], ['in a directive of a plugin', undefined],
    ['in a directive inside another', 6], ['in one without a position inside another', 5], ['after those', 5], ['after the directives', undefined],
  ]);
});

it('places a diagnostic of the page in the document, and names the module and line of another', () => {
  const file = new VFile('text');
  const report = createCalcReporter({
    report: createReporter(file),
    modules: new Map([['calc-1', 'rates']]),
    placeOf: span => (span.block === 'calc-2' ? { line: span.line + 10, column: span.column } : undefined),
  });
  const diagnostic = (block: string): Diagnostic => ({ severity: 'error', message: 'bad', span: { block, start: 0, end: 1, line: 2, column: 5 } });
  for (const block of ['calc-1', 'calc-2', 'other']) report(diagnostic(block));
  expect(messages(file)).toEqual([
    ['module:rates:2:5: bad', undefined, undefined, 'error', 'active-md'], ['bad', 12, 5, 'error', 'active-md'], ['bad', undefined, undefined, 'error', 'active-md'],
  ]);
});
