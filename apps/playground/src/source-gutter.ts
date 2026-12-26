import type { RenderMessage } from '@vchernoy/remark-active';
import { sourceLineStarts } from './source-navigation';

type Mark = { severity: 'error' | 'warning'; count: number };

/** Same 1-based logical line/column contract as sourceOffset; an error wins over a warning. */
export function diagnosticLineMarks(lines: number, messages: readonly RenderMessage[]): Map<number, Mark> {
  const marks = new Map<number, Mark>();
  for (const { line, column, severity } of messages) {
    if (line === undefined || !Number.isSafeInteger(line) || line < 1 || line > lines ||
      (column !== undefined && (!Number.isSafeInteger(column) || column < 1))) continue;
    const old = marks.get(line);
    marks.set(line, { severity: old?.severity === 'error' || severity === 'error' ? 'error' : 'warning', count: (old?.count ?? 0) + 1 });
  }
  return marks;
}

// Bound optional main-thread layout separately from the render Worker. The native
// editor, caret status and diagnostic links still work when decoration is unavailable.
const MAX_SOURCE = 200_000;
const MAX_LINES = 20_000;
const MAX_VISIBLE_LINES = 500;
const SETTING = 'active-md.playground.line-numbers.v1';
const layoutProperties = ['fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'fontVariant', 'lineHeight',
  'letterSpacing', 'wordSpacing', 'textIndent', 'textAlign', 'direction', 'tabSize',
  'whiteSpace', 'overflowWrap', 'wordBreak', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const;

/** Native textarea remains the only editor and focus target. A hidden, single text-node mirror
 * measures the same wrapped line boxes; build only visible decorative rows. Never insert source as HTML. */
export function enableSourceGutter(source: HTMLTextAreaElement, wrapper: HTMLElement, layer: HTMLElement,
  option: HTMLInputElement, note: HTMLElement): { clear(): void; messages(text: string, messages: readonly RenderMessage[]): void; refresh(): void } {
  const document = source.ownerDocument;
  const view = document.defaultView!;
  let text: string | undefined;
  let starts: number[] = [];
  let diagnosticText: string | undefined;
  let diagnostics: readonly RenderMessage[] = [];
  let mirror: HTMLDivElement | undefined;
  let mirrorText: Text | undefined;
  let signature = '';
  let frame: number | undefined;
  let dirty = true;
  try { option.checked = view.localStorage.getItem(SETTING) === 'on'; } catch { option.checked = false; }

  function discardMirror() {
    mirror?.remove();
    mirror = undefined;
    mirrorText = undefined;
    signature = '';
  }

  function schedule() {
    if (frame !== undefined) return;
    const run = () => { frame = undefined; paint(); };
    frame = typeof view.requestAnimationFrame === 'function' ? view.requestAnimationFrame(run) : view.setTimeout(run, 16);
  }

  function invalidate() {
    dirty = true;
    layer.replaceChildren(); // never display coordinates belonging to another text/geometry
    schedule();
  }

  function paint() {
    if (!source.isConnected || source.clientWidth === 0 || source.clientHeight === 0) {
      layer.replaceChildren();
      discardMirror();
      return;
    }
    const current = source.value;
    const requested = option.checked || (diagnosticText === current && diagnostics.length > 0);
    if (current !== text) {
      text = current;
      starts = current.length <= MAX_SOURCE ? sourceLineStarts(current) : [];
      dirty = true;
    }
    const supported = starts.length > 0 && starts.length <= MAX_LINES;
    note.hidden = !requested || supported;
    wrapper.toggleAttribute('data-line-numbers', option.checked && supported);
    wrapper.style.setProperty('--line-digits', String(Math.max(2, String(starts.length).length)));
    const marks = diagnosticText === current && supported ? diagnosticLineMarks(starts.length, diagnostics) : new Map<number, Mark>();
    if (!supported || (!option.checked && !marks.size)) {
      layer.replaceChildren();
      discardMirror();
      return;
    }
    const style = view.getComputedStyle(source);
    const width = source.clientWidth;
    const height = source.clientHeight;
    const lineHeight = Number.parseFloat(style.lineHeight);
    if (!(lineHeight > 0)) return;
    const key = [width, ...layoutProperties.map(p => style[p])].join('|');
    if (!mirror) {
      mirror = document.createElement('div');
      mirror.setAttribute('aria-hidden', 'true');
      Object.assign(mirror.style, { position: 'fixed', top: '0', left: '0', visibility: 'hidden',
        pointerEvents: 'none', boxSizing: 'border-box', border: '0', margin: '0', overflow: 'visible' });
      document.body.append(mirror);
      dirty = true;
    }
    if (dirty || signature !== key) {
      for (const p of layoutProperties) mirror.style[p] = style[p];
      mirror.style.width = width + 'px';
      // The zero-width sentinel makes a trailing empty logical line measurable.
      mirrorText = document.createTextNode(current + (!current || current.endsWith('\n') ? '\u200b' : ''));
      mirror.replaceChildren(mirrorText);
      signature = key;
      dirty = false;
    }
    const origin = mirror.getBoundingClientRect().top;
    const paddingTop = Number.parseFloat(style.paddingTop);
    const paddingBottom = Number.parseFloat(style.paddingBottom);
    const range = document.createRange();
    const topOf = (i: number) => {
      if (i === starts.length) return mirror!.getBoundingClientRect().bottom - origin - paddingBottom;
      if (i === 0) return paddingTop;
      const at = starts[i]!;
      range.setStart(mirrorText!, at);
      // A collapsed caret at a newline boundary can belong to the preceding line.
      // Measure the first complete code point (including a newline or trailing sentinel).
      const size = (mirrorText!.data.codePointAt(at) ?? 0) > 0xffff ? 2 : 1;
      range.setEnd(mirrorText!, Math.min(at + size, mirrorText!.length));
      const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
      return rect.top - origin + (rect.height - lineHeight) / 2;
    };
    const scroll = source.scrollTop;
    const bottom = scroll + height;
    let lo = 0, hi = starts.length;
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (topOf(mid) <= scroll) lo = mid;
      else hi = mid;
    }
    layer.style.width = width + 'px';
    layer.style.height = height + 'px';
    layer.style.font = style.font;
    const rows = document.createDocumentFragment();
    for (let i = lo, count = 0; i < starts.length && count < MAX_VISIBLE_LINES; i++, count++) {
      const top = topOf(i);
      if (top >= bottom) break;
      const next = topOf(i + 1);
      if (next <= scroll) continue;
      const mark = marks.get(i + 1);
      if (!option.checked && !mark) continue;
      const row = document.createElement('div');
      row.className = 'source-line';
      row.dataset.line = String(i + 1);
      row.style.top = top - scroll + 'px';
      row.style.height = Math.max(lineHeight, next - top) + 'px';
      if (mark) {
        row.dataset.severity = mark.severity;
        row.dataset.count = String(mark.count);
      }
      if (option.checked) {
        const label = document.createElement('span');
        label.className = 'source-line-number';
        label.textContent = String(i + 1);
        row.append(label);
      }
      rows.append(row);
    }
    layer.replaceChildren(rows);
  }
  source.addEventListener('scroll', schedule, { passive: true });
  option.addEventListener('change', () => {
    try { view.localStorage.setItem(SETTING, option.checked ? 'on' : 'off'); } catch { /* preference only */ }
    invalidate();
  });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(invalidate).observe(source);
  view.addEventListener('resize', invalidate);
  document.fonts?.addEventListener('loadingdone', invalidate);
  return {
    clear() { diagnosticText = undefined; diagnostics = []; invalidate(); },
    messages(value, messages) {
      if (value !== source.value) return;
      diagnosticText = value; diagnostics = messages; invalidate();
    },
    refresh: invalidate,
  };
}
