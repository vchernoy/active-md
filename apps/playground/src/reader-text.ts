import { formatNumber, type InputValue } from '@vchernoy/calc';
import type { Mounted } from '@vchernoy/active-runtime';
import { MISSING_TEXT, type NumberResult } from '@vchernoy/remark-active/chart';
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
  // Only what the page shows is evaluated again, so a missing number (#547) is a result here too.
  const evaluate = (expression: string) => page.session.compile(expression, 'math', undefined, { missing: true }).evaluate();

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

  const hasQuiz = doc.querySelector('[data-active-question]') !== null;
  const controls = all(doc, ':is(input, select, fieldset)[data-active-input]').filter(el => !el.closest(QUIZ)) as Control[];
  const inputs = [...page.session.allInputValues()].flatMap(([name, value]) => {
    // An input can have several controls; the ones the reader sees name it best.
    const own = controls.filter(el => el.dataset.activeInput === name).sort((a, b) => Number(shown(b)) - Number(shown(a)));
    // An input set only inside a quiz, or read by it without a control, can give an answer away.
    if (options.hidden?.has(name) || (hasQuiz && !own.length)) return [];
    return [inputLine(name, value, defaultOf(page.program, name), own)];
  });

  const values = new Set<string>();
  const addValue = (expression: string, text: string, label = '') => {
    const name = oneLine(expression);
    // A number written in a formula, such as {{12}}, isn't a result.
    if (name && text && !Number.isFinite(Number(name))) values.add(`${name} = ${text}${label && `   (${label})`}`);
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
        const result: NumberResult = problem ? { kind: 'error', message: problem } : evaluate(expression);
        addValue(expression, result.kind === 'error' ? `⚠ ${result.message}` : result.kind === 'none' ? MISSING_TEXT : format ? formatNumber(result.value, format, locale) : mathNumber(result.value));
      }
    } else if (activeValue !== undefined && !el.closest('.active-input')) addValue(activeValue, plain(el));
  }

  // The same condition can stand in several places; a place where it was checked says more than one where it wasn't.
  const unchecked = 'not checked, it is inside a hidden part';
  const conditions = new Map<string, string>();
  const errors = new Map(visible('[data-active-when-error]').map(el => [el.dataset.activeWhenError, plain(el)]));
  for (const el of all(doc, '[data-active-when]').filter(el => !el.closest(QUIZ))) {
    const condition = oneLine(el.dataset.activeWhen ?? '');
    const state = errors.get(el.dataset.activeWhenId)
      ?? (el.dataset.activeWhenDisabled === 'true' ? 'not checked, it is nested too deeply' : el.parentElement?.closest('[hidden]') ? unchecked : el.hidden ? 'no' : 'yes');
    if (!conditions.has(condition) || conditions.get(condition) === unchecked) conditions.set(condition, state);
  }

  const blocks = visible('[data-active-chart]').flatMap(el => {
    const title = plain(el.querySelector('caption, figcaption'));
    const items = (selector: string) => all(el, selector).filter(shown);
    const kind = el.dataset.activeChart;
    let head = `Chart: ${title}`;
    let intro: string[] = [];
    let rows: string[];
    if (kind === 'table' || kind === 'line') {
      if (kind === 'table') head = `Table: ${title}`;
      const cells = (row: Element) => `| ${[...row.children].filter(shown).map(cell => plain(cell).replace(/[\\|]/g, '\\$&')).join(' | ')} |`;
      const columns = items('thead th').length;
      intro = [...items('thead tr').map(cells), `|${'---|'.repeat(columns)}`];
      rows = items('tbody tr').map(cells);
    } else if (kind === 'pie' || kind === 'bars' || kind === 'numberline') {
      rows = items(kind === 'bars' ? '.active-bars-list > li' : '.active-chart-legend > li').map(li => {
        // A stacked bar's text already names its segments and total.
        if (li.querySelector('.active-bar-parts')) return plain(li);
        // labels=none shows a pie's proportions only as a picture, so the text gives the numbers it is drawn from.
        const drawn = el.dataset.activePieLabels === 'none' && !el.querySelector('.active-error') ? li.dataset.activeSlice : undefined;
        const text = plain(li.querySelector('.active-chart-share')) || (drawn === undefined ? '' : valueText(evaluate(drawn), locale));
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
    ...(conditions.size ? [['Conditions', ...[...conditions].map(([condition, state]) => `${condition}: ${state}`)].join('\n')] : []),
    ...blocks,
  ];
  if (!sections.length) return undefined;
  const headings = visible('h1, h2, h3, h4, h5, h6').filter(el => !el.closest('[data-footnotes]'));
  const title = plain(headings.find(el => el.tagName === 'H1') ?? headings[0]) || 'ActiveMD document';
  const quiz = hasQuiz ? ['The document also has a quiz. Its questions, its answers and any input without a control outside it are not included.'] : [];
  return `${[title, ...sections, ...quiz].join('\n\n')}\n`;
}

const more = (count: number, what: string) => (count > 0 ? [`… ${count} more ${what}${count === 1 ? '' : 's'}`] : []);

const valueText = (result: NumberResult, locale: string | undefined) => (result.kind === 'error' ? `⚠ ${result.message}` : result.kind === 'none' ? MISSING_TEXT : formatNumber(result.value, undefined, locale));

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

function inputLine(name: string, value: InputValue, authored: InputValue | undefined, controls: readonly Control[]): string {
  const now = literal(value);
  const before = authored === undefined ? now : literal(authored);
  const notes = [labelOf(controls, name, now), now === before ? '' : `default ${before}`].filter(Boolean);
  return `${name} = ${now}${notes.length ? `   (${notes.join('; ')})` : ''}`;
}

const textOf = (el: Element | null | undefined) => oneLine(el?.textContent ?? '');
const isToggle = (control: Control) => control.closest('label')?.classList.contains('active-toggle') ?? false;

/** An input's label with its units, and the label of the choice the reader made: "Plan: Premium". */
function labelOf(controls: readonly Control[], name: string, now: string): string {
  const first = (read: (control: Control) => string) => {
    for (const control of controls) { const text = read(control); if (text) return text; }
    return '';
  };
  const title = first(control => {
    const wrapper = control.closest('label');
    const label = textOf(control.querySelector(':scope > legend')) || textOf(wrapper?.querySelector('.active-input-label'))
      || oneLine(control.getAttribute('aria-label') ?? '') || (isToggle(control) ? textOf(wrapper) : '');
    return label === name ? '' : label;
  });
  const units = first(control => [...(control.closest('label')?.querySelectorAll('.active-edit-prefix, .active-edit-suffix') ?? [])].map(textOf).filter(Boolean).join(' '));
  const label = [title, units].filter(Boolean).join(', ');
  const choice = first(control => {
    if (isToggle(control)) return (control as HTMLInputElement).checked ? 'on' : 'off';
    if (control.tagName === 'SELECT') return [...(control as HTMLSelectElement).selectedOptions].map(textOf).join(', ');
    if (control.tagName === 'FIELDSET') return [...control.querySelectorAll<HTMLInputElement>('label > input')].filter(option => option.checked).map(option => textOf(option.parentElement)).join(', ');
    return '';
  });
  if (!choice || choice === now) return label;
  return label ? `${label}: ${choice}` : choice;
}
