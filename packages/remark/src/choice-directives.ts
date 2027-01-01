import type { Program } from '@vchernoy/calc';
import type { Element, ElementContent, Properties } from 'hast';
import type { ContainerDirective } from 'mdast-util-directive';
import type { ChoiceOptions } from './choice-options.js';
import type { ControlLabelFn, Directive, DirectiveBaseContext, NodePosition, ShowErrorFn } from './directive-context.js';
import type { ChoiceOption, ChoiceProblem } from './option-rows.js';

type ChoiceValue = ChoiceOption['value'];
/** A value that a control offers, and the line that offers it. */
type OfferedValue = { value: ChoiceValue; node: NodePosition };

/** Existing document-owned state and helpers shared with all other control renderers (#775). */
export type ChoiceContext = {
  program: Program;
  textInputs: ReadonlyMap<string, NonNullable<Program['textInputs']>[number]>;
  inputNames: ReadonlySet<string>;
  arrayInputNames: ReadonlySet<string>;
  toggleNames: ReadonlySet<string>;
  choiceDomains: Map<string, Set<ChoiceValue>>;
  actionKeys: readonly string[];
  controlName: (node: Directive) => string;
  showError: ShowErrorFn;
  brokenNote: (node: Directive, name: string) => boolean;
  controlLabel: ControlLabelFn;
  choiceOptions: ChoiceOptions;
  checkDomain: (node: Directive, kind: string, name: string, domain: readonly ChoiceValue[] | undefined, offered: readonly OfferedValue[]) => ChoiceProblem | undefined;
  binaryDomain: (domain: Set<ChoiceValue>) => boolean;
  toggleDomainError: string;
  applyProps: (node: Directive) => Properties;
  setControl: (node: Directive, label: Element) => void;
  showChoice: (value: ChoiceValue) => string;
};

/** One renderer pair per document: maps and callbacks are shared by reference, never copied. */
export function createChoiceRenderers(ctx: ChoiceContext): {
  choice: (node: ContainerDirective) => void;
  arrayChoice: (node: ContainerDirective) => void;
} {
  const { program, textInputs, inputNames, arrayInputNames, toggleNames, choiceDomains, actionKeys,
    controlName, showError, brokenNote, controlLabel, choiceOptions, checkDomain, binaryDomain,
    toggleDomainError, applyProps, setControl, showChoice } = ctx;

  function choice(node: ContainerDirective): void {
    const attrs = node.attributes ?? {};
    const name = controlName(node);
    // A problem in one option is reported at its line; the control shows it in its own place.
    const fail = (message: string, where: NodePosition = node) => { showError(node, message, where); node.children = []; };
    const allowed = node.name === 'select' ? ['input', 'options', 'size', 'multiple', ...actionKeys] : ['input', 'options', ...actionKeys];
    if (Object.keys(attrs).some(key => !allowed.includes(key))) return fail(`${node.name} accepts only ${allowed.join(', ')}; defaults belong in calc`);
    if (attrs.size !== undefined && (!/^[1-9][0-9]{0,2}$/.test(attrs.size ?? '') || Number(attrs.size) > 256)) {
      return fail('select size must be an integer from 1 to 256');
    }
    if (attrs.multiple !== undefined) {
      if (attrs.multiple !== '') return fail('use multiple without a value for an array input');
      return arrayChoice(node);
    }
    const textInput = textInputs.get(name);
    const def = textInput ?? program.inputs.find(input => input.name === name);
    if (!def && brokenNote(node, name)) return;
    if (!def) return fail(arrayInputNames.has(name) ? `"${name}" is an array input; a ${node.name} edits one ${program.stringArrays?.has(name) ? 'string' : 'number'}, so use :::checkbox` : `${node.name} input= must name a declared calc input`);
    const label = node.children[0];
    const hasLabel = label?.type === 'paragraph' && label.data?.directiveLabel;
    const title = hasLabel ? controlLabel(label).trim() : '';
    if (!title) return fail(`${node.name} needs a nonempty bracket label`);
    const options = choiceOptions(node, node.name, !!textInput, textInput?.constraint, textInput?.choices);
    if (!options) return;
    if ('problem' in options) return fail(options.problem, options.where);
    const domain = new Set<ChoiceValue>();
    const children: ElementContent[] = [];
    for (const { value, label, node: line } of options) {
      if (domain.has(value)) return fail(`${node.name} option values must be unique`, line);
      if (typeof value === 'number' && !def.domain && def.range && (value < def.range.min || value > def.range.max)) return fail(`${node.name} option is outside the calc input range`, line);
      domain.add(value);
      const text = { type: 'text' as const, value: label };
      if (node.name === 'radio') {
        children.push({ type: 'element', tagName: 'label', properties: {}, children: [
          { type: 'element', tagName: 'input', properties: { type: 'radio', value: String(value), checked: value === def.default }, children: [] },
          text,
        ] });
      } else {
        children.push({ type: 'element', tagName: 'option', properties: { value: String(value), selected: value === def.default }, children: [text] });
      }
    }
    if (!domain.has(def.default)) return fail(`${node.name} options must contain the calc default`);
    const outside = checkDomain(node, node.name, name, textInput?.choices ?? def.domain, options);
    if (outside) return fail(outside.problem, outside.where);
    if (toggleNames.has(name) && !binaryDomain(domain)) return fail(toggleDomainError);
    const previous = choiceDomains.get(name);
    if (previous && (previous.size !== domain.size || [...domain].some(value => !previous.has(value)))) return fail(node.name === 'select' ? 'selects sharing an input must have the same option values' : 'radio and select controls sharing an input must have the same option values');
    choiceDomains.set(name, domain);
    node.children = [];
    if (node.name === 'radio') {
      node.data = { hName: 'fieldset', hProperties: { className: ['active-input-radio'], dataActiveInput: name, ...applyProps(node) }, hChildren: [
        { type: 'element', tagName: 'legend', properties: {}, children: [{ type: 'text', value: title }] },
        ...children,
      ] };
      return;
    }
    renderSelect(node, name, title, children);
  }

  function renderSelect(node: ContainerDirective, name: string, title: string, children: ElementContent[]): void {
    const { size, multiple } = node.attributes ?? {};
    setControl(node, { type: 'element', tagName: 'label', properties: { className: ['active-input', 'active-input-select'] }, children: [
      { type: 'element', tagName: 'span', properties: { className: ['active-input-label'] }, children: [{ type: 'text', value: title }] },
      { type: 'element', tagName: 'select', properties: { dataActiveInput: name, ...applyProps(node), ariaLabel: title, ...(size ? { size: Number(size) } : {}), multiple: multiple !== undefined }, children },
    ] });
  }

  /** Checkbox groups and multiple selects share the same domain, defaults and validation. */
  function arrayChoice(node: ContainerDirective): void {
    const list = node.name === 'select';
    const kind = list ? 'multiple select' : 'checkbox';
    const attrs = node.attributes ?? {};
    const name = controlName(node);
    const fail = (message: string, where: NodePosition = node) => { showError(node, message, where); node.children = []; };
    if (!list && Object.keys(attrs).some(key => key !== 'input' && key !== 'options' && !actionKeys.includes(key))) return fail('checkbox accepts only input=, options=, apply=, require= and message=; defaults belong in calc');
    const def = program.arrayInputs?.find(input => input.name === name);
    if (!def && brokenNote(node, name)) return;
    if (!def) return fail(inputNames.has(name) ? `"${name}" is a number input; a ${list ? kind : 'checkbox group'} needs an array input, such as input ${name} = []`
      : textInputs.has(name) ? `"${name}" is a string input; a ${list ? kind : 'checkbox group'} needs an array input, so use :::radio or :::select for one string`
      : `${kind} input= must name a calc array input, such as input extras = []`);
    const label = node.children[0];
    const hasLabel = label?.type === 'paragraph' && label.data?.directiveLabel;
    const title = hasLabel ? controlLabel(label).trim() : '';
    if (!title) return fail(`${kind} needs a nonempty bracket label`);
    const domain = new Set<ChoiceValue>();
    const strings = def.type === 'strings';
    if (!strings && def.type && def.type !== 'array') return fail(`${kind} requires an array of numbers or strings`);
    const defaults = def.default as readonly ChoiceValue[];
    const selected = new Set(defaults);
    const element = def.constraint?.kind === 'array' ? def.constraint.element : undefined;
    const memberRange = element?.kind === 'number' ? element.range : def.range;
    // `in ["A", "B"]` and `in array[..3] of ["A", "B"]` (#578) list the members a reader can choose alike.
    const listed = element?.kind === 'number' || element?.kind === 'string' ? element.values : undefined;
    const members = def.choices ?? def.domain ?? (listed && [...listed]);
    const children: ElementContent[] = [];
    const options = choiceOptions(node, kind, strings, listed ? undefined : element, members);
    if (!options) return;
    if ('problem' in options) return fail(options.problem, options.where);
    for (const { value, label, node: line } of options) {
      if (domain.has(value)) return fail(`${kind} option values must be unique`, line);
      if (typeof value === 'number' && !members && memberRange && (value < memberRange.min || value > memberRange.max)) return fail(`${kind} option is outside the calc input range`, line);
      domain.add(value);
      const text = { type: 'text' as const, value: label };
      if (list) {
        children.push({ type: 'element', tagName: 'option', properties: { value: String(value), selected: selected.has(value) }, children: [text] });
        continue;
      }
      children.push({ type: 'element', tagName: 'label', properties: {}, children: [
        { type: 'element', tagName: 'input', properties: { type: 'checkbox', value: String(value), checked: selected.has(value) }, children: [] },
        text,
      ] });
    }
    const missing = defaults.find(value => !domain.has(value));
    if (missing !== undefined) return fail(`${kind} options must include every member of the calc default; ${showChoice(missing)} is missing`);
    const outside = checkDomain(node, kind, name, members, options);
    if (outside) return fail(outside.problem, outside.where);
    const previous = choiceDomains.get(name);
    if (previous && (previous.size !== domain.size || [...domain].some(value => !previous.has(value)))) return fail(`${kind} groups sharing an input must have the same option values`);
    choiceDomains.set(name, domain);
    node.children = [];
    if (list) return renderSelect(node, name, title, children);
    node.data = { hName: 'fieldset', hProperties: { className: ['active-input-checkbox'], dataActiveInput: name, ...applyProps(node) }, hChildren: [
      { type: 'element', tagName: 'legend', properties: {}, children: [{ type: 'text', value: title }] },
      ...children,
    ] };
  }

  return { choice, arrayChoice };
}

/** Shared numeric/string domain diagnostics used by choice and numeric checkbox controls (#775). */
export function createChoiceDomainHelpers(ctx: Pick<DirectiveBaseContext, 'report' | 'at'>) {
  const { report, at } = ctx;
  const showChoice = (value: ChoiceValue) => typeof value === 'number' ? String(value)
    : JSON.stringify(value.length > 64 ? value.slice(0, 64) + '…' : value);
  const showDomain = (values: readonly ChoiceValue[]) =>
    '[' + values.slice(0, 10).map(showChoice).join(', ') + (values.length > 10 ? `, … ${values.length - 10} more` : '') + ']';
  /**
   * A control's option values against an input's finite calc domain (#566): an option outside it is an error (returned,
   * with the option's line), and a domain value no option offers is a warning (reported here, at the control).
   */
  const checkDomain = (node: Directive, kind: string, name: string, domain: readonly ChoiceValue[] | undefined, offered: readonly OfferedValue[]): ChoiceProblem | undefined => {
    if (!domain) return undefined;
    const outside = offered.find(({ value }) => !domain.includes(value));
    if (outside) return { problem: `${kind} option ${showChoice(outside.value)} is not in the calc domain of ${name}, ${showDomain(domain)}`, where: outside.node };
    const missing = domain.filter(value => !offered.some(option => option.value === value));
    if (missing.length) report({ message: `${kind} offers no option for ${showDomain(missing)} in the calc domain of ${name}; readers can't choose ${missing.length === 1 ? 'it' : 'them'} here`, severity: 'warning' }, at(node));
    return undefined;
  };

  function binaryDomain(domain: Set<ChoiceValue>): boolean {
    return domain.size === 2 && domain.has(0) && domain.has(1);
  }

  return { showChoice, checkDomain, binaryDomain };
}
