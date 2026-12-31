import { flowGeometry, parseFlowEdges, parseFlowSize } from '@vchernoy/remark-active/flow';
import { SVG } from './drawing.js';
import type { View, ViewContext } from './view.js';

/** Draw a flow's edges with DOM calls only, from the figure's numbers (when the host didn't add the server SVG). */
function drawFlow(fig: HTMLElement, grid: HTMLElement): void {
  const size = parseFlowSize(fig.dataset.activeFlowSize);
  const edges = size && parseFlowEdges(fig.dataset.activeFlowEdges, size);
  if (!size || !edges) return;
  const geometry = flowGeometry(size, edges, fig.dataset.activeFlowDirection === 'right' ? 'right' : 'down');
  const svg = grid.ownerDocument.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'active-flow-svg');
  svg.setAttribute('viewBox', `0 0 ${geometry.width} ${geometry.height}`);
  svg.setAttribute('width', `${geometry.width}em`);
  svg.setAttribute('height', `${geometry.height}em`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const edge of geometry.edges) {
    const g = grid.ownerDocument.createElementNS(SVG, 'g');
    g.setAttribute('class', `active-flow-edge${edge.back ? ' active-flow-back' : ''}${edge.on ? ' active-flow-on' : ''}`);
    for (const [name, d] of [['active-flow-line', edge.line], ['active-flow-head', edge.head]] as const) {
      const path = grid.ownerDocument.createElementNS(SVG, 'path');
      path.setAttribute('class', name);
      path.setAttribute('d', d);
      g.append(path);
    }
    svg.append(g);
  }
  grid.prepend(svg);
}

/**
 * Flowcharts (#162): <figure data-active-chart="flow">. The layout never changes after render; the runtime
 * toggles active-flow-on on every element with data-active-flow-on, and on the SVG edge its data-active-flow-edge
 * names. {{…}} in labels are ordinary value views.
 */
export function flowViews(ctx: ViewContext): View[] {
  const { session, all } = ctx;
  const views: View[] = [];
  for (const fig of all<HTMLElement>('figure[data-active-chart="flow"]')) {
    const grid = fig.querySelector<HTMLElement>('.active-flow-grid');
    if (grid && !grid.querySelector('svg')) drawFlow(fig, grid);
    const items = [...fig.querySelectorAll<HTMLElement>('[data-active-flow-on]')].map(el => ({
      el, compiled: session.compile(el.dataset.activeFlowOn ?? '', 'value'), edge: el.dataset.activeFlowEdge,
    }));
    if (!items.length) continue;
    const lines = grid ? [...grid.querySelectorAll<SVGGElement>('.active-flow-svg > .active-flow-edge')] : [];
    views.push({
      el: fig, deps: new Set(items.flatMap(item => [...item.compiled.deps])),
      update: () => {
        for (const { el, compiled, edge } of items) {
          const r = compiled.evaluate();
          const on = r.kind === 'value' && r.value !== 0;
          el.classList.toggle('active-flow-on', on);
          if (edge !== undefined && /^\d{1,2}$/.test(edge)) lines[Number(edge)]?.classList.toggle('active-flow-on', on);
        }
      },
    });
  }
  return views;
}
