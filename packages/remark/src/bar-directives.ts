import { parseFormat, type CompiledMissingExpression, type Diagnostic, type Format, type createSession } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive';
import type { Paragraph, Root } from 'mdast';
import type { VFile } from 'vfile';
import { BAR_DIRECTIONS, BAR_LABELS, BAR_STACKS, MAX_BARS, MAX_BAR_ITEMS, MAX_SEGMENTS, NOTHING_SHOWN, STACK_LABELS, barState, barTextHidden, barTexts, parseSliceColor, shownBy, sliceColor, stackState, stackTexts, type BarDirection, type BarLabels, type BarStack, type StackLabels } from './chart.js';
import { GENERATOR_KEYS } from './generator.js';
import type { ChartLabel } from './pie-directives.js';
import { labelSource } from './plugin-helpers.js';

type Directive = TextDirective | LeafDirective | ContainerDirective;
type Session = ReturnType<typeof createSession>;
type Compiled = ReturnType<Session['compile']>;

/** Explicit dependencies passed from `activeTransform` to bar chart rendering (#775). */
export type BarsContext = {
  file: VFile;
  locale: string | undefined;
  session: Session;
  showsMissing: { missing: true };
  barItems: number;
  at: (node: { position?: { start: { line: number; column: number } } | undefined }) => { line: number; column: number } | undefined;
  report: (d: Pick<Diagnostic, 'message' | 'severity'>, place: { line: number; column: number } | undefined) => void;
  showError: (node: Directive, message: string, source?: Directive) => void;
  isVisible: (node: object) => boolean;
  constantControlValue: (raw: string, field: string) => number | string;
  chartTitle: (node: ContainerDirective, shown: boolean) => ChartLabel;
  chartLabel: (node: LeafDirective | Paragraph, shown: boolean, copies?: number) => ChartLabel;
  liveAttribute: (raw: string | null | undefined, what: string) => Compiled | string;
  caption: (title: string | ChartLabel) => ElementContent;
  generatedBarsChart: (node: ContainerDirective) => void;
};

/**
 * :::bars[Title]{labels=… format=… max=… direction=… stack=…} (#160, #364). A plain bar is
 * ::bar[Label]{value=expr color=N show=expr}; a stacked bar is a ::bar[Label]{show=expr} line followed by its
 * ::segment[Label]{value=expr color=N show=expr} lines, up to the next ::bar. One list row per bar (label, bar,
 * value): the list is the text alternative, and each row's SVG is added after sanitizing, from numbers only.
 */
export function renderBars(node: ContainerDirective, ctx: BarsContext): void {
  const attrs = node.attributes ?? {};
  const fail = (message: string) => { ctx.showError(node, message); node.children = []; };
  // A problem in one child line is reported at that line; the chart shows it in place of the bars.
  const failAt = (child: { position?: Root['position'] }, message: string) => {
    if (ctx.isVisible(node)) ctx.report({ message, severity: 'error' }, ctx.at(child));
    node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ ${message}` }] };
    node.children = [];
  };
  // Generated rows (#365): one ::bar line (and its segments) is the template of every row.
  if (Object.keys(attrs).some(key => GENERATOR_KEYS.includes(key))) return ctx.generatedBarsChart(node);
  const segmented = node.children.some(child => child.type === 'leafDirective' && child.name === 'segment');
  if (Object.keys(attrs).some(key => !['labels', 'format', 'max', 'direction', 'stack'].includes(key))) return fail('bars accepts only labels, format, max, direction and stack');
  const direction = (attrs.direction ?? 'right') as BarDirection;
  if (!BAR_DIRECTIONS.includes(direction)) return fail(`unknown direction "${attrs.direction ?? ''}" (use right or up)`);
  if (attrs.stack !== undefined && !segmented) return fail('stack needs stacked bars: ::segment lines after each ::bar');
  const stack = (attrs.stack ?? 'sum') as BarStack;
  if (!BAR_STACKS.includes(stack)) return fail(`unknown stack "${attrs.stack ?? ''}" (use sum or percent)`);
  const labels = (attrs.labels ?? (segmented ? 'total' : 'value')) as BarLabels | StackLabels;
  if (segmented ? !STACK_LABELS.includes(labels as StackLabels) : !BAR_LABELS.includes(labels as BarLabels)) {
    if (labels === 'total') return fail('labels=total needs stacked bars (::segment lines); a plain bar shows its value with labels=value');
    return fail(`unknown labels "${attrs.labels ?? ''}" (use ${segmented ? 'total, value or none' : 'value or none'})`);
  }
  let format: Format = { kind: 'auto' };
  if (attrs.format !== undefined) {
    const parsed = parseFormat(attrs.format ?? undefined);
    if (typeof parsed === 'string') return fail(parsed);
    format = parsed;
  }
  let max: number | undefined;
  if (attrs.max !== undefined) {
    if (segmented && stack === 'percent') return fail('max has no effect with stack=percent: every bar fills the scale');
    const parsed = ctx.constantControlValue((attrs.max ?? '').trim(), 'max');
    if (typeof parsed === 'string') return fail(parsed);
    if (!(parsed > 0)) return fail('max must be greater than 0');
    max = parsed;
  }
  const shown = ctx.isVisible(node);
  const heading = ctx.chartTitle(node, shown);
  const title = heading.text;
  if (!heading.content.length) return fail('bars needs a nonempty bracket title, e.g. :::bars[Monthly costs]');
  // A stacked bar's segments are the ::segment lines after its ::bar, up to the next ::bar.
  const groups: { bar: LeafDirective; segments: LeafDirective[] }[] = [];
  for (const row of node.children.slice(1)) {
    if (row.type === 'leafDirective' && row.name === 'segment') {
      const last = groups.at(-1);
      if (!last) return failAt(row, 'a ::segment belongs to the ::bar line above it; start the chart with ::bar[Label]');
      last.segments.push(row);
      continue;
    }
    if (row.type === 'containerDirective' && row.name === 'bar') return failAt(row, 'write a stacked bar as a ::bar[Label] line followed by its ::segment lines, not as a :::bar container');
    if (row.type !== 'leafDirective' || row.name !== 'bar') return fail('bars children must be ::bar[label]{value=expression}');
    groups.push({ bar: row, segments: [] });
  }
  if (!groups.length || groups.length > MAX_BARS) return fail(`bars needs 1 to ${MAX_BARS} bars`);
  /** A show= attribute (#364): compiled, undefined without one, or a message. */
  const showOf = (raw: string | null | undefined, what: string) => {
    if (raw === undefined) return undefined;
    const compiled = ctx.liveAttribute(raw, `${what} show`);
    // Inside a hidden `when` the error isn't reported yet, but the expression is kept, so the runtime
    // reports it (and keeps the item shown) once the branch is revealed (#366 review).
    return typeof compiled === 'string' && !shown && raw?.trim() ? ctx.session.compile(raw.trim(), 'value') : compiled;
  };
  /** Evaluates a show= attribute: falsy hides; an error keeps the item shown and is reported at its line. */
  const evaluateShow = (compiled: Compiled | undefined, what: string, at_: { position?: Root['position'] }): { hidden: boolean; problem?: string } => {
    if (!shown || !compiled) return { hidden: false };
    const r = compiled.evaluate();
    if (r.kind !== 'error') return { hidden: !shownBy(r) };
    ctx.report({ message: `${what}: show: ${r.message}`, severity: 'error' }, ctx.at(at_));
    return { hidden: false, problem: `show: ${r.message}` };
  };
  /** Bars and segments count toward one budget per document; charged only for a chart that renders. */
  const charge = (cost: number): boolean => {
    if (ctx.barItems + cost <= MAX_BAR_ITEMS) { ctx.barItems += cost; return true; }
    const message = `document exceeds ${MAX_BAR_ITEMS} bars and segments in total`;
    if (!shown) ctx.report({ message, severity: 'error' }, ctx.at(node));
    fail(message);
    return false;
  };
  const figure = (extra: Record<string, string | string[]>, children: ElementContent[]) => {
    node.children = [];
    node.data = {
      hName: 'figure',
      hProperties: {
        className: ['active-chart', 'active-bars', ...(segmented ? ['active-bars-stacked'] : []), ...(direction === 'up' ? ['active-bars-up'] : [])], dataActiveChart: 'bars',
        ...(attrs.labels !== undefined ? { dataActiveBarLabels: labels } : {}),
        ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
        ...(max !== undefined ? { dataActiveBarMax: String(max) } : {}),
        ...(direction === 'up' ? { dataActiveBarDirection: 'up' } : {}),
        ...extra,
      },
      hChildren: [
        ctx.caption(heading),
        // role=list: WebKit drops list semantics (and with them this name) from lists styled without bullets.
        ...children,
      ],
    };
  };
  const listOf = (rows: ElementContent[], empty = false): ElementContent => ({ type: 'element', tagName: 'ul', properties: { className: ['active-chart-legend', 'active-bars-list'], role: 'list', ariaLabel: `Bar chart: ${title}`, ...(empty ? { hidden: true } : {}) }, children: rows });
  /** With show= every bar can be hidden (#372): the list is hidden then, and this status says so. Without show= there is none. */
  const statusOf = (withShow: boolean, empty: boolean): ElementContent[] => withShow
    ? [{ type: 'element', tagName: 'p', properties: { className: ['active-chart-status'], hidden: !empty }, children: [{ type: 'text', value: empty ? NOTHING_SHOWN : '' }] }]
    : [];

  if (!segmented) {
    const items: { label: string; content: ElementContent[]; expression: string; compiled: CompiledMissingExpression; color: number; show?: string; showCompiled?: Compiled; node: LeafDirective }[] = [];
    for (const { bar: row } of groups) {
      const raw = row.attributes?.value;
      if (!raw?.trim() || Object.keys(row.attributes ?? {}).some(key => !['value', 'color', 'show'].includes(key))) return fail('each bar needs value= with a calc expression, and optionally color= and show=');
      const rawColor = row.attributes?.color;
      const explicit = rawColor === undefined || rawColor === null ? undefined : parseSliceColor(rawColor, 'bar');
      if (typeof explicit === 'string') return fail(explicit);
      const barLabel = ctx.chartLabel(row, shown);
      const name = barLabel.name;
      if (!barLabel.content.length) return fail('each bar needs a nonempty bracket label');
      const compiled = ctx.session.compile(raw.trim(), 'value', undefined, ctx.showsMissing);
      const diagnostic = compiled.diagnostics[0];
      if (diagnostic && shown) return fail(`bar "${name}": ${diagnostic.message}`);
      const show = showOf(row.attributes?.show, `bar "${name}"`);
      if (typeof show === 'string') return failAt(row, show);
      items.push({ label: name, content: barLabel.content, expression: raw.trim(), compiled, color: explicit ?? 1, ...(show ? { show: (row.attributes!.show ?? '').trim(), showCompiled: show } : {}), node: row });
    }
    if (!charge(items.length)) return;
    const shows = items.map(item => evaluateShow(item.showCompiled, `bar "${item.label}"`, item.node));
    const visible = shows.map(s => !s.hidden);
    const state = shown ? barState(items.map(item => item.compiled.evaluate()), visible) : undefined;
    const texts = state ? barTexts(state, items.length, format, ctx.locale, visible) : items.map(() => '');
    if (state?.kind === 'error') ctx.report({ message: `bar "${items[state.index]!.label}": ${state.message}`, severity: 'error' }, ctx.at(items[state.index]!.node));
    const list: ElementContent[] = items.map((item, i) => {
      const failed = state?.kind === 'error' && state.index === i;
      const problem = !failed && shows[i]!.problem;
      return {
        type: 'element', tagName: 'li', properties: { className: ['active-chart-item'], dataActiveBar: item.expression, dataActiveBarColor: String(item.color), ...(item.show !== undefined ? { dataActiveShow: item.show } : {}), ...(shows[i]!.hidden ? { hidden: true } : {}) }, children: [
          { type: 'element', tagName: 'span', properties: { className: ['active-chart-label'] }, children: item.content },
          // The row's bar; its SVG is added after sanitizing (server) or drawn by the runtime.
          { type: 'element', tagName: 'span', properties: { className: ['active-bar-track'] }, children: [] },
          // With labels=none the value stays in the row for screen readers, visually hidden; an error stays visible.
          { type: 'element', tagName: 'span', properties: { className: ['active-chart-share', ...(failed || problem ? ['active-error'] : barTextHidden(labels, false, texts[i]!) ? ['active-visually-hidden'] : [])] }, children: [{ type: 'text', value: problem ? `⚠ ${problem}` : texts[i]! }] },
        ],
      };
    });
    // Values for the server-rendered bars (added after sanitizing); the runtime recomputes them.
    const empty = !visible.some(Boolean);
    return figure(state?.kind === 'ok' ? { dataActiveBarValues: state.values.join(',') } : {}, [listOf(list, empty), ...statusOf(items.some(item => item.show !== undefined), empty)]);
  }

  // Stacked bars: every bar has the same segments in the same order, so the chart has one legend.
  const names: string[] = [];
  /** Segment names for messages, and the label source of bar 0's segments, which later bars are compared with (#392). */
  const segNames: string[] = [];
  const sources: string[] = [];
  const keys: string[] = [];
  const nameContent: ElementContent[][] = [];
  const colors: (number | undefined)[] = [];
  const colorFrom: string[] = [];
  const items: { label: string; content: ElementContent[]; show?: string; showCompiled?: Compiled; node: LeafDirective; segments: { expression: string; compiled: CompiledMissingExpression; show?: string; showCompiled?: Compiled; node: LeafDirective }[] }[] = [];
  for (const [b, { bar, segments }] of groups.entries()) {
    const barLabel = ctx.chartLabel(bar, shown);
    const name = barLabel.name;
    if (!barLabel.content.length) return failAt(bar, 'each bar needs a nonempty bracket label');
    if (!segments.length) return failAt(bar, `bar "${name}" has no ::segment lines; in a stacked chart every bar needs them`);
    if (bar.attributes?.value !== undefined) return failAt(bar, `bar "${name}" has value= and ::segment lines; give one or the other`);
    if (Object.keys(bar.attributes ?? {}).some(key => key !== 'show')) return failAt(bar, `bar "${name}" has segments, so it takes only show=; values and colors go on its ::segment lines`);
    if (segments.length > MAX_SEGMENTS) return failAt(segments[MAX_SEGMENTS]!, `bar "${name}" has ${segments.length} segments; a bar has at most ${MAX_SEGMENTS}`);
    const show = showOf(bar.attributes?.show, `bar "${name}"`);
    if (typeof show === 'string') return failAt(bar, show);
    const item: (typeof items)[number] = { label: name, content: barLabel.content, ...(show ? { show: (bar.attributes!.show ?? '').trim(), showCompiled: show } : {}), node: bar, segments: [] };
    for (const [s, seg] of segments.entries()) {
      const raw = seg.attributes?.value;
      if (!raw?.trim() || Object.keys(seg.attributes ?? {}).some(key => !['value', 'color', 'show'].includes(key))) return failAt(seg, 'each segment needs value= with a calc expression, and optionally color= and show=');
      // Only bar 0's segment labels are rendered (the legend). A later bar's label with the same source is the
      // same label, so it isn't evaluated, charged to the label budget or reported again (#392).
      const source = labelSource(seg, ctx.file).trim();
      const same = b > 0 && s < sources.length && sources[s] === source;
      // Each bar's text names its segments, so a string in the name is repeated once per bar.
      const segment = same ? undefined : ctx.chartLabel(seg, shown, b === 0 ? 1 + groups.length : 1);
      const segLabel = segment ? segment.name : segNames[s]!;
      if (segment && !segment.content.length) return failAt(seg, 'each segment needs a nonempty bracket label');
      if (b === 0) {
        if (keys.includes(segment!.key)) return failAt(seg, `segment "${segLabel}" appears twice in bar "${name}"; the segments of a bar need different labels`);
        names.push(segment!.text);
        segNames.push(segLabel);
        sources.push(source);
        keys.push(segment!.key);
        nameContent.push(segment!.content);
      } else if ((segment && keys[s] !== segment.key) || segments.length !== names.length) {
        return failAt(!segment || keys[s] === segment.key ? bar : seg, `bar "${name}" must have the same segments as bar "${items[0]!.label}", in the same order (${segNames.join(', ')}), so the chart has one legend`);
      }
      const rawColor = seg.attributes?.color;
      const explicit = rawColor === undefined || rawColor === null ? undefined : parseSliceColor(rawColor, 'segment');
      if (typeof explicit === 'string') return failAt(seg, explicit);
      if (explicit !== undefined) {
        if (colors[s] !== undefined && colors[s] !== explicit) return failAt(seg, `segment "${segLabel}" has color ${explicit} here but color ${colors[s]} in bar "${colorFrom[s]}"; a segment keeps one color, for one legend`);
        colors[s] = explicit;
        colorFrom[s] = name;
      }
      const compiled = ctx.session.compile(raw.trim(), 'value', undefined, ctx.showsMissing);
      const diagnostic = compiled.diagnostics[0];
      if (diagnostic && shown) return failAt(seg, `bar "${name}", segment "${segLabel}": ${diagnostic.message}`);
      const segShow = showOf(seg.attributes?.show, `bar "${name}", segment "${segLabel}"`);
      if (typeof segShow === 'string') return failAt(seg, segShow);
      item.segments.push({ expression: raw.trim(), compiled, ...(segShow ? { show: (seg.attributes!.show ?? '').trim(), showCompiled: segShow } : {}), node: seg });
    }
    items.push(item);
  }
  if (!charge(items.length * names.length)) return;
  const segColors = names.map((_, s) => sliceColor(s, colors[s]));
  const barShows = items.map(item => evaluateShow(item.showCompiled, `bar "${item.label}"`, item.node));
  const segShows = items.map(item => item.segments.map((seg, s) => evaluateShow(seg.showCompiled, `bar "${item.label}", segment "${segNames[s]}"`, seg.node)));
  const visible = items.map((_, b) => segShows[b]!.map(s => !barShows[b]!.hidden && !s.hidden));
  const state = shown ? stackState(items.map(item => item.segments.map(seg => seg.compiled.evaluate())), visible, stack) : undefined;
  const texts = state ? stackTexts(state, visible, names, stack, format, ctx.locale) : { totals: items.map(() => ''), parts: items.map(() => names.map(() => '')) };
  if (state?.kind === 'error') ctx.report({ message: `bar "${items[state.bar]!.label}", segment "${segNames[state.segment]}": ${state.message}`, severity: 'error' }, ctx.at(items[state.bar]!.segments[state.segment]!.node));
  const span = (className: string[], value: string, extra: Record<string, unknown> = {}): ElementContent => ({ type: 'element', tagName: 'span', properties: { className, ...extra }, children: [{ type: 'text', value }] });
  // A bar with every segment hidden is hidden as a whole (#372), unless its own show= failed: the error
  // keeps it shown with its ⚠ note, like every other show= error (#374 review).
  const rowShown = visible.map((row, b) => row.some(Boolean) || !!barShows[b]!.problem);
  const list: ElementContent[] = items.map((item, b) => {
    const failed = state?.kind === 'error' && state.bar === b;
    // A show= that failed keeps its item shown; the bar's text says so.
    const segProblem = segShows[b]!.findIndex(s => s.problem);
    const problem = failed ? undefined : barShows[b]!.problem ?? (segProblem >= 0 ? `${names[segProblem]}: ${segShows[b]![segProblem]!.problem}` : undefined);
    return {
      type: 'element', tagName: 'li', properties: { className: ['active-chart-item'], ...(item.show !== undefined ? { dataActiveShow: item.show } : {}), ...(rowShown[b] ? {} : { hidden: true }) }, children: [
        { type: 'element', tagName: 'span', properties: { className: ['active-chart-label'] }, children: [...item.content, span(['active-visually-hidden'], ': ')] },
        { type: 'element', tagName: 'span', properties: { className: ['active-bar-track'] }, children: [] },
        // The bar's text alternative, one part per segment; shown with labels=value, otherwise for screen readers only.
        { type: 'element', tagName: 'span', properties: { className: ['active-bar-parts', ...(labels === 'value' ? [] : ['active-visually-hidden'])] }, children: item.segments.map((seg, s) => span(['active-bar-part'], texts.parts[b]![s]!, {
          dataActiveSegment: seg.expression, dataActiveColor: String(segColors[s]), ...(seg.show !== undefined ? { dataActiveShow: seg.show } : {}), ...(segShows[b]![s]!.hidden ? { hidden: true } : {}),
        })) },
        // A total too large for a number has no text, and then no "; total" before it (#372).
        span(['active-visually-hidden'], '; total ', state?.kind === 'ok' && rowShown[b] && !problem && !texts.totals[b] ? { hidden: true } : {}),
        span(['active-chart-share', ...(failed || problem ? ['active-error'] : barTextHidden(labels, true, texts.totals[b]!) ? ['active-visually-hidden'] : [])], problem ? `⚠ ${problem}` : texts.totals[b]!),
      ],
    };
  });
  // The legend: one swatch per segment, absent while that segment is hidden in every bar. Each bar's text names its
  // segments, so the legend is only for sight.
  const key: ElementContent = { type: 'element', tagName: 'ul', properties: { className: ['active-chart-legend', 'active-bars-key'], ariaHidden: 'true' }, children: names.map((_name, s): ElementContent => ({
    type: 'element', tagName: 'li', properties: { className: ['active-chart-item'], dataActiveColor: String(segColors[s]), ...(visible.some(row => row[s]) || !shown ? {} : { hidden: true }) }, children: [
      { type: 'element', tagName: 'span', properties: { className: ['active-chart-swatch', `active-chart-c${segColors[s]}`] }, children: [] },
      { type: 'element', tagName: 'span', properties: { className: ['active-chart-label'] }, children: nameContent[s]! },
    ],
  })) };
  const empty = !rowShown.some(Boolean);
  const withShow = items.some(item => item.show !== undefined || item.segments.some(seg => seg.show !== undefined));
  figure({ dataActiveBarStack: stack, ...(state?.kind === 'ok' ? { dataActiveBarValues: state.values.map(row => row.join(',')).join(';') } : {}) }, [listOf(list, empty), key, ...statusOf(withShow, empty)]);
}
