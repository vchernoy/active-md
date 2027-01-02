import { DEFAULT_LIMITS } from '@vchernoy/calc';
import { describe, expect, it } from 'vitest';
import { inspectQuizManifest } from '../src/quiz-manifest.js';
import { fail, ManifestFailure, readBoolean, readList, readNonnegative, readPlace, readRecord } from '../src/quiz-manifest-reader.js';
import { createGroupReader, createQuestionReader } from '../src/quiz-manifest-schema.js';
import { createManifestTotals, distinctNames } from '../src/quiz-manifest-totals.js';

const MAX_TEXT = DEFAULT_LIMITS.maxSourceLength, MAX_ENTRIES = DEFAULT_LIMITS.maxDefinitions;

/** The reason that the data is refused for, or what was read. */
function outcome(read: () => unknown): unknown {
  try { return read(); } catch (error) {
    if (error instanceof ManifestFailure) return error.reason;
    throw error;
  }
}

/** The value in proxies that write down which properties are read or looked up. */
function logged<T>(value: T, log: string[], path = ''): T {
  if (value === null || typeof value !== 'object') return value;
  const at = (key: string | symbol) => (path ? path + '.' : '') + String(key);
  return new Proxy(value as object, {
    get(target, key) { log.push(at(key)); return logged(Reflect.get(target, key), log, at(key)); },
    getOwnPropertyDescriptor(target, key) { log.push('has ' + at(key)); return Reflect.getOwnPropertyDescriptor(target, key); },
  }) as T;
}

const source = { line: 3, column: 1 };
const numeric = (id: string) => ({ id, source, points: 1, type: 'number', expected: 'n', tolerance: 0, relative: false });
const choices = (id: string, type: string, entries: unknown) => ({ id, source, points: 1, type, choices: entries });
const option = (id: string, correct = true) => ({ id, labelSource: 'A', correct, source });
const group = (id: string, questions: unknown, more: object = {}) => ({ id, source, conditions: [], questions, ...more });

describe('the reader of untrusted values', () => {
  it('stops with a reason', () => {
    for (const reason of ['malformed', 'version', 'too-large'] as const) expect(outcome(() => fail(reason))).toBe(reason);
  });

  it('takes objects that are no arrays as records', () => {
    const record = { a: 1 };
    expect(readRecord(record)).toBe(record);
    for (const raw of [null, undefined, 0, 'text', true, [], () => 1, Symbol('s')]) expect(outcome(() => readRecord(raw))).toBe('malformed');
  });

  it('does not convert scalars', () => {
    expect([readBoolean(true), readBoolean(false)]).toEqual([true, false]);
    for (const raw of ['true', 1, 0, null, undefined, {}]) expect(outcome(() => readBoolean(raw))).toBe('malformed');
    expect([0, 0.5, Number.MAX_VALUE].map(readNonnegative)).toEqual([0, 0.5, Number.MAX_VALUE]);
    for (const raw of [-1, NaN, Infinity, '1', 1n, null, undefined]) expect(outcome(() => readNonnegative(raw))).toBe('malformed');
    expect([1, Number.MAX_SAFE_INTEGER].map(readPlace)).toEqual([1, Number.MAX_SAFE_INTEGER]);
    for (const raw of [0, -1, 1.5, 2 ** 53, NaN, Infinity, '1', null, undefined]) expect(outcome(() => readPlace(raw))).toBe('malformed');
  });

  it('copies a list entry by entry, without a method of the list', () => {
    const log: string[] = [];
    const list = readList(logged([5, undefined, 7], log));
    expect([list.length, log]).toEqual([3, ['length']]);
    expect(list.map(entry => [entry])).toEqual([[5], [undefined], [7]]);
    expect(log).toEqual(['length', 'has 0', '0', 'has 1', '1', 'has 2', '2']);
  });

  it('limits a list before it reads an entry', () => {
    expect(readList(new Array(MAX_ENTRIES)).length).toBe(MAX_ENTRIES);
    expect(outcome(() => readList(new Array(MAX_ENTRIES + 1)))).toBe('too-large');
    expect(readList([1, 2], 2).length).toBe(2);
    expect(outcome(() => readList([1, 2, 3], 2))).toBe('too-large');
    for (const raw of [null, {}, 'text', { length: 0 }]) expect(outcome(() => readList(raw))).toBe('malformed');
  });

  it.each([-1, 0.5, NaN, Infinity, 2 ** 53, '1', null, undefined])('refuses a proxy with the length %s', length => {
    expect(outcome(() => readList(new Proxy([], { get: () => length })))).toBe('malformed');
  });

  it('refuses holes, also those that appear while it reads', () => {
    expect(outcome(() => readList([1, , 3]).map(entry => entry))).toBe('malformed');
    const shrinking = [1, 2, 3];
    expect(outcome(() => readList(shrinking).map(() => { shrinking.length = 1; }))).toBe('malformed');
    const growing = [1];
    expect(readList(growing).map(entry => growing.push(0) && entry)).toEqual([1]);
  });
});

describe('the totals of a manifest', () => {
  it('count all text together, before looking at it', () => {
    const totals = createManifestTotals();
    expect(totals.text('x'.repeat(MAX_TEXT - 2))).toHaveLength(MAX_TEXT - 2);
    expect([totals.filledText('a'), totals.text(' ')]).toEqual(['a', ' ']);
    expect(totals.text('')).toBe('');
    expect(outcome(() => totals.filledText(' '))).toBe('too-large');
    expect(createManifestTotals().text(' ')).toBe(' ');
  });

  it('tell a blank text from a missing one', () => {
    const totals = createManifestTotals();
    for (const raw of ['', ' ', '\n\t']) expect([totals.text(raw), outcome(() => totals.filledText(raw))]).toEqual([raw, 'malformed']);
    for (const raw of [null, undefined, 1, ['a'], new String('a')]) expect([outcome(() => totals.text(raw)), outcome(() => totals.filledText(raw))]).toEqual(['malformed', 'malformed']);
  });

  it.each(['questions', 'choices'] as const)('count the %s of all lists, and not the other ones', kind => {
    const totals = createManifestTotals(), other = kind === 'questions' ? 'choices' : 'questions';
    expect(outcome(() => totals[kind]([]))).toBe('malformed');
    expect(totals[kind](new Array(MAX_ENTRIES - 1)).length).toBe(MAX_ENTRIES - 1);
    expect(totals[other](new Array(MAX_ENTRIES)).length).toBe(MAX_ENTRIES);
    expect(totals[kind]([1]).length).toBe(1);
    expect(outcome(() => totals[kind]([1]))).toBe('too-large');
  });

  it('charge a name before comparing it with the others', () => {
    const totals = createManifestTotals();
    const first = distinctNames(totals), second = distinctNames(totals);
    expect([first('a'), second('a'), first('A'), first('__proto__')]).toEqual(['a', 'a', 'A', '__proto__']);
    expect([outcome(() => first('a')), outcome(() => first(' ')), outcome(() => first(1))]).toEqual(['malformed', 'malformed', 'malformed']);
    totals.text('x'.repeat(MAX_TEXT - 14));
    expect(outcome(() => first('a'))).toBe('too-large');
  });
});

describe('the schema', () => {
  it('copies the fields it knows, in a fixed order', () => {
    const read = createGroupReader(createManifestTotals());
    const copy = read({ extra: 1, questions: [{ ...choices('b', 'single', [{ ...option('c'), extra: 1 }]), expected: 'n' }, { ...numeric('a'), choices: [] }], seed: 's', conditions: [{ source, expression: 'x', extra: 1 }], source: { ...source, offset: 4 }, id: 'g' });
    // Saved attempts are recognized by this text, so the order of the keys must stay.
    const at = '"source":{"line":3,"column":1}';
    expect(JSON.stringify(copy)).toBe(`{"id":"g",${at},"conditions":[{"expression":"x",${at}}],"seed":"s","questions":[` +
      `{"id":"b",${at},"points":1,"type":"single","choices":[{"id":"c","labelSource":"A","correct":true,${at}}]},` +
      `{"id":"a",${at},"points":1,"type":"number","expected":"n","tolerance":0,"relative":false}]}`);
    expect(read(group('h', [numeric('d')]))).not.toHaveProperty('seed');
  });

  it('keeps ids apart in the whole manifest, and those of choices in one question', () => {
    const readGroup = createGroupReader(createManifestTotals());
    readGroup(group('g', [numeric('a'), choices('b', 'multiple', [option('a'), option('b')]), choices('c', 'multiple', [option('a')])], { seed: 'g' }));
    expect(outcome(() => readGroup(group('g', [numeric('d')])))).toBe('malformed');
    expect(outcome(() => readGroup(group('h', [numeric('a')])))).toBe('malformed');
    expect(outcome(() => readGroup(group('i', [numeric('e')], { seed: 'g' })))).toBe('malformed');
    expect(outcome(() => readGroup(group('j', [choices('f', 'multiple', [option('a'), option('a')])])))).toBe('malformed');
    expect(readGroup(group('k', [numeric('g')], { seed: 'h' })).id).toBe('k');
  });

  it('lets the label of a choice be blank, and no other text', () => {
    const read = createQuestionReader(createManifestTotals());
    for (const labelSource of ['', ' ']) expect(read(choices('a' + labelSource.length, 'single', [{ ...option('x'), labelSource }]))).toMatchObject({ choices: [{ labelSource }] });
    for (const blank of ['', ' ']) {
      expect(outcome(() => read(choices(blank, 'single', [option('x')])))).toBe('malformed');
      expect(outcome(() => read(choices('b' + blank.length, 'single', [option(blank)])))).toBe('malformed');
      expect(outcome(() => read({ ...numeric('c' + blank.length), expected: blank }))).toBe('malformed');
    }
  });

  it('needs an accepted choice for a single selection only', () => {
    const read = createQuestionReader(createManifestTotals());
    expect(outcome(() => read(choices('a', 'single', [option('x', false)])))).toBe('malformed');
    expect(read(choices('b', 'single', [option('x', false), option('y')])).type).toBe('single');
    expect(read(choices('c', 'multiple', [option('x', false)])).type).toBe('multiple');
    for (const type of ['text', 'Number', null, undefined]) expect(outcome(() => read(choices('d' + type, type as string, [option('x')])))).toBe('malformed');
  });

  it('has room for eight conditions and for points with a finite sum', () => {
    const read = createGroupReader(createManifestTotals());
    const conditions = (length: number) => ({ conditions: Array.from({ length }, () => ({ expression: 'x', source })) });
    expect(read(group('a', [numeric('a')], conditions(8))).conditions).toHaveLength(8);
    expect(outcome(() => read(group('b', [numeric('b')], conditions(9))))).toBe('too-large');
    const heavy = (id: string) => ({ ...numeric(id), points: Number.MAX_VALUE });
    expect(read(group('c', [heavy('c')])).questions[0]!.points).toBe(Number.MAX_VALUE);
    expect(outcome(() => read(group('d', [heavy('d'), heavy('e')])))).toBe('malformed');
  });
});

describe('a whole manifest', () => {
  // A getter can answer differently each time, so how often and in which order the fields are read decides the result.
  it('is read in a fixed order', () => {
    const log: string[] = [];
    const questions = [numeric('a'), choices('b', 'single', [option('c')])];
    expect(inspectQuizManifest(logged({ version: 1, groups: [group('g', questions, { seed: 's', conditions: [{ expression: 'x', source }] })] }, log)).kind).toBe('valid');
    const place = (path: string) => [`${path}.source`, `${path}.source.line`, `${path}.source.column`];
    const entry = (list: string, index: number) => [`has ${list}.${index}`, `${list}.${index}`];
    const g = 'groups.0', q = g + '.questions', c = q + '.1.choices';
    expect(log).toEqual([
      ...Array<string>(4).fill('version'), 'groups', 'groups.length', ...entry('groups', 0), `${g}.id`, ...place(g),
      `${g}.conditions`, `${g}.conditions.length`, ...entry(`${g}.conditions`, 0), `${g}.conditions.0.expression`, ...place(`${g}.conditions.0`),
      `${g}.seed`, `${g}.seed`, q, `${q}.length`,
      ...entry(q, 0), `${q}.0.id`, ...place(`${q}.0`), ...['points', 'type', 'expected', 'tolerance', 'relative'].map(key => `${q}.0.${key}`),
      ...entry(q, 1), `${q}.1.id`, ...place(`${q}.1`), `${q}.1.points`, `${q}.1.type`, c, `${c}.length`,
      ...entry(c, 0), `${c}.0.id`, `${c}.0.labelSource`, `${c}.0.correct`, ...place(`${c}.0`),
    ]);
  });

  it('has both parts of a position read, also if the first one is wrong', () => {
    const log: string[] = [];
    expect(inspectQuizManifest(logged({ version: 1, groups: [group('g', [], { source: { line: 0, column: 1 } })] }, log)).kind).toBe('invalid');
    expect(log.slice(-3)).toEqual(['groups.0.source', 'groups.0.source.line', 'groups.0.source.column']);
  });

  it('is refused for its first problem', () => {
    const reason = (value: unknown) => { const checked = inspectQuizManifest(value); return checked.kind === 'invalid' ? checked.reason : checked.kind; };
    const tooMany = new Array(MAX_ENTRIES + 1);
    expect(reason({ version: 2, groups: null })).toBe('version');
    expect(reason({ version: 1.5, groups: tooMany })).toBe('malformed');
    expect(reason({ version: 1, groups: [group('', tooMany)] })).toBe('malformed');
    expect(reason({ version: 1, groups: [group('g', tooMany, { source: null })] })).toBe('malformed');
    expect(reason({ version: 1, groups: [group('g', tooMany), null] })).toBe('too-large');
    expect(reason({ version: 1, groups: [group('g', [{ ...numeric('a'), points: -1, expected: 'x'.repeat(MAX_TEXT) }])] })).toBe('malformed');
    expect(reason({ version: 1, groups: [group('g', [{ ...numeric('a'), tolerance: -1, expected: 'x'.repeat(MAX_TEXT) }])] })).toBe('too-large');
  });

  it.each([() => new Error('no'), () => null, () => undefined, () => 'version', () => ({ reason: 'version' }), () => new RangeError('deep')])('is malformed if reading it throws (%#)', thrown => {
    expect(inspectQuizManifest({ version: 1, get groups() { throw thrown(); } })).toEqual({ kind: 'invalid', reason: 'malformed' });
  });

  it('starts new totals each time', () => {
    const value = { version: 1, groups: [group('g', [numeric('a')])] };
    for (let time = 0; time < 2; time++) expect(inspectQuizManifest(value)).toEqual({ kind: 'valid', manifest: value });
  });
});
