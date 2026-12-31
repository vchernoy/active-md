import { formatDomain, formatNumber, parseFormat, suggestion, type Format } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { ChoiceContext } from './choice-directives.js';
import type { ConstantControlValueFn, Directive, DirectiveBaseContext, Session } from './directive-context.js';
import { offStepMessage, onStep, sliderStep } from './plugin-helpers.js';
import type { WhenCheck } from './when-check.js';

type ControlDirective = Directive;

/** Document-owned state shared with checkbox/choice validation and disabled-condition analysis (#775). */
export type InputContext = Pick<ChoiceContext,
  'program' | 'textInputs' | 'arrayInputNames' | 'controlName' | 'showError' | 'brokenNote' | 'setControl'> & DirectiveBaseContext & {
  applyProps: (node: Directive) => { dataActiveApply?: string; dataActiveRequire?: string; dataActiveMessage?: string };
  session: Session;
  locale: string | undefined;
  controlInputs: ReadonlySet<string>;
  controlled: Map<string, { lo: number | undefined; hi: number | undefined; binary: boolean; line: number | undefined }>;
  toggleNames: ReadonlySet<string>;
  toggleRangeError: string;
  constantControlValue: ConstantControlValueFn;
  disabledChecks: Map<Directive, WhenCheck>;
};

/** One renderer per document keeps the text-editor quota shared by all text/numeric input views. */
export function createInputRenderer(ctx: InputContext): (
  node: ControlDirective, attrs: Record<string, string | null | undefined>, accessibleLabel?: string, visibleLabel?: string
) => void {
  const { program, textInputs, arrayInputNames, controlName, showError, brokenNote, applyProps,
    setControl, session, locale, controlInputs, controlled, toggleNames, toggleRangeError,
    constantControlValue, disabledChecks, at, report, isVisible } = ctx;
  let textEditors = 0;

  function input(node: ControlDirective, attrs: Record<string, string | null | undefined>, accessibleLabel?: string, visibleLabel?: string): void {
    const name = controlName(node);
    const def = program.inputs.find(i => i.name === name);
    const fail = (message: string) => showError(node, message);
    const text = textInputs.get(name);
    if (text) {
      if (node.name !== 'edit') return fail(`${name} is a string input; use :edit for text`);
      if (text.choices) return fail(`${name} takes only listed strings; bind it with :::radio or :::select`);
      if (['min', 'max', 'step', 'format'].some(key => attrs[key] !== undefined))
        return fail('min, max, step and format require a number; use string length constraints in Calc for text');
      const current = session.get(name);
      const value = current?.kind === 'string' ? current.value : text.default;
      if (/[\r\n\0]/.test(value)) return fail('a text edit needs a single line without NUL');
      if (++textEditors > 64) return fail('too many text edits (limit 64)');
      renderInput(node, 'text', visibleLabel, {
        type: 'text', value, dataActiveInput: name, autoComplete: 'off', ariaLabel: accessibleLabel ?? name, ...applyProps(node),
      });
      return;
    }
    if (!def && brokenNote(node, name)) return;
    if (!def) return fail(arrayInputNames.has(name) ? `"${name}" is an array input; this control edits one number, so use :::checkbox` : program.names.has(name) ? `"${name}" is not an input, so it can't have a control` : `unknown input "${name}"${suggestion(name, controlInputs)}`);
    const widget = attrs.widget ?? 'number';
    if (widget !== 'number' && widget !== 'slider') return fail(`unknown widget "${widget}" (use number or slider)`);
    // A box or slider would offer values between the listed ones (#566).
    if (def.domain) return fail(`${name} takes only the values ${formatDomain(def.domain)}; bind it with :::radio or :::select, not ${node.name === 'input' ? ':input' : `:${node.name}`}`);
    const num = (key: string): number | undefined | string => {
      const raw = attrs[key];
      if (raw === undefined || raw === null || raw === '') return undefined;
      return constantControlValue(raw, key);
    };
    const min = num('min'), max = num('max'), step = num('step');
    for (const v of [min, max, step]) if (typeof v === 'string') return fail(v);
    const lo = (min as number | undefined) ?? def.range?.min;
    const hi = (max as number | undefined) ?? def.range?.max;
    if (def.range && ((lo !== undefined && lo < def.range.min) || (hi !== undefined && hi > def.range.max)))
      return fail(`${lo !== undefined && lo < def.range.min ? `min ${lo}` : `max ${hi}`} is outside ${name}'s range ${def.range.min}..${def.range.max}; min and max can only narrow it`);
    if (widget === 'slider' && (lo === undefined || hi === undefined)) return fail(`a slider needs a range: give ${name} "in a..b" or min and max`);
    if (lo !== undefined && hi !== undefined && lo > hi) return fail(`min ${lo} is greater than max ${hi}`);
    if (step !== undefined && (step as number) <= 0) return fail('step must be positive');
    // Several controls may edit one input (a number box and a slider); they stay in sync, so they must agree on the range.
    const first = controlled.get(name);
    if (first && (first.lo !== lo || first.hi !== hi)) {
      const range = (a: number | undefined, b: number | undefined) => `${a ?? '…'}..${b ?? '…'}`;
      return fail(`every control of ${name} must use the same range: ${range(first.lo, first.hi)}${first.line ? ` (line ${first.line})` : ''}, not ${range(lo, hi)}`);
    }
    const current = session.get(name);
    const shown = current?.kind === 'value' ? current.value : def.default;
    // The browser would silently clamp a value outside the control, and the page would disagree with the model.
    if ((lo !== undefined && shown < lo) || (hi !== undefined && shown > hi))
      return fail(`${name} starts at ${shown}, outside this control's range ${lo ?? '…'}..${hi ?? '…'}`);
    // A formatted number box (#190) is a text box that groups digits; it must be able to show every value it can hold.
    const boxSpec = widget === 'number' && node.name === 'edit' ? attrs.format ?? undefined : undefined;
    // A slider or number box whose step can't land on the starting value would snap it, and the page would
    // disagree with the model. An explicit step must fit; an inferred slider step falls back to "any".
    // HTML measures steps from min, or from the value attribute when there is no min.
    // A formatted box is a text box: the arrow keys and step buttons add the step to the current value (stepBox),
    // so nothing snaps and any start is fine.
    const base = lo ?? shown;
    if (step !== undefined && !boxSpec && !onStep(shown, base, step as number))
      return fail(offStepMessage(name, shown, base, step as number));
    const inferred = widget === 'slider' ? sliderStep(lo!, hi!) : undefined;
    const controlStep: number | string = (step as number | undefined) ?? (inferred !== undefined && onStep(shown, base, inferred) ? inferred : 'any');
    const boxFormat = boxSpec ? parseFormat(boxSpec) as Format : undefined;
    if (boxFormat) {
      const digits = boxFormat.kind === 'fixed' ? boxFormat.digits : 0;
      const decimals = (v: number) => { const text = String(v); const exp = /e-(\d+)$/.exec(text); return exp ? Number(exp[1]) + ((text.split('e')[0]!.split('.')[1] ?? '').length) : (text.split('.')[1] ?? '').length; };
      if (step !== undefined && decimals(step as number) > digits) return fail(`step ${step} needs more decimals than format=${boxSpec} shows`);
      if (decimals(shown) > digits) return fail(`${name} starts at ${shown}, which format=${boxSpec} can't show exactly`);
    }
    const label = visibleLabel ?? (accessibleLabel === undefined ? attrs.label ?? undefined : undefined);
    const boxText = boxFormat ? formatNumber(shown, boxFormat, locale) : undefined;
    const props: Record<string, string | number | boolean> = {
      type: widget === 'slider' ? 'range' : boxFormat ? 'text' : 'number', value: boxText ?? String(shown), dataActiveInput: name, ...applyProps(node),
      ...(lo !== undefined ? { min: lo } : {}), ...(hi !== undefined ? { max: hi } : {}),
      step: boxFormat && controlStep === 'any' ? 1 : controlStep,
      ...(boxFormat ? {
        role: 'spinbutton', dataActiveFormat: boxSpec!, ariaValueNow: shown, ariaValueText: boxText!,
        inputMode: lo !== undefined && lo >= 0 ? (boxFormat.kind === 'int' ? 'numeric' : 'decimal') : 'text',
        ...(lo !== undefined ? { ariaValueMin: lo } : {}), ...(hi !== undefined ? { ariaValueMax: hi } : {}),
        autoComplete: 'off',
      } : {}),
      // A slider's live output must not become part of its accessible name.
      ...(visibleLabel ? { ariaLabel: visibleLabel } : label ? {} : { ariaLabel: accessibleLabel ?? name }),
    };
    const binary = lo === 0 && hi === 1 && controlStep === 1;
    if (toggleNames.has(name) && !binary) return fail(toggleRangeError);
    if (!renderInput(node, widget, label, props, shown)) return;
    if (!first) controlled.set(name, { lo, hi, binary, line: node.position?.start.line });
    else if (!binary) first.binary = false;
  }

  /** Shared labels, disabled conditions and descriptions for text and numeric fields. */
  function renderInput(node: ControlDirective, widget: string, label: string | undefined,
    props: Record<string, string | number | boolean>, shown?: number): boolean {
    const name = controlName(node);
    const attrs = node.attributes ?? {};
    const fail = (message: string) => { showError(node, message); return false; };
    const children: ElementContent[] = [];
    if (label) children.push({ type: 'element', tagName: 'span', properties: { className: ['active-input-label'] }, children: [{ type: 'text', value: label }] });
    if (attrs.disabled !== undefined) {
      if (node.name === 'input') return fail('disabled needs :edit or :slider');
      const expression = attrs.disabled?.trim() ?? '';
      if (!expression) return fail('disabled needs a numeric condition');
      if (disabledChecks.size >= 256) return fail('too many disabled conditions (limit 256)');
      const compiled = session.compile(expression, 'disabled');
      const error = compiled.diagnostics.find(d => d.severity === 'error');
      if (error) return fail(`disabled: ${error.message}`);
      disabledChecks.set(node, { expression, disabledInput: name, deps: compiled.deps });
      const result = isVisible(node) ? compiled.evaluate() : undefined;
      props.dataActiveDisabled = expression;
      if (result?.kind !== 'value' || result.value !== 0) {
        props.disabled = true;
        props.dataActiveDisabledDefault = 'true';
      }
      const problem = result?.kind === 'error' ? `disabled: ${result.message}` : '';
      if (problem) report({ message: problem, severity: 'error' }, at(node));
      children.push({ type: 'element', tagName: 'span', properties: { className: problem ? ['active-error'] : [], dataActiveDisabledError: 'true', ariaLive: 'polite', hidden: !problem },
        children: problem ? [{ type: 'text', value: problem }] : [] });
    }
    // Literal text only. Keep descriptions out of the control's name and value.
    const describe = (part: 'prefix' | 'suffix' | 'help') => {
      const text = node.name === 'edit' ? attrs[part] : undefined;
      if (!text?.trim()) return;
      children.push({ type: 'element', tagName: 'span', properties: { className: [`active-edit-${part}`] }, children: [{ type: 'text', value: text }] });
      props['aria-description'] = [props['aria-description'], text.trim()].filter(Boolean).join(' ');
    };
    describe('prefix');
    children.push({ type: 'element', tagName: 'input', properties: props, children: [] });
    describe('suffix');
    describe('help');
    // The slider's own live number, unless the author hides it (output=none) to show it their own way.
    // :slider accepts output and format, legacy :input{widget=slider} format (#144); both are validated by the caller.
    const readable = node.name === 'slider';
    if (shown !== undefined && widget === 'slider' && !(readable && attrs.output === 'none')) {
      const spec = readable || node.name === 'input' ? attrs.format ?? undefined : undefined;
      const format = parseFormat(spec);
      children.push({ type: 'element', tagName: 'output', properties: { className: ['active-value'], dataActiveValue: name, ...(spec ? { dataActiveFormat: spec } : {}), ariaLive: 'polite' }, children: [{ type: 'text', value: formatNumber(shown, typeof format === 'string' ? undefined : format, locale) }] });
    }
    setControl(node, { type: 'element', tagName: 'label', properties: { className: ['active-input', `active-input-${widget}`] }, children });
    return true;
  }

  return input;
}
