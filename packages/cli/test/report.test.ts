import { describe, expect, it } from 'vitest';
import type { StandardResult } from '../src/evaluate.js';
import { reportDocuments, reportError, reportExplicit } from '../src/report.js';
import type { ScenarioResult } from '../src/scenarios.js';

const OK: StandardResult = { messages: [] };
const WARNING: StandardResult = { messages: [{ severity: 'warning', message: 'odd', line: 3, column: 7 }] };
const ERROR: StandardResult = { messages: [{ severity: 'error', message: 'wrong', line: 2 }, { severity: 'warning', message: 'no place' }] };
const UNREADABLE: StandardResult = { error: 'Cannot read Markdown input.' };
const documents = (checked: StandardResult[], strict = false, json = false) => reportDocuments(checked.map((one, i) => ({ file: `${i}.md`, checked: one })), strict, json);

describe('documents', () => {
  it('prints each message with the place that is known, and the file when there are several', () => {
    expect(documents([ERROR])).toEqual({ code: 1, output: '2: error: wrong\nwarning: no place' });
    expect(documents([OK])).toEqual({ code: 0, output: 'OK' });
    expect(documents([WARNING, OK, ERROR]).output).toBe('0.md: 3: 7: warning: odd\n1.md: OK\n2.md: 2: error: wrong\n2.md: warning: no place');
  });

  it('prints one JSON object, or a list with the files', () => {
    expect(JSON.parse(documents([ERROR], false, true).output)).toEqual(ERROR);
    expect(JSON.parse(documents([UNREADABLE], false, true).output)).toEqual(UNREADABLE);
    expect(JSON.parse(documents([OK, UNREADABLE], false, true).output)).toEqual([{ file: '0.md', messages: [] }, { file: '1.md', ...UNREADABLE }]);
  });

  it('exits with the worst code; a warning counts only with --strict', () => {
    expect([[OK], [WARNING], [ERROR], [UNREADABLE], [UNREADABLE, ERROR, OK], [OK, ERROR, WARNING]].map(list => documents(list).code)).toEqual([0, 0, 1, 2, 2, 1]);
    expect([[OK], [WARNING], [OK, WARNING]].map(list => documents(list, true, true).code)).toEqual([0, 1, 1]);
  });
});

describe('one document with scenarios', () => {
  const passed: ScenarioResult = { name: 'a', status: 'passed', problems: [] };
  const failed: ScenarioResult = { name: 'b', status: 'failed', problems: [{ field: 'x', message: 'differs' }, { message: 'limit' }] };

  it('prints the messages, then each scenario with its problems', () => {
    expect(reportExplicit({ ...WARNING, results: [passed, failed] }, false, false)).toEqual({
      code: 1, output: '3: 7: warning: odd\nScenario a: PASSED\nScenario b: FAILED\n  x: differs\nlimit',
    });
    expect(reportExplicit({ ...OK, results: [passed] }, true, false)).toEqual({ code: 0, output: 'OK\nScenario a: PASSED' });
    expect(reportExplicit(OK, false, false)).toEqual({ code: 0, output: 'OK' });
  });

  it('has scenarios in JSON only if there are some', () => {
    expect(reportExplicit({ ...OK, results: [failed] }, false, true)).toEqual({ code: 1, output: JSON.stringify({ messages: [], scenarios: [failed] }) });
    expect(reportExplicit(OK, false, true)).toEqual({ code: 0, output: '{"messages":[]}' });
  });

  it('fails with an error, a strict warning or a scenario that did not pass', () => {
    expect(reportExplicit(ERROR, false, false).code).toBe(1);
    expect(reportExplicit(WARNING, false, false).code).toBe(0);
    expect(reportExplicit(WARNING, true, false).code).toBe(1);
    expect(reportExplicit({ ...OK, results: [passed, { ...passed, status: 'skipped' }] }, false, false).code).toBe(1);
    expect(reportExplicit({ error: 'Cannot render Markdown input.' }, false, true)).toEqual({ code: 2, output: '{"error":"Cannot render Markdown input."}' });
  });
});

it('escapes what could rewrite the terminal, in every kind of output', () => {
  const nasty = 'a\u001b[2J\u009b\n\u202e\u2028b';
  const safe = 'a\\u001b[2J\\u009b\\u000a\\u202e\\u2028b';
  const checked = { messages: [{ severity: 'error' as const, message: nasty }] };
  expect(reportError(nasty, false)).toEqual({ code: 2, output: safe });
  expect(reportDocuments([{ file: nasty, checked }, { file: 'x', checked: OK }], false, false).output).toBe(`${safe}: error: ${safe}\nx: OK`);
  expect(reportExplicit({ ...checked, results: [{ name: nasty, status: 'failed', problems: [{ field: nasty, message: nasty }] }] }, false, false).output)
    .toBe(`error: ${safe}\nScenario ${safe}: FAILED\n  ${safe}: ${safe}`);
  for (const { output } of [reportError(nasty, true), reportDocuments([{ file: nasty, checked }, { file: 'x', checked: OK }], false, true), reportExplicit(checked, false, true)]) {
    expect(output).not.toMatch(/[\p{Cc}\p{Bidi_Control}\u2028]/u);
    expect(JSON.stringify(JSON.parse(output))).toContain(JSON.stringify(nasty).slice(1, -1));
  }
});
