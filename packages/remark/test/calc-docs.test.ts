import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

const docPath = fileURLToPath(new URL('../../../docs/CALC.md', import.meta.url));
const readmePath = fileURLToPath(new URL('../../../README.md', import.meta.url));
const calcMd = readFileSync(docPath, 'utf8');

function extractFullSamples(markdown: string): Array<{ index: number; line: number; source: string }> {
  const samples: Array<{ index: number; line: number; source: string }> = [];
  const pattern = /^````markdown\r?\n([\s\S]*?)^````\r?$/gm;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(markdown))) {
    index += 1;
    const line = markdown.slice(0, match.index).split('\n').length;
    samples.push({ index, line, source: match[1]! });
  }
  return samples;
}

function headingSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-');
}

describe('docs/CALC.md', () => {
  const samples = extractFullSamples(calcMd);

  it('contains all full document samples', () => {
    expect(samples.length).toBeGreaterThanOrEqual(20);
  });

  it.each(samples)('sample $index (line $line) renders without errors', ({ source }) => {
    const { html, messages } = renderActive(source, { locale: 'en-US', quizManifest: true });
    const errors = messages.filter(message => message.severity === 'error');
    expect(errors).toEqual([]);
    // The finite-domains sample intentionally demonstrates a warning for unoffered radio values (6 and 24).
    const warnings = messages.filter(message => message.severity !== 'error');
    if (source.includes('terms = [3, 6, 12, 24, 60]')) {
      expect(warnings).toHaveLength(1);
      expect(warnings[0]?.message).toContain('[6, 24]');
    } else {
      expect(warnings).toEqual([]);
    }
    expect(html).not.toContain('active-error');
    expect(html).not.toContain('katex-error');
    expect(html).not.toMatch(/mathcolor="red"|color:\s*red/);
  });

  it('keeps internal CALC.md heading links valid from README.md and CALC.md', () => {
    const slugs = new Set<string>();
    let inFence: string | null = null;
    for (const line of calcMd.split('\n')) {
      const fence = line.match(/^(`{3,})/);
      if (fence) {
        if (!inFence) inFence = fence[1]!;
        else if (line.startsWith(inFence) && line.trim() === inFence) inFence = null;
        continue;
      }
      if (inFence) continue;
      const heading = line.match(/^#{1,6}\s+(.+)$/);
      if (heading) slugs.add(headingSlug(heading[1]!));
    }

    const readme = readFileSync(readmePath, 'utf8');
    for (const [, slug] of readme.matchAll(/docs\/CALC\.md#([a-z0-9-]+)/g)) {
      expect(slugs.has(slug!), `README link #${slug} missing in docs/CALC.md`).toBe(true);
    }
    for (const [, slug] of calcMd.matchAll(/\]\(#([a-z0-9-]+)\)/g)) {
      expect(slugs.has(slug!), `CALC.md link #${slug} missing in docs/CALC.md`).toBe(true);
    }
  });
});
