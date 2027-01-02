import { drawingSvg, isDrawing } from './drawing.js';
import type { Element, ElementContent, Root } from 'hast';
import katex from 'katex';
import type { VFile } from 'vfile';
import { renderKatex, type MathOutput } from './katex-render.js';
import { barSvg, stackSvg, type BarDirection } from './bar-drawing.js';
import { shownBarLayout } from './bar-layout.js';
import { sliceColor } from './chart-colors.js';
import { pieSvg } from './pie-drawing.js';
import { stackLayout } from './stack-layout.js';
import type { BarStack } from './stack-state.js';
import { parseFlowEdges, parseFlowSize } from './flow-attributes.js';
import { flowSvg } from './flow-drawing.js';
import { parseLineValues } from './line-data.js';
import { lineDrawing } from './line-drawing.js';
import { svgMarkup } from './pieces.js';
import { formatScale } from './value-axis.js';
import { parseFormat, type Span } from '@vchernoy/calc';

export type KatexOptions = { output?: MathOutput };

/** Render TeX to an HTML string. Never throws; KaTeX shows parse errors in place. */
export function renderTex(tex: string, displayMode: boolean, output?: KatexOptions['output']): string {
  return renderKatex(katex, tex, displayMode, output);
}

export type ImageOptions = {
  /**
   * "link" (default): every Markdown image becomes a link to it, so nothing is fetched until the
   * reader clicks; an author can't track readers with a remote image. "load": keep <img> (trusted hosts).
   */
  images?: 'link' | 'load';
};

/** Replace images with links ("Image: alt") unless the host trusts the author. Runs before sanitizing. */
export function rehypeActiveImages(options: ImageOptions = {}) {
  return (tree: Root): void => {
    if (options.images === 'load') return;
    const visit = (node: Root | Element): void => {
      node.children.forEach((child, i) => {
        if (child.type !== 'element') return;
        if (child.tagName !== 'img') { visit(child); return; }
        const src = typeof child.properties.src === 'string' ? child.properties.src : '';
        const alt = typeof child.properties.alt === 'string' && child.properties.alt ? child.properties.alt : 'image';
        const label: ElementContent = { type: 'text', value: `Image: ${alt}` };
        node.children[i] = src
          ? { type: 'element', tagName: 'a', properties: { href: src, className: ['active-image'], rel: ['nofollow', 'noopener', 'noreferrer'] }, children: [label] }
          : { type: 'element', tagName: 'span', properties: { className: ['active-image'] }, children: [label] };
      });
    };
    visit(tree);
  };
}

/**
 * A calc block as the runtime gets it: assertions (#553) are checked at render and never run for
 * readers, so their text is blanked. Newlines stay, so every other line and column is unchanged.
 */
function withoutAssertions(block: string, text: string, assertions: readonly Span[]): string {
  let out = text;
  for (const a of assertions) {
    if (a.block !== block) continue;
    out = out.slice(0, a.start) + out.slice(a.start, a.end).replace(/[^\n]/g, ' ') + out.slice(a.end);
  }
  return out;
}

/**
 * Wrap the document in <div class="active-doc" data-active-calc="…"> so the runtime can find its program.
 * `data-active-calc-lines` gives each block's first document line, so runtime errors name the same lines.
 */
export function rehypeActiveWrap() {
  return (tree: Root, file: VFile): void => {
    const blocks = file.data.active?.blocks ?? [];
    // Preserve bindings even when a constant-false branch loses its DOM controls.
    const selections = file.data.active?.selections;
    const assertions = file.data.active?.program?.assertions ?? [];
    const doc: Element = {
      type: 'element', tagName: 'div',
      properties: {
        className: ['active-doc'],
        ...(selections?.length ? { dataActiveSelections: selections.join(' ') } : {}),
        ...(file.data.active?.unfinished ? { dataActiveUnfinished: 'true' } : {}),
        ...(blocks.length ? { dataActiveCalc: JSON.stringify(blocks.map(b => withoutAssertions(b.id, b.text, assertions))), dataActiveCalcLines: JSON.stringify(blocks.map(b => b.line ?? 1)) } : {}),
      },
      children: tree.children as ElementContent[],
    };
    tree.children = [doc];
  };
}

/**
 * Typeset math marked by remarkActive. Runs after sanitizing: KaTeX output (with trust: false) is
 * inserted as raw HTML, so rehype-stringify needs allowDangerousHtml. rehypeActivePies also adds raw chart SVG.
 */
export function rehypeActiveKatex(options: KatexOptions = {}) {
  return (tree: Root): void => {
    const visit = (node: Root | Element): void => {
      for (const child of node.children) {
        if (child.type !== 'element') continue;
        if (child.properties.dataActiveWhen !== undefined && child.properties.hidden) continue;
        const cls = child.properties.className;
        if (Array.isArray(cls) && cls.includes('active-math')) {
          const tex = child.children.map(c => (c.type === 'text' ? c.value : '')).join('');
          child.children = [{ type: 'raw', value: renderTex(tex, child.properties.dataActiveDisplay === 'true', options.output) } as unknown as ElementContent];
          continue;
        }
        visit(child);
      }
    };
    visit(tree);
  };
}

/** Bar charts (#160, #364): one SVG per row, from the strictly parsed values and max only. Hidden rows and segments aren't drawn. */
function drawBars(figure: Element): void {
  const raw = figure.properties.dataActiveBarValues;
  const rawMax = figure.properties.dataActiveBarMax;
  const max = typeof rawMax === 'string' && rawMax ? Number(rawMax) : undefined;
  if (typeof raw !== 'string' || !raw || (max !== undefined && !(Number.isFinite(max) && max > 0))) return;
  const direction: BarDirection = figure.properties.dataActiveBarDirection === 'up' ? 'up' : 'right';
  const rawStack = figure.properties.dataActiveBarStack;
  const list = figure.children.find((c): c is Element => c.type === 'element' && c.tagName === 'ul');
  const rows = list?.children.filter((c): c is Element => c.type === 'element' && c.tagName === 'li') ?? [];
  const isElement = (c: ElementContent): c is Element => c.type === 'element';
  const hasClass = (c: Element, name: string) => Array.isArray(c.properties.className) && c.properties.className.includes(name);
  const track = (row: Element) => row.children.find((c): c is Element => isElement(c) && hasClass(c, 'active-bar-track'));
  if (rawStack === undefined) {
    const values = raw.split(',').map(Number);
    if (!values.every(Number.isFinite) || rows.length !== values.length) return;
    const layout = shownBarLayout(values, max, rows.map(row => !row.properties.hidden));
    rows.forEach((row, i) => {
      const color = Number(row.properties.dataActiveBarColor);
      const box = track(row);
      const bar = layout.bars[i];
      if (box && bar) box.children = [{ type: 'raw', value: barSvg(bar, sliceColor(0, color), layout.zero, direction) } as unknown as ElementContent];
    });
    return;
  }
  const stack: BarStack = rawStack === 'percent' ? 'percent' : 'sum';
  const values = raw.split(';').map(bar => bar.split(',').map(Number));
  const segments = rows.map(row => row.children.find((c): c is Element => isElement(c) && hasClass(c, 'active-bar-parts'))?.children.filter(isElement) ?? []);
  if (rows.length !== values.length || values.some((bar, b) => bar.length !== segments[b]!.length || !bar.every(Number.isFinite))) return;
  if (stack === 'percent' && values.some(bar => bar.some(v => v < 0))) return;
  const shown = rows.map((row, b) => segments[b]!.map(seg => !row.properties.hidden && !seg.properties.hidden));
  const layout = stackLayout(values, shown, stack, max);
  rows.forEach((row, b) => {
    const box = track(row);
    if (!box || row.properties.hidden) return;
    const parts = layout.bars[b]!.map(part => ({ ...part, color: sliceColor(part.segment, Number(segments[b]![part.segment]!.properties.dataActiveColor)) }));
    box.children = [{ type: 'raw', value: stackSvg(parts, layout.zero, direction) } as unknown as ElementContent];
  });
}

/**
 * Generated line charts (#365): the plot's SVG, from the strictly parsed values, the constant scale ends and format,
 * and which legend entries are shown; built from numbers and fixed class names only.
 */
function drawLine(figure: Element): void {
  const isElement = (c: ElementContent): c is Element => c.type === 'element';
  const hasClass = (c: Element, name: string) => Array.isArray(c.properties.className) && c.properties.className.includes(name);
  const key = figure.children.find((c): c is Element => isElement(c) && hasClass(c, 'active-line-key'));
  const plot = figure.children.find((c): c is Element => isElement(c) && hasClass(c, 'active-line-plot'));
  const graph = plot?.children.find((c): c is Element => isElement(c) && hasClass(c, 'active-line-graph'));
  const items = key?.children.filter(isElement) ?? [];
  const data = parseLineValues(figure.properties.dataActiveLineValues, items.length);
  if (!graph || !data) return;
  const end = (raw: unknown) => (typeof raw === 'string' && raw ? Number(raw) : undefined);
  const min = end(figure.properties.dataActiveMin), max = end(figure.properties.dataActiveMax);
  if ((min !== undefined && !Number.isFinite(min)) || (max !== undefined && !Number.isFinite(max))) return;
  const format = parseFormat(typeof figure.properties.dataActiveFormat === 'string' ? figure.properties.dataActiveFormat : undefined);
  const shown = items.map(li => !li.properties.hidden);
  const finite = data.values.flatMap((list, s) => (shown[s] ? list.filter((v): v is number => v !== undefined) : []));
  if (!finite.length) return;
  const scale = formatScale(finite, format, min, max);
  const colors = items.map(li => Number(li.properties.dataActiveColor));
  graph.children = [{ type: 'raw', value: svgMarkup(lineDrawing(data, shown, colors, scale)) } as unknown as ElementContent];
}

/** Number lines and shapes (#167, #171): SVG from the drawing JSON, used only if it passes the strict check. */
function drawJson(figure: Element): void {
  const box = figure.children.find((c): c is Element => c.type === 'element' && c.tagName === 'div' && Array.isArray(c.properties.className) && c.properties.className.includes('active-visual-graphic'));
  if (!box) return;
  const raw = box.properties.dataActiveSvg;
  delete box.properties.dataActiveSvg;
  if (typeof raw !== 'string' || raw.length > 200_000) return;
  let drawing: unknown;
  try { drawing = JSON.parse(raw); } catch { return; }
  if (isDrawing(drawing)) box.children = [{ type: 'raw', value: drawingSvg(drawing, `active-visual-svg active-${String(figure.properties.dataActiveChart)}-svg`) } as unknown as ElementContent];
}

/** Flowcharts (#162): the edges' SVG, from the strictly parsed grid size and edge cells only. */
function drawFlow(figure: Element): void {
  const size = parseFlowSize(figure.properties.dataActiveFlowSize);
  const edges = size && parseFlowEdges(figure.properties.dataActiveFlowEdges, size);
  if (!size || !edges) return;
  const scroll = figure.children.find((c): c is Element => c.type === 'element' && c.tagName === 'div');
  const grid = scroll?.children.find((c): c is Element => c.type === 'element' && c.tagName === 'div');
  if (!grid) return;
  const direction = figure.properties.dataActiveFlowDirection === 'right' ? 'right' : 'down';
  grid.children.unshift({ type: 'raw', value: flowSvg(size, edges, direction) } as unknown as ElementContent);
}

/**
 * Draw server-rendered pie and bar charts, and the edges of flowcharts. Runs after sanitizing: the SVG is built only from the shares or values
 * (numbers, strictly parsed) and fixed class names, so it is inserted as raw HTML like KaTeX output.
 */
export function rehypeActivePies() {
  return (tree: Root): void => {
    const visit = (node: Root | Element, hidden: boolean): void => {
      for (const child of node.children) {
        if (child.type !== 'element') continue;
        // A flow's layout doesn't depend on values, so it is drawn even inside a hidden when; charts there are not.
        if (child.tagName === 'figure' && child.properties.dataActiveChart === 'flow') {
          drawFlow(child);
          continue;
        }
        const inHidden = hidden || (child.properties.dataActiveWhen !== undefined && Boolean(child.properties.hidden));
        if (inHidden) { visit(child, true); continue; }
        if (child.tagName === 'figure' && child.properties.dataActiveChart === 'pie') {
          const raw = child.properties.dataActivePieShares;
          const shares = typeof raw === 'string' && raw ? raw.split(',').map(Number) : [];
          const box = child.children.find((c): c is Element => c.type === 'element' && c.tagName === 'div');
          if (box && shares.length && shares.every(n => Number.isFinite(n) && n >= 0 && n <= 1)) {
            const rawColors = child.properties.dataActivePieColors;
            const colors = typeof rawColors === 'string' ? rawColors.split(',').map(Number) : [];
            box.children = [{ type: 'raw', value: pieSvg(shares, colors) } as unknown as ElementContent];
          }
          continue;
        }
        if (child.tagName === 'figure' && child.properties.dataActiveChart === 'bars') {
          drawBars(child);
          continue;
        }
        if (child.tagName === 'figure' && child.properties.dataActiveChart === 'line') {
          drawLine(child);
          continue;
        }
        if (child.tagName === 'figure' && (child.properties.dataActiveChart === 'numberline' || child.properties.dataActiveChart === 'shape')) {
          drawJson(child);
          continue;
        }
        visit(child, false);
      }
    };
    visit(tree, false);
  };
}
