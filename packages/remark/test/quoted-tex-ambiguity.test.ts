import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import katex from 'katex';
import { renderActive, renderKatex, scanPlaceholders } from '../src/index.js';

const calc = '```calc\nn = 7\ns = "a|}b"\ninput x = 1\n```\n\n';
const render = (tex: string) => renderActive(calc + '$ ' + tex + ' $', { locale: 'en-US' });
const documentOf = (html: string) => new JSDOM(html).window.document;
const mathBody = (doc: Document) => doc.querySelector('math semantics > mrow')?.outerHTML;

it('separates literal TeX groups with a space without changing their math or the next live value (#953)', () => {
  const original = String.raw`{{("A} \over {B") = 1}}`;
  const literal = '{ ' + original.slice(1);
  const tex = literal + ' + {{n}}';
  const result = render(tex);
  expect(result.messages).toEqual([]);
  expect(scanPlaceholders(tex).matches.map(m => m.source)).toEqual(['n']);
  const document = documentOf(result.html);
  expect(document.querySelector('.katex-error')).toBeNull();
  expect(document.querySelector('math mfrac')).not.toBeNull();
  expect(document.querySelector('math annotation')?.textContent).toBe(literal + ' + {7}');
  const direct = documentOf(renderKatex(katex, original + ' + {7}', false));
  expect(direct.querySelector('math mfrac')).not.toBeNull();
  expect(mathBody(document)).toBe(mathBody(direct));
});

it('keeps a valid numeric comparison as Calc even when the same bytes are literal TeX (#953)', () => {
  const expression = String.raw`("A} + {B") == "A} + {B"`;
  const binding = '{{' + expression + '}}';
  const result = render(binding + ' + {{n}}');
  expect(result.messages).toEqual([]);
  const document = documentOf(result.html);
  expect(document.querySelector('.katex-error')).toBeNull();
  expect(document.querySelector('math annotation')?.textContent).toBe('{1} + {7}');
  expect(scanPlaceholders(binding, { escapes: true }).matches.map(m => m.source)).toEqual([expression]);

  const literal = '{ ' + binding.slice(1);
  const literalResult = render(literal + ' + {{n}}');
  expect(literalResult.messages).toEqual([]);
  const literalDocument = documentOf(literalResult.html);
  const direct = documentOf(renderKatex(katex, binding + ' + {7}', false));
  expect(direct.querySelector('math')).not.toBeNull();
  expect(mathBody(literalDocument)).toBe(mathBody(direct));
  expect(mathBody(literalDocument)).not.toBe(mathBody(document));
});

it('does not reinterpret an invalid Calc string as TeX, including in a strict chart label (#953)', () => {
  const binding = String.raw`{{("A} \over {B") == "C"}}`;
  const result = render(binding + ' + {{n}}');
  expect(result.messages).toEqual([
    expect.objectContaining({ line: 7, column: 1, severity: 'error', message: expect.stringContaining('invalid JSON escape') }),
  ]);
  expect(documentOf(result.html).querySelector('math annotation')?.textContent).toBe(String.raw`{\color{red}?} + {7}`);
  const label = renderActive(calc + ':::bars[Title]\n::bar[Live ' + binding + ']{value=1}\n:::', { locale: 'en-US' });
  expect(label.messages).toEqual([
    expect.objectContaining({ line: 8, severity: 'error', message: expect.stringContaining('invalid JSON escape') }),
  ]);
});
