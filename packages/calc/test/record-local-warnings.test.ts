import { describe, expect, it } from 'vitest';
import { evaluate, parse } from '../src/index.js';
const program = (text: string) => parse([{ id: 'r', text }]);
const warnings = (text: string) => program(text).diagnostics.filter(d => d.severity === 'warning');

describe('source-local warnings across flattened records (#325)', () => {
  it('combines uses from all fields without changing their values', () => {
    const p = program('x = { t = 1; u = 2; { a: t, b: u } }');
    expect(p.diagnostics).toEqual([]);
    expect([...evaluate(p).values()]).toEqual([{ kind: 'value', value: 1 }, { kind: 'value', value: 2 }]);
  });
  it('counts indirect local uses and nested record fields', () => {
    expect(warnings('x = { t = 1; u = t + 1; v = 3; { a: { n: u }, b: v } }')).toEqual([]);
  });
  it('warns once at the source declaration of a genuinely unused local', () => {
    const text = 'x = { t = 1; unused = 9; { a: t, b: t + 1 } }';
    expect(warnings(text)).toEqual([expect.objectContaining({ message: 'the local "unused" is not used by the block\'s result', span: expect.objectContaining({ block: 'r', start: text.indexOf('unused'), end: text.indexOf('unused') + 6 }) })]);
  });
  it('counts discarded derive fields in their retained source scope', () => {
    const p = program('x = ({ t = 1; { a: t, b: 2 } } with { a: 3 }).b');
    expect(p.diagnostics).toEqual([]);
    expect(evaluate(p).get('x')).toEqual({ kind: 'value', value: 2 });
  });
  it('counts a call of a local, which is an error, as a use of it', () => {
    expect(program('x = { f = 1; { a: f(2), b: 3 } }').diagnostics.map(d => d.message)).toEqual(['"f" is a local name here, not a function']);
    expect(warnings('x = { f = 1; u = 2; { a: f(2), b: 3 } }').map(d => d.message)).toEqual(['the local "u" is not used by the block\'s result']);
  });
  it('does not confuse shadowed locals with the same name', () => {
    const text = 'x = { t = 9; { a: { t = 1; t }, b: 2 } }';
    expect(warnings(text)).toEqual([expect.objectContaining({ span: expect.objectContaining({ start: text.indexOf('t = 9') }) })]);
  });
  it('keeps identical offsets in different calc blocks separate', () => {
    const p = parse([{ id: 'used', text: 'x = { t = 1; { a: t, b: 2 } }' }, { id: 'unused', text: 'y = { t = 1; { a: 0, b: 2 } }' }]);
    expect(p.diagnostics).toEqual([expect.objectContaining({ severity: 'warning', span: expect.objectContaining({ block: 'unused', start: 6 }) })]);
  });
  it('retains define-before-use and duplicate-local errors', () => {
    expect(program('x = { t = u; u = 2; { a: t, b: u } }').diagnostics).toContainEqual(expect.objectContaining({ severity: 'error', message: expect.stringMatching(/before its definition/) }));
    expect(program('x = { t = 1; t = 2; { a: t, b: 0 } }').diagnostics).toContainEqual(expect.objectContaining({ severity: 'error', message: expect.stringMatching(/already defined/) }));
  });
});
