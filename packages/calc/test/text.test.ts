import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, evaluate, formatNumber, MAX_STRING_BYTES, parse, parseFormat, withinPage, type InputValue, type Limits } from '../src/index.js';
import { TEXT_STEPS } from '../src/text.js';

/** Text built from numbers (#551): `text(value, format)` and `join(a, b, …)`. */

const program = (text: string, locale?: string, limits?: Limits) => parse([{ id: 'c', text }], limits, undefined, locale);
const errors = (text: string) => program(text).diagnostics.filter(d => d.severity === 'error')
  .map(d => `${d.span.line}:${d.span.column} [${text.slice(d.span.start, d.span.end)}] ${d.message}`);
const session = (text: string, locale?: string, limits?: Limits) => {
  const p = program(text, locale, limits);
  expect(p.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  return createSession(p, limits);
};
/** A name's plain value: the text, the number, the items, or the error's message. */
const value = (s: ReturnType<typeof createSession>, name: string) => {
  const r = s.get(name);
  return r?.kind === 'array' ? r.items : r?.kind === 'error' ? r.message : r && 'value' in r ? r.value : r;
};
const LAST = 'input last = 2025 in 2022..2030\n';

describe('text and join', () => {
  it('names a row after a live year', () => {
    const s = session(LAST + 'rows = [{name: join("2022-", text(last, "plain")), v: 1}]\nname = rows[0].name');
    expect(value(s, 'rows')).toEqual([{ name: '2022-2025', v: 1 }]);
    const changes: string[][] = [];
    s.subscribe(c => changes.push([...c].sort()));
    s.set('last', 2027);
    expect(value(s, 'name')).toBe('2022-2027');
    expect(value(s, 'rows')).toEqual([{ name: '2022-2027', v: 1 }]);
    expect(changes).toEqual([['last', 'name', 'rows']]);
    s.reset();
    expect(value(s, 'name')).toBe('2022-2025');
  });

  it.each(['auto', 'int', 'fixed', 'fixed:2', 'plain', 'plain:1', 'compact', 'compact:3', 'percent:1', 'pct', 'pct:1'])('prints %s as formatNumber does', format => {
    for (const n of [0, 2025, -1234.567, 0.08, 1e21, -0.001]) for (const locale of ['en-US', 'ru-RU', 'ar-EG', undefined]) {
      const expected = formatNumber(n, parseFormat(format) as Exclude<ReturnType<typeof parseFormat>, string>, locale ?? 'en-US');
      const s = session(`input x = ${n}\nlive = text(x, "${format}")\nfixed = text(${n}, "${format}")`, locale);
      expect([value(s, 'live'), value(s, 'fixed')]).toEqual([expected, expected]);
    }
  });

  it('is a string in functions, branches, arrays, loops, comparisons and bindings', () => {
    const s = session(LAST + `fn span(a, b) join(text(a, "plain"), "-", text(b, "plain"))
fn shout(s) join(s, "!")
years = span(2022, last)
twice = shout(shout("a"))
same = years == "2022-2025"
found = years in ["x", span(2022, 2025)]
branch = if last > 2025 then years else "now"
list = for y in range(last - 1, last) do text(y, "plain")
chain = fold s = "" for y in range(1, 4) do join(s, text(y, "int"))
steps = scan s = "x" for y in range(1, 3) do join(s, "y")`);
    expect(['years', 'twice', 'same', 'found', 'branch', 'list', 'chain', 'steps'].map(n => value(s, n)))
      .toEqual(['2022-2025', 'a!!', 1, 1, 'now', ['2024', '2025'], '1234', ['xy', 'xyy', 'xyyy']]);
    s.set('last', 2026);
    expect(['same', 'branch'].map(n => value(s, n))).toEqual([0, '2022-2026']);
    expect(s.compileDisplay('join("to ", text(last, "plain"))').evaluate()).toEqual({ kind: 'string', value: 'to 2026' });
    const rows = s.compileRows({ rows: 'for y in [1, 2] do {y: y}', cells: ['join("Year ", text(row.y, "int"))'], displayColumns: 1 }).evaluate(5);
    expect(rows.cells).toEqual([[{ kind: 'string', value: 'Year 1' }], [{ kind: 'string', value: 'Year 2' }]]);
  });

  it('joins exact text, and a constant result can be a default and a domain', () => {
    expect(value(session('a = join("é", "", "😀", "<b>", " ", "x", "\\n", "\\u0000")'), 'a')).toBe('é😀<b> x\n\u0000');
    const s = session('input code = text(5, "plain") in [text(5, "plain"), join("6", "a")]');
    expect(s.set('code', '6a')).toBeUndefined();
    expect(s.set('code', '6')).toBeDefined();
  });

  it('checks assertions against the text', () => {
    expect(errors('assert join("a", text(1, "int")) == "a1"\nassert text(1, "int") == "2"'))
      .toEqual(['2:8 [text(1, "int") == "2"] assertion failed (the left side is "1", the right side is "2")']);
  });
});

describe('text and join: errors', () => {
  const unknown = 'unknown format';
  it('needs a format written as a literal', () => {
    const missing = 'text needs a format after the number: text(x, "plain") for a year, or "int", "fixed:2", "percent:1", "auto"';
    expect(errors(LAST + 'a = text(last)')).toEqual([`2:5 [text(last)] ${missing}`]);
    expect(errors('fn f(x) text(x)')).toEqual([`1:9 [text(x)] ${missing}`]);
    const literal = 'the format of text must be written as a string, such as "plain" or "fixed:2"';
    expect(errors('f = "plain"\na = text(5, f)')).toEqual([`2:13 [f] ${literal}`]);
    expect(errors('fn g(x, f) text(x, f)')).toEqual([`1:20 [f] ${literal}`]);
    expect(errors('a = text(5, "")')).toEqual([`1:13 [""] ${literal}`]);
    expect(errors('a = text(5, 2)')).toEqual([`1:13 [2] ${literal}`]);
    for (const [text, at] of [['a = text(5, "plan")', '1:13'], ['fn f(x) text(x, "plan")', '1:17']] as const) {
      expect(errors(text)).toEqual([expect.stringContaining(`${at} ["plan"] ${unknown} "plan" (use auto, int, fixed:N, plain`)]);
    }
    // A long format, or one with a line break or a direction mark, isn't quoted.
    for (const spec of ['x'.repeat(41), 'a\\nb', '\\u202eint']) expect(errors(`a = text(5, "${spec}")`)[0]).toContain(`${unknown} "…" (use`);
    expect(errors('a = text(1, "int", 2)')).toEqual(['1:5 [text(1, "int", 2)] text takes 2 arguments, got 3']);
  });

  it('takes a number in text and strings in join', () => {
    expect(errors('a = text("s", "int")')).toEqual(['1:10 ["s"] a number is needed here; this is a string']);
    expect(errors('a = text([1], "int")')[0]).toContain('1:10 [[1]] this is an array');
    expect(errors(LAST + 'a = join("2022-", last)')).toEqual(['2:19 [last] join takes strings, and "last" is a number; use text(last, "plain")']);
    expect(errors('a = join(1, "b")')).toEqual(['1:10 [1] join takes strings, and this is a number; use text(…, "plain")']);
    expect(errors('r = {q: 1}\na = join("a", r)')).toEqual(['2:15 [r] join takes strings; this is a record { q }']);
    expect(errors('fn f(x) { y = x * 2; join("a", y) }')).toEqual(['1:32 [y] join takes strings, and "y" is a number; use text(y, "plain")']);
    expect(errors('fn f(x) join(x, "b")\na = f(1)')).toEqual(['2:7 [1] argument 1 of f is a number, but a string is needed']);
    expect(errors('a = join("a")')).toEqual(['1:5 [join("a")] join takes 2 to 8 arguments, got 1']);
    expect(errors(`a = join(${Array(9).fill('"a"').join(', ')})`)[0]).toContain('join takes 2 to 8 arguments, got 9');
  });

  it('gives text that never becomes a number', () => {
    expect(errors('a = text(1, "int") * 2')).toEqual(['1:5 [text(1, "int")] a number is needed here; this is a string']);
    expect(errors('a = text(1, "int") == 1')).toHaveLength(1);
    expect(errors('a = if text(1, "int") then 1 else 2')).toHaveLength(1);
    expect(session('a = text(1, "int")').compile('a').evaluate()).toMatchObject({ kind: 'error' });
  });

  it('keeps + for numbers and names both functions', () => {
    const plus = 'a number is needed here; this is a string (to join text, write join("a", "b"); for a number, text(x, "plain"))';
    expect(errors(LAST + 'a = "2022-" + last')).toEqual([`2:5 ["2022-"] ${plus}`]);
    expect(errors('fn f(x) x + "a"')).toEqual([`1:13 ["a"] ${plus}`]);
  });

  it('suggests them for a misspelt call', () => {
    expect(errors('a = tex(1, "int")')[0]).toContain('did you mean "text"?');
    expect(errors('a = joinn("a", "b")')[0]).toContain('did you mean "join"?');
  });

  it('passes on an error in the number', () => {
    const s = session('input x = 0 in 0..1\na = join("n", text(1 / x, "int"))');
    expect(value(s, 'a')).toBe('division by zero');
    s.set('x', 1);
    expect(value(s, 'a')).toBe('n1');
  });

  it('needs a number that is there (#547)', () => {
    const why = (at: string, x: string) => `${at} can be missing, and text needs a number; use ${x} ?? 0, or test isNone(${x}) first`;
    expect(errors('x = none\na = text(x, "int")')).toEqual([`2:10 [x] ${why('"x"', 'x')}`]);
    expect(errors('a = text(none, "int")')).toEqual(['1:10 [none] none is a missing number, and text needs a number']);
    expect(errors('fn f(x) join("a", text(x, "int"))\nm = [1, none]\na = f(m[1])')).toEqual([`3:5 [f(m[1])] in f(…): ${why('"x"', 'x')}`]);
    const s = session('input n = 0 in 0..2\nm = if n == 0 then none else n\na = if isNone(m) then "no data" else text(m, "int")\nb = text(m ?? 0, "int")');
    expect([value(s, 'a'), value(s, 'b')]).toEqual(['no data', '0']);
    s.set('n', 2);
    expect(value(s, 'a')).toBe('2');
  });
});

describe('text and join: names of the document', () => {
  it.each([
    ['a value', 'text = 5\njoin = "x"\na = text + 1\nb = join', { a: 6, b: 'x' }],
    ['a function', 'fn text(a) a + 1\nfn join(a, b) a * b\nfn g(x) text(x) + join(x, 2)\na = text(1)\nb = g(3)', { a: 2, b: 10 }],
    ['a parameter, a local and an element', 'fn f(text) text + 1\na = f(1)\nb = { join = 2; join * 2 }\nc = sum(for text in [1, 2] do text)', { a: 2, b: 4, c: 3 }],
    ['fields', 'r = {text: 1, join: 2}\na = r.text + r.join', { a: 3 }],
    ['a module', 'module text {\n input a = 1\n b = a + 1\n export { b }\n}\nmodule join = text with {a: 3}\na = text({a: 2}).b\nb = join().b\nc = join.b', { a: 3, b: 4, c: 4 }],
    ['a function in a module', 'module m {\n fn text(a) a + 1\n export { text }\n}\na = m.text(1)', { a: 2 }],
    ['a parameter in a module', 'module m {\n input q = 1\n k = q + 1\n fn f(text) text + k\n v = f(2)\n export { f, v }\n}\nmodule n = m with {q: 2}\na = n.f(1)\nb = n.v', { a: 4, b: 5 }],
  ] as const)('keeps %s called text or join', (_, text, expected) => {
    const s = session(text);
    expect(Object.fromEntries(Object.keys(expected).map(n => [n, value(s, n)]))).toEqual(expected);
  });

  it('is available beside a value of that name and inside modules', () => {
    expect(value(session('text = 5\na = text(text, "int")'), 'a')).toBe('5');
    const s = session('module m {\n input y = 2025\n name = join("to ", text(y, "plain"))\n fn f(text) join(name, text)\n export { name, f }\n}\ninput last = 2026\nmodule n = m with {y: last}\na = n.name\nb = n.f("!")', 'de-DE');
    expect([value(s, 'a'), value(s, 'b')]).toEqual(['to 2026', 'to 2026!']);
  });

  it('uses the locale of the document inside modules', () => {
    const s = session(`module fmt {
 fn money(q) join(text(q, "fixed:2"), " EUR")
 half = text(0.5, "auto")
 export { money, half }
}
module m {
 import fmt
 input y = 1.5
 s = join(fmt.money(y), "|", text(y, "auto"))
 export { s }
}
input z = 1234.5
module n = m with {y: z}
a = fmt.money(z)
b = fmt.half
c = n.s
d = m({y: 7.5}).s`, 'de-DE');
    expect(['a', 'b', 'c', 'd'].map(name => value(s, name))).toEqual(['1.234,50 EUR', '0,5', '1.234,50 EUR|1.234,5', '7,50 EUR|7,5']);
  });

  it.each(['sum', 'len', 'mean', 'text', 'join'])('survives a call without arguments to a broken function named %s', fn => {
    const program = parse([{ id: 'c', text: `fn ${fn}(x) x + zz\nb = ${fn}()` }]);
    expect(program.diagnostics.map(d => d.message)).toContain('unknown name "zz"');
  });
});

describe('text: the locale', () => {
  const source = 'input x = 1234.5\nlive = text(x, "auto")\nfixed = text(1234.5, "auto")\nsame = live == "1,234.5"\nfn f(v) text(v, "auto")\ncalled = f(x)';

  it('is the one given to parse, in constants, sessions and later expressions', () => {
    const german = session(source, 'de-DE');
    expect(['live', 'fixed', 'same', 'called'].map(n => value(german, n))).toEqual(['1.234,5', '1.234,5', 0, '1.234,5']);
    expect(german.compileDisplay('text(x, "fixed:2")').evaluate()).toEqual({ kind: 'string', value: '1.234,50' });
    expect(german.compileDisplay('text(0.5, "auto")').evaluate()).toEqual({ kind: 'string', value: '0,5' });
    expect(german.compileRows({ rows: '[1.5]', cells: ['text(row, "auto")'], displayColumns: 1 }).evaluate(1).cells).toEqual([[{ kind: 'string', value: '1,5' }]]);
    expect(evaluate(german.program).get('live')).toEqual({ kind: 'string', value: '1.234,5' });
    // Two programs of different locales don't disturb each other.
    expect(value(session(source, 'en-US'), 'same')).toBe(1);
    expect(value(german, 'live')).toBe('1.234,5');
  });

  it('is en-US without one, never the environment\'s', () => {
    const p = program(source);
    expect(p.locale).toBeUndefined();
    expect(value(createSession(p), 'live')).toBe('1,234.5');
    expect(value(createSession(p), 'fixed')).toBe('1,234.5');
  });

  it('is used by assertions', () => {
    expect(program('assert text(0.5, "auto") == "0,5"', 'de-DE').diagnostics).toEqual([]);
    expect(program('assert text(0.5, "auto") == "0,5"').diagnostics).toHaveLength(1);
  });

  it('throws for an invalid locale, as formatNumber does', () => {
    expect(() => program('a = text(1, "int")', 'not a locale')).toThrow(RangeError);
    expect(() => program('a = 1', 'not a locale')).not.toThrow();
  });
});

describe('text and join: limits', () => {
  it('refuses a joined string over the limit, counted in UTF-8 bytes', () => {
    const half = 'a'.repeat(MAX_STRING_BYTES / 2), cyrillic = 'я'.repeat(MAX_STRING_BYTES / 4);
    const s = session(`input more = 0 in 0..1\nh = "${half}"\nc = "${cyrillic}"
a = join(h, h)\nb = join(h, h, if more then "a" else "")\nd = join(c, c, if more then "a" else "")`);
    expect([value(s, 'a'), value(s, 'b'), value(s, 'd')].map(v => (v as string).length)).toEqual([4096, 4096, 2048]);
    s.set('more', 1);
    const message = 'the joined text is too long (limit 4096 UTF-8 bytes)';
    expect([value(s, 'b'), value(s, 'd')]).toEqual([message, message]);
    expect(value(session('a = fold s = "ab" for i in range(1, 30) do join(s, s)'), 'a')).toBe(message);
  });

  /** The fewest steps with which `a` has a value. */
  const needed = (text: string): number => {
    let low = 1, high = 100_000;
    while (low < high) {
      const maxSteps = (low + high) >> 1;
      if (createSession(program(text), { ...DEFAULT_LIMITS, maxSteps }).get('a')?.kind === 'error') low = maxSteps + 1; else high = maxSteps;
    }
    return low;
  };
  it('charges formatting and every character made', () => {
    // The call and its number, then the text.
    expect(needed('input x = 12345\na = text(x, "plain")')).toBe(2 + TEXT_STEPS + 5);
    expect(needed('input x = 1e308\na = text(x, "plain")')).toBe(2 + TEXT_STEPS + 309);
    expect(needed('input s = "abc"\na = join(s, "12345")')).toBe(3 + 8);
    // A constant costs its expression the same as the source.
    expect(needed('a = text(12345, "plain")')).toBe(2 + TEXT_STEPS + 5);
  });

  it('stops loops at the step limit of an expression and of the page', () => {
    const loop = 'len(for i in range(1, 9999) if join(text(i * x, "pct:2"), s) != "x" then i)';
    const s = session(`input x = 1.5 in 0..9\ninput s = "${'a'.repeat(300)}"`);
    expect(s.compile(loop).evaluate()).toEqual({ kind: 'error', message: 'the calculation took too many steps (limit 1000000)' });
    const views = Array.from({ length: 30 }, () => s.compile(loop.replace('9999', '2000')));
    const last = withinPage({ ...DEFAULT_LIMITS, maxPageSteps: 2_000_000 }, () => views.map(v => v.evaluate())).at(-1);
    expect(last).toEqual({ kind: 'error', message: 'the page took too many steps (limit 2000000)' });
  });

  it('counts the text of a result', () => {
    const s = session(`t = "${'a'.repeat(4000)}"\ninput n = 60 in 0..100\nrows = for i in range(1, n) do {name: join(t, text(i, "int"))}`);
    expect(value(s, 'rows')).toHaveLength(60);
    s.set('n', 80);
    expect(value(s, 'rows')).toContain('the result has too much text');
  });
});

it('gives the same results with and without preparation, after any change', () => {
  const text = LAST + `input who = "a"
fn tag(n, s) if n > 2 then join(s, ":", text(n, "fixed:1")) else join(s, text(n, "percent:0"))
k = tag(3, "k")
r = {name: tag(last / 1000, who), n: tag(1, "one") == "one100%"}
all = for i in range(1, 3) do join(r.name, k, text(i, "int"))
out = fold s = who for t in all do if s == "b" then t else join(s, "|", t)
pick = all[r.n]`;
  for (const locale of ['en-US', 'ru-RU']) {
    const p = program(text, locale);
    expect(p.diagnostics).toEqual([]);
    const prepared = createSession(p), source = createSession(p.source!);
    const steps: [string, InputValue][] = [['last', 2029], ['who', 'b'], ['last', 2022], ['who', '']];
    for (const [name, v] of [['last', 2025], ...steps] as [string, InputValue][]) {
      prepared.set(name, v); source.set(name, v);
      for (const n of ['k', 'r.name', 'r.n', 'all', 'out', 'pick']) {
        expect(prepared.get(n), `${n} ${String(v)}`).toEqual(source.get(n));
        expect(prepared.get(n)?.kind).not.toBe('error');
      }
      const fresh = evaluate(p, prepared.allInputValues());
      expect(fresh.get('out')).toEqual(prepared.get('out'));
    }
  }
});
