import type { ScalarResult } from '@vchernoy/calc';
import type { Root } from 'mdast';
import type { TextDirective } from 'mdast-util-directive';
import { describe, expect, it } from 'vitest';
import type { CompiledExpr, LiveAttrFn } from '../src/directive-context.js';
import { createProcessor, renderActive } from '../src/index.js';
import { STRING_OUTPUT_LIMIT } from '../src/string-output.js';
import { cutLabelProblem, ignoredAttributes, unitProblem } from '../src/value-check.js';
import { valueMarkup, type ValueView } from '../src/value-markup.js';
import { readValueTone } from '../src/value-tone.js';

describe('the attributes of a value', () => {
  it('that have no meaning are named in a warning, in order', () => {
    expect([ignoredAttributes({}), ignoredAttributes({ format: 'int', prefix: null, suffix: '', good: 'a', bad: 'b' })]).toEqual([undefined, undefined]);
    expect(ignoredAttributes({ size: '1' })).toBe('value accepts only format, prefix, suffix, good and bad; "size" is ignored');
    expect(ignoredAttributes({ size: '1', format: 'int', id: null })).toBe('value accepts only format, prefix, suffix, good and bad; "size", "id" are ignored');
  });

  it('can be units of a number, each up to 16 characters', () => {
    const long = 'x'.repeat(17), fits = '\u{1f600}'.repeat(16);
    expect([unitProblem({}, true), unitProblem({ prefix: fits, suffix: ' %' }, false)]).toEqual([undefined, undefined]);
    expect(unitProblem({ prefix: '$', suffix: long }, false)).toBe('suffix can have at most 16 characters');
    expect(unitProblem({ prefix: long, suffix: long }, true)).toBe('prefix can have at most 16 characters');
  });

  it('can\'t be units of a text, unless they are blank', () => {
    expect(unitProblem({ prefix: ' ', suffix: null }, true)).toBeUndefined();
    expect([unitProblem({ prefix: '$' }, true), unitProblem({ prefix: '', suffix: '%' }, true)]).toEqual(['prefix requires a number', 'suffix requires a number']);
    // The first unit with a problem is named, whatever the problem is.
    expect(unitProblem({ prefix: '$', suffix: 'x'.repeat(17) }, true)).toBe('prefix requires a number');
  });
});

describe('a label that Markdown cuts in a string literal', () => {
  const PROBLEM = 'a [ or ] inside a string literal breaks the :value label; define the text as a named Calc value and use :value[name]';
  const UNTERMINATED = 'unterminated string literal';
  const check = (source: string, problem?: string) => {
    const tree = createProcessor().parse(source) as Root;
    const node = (tree.children[0] as unknown as { children: TextDirective[] }).children.find(child => child.type === 'textDirective')!;
    return cutLabelProblem(node, source, problem);
  };

  it('ends at a ], so a quote follows the directive', () => {
    expect(check(':value["a]b"] text', UNTERMINATED)).toBe(PROBLEM);
    expect(check(':value["a]{format=int}b"]', UNTERMINATED)).toBe(PROBLEM);
  });

  it('is another problem if Calc says something else, or if no quote follows on the line', () => {
    expect([check(':value["a]b"]'), check(':value["a]b"]', 'unknown name "a"'), check(':value["a] b', UNTERMINATED), check(':value["a]\nb"]', UNTERMINATED)]).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('isn\'t read after an unbalanced [ in the literal', () => {
    expect(check(':value["a[b"]', 'the expression is incomplete')).toBe(PROBLEM);
    expect(check(':value[x == "a[b"', 'the expression is incomplete')).toBe(PROBLEM);
  });

  it.each([':value', ':value ["a[b"]', ':value[a[b', ':value[a["b"', ':value["a] [', ':value["a"', ':value[a] "["', ':value[] "a["'])('isn\'t cut in a literal here: %s', source => {
    expect(check(source, 'the expression is incomplete')).toBeUndefined();
  });

  it('is looked for as far as a literal can reach', () => {
    const quoteAt = (distance: number) => check(`:value["a]${'x'.repeat(distance)}"]`, UNTERMINATED);
    expect([quoteAt(8191), quoteAt(8192)]).toEqual([PROBLEM, undefined]);
  });

  it('is unknown for a value that a plugin made', () => {
    expect(cutLabelProblem({ type: 'textDirective', name: 'value', children: [] }, '["a[b"]', UNTERMINATED)).toBeUndefined();
  });
});

describe('the tone of a value', () => {
  const RESULTS: Record<string, ScalarResult> = { yes: { kind: 'value', value: 2 }, no: { kind: 'value', value: 0 }, fails: { kind: 'error', message: 'division by zero' } };
  const tone = (attrs: Record<string, string | null>, shown = true) => {
    const steps: string[] = [];
    const liveAttribute: LiveAttrFn = (raw, what) => {
      steps.push(`compile ${what}`);
      if (!raw || !(raw in RESULTS)) return `${what}: unknown`;
      return { evaluate: () => { steps.push(`evaluate ${what}`); return RESULTS[raw]; } } as unknown as CompiledExpr;
    };
    return { tone: readValueTone(attrs, { shown, liveAttribute, fail: message => steps.push(message) }), steps };
  };

  it('is that of the condition that holds, and bad wins', () => {
    expect([tone({}), tone({ good: 'no', bad: 'no' }), tone({ good: 'yes', bad: 'no' }), tone({ bad: 'yes' }), tone({ good: 'yes', bad: 'yes' })].map(found => found.tone)).toEqual([undefined, undefined, 'good', 'bad', 'bad']);
    expect(tone({ good: 'yes', bad: 'yes' }).steps).toEqual(['compile value bad', 'evaluate value bad', 'compile value good', 'evaluate value good']);
  });

  it('is none if either condition has a problem, and each problem is reported', () => {
    expect(tone({ bad: 'yes', good: 'fails' })).toEqual({ tone: undefined, steps: ['compile value bad', 'evaluate value bad', 'compile value good', 'evaluate value good', 'value good: division by zero'] });
    expect(tone({ bad: null, good: 'yes' })).toEqual({ tone: undefined, steps: ['compile value bad', 'value bad: unknown', 'compile value good', 'evaluate value good'] });
  });

  it('is none in a hidden block, where nothing is evaluated or reported', () => {
    expect(tone({ bad: 'yes', good: 'nope' }, false)).toEqual({ tone: undefined, steps: ['compile value bad', 'compile value good'] });
  });
});

describe('the markup of a value', () => {
  const view = (more: Partial<ValueView>): ValueView => ({ expression: 'n', attrs: {}, units: undefined, result: { kind: 'value', value: 1 }, tone: undefined, shownText: '1', ...more });
  const properties = (more: Partial<ValueView>) => Object.entries(valueMarkup(view(more)).properties);
  const classes = (more: Partial<ValueView>) => valueMarkup(view(more)).properties.className;

  it('is an output with the text', () => {
    expect(valueMarkup(view({}))).toEqual({ type: 'element', tagName: 'output', properties: { className: ['active-value'], dataActiveValue: 'n', ariaLive: 'polite' }, children: [{ type: 'text', value: '1' }] });
  });

  // The order of the attributes is that of the HTML.
  it('says how to update it', () => {
    expect(properties({ attrs: { format: 'int', good: ' n > 1 ', bad: 'n < 1' }, units: { prefix: '$', suffix: ' %' }, result: { kind: 'string', value: 'a' } })).toEqual([
      ['className', ['active-value']], ['dir', 'auto'], ['dataActiveValue', 'n'], ['dataActiveFormat', 'int'], ['dataActiveValuePrefix', '$'], ['dataActiveValueSuffix', ' %'],
      ['dataActiveGood', 'n > 1'], ['dataActiveBad', 'n < 1'], ['ariaLive', 'polite']]);
    expect(properties({ attrs: { format: '', good: ' ', bad: null }, units: {} }).map(([name]) => name)).toEqual(['className', 'dataActiveValue', 'ariaLive']);
  });

  it('has a tone, but not for an error or a missing number', () => {
    expect([classes({ tone: 'good' }), classes({ tone: 'bad', result: { kind: 'string', value: '' } })]).toEqual([['active-value', 'active-tone-good'], ['active-value', 'active-tone-bad']]);
    expect(classes({ tone: 'good', result: { kind: 'none' } })).toEqual(['active-value']);
    expect(classes({ tone: 'good', result: { kind: 'error', message: 'x' } })).toEqual(['active-value', 'active-error']);
    expect(classes({ result: { kind: 'error', message: STRING_OUTPUT_LIMIT } })).toEqual(['active-value', 'active-error', 'active-text-limit']);
  });
});

describe('a value with several mistakes', () => {
  const messages = (value: string) => renderActive('```calc\ninput n = 1\nname = "x"\n```\n\n' + value).messages.map(m => `${m.line} ${m.severity}: ${m.message}`);
  const IGNORED = '6 warning: value accepts only format, prefix, suffix, good and bad; "id" is ignored';

  it('shows the first one in the order of the checks, after the warning about its attributes', () => {
    expect([
      ':value["a]{format=x prefix=12345678901234567 id=1}b"]', ':value[name]{format=x prefix=$ id=1}', ':value[nope]{format=x prefix=12345678901234567 id=1}',
      ':value[nope]{prefix=12345678901234567 id=1}', ':value[name]{prefix=$ id=1}', ':value[nope]{good=nope id=1}', ':value[n]{good=nope id=1}',
    ].map(messages)).toEqual([
      [IGNORED, expect.stringContaining('breaks the :value label')], [IGNORED, '6 error: format requires a number'], [IGNORED, expect.stringContaining('unknown format "x"')],
      [IGNORED, '6 error: prefix can have at most 16 characters'], [IGNORED, '6 error: prefix requires a number'], [IGNORED, '6 error: unknown name "nope"'], [IGNORED, '6 error: value good: unknown name "nope"'],
    ]);
  });

  it('reports the problem of its value before those of its tone', () => {
    expect(messages(':value[1 / (n - 1)]{good=nope bad="1 / (n - 1)"}')).toEqual(['6 error: division by zero', '6 error: value bad: division by zero', '6 error: value good: unknown name "nope"']);
  });

  it('in a hidden block reports only what doesn\'t depend on a value, and is empty', () => {
    const hidden = (value: string) => renderActive(`\`\`\`calc\ninput n = 1\nname = "x"\n\`\`\`\n\n:::when[n > 5]\n${value}\n:::`);
    expect(hidden(':value[name]{prefix=$ id=1 good=nope format=x}').messages.map(m => `${m.severity}: ${m.message}`)).toEqual([IGNORED.slice(2), 'error: prefix requires a number']);
    expect(hidden(':value[n]{good="n > 0"}').html).toContain('<output class="active-value" data-active-value="n" data-active-good="n > 0" aria-live="polite"></output>');
  });
});
