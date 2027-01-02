import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive, scanPlaceholders, substitute } from '../src/index.js';

it.each([
  String.raw`\sqrt{{\text{"}}} + \text{"} + {{n}}`,
  String.raw`\sqrt{{a^{"}}} + \text{"} + {{n}}`,
  String.raw`{{x"}^2} + \text{"} + {{n}}`,
  String.raw`\sqrt{{\text{"}}} + \text{"} + {7} + {{n}}`,
  String.raw`\sqrt{{\text{"}}} + \text{"} + {7;8} + {{n}}`,
  String.raw`\sqrt{{\text{"}}} + \text{"} + {{n}} + {{n+1}}`,
  String.raw`{\frac{\sqrt{{\text{"}}}}{\text{"} + 1; {{n}}}}`,
  String.raw`{\frac{\sqrt{{a^{"}}}}{\text{"} + 1; {{n}}}}`,
  String.raw`{\frac{\sqrt{{a^{"}}}}{\text{";} + {{n}}}}`,
  String.raw`{\frac{\sqrt{{a_{"}}}}{\text{";} + {{n}}}}`,
  String.raw`{\frac{\sqrt{{a{"}}}}{\text{";} + {{n}}}}`,
  String.raw`{\frac{\sqrt{{a^{1+"}}}}{\text{";} + {{n}}}}`,
  // Primes and inches: two of them look like a Calc string, but no string can follow a value.
  String.raw`{{f"(x)} \over {g"(x)}} + {{n}}`,
  String.raw`{{(12")^2} \over {4"}} + {{n}}`,
  String.raw`{{5"} \over {6"}} + {{n}}`,
  String.raw`{{(a + b)"} \over {y'" = [c]"}} + {{n}}`,
  String.raw`{{x "(t) + sin "(t)}^2} + {{n}}`,
  // Calc's `in` takes an array, never a string.
  String.raw`{{in"(x)} \over {g"(x)}} + {{n}}`,
  // The string would hide the closing braces.
  String.raw`\sqrt{{a_{1} = "}} + 5" + {{n}}`,
])('keeps valid TeX quotes and later placeholders: %s', tex => {
  const result = renderActive('```calc\nn = 7\n```\n\n$ ' + tex + ' $', { locale: 'en-US' });
  expect(result.messages, 'real render diagnostics').toEqual([]);
  const document = new JSDOM(result.html).window.document;
  expect(document.querySelector('.katex-error')).toBeNull();
  expect(document.querySelector('.active-math')?.textContent).toContain('{7}');
  const scan = scanPlaceholders(tex);
  expect(scan.unclosed).toBeUndefined();
  expect(scan.matches.map(m => m.source)).toEqual(tex.endsWith('{{n+1}}') ? ['n', 'n+1'] : ['n']);
  expect(substitute(tex, scan.matches.map((m, i) => ({ kind: 'value', value: 7 + i })))).toBe(tex.replace('{{n}}', '{7}').replace('{{n+1}}', '{8}'));
});

it.each([
  String.raw`2 * { t = "}}}"; if t == "}}}" then n else 0 }`,
  String.raw`if { "}}}" } == "}}}" then { t = n * 2; t } else 0`,
  String.raw`({ label: "}}}", value: n * 2 }).value`,
  String.raw`if "}}}" in ["}}}"] then n * 2 else 0`,
])('does not mistake a real Calc block containing quoted braces for TeX: %s', expr => {
  const formula = '{{ ' + expr + ' | fixed:2 }}';
  const result = renderActive('```calc\nn = 7\n```\n\n$ ' + formula + ' $', { locale: 'en-US' });
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  expect(doc.querySelector('.katex-error')).toBeNull();
  expect(doc.querySelector('.active-math')?.textContent).toContain('{14.00}');
  expect(scanPlaceholders(formula).matches.map(m => m.source.trim())).toEqual([expr + ' | fixed:2']);
});

it('reads a string alone in braces as a placeholder, with its message', () => {
  expect(scanPlaceholders('{{ "a" }}').matches.map(m => m.source)).toEqual([' "a" ']);
  const { messages } = renderActive('$ {{ "a" }} $');
  expect(messages.map(m => m.message)).toEqual([expect.stringContaining('number')]);
});

it('does not apply the raw TeX fallback to labels or to genuinely unclosed groups', () => {
  const tex = String.raw`\sqrt{{\text{"}}} + \text{"} + {{n}}`;
  expect(scanPlaceholders(tex, { escapes: true }).unclosed).toBe(5);
  for (const escapes of [false, true]) expect(scanPlaceholders('{{ "a}b" ', { escapes }).unclosed).toBe(0);
});

it('shares one raw index for many fallback candidates', () => {
  const tex = String.raw`\sqrt{{\text{"}}} + \text{"} + `.repeat(5_000) + '{{n}}';
  const start = performance.now();
  const scan = scanPlaceholders(tex);
  expect(scan.unclosed).toBeUndefined();
  expect(scan.matches.map(m => m.source)).toEqual(['n']);
  expect(performance.now() - start).toBeLessThan(1000);
});
