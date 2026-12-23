import { formatNumber, type InputValue, type Result } from '@vchernoy/calc';
import type { Mounted } from '@vchernoy/active-runtime';
import { mathBinding, scanPlaceholders, substitute } from '@vchernoy/remark-active/tex';

/** Rows of one table, chart or flowchart to copy; the rest is a count. */
export const MAX_COPIED_ROWS = 20;

type Page = Pick<Mounted, 'session' | 'program'>;
type Control = HTMLInputElement | HTMLSelectElement | HTMLFieldSetElement;

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
const all = (root: Element, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const QUIZ = '[data-active-question], [data-active-quiz-group]';

/**
 * What the reader sees on a mounted page, as plain text for an AI chat (#639): the title, every input, every visible
 * output, which `:::when` conditions hold, and the rows of tables and charts. It reads the live page, so numbers are
 * formatted as shown. Formulas and names that never appear on the page stay out, and so do quizzes: answers can be
 * personal. Undefined when the document has nothing live to describe.
 */
export function readerText(doc: HTMLElement, page: Page, options: { locale?: string; hidden?: ReadonlySet<string> } = {}): string | undefined {
  const { locale } = options;
  // The runtime hides a part with the hidden attribute: a :::when that doesn't hold, a bar with show=0.
  const shown = (el: Element) => !el.closest(`[hidden], ${QUIZ}`);
  const visible = (selector: string) => all(doc, selector).filter(shown);
  const evaluate = (expression: string) => page.session.compile(expression, 'math').evaluate();

  /** An element's text on one line: no hidden parts or drawings, and formulas as TeX with their current values. */
  const plain = (el: Element | null | undefined): string => {
    let out = '';
    const visit = (node: Node): void => {
      if (node.nodeType === Node.TEXT_NODE) { out += node.textContent ?? ''; return; }
      if (!(node instanceof Element) || node.tagName.toLowerCase() === 'svg' || node.hasAttribute('hidden')) return;
      // A flowchart writes "(current)" on every step that can be; CSS shows it only on those that are.
      if (node.classList.contains('active-flow-current') && !node.parentElement?.classList.contains('active-flow-on')) return;
      const tex = node.getAttribute('data-active-tex');
      if (tex !== null) {
        const results = scanPlaceholders(tex).matches.map(m => evaluate(mathBinding(m.source).expression));
        out += `$${substitute(tex, results, locale)}$`;
        return;
      }
      node.childNodes.forEach(visit);
    };
    if (el) visit(el);
    return oneLine(out);
  };

  const controls = all(doc, ':is(input, select, fieldset)[data-active-input]').filter(el => !el.closest(QUIZ));
  /** An input can have several controls; one the reader sees names it best. */
  const controlOf = (name: string) => {
    const own = controls.filter(el => el.dataset.activeInput === name);
    return own.find(shown) ?? own[0];
  };
  const inputs = [...page.session.allInputValues()]
    .filter(([name]) => !options.hidden?.has(name))
    .map(([name, value]) => inputLine(name, value, defaultOf(page.program, name), controlOf(name)));

  const values = new Set<string>();
  const addValue = (expression: string, text: string, label = '') => {
    const name = oneLine(expression);
    if (name && text && name !== text) values.add(`${name} = ${text}${label && `   (${label})`}`);
  };
  // A slider's own readout repeats its input, and a value in a chart's label is copied with the chart.
  for (const el of visible('output[data-active-value], [data-active-tex], [data-active-meter], [data-active-chart="grid"]')) {
    const { activeValue, activeTex, activeMeter, activeGrid } = el.dataset;
    if (activeMeter !== undefined) addValue(activeMeter, plain(el.querySelector('.active-meter-value')), plain(el.querySelector('.active-meter-label')));
    else if (activeGrid !== undefined) addValue(activeGrid, plain(el.querySelector('.active-grid-text')), plain(el.querySelector('figcaption')));
    else if (activeTex !== undefined) {
      if (el.closest('[data-active-chart]')) continue;
      for (const { source } of scanPlaceholders(activeTex).matches) {
        const { expression, format, problem } = mathBinding(source);
        const result: Result = problem ? { kind: 'error', message: problem } : evaluate(expression);
        addValue(expression, result.kind === 'error' ? `⚠ ${result.message}` : format ? formatNumber(result.value, format, locale) : mathNumber(result.value));
      }
    } else if (activeValue !== undefined && !el.closest('.active-input')) addValue(activeValue, plain(el));
  }

  const conditions = new Set(all(doc, '[data-active-when]').filter(el => !el.closest(QUIZ)).map(el => {
    const problem = visible('[data-active-when-error]').find(error => error.dataset.activeWhenError === el.dataset.activeWhenId);
    // A condition in a hidden part isn't checked, so neither yes nor no would be true of it.
    const state = problem ? plain(problem) : el.parentElement?.closest('[hidden]') ? 'not checked, it is inside a hidden part' : el.hidden ? 'no' : 'yes';
    return `${oneLine(el.dataset.activeWhen ?? '')}: ${state}`;
  }));

  const blocks = visible('[data-active-chart]').flatMap(el => {
    const title = plain(el.querySelector('caption, figcaption'));
    const items = (selector: string) => all(el, selector).filter(shown);
    const kind = el.dataset.activeChart;
    let head = `Chart: ${title}`;
    let intro: string[] = [];
    let rows: string[];
    if (kind === 'table' || kind === 'line') {
      if (kind === 'table') head = `Table: ${title}`;
      const cells = (row: Element) => `| ${[...row.children].filter(shown).map(cell => plain(cell).replace(/\|/g, '\\|')).join(' | ')} |`;
      const columns = items('thead th').length;
      intro = [...items('thead tr').map(cells), `|${'---|'.repeat(columns)}`];
      rows = items('tbody tr').map(cells);
    } else if (kind === 'pie' || kind === 'bars' || kind === 'numberline') {
      rows = items(kind === 'bars' ? '.active-bars-list > li' : '.active-chart-legend > li').map(li => {
        // A stacked bar's text already names its segments and total.
        if (li.querySelector('.active-bar-parts')) return plain(li);
        const slice = li.dataset.activeSlice;
        const text = plain(li.querySelector('.active-chart-share')) || (slice === undefined ? '' : valueText(evaluate(slice), locale));
        return [plain(li.querySelector('.active-chart-label')), text].filter(Boolean).join(': ');
      });
    } else if (kind === 'flow') {
      head = `Flowchart: ${title}`;
      rows = items('.active-flow-steps > li').map(plain);
    } else if (kind === 'shape') rows = items('.active-shape-text').map(plain);
    else return []; // A grid is one number, listed with the values.
    const status = items('.active-chart-status').map(plain).filter(Boolean);
    return [[head, ...(rows.length ? intro : []), ...rows.slice(0, MAX_COPIED_ROWS), ...more(rows.length - MAX_COPIED_ROWS, kind === 'table' || kind === 'line' ? 'row' : 'item'), ...status].join('\n')];
  });

  const sections = [
    ...(inputs.length ? [['Inputs', ...inputs].join('\n')] : []),
    ...(values.size ? [['Values', ...values].join('\n')] : []),
    ...(conditions.size ? [['Conditions', ...conditions].join('\n')] : []),
    ...blocks,
  ];
  if (!sections.length) return undefined;
  const title = plain(visible('h1')[0] ?? visible('h2, h3, h4, h5, h6')[0]) || 'ActiveMD document';
  const quiz = doc.querySelector('[data-active-question]') ? ['The document also has a quiz. Its questions and answers are not included.'] : [];
  return `${[title, ...sections, ...quiz].join('\n\n')}\n`;
}

const more = (count: number, what: string) => (count > 0 ? [`… ${count} more ${what}${count === 1 ? '' : 's'}`] : []);

const valueText = (result: Result, locale: string | undefined) => (result.kind === 'error' ? `⚠ ${result.message}` : formatNumber(result.value, undefined, locale));

/** A number in a formula without a format: no digit grouping, at most 6 decimals, like the formula shows. */
const mathNumber = (value: number) => String(Number.isInteger(value) ? value : Number(value.toFixed(6)));

function defaultOf(program: Mounted['program'], name: string): InputValue | undefined {
  return [...program.inputs, ...(program.textInputs ?? []), ...(program.arrayInputs ?? []), ...(program.recordInputs ?? [])]
    .find(input => input.name === name)?.default;
}

/** An exact value as Calc writes it: 6.5, "text", [1, 2], {years: 30}. */
function literal(value: InputValue): string {
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(item => literal(item as InputValue)).join(', ')}]`;
  return `{${Object.entries(value).map(([key, item]) => `${key}: ${literal(item as InputValue)}`).join(', ')}}`;
}

function inputLine(name: string, value: InputValue, authored: InputValue | undefined, control: HTMLElement | undefined): string {
  const now = literal(value);
  const before = authored === undefined ? now : literal(authored);
  const notes = [control ? labelOf(control as Control, name, now) : '', now === before ? '' : `default ${before}`].filter(Boolean);
  return `${name} = ${now}${notes.length ? `   (${notes.join('; ')})` : ''}`;
}

/** A control's label with its units, and the label of the choice the reader made: "Plan: Premium". */
function labelOf(control: Control, name: string, now: string): string {
  const wrapper = control.closest('label');
  const text = (el: Element | null | undefined) => oneLine(el?.textContent ?? '');
  const toggle = wrapper?.classList.contains('active-toggle');
  let label = text(control.querySelector(':scope > legend')) || text(wrapper?.querySelector('.active-input-label'))
    || oneLine(control.getAttribute('aria-label') ?? '') || (toggle ? text(wrapper) : '');
  if (label === name) label = '';
  const units = [...(wrapper?.querySelectorAll('.active-edit-prefix, .active-edit-suffix') ?? [])].map(text).filter(Boolean).join(' ');
  if (units) label = [label, units].filter(Boolean).join(', ');
  let choice: string | undefined;
  if (toggle) choice = (control as HTMLInputElement).checked ? 'on' : 'off';
  else if (control.tagName === 'SELECT') choice = [...(control as HTMLSelectElement).selectedOptions].map(text).join(', ');
  else if (control.tagName === 'FIELDSET') choice = [...control.querySelectorAll<HTMLInputElement>('label > input')].filter(option => option.checked).map(option => text(option.parentElement)).join(', ');
  if (!choice || choice === now) return label;
  return label ? `${label}: ${choice}` : choice;
}
