import { drawingSvg, isDrawing } from './visuals.js';
import type { Element, ElementContent, Root } from 'hast';
import katex from 'katex';
import type { VFile } from 'vfile';
import { renderKatex, type MathOutput } from './tex.js';
import { barLayout, barSvg, pieSvg, sliceColor } from './chart.js';
import { flowSvg, parseFlowEdges, parseFlowSize } from './flow.js';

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
 * Wrap the document in <div class="active-doc" data-active-calc="…"> so the runtime can find its program.
 * `data-active-calc-lines` gives each block's first document line, so runtime errors name the same lines.
 */
export function rehypeActiveWrap() {
  return (tree: Root, file: VFile): void => {
    const blocks = file.data.active?.blocks ?? [];
    const doc: Element = {
      type: 'element', tagName: 'div',
      properties: {
        className: ['active-doc'],
        ...(blocks.length ? { dataActiveCalc: JSON.stringify(blocks.map(b => b.text)), dataActiveCalcLines: JSON.stringify(blocks.map(b => b.line ?? 1)) } : {}),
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

/** Bar charts (#160): one SVG per row, from the strictly parsed values and max only. */
function drawBars(figure: Element): void {
  const raw = figure.properties.dataActiveBarValues;
  const values = typeof raw === 'string' && raw ? raw.split(',').map(Number) : [];
  const rawMax = figure.properties.dataActiveBarMax;
  const max = typeof rawMax === 'string' && rawMax ? Number(rawMax) : undefined;
  if (!values.length || !values.every(Number.isFinite) || (max !== undefined && !(Number.isFinite(max) && max > 0))) return;
  const list = figure.children.find((c): c is Element => c.type === 'element' && c.tagName === 'ul');
  const rows = list?.children.filter((c): c is Element => c.type === 'element' && c.tagName === 'li') ?? [];
  if (rows.length !== values.length) return;
  const layout = barLayout(values, max);
  rows.forEach((row, i) => {
    const track = row.children.find((c): c is Element => c.type === 'element' && Array.isArray(c.properties.className) && c.properties.className.includes('active-bar-track'));
    const color = Number(row.properties.dataActiveBarColor);
    if (track) track.children = [{ type: 'raw', value: barSvg(layout.bars[i]!, sliceColor(0, color), layout.zero) } as unknown as ElementContent];
  });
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
