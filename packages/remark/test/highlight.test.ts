import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';
import { CODE_HIGHLIGHT_LIMITS as LIMITS, highlightBytes } from '../src/highlight.js';

const fence = (language: string, code: string) => '```' + language + '\n' + code + '\n```';
const marker = ' data-active-highlight="python"';
const count = (source: string) => renderActive(source, { highlightCode: true }).html.split(marker).length - 1;

it('keeps synchronous rendering inert by default, and marks only explicit ordinary Python fences on opt-in', () => {
  const code = 'def greet(name):\n    return f"Hello {name}"\n# {{x}} <script>alert(1)</script>';
  const source = [fence('calc', 'x = 2'), ':value[x]', fence('python', code), fence('py', code),
    fence('python active', code), fence('python arbitrary metadata', code),
    fence('', code), fence('Python', code), fence('javascript', code), 'Inline `print(2)`',
    '<pre><code class="language-python" data-active-highlight="python">print(9)</code></pre>'].join('\n\n');
  const plain = renderActive(source, { showCalc: true });
  const enabled = renderActive(source, { showCalc: true, highlightCode: true });
  expect(plain.html).not.toContain(marker);
  expect(enabled.html.replaceAll(marker, '')).toBe(plain.html);
  expect(enabled.messages).toEqual(plain.messages);
  expect(enabled.html.split(marker)).toHaveLength(3);
  expect(enabled.html).toContain('language-python"' + marker);
  expect(enabled.html).toContain('language-py"' + marker);
  expect(enabled.html).toContain('{{x}}');
  expect(enabled.html).not.toContain('<script>');
  expect(enabled.html).not.toContain('active-code-keyword');
});

it('marks ordinary fences nested in Markdown but does not publish a proven-false branch', () => {
  const source = ['> ' + fence('py', 'print(2)').replaceAll('\n', '\n> '),
    ':::when[0]\n' + fence('python', 'print(9)') + '\n:::'].join('\n\n');
  expect(count(source)).toBe(1);
});

it('caps candidate count, per-block bytes/lines/line length and total selected bytes', () => {
  expect(count(Array.from({ length: 10 }, (_, i) => fence('py', 'print(' + i + ')')).join('\n\n'))).toBe(LIMITS.blocks);
  expect(count(fence('python', 'x'.repeat(LIMITS.line + 1)))).toBe(0);
  expect(count(fence('python', 'x\n'.repeat(LIMITS.lines)))).toBe(0);
  expect(count(fence('python', '😀'.repeat(96)))).toBe(1);
  expect(count(fence('python', Array.from({ length: 12 }, () => 'é'.repeat(96)).join('\n')))).toBe(0);
  const block = Array.from({ length: 10 }, () => 'x'.repeat(190)).join('\n');
  expect(highlightBytes(block + '\n')).toBe(1910);
  expect(count(Array.from({ length: 8 }, () => fence('py', block)).join('\n\n'))).toBe(4);
  expect(count(fence('python', '    '))).toBe(0);
});

it('viewport discovery marks late ordinary fences but still bounds metadata separately from work', () => {
  const items = Array.from({ length: 270 }, (_, i) => fence('py', 'print(' + i + ')'));
  const source = [fence('python active', 'print(0)'), fence('python', 'x'.repeat(193)), ...items].join('\n\n');
  const plain = renderActive(source).html;
  const viewport = renderActive(source, { highlightCode: 'viewport' }).html;
  expect(viewport.split(marker).length - 1).toBe(256);
  expect(viewport.replaceAll(marker, '')).toBe(plain);
  expect(count(source)).toBe(8);
  const large = Array.from({ length: 10 }, () => 'x'.repeat(190)).join('\n');
  const long = renderActive(Array.from({ length: 100 }, () => fence('python', large)).join('\n\n'), { highlightCode: 'viewport' }).html;
  expect(long.split(marker).length - 1).toBe(Math.floor(128 * 1024 / 1910));
});
