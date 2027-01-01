import type { Program } from '@vchernoy/calc';
import type { Element } from 'hast';
import type { VFile } from 'vfile';
import { createActionHandler } from './action-directives.js';
import type { CheckboxContext } from './checkbox-directives.js';
import { createChoiceDomainHelpers, createChoiceRenderers, type ChoiceContext } from './choice-directives.js';
import { createChoiceOptions } from './choice-options.js';
import type { createControlLabelRenderer } from './control-labels.js';
import { controlName as controlNameIn, isChoice, isRenderedControl } from './control-nodes.js';
import { createControlValidators } from './control-validation.js';
import type { ConstantControlValueFn, Directive, DirectiveBaseContext, Session } from './directive-context.js';
import type { createDirectiveRecovery } from './directive-recovery.js';
import type { createErrorNotes } from './error-notes.js';
import { createInputRenderer, type InputContext } from './input-directives.js';
import { createDisabledConditions } from './input-disabled.js';
import { optionRows } from './option-rows.js';
import type { ProgramInputs } from './program-inputs.js';
import { createSharedRanges } from './shared-ranges.js';
import type { WhenCheck } from './when-check.js';

export type ControlRenderersContext = DirectiveBaseContext & ReturnType<typeof createErrorNotes> & {
  file: VFile;
  program: Program;
  session: Session;
  locale: string | undefined;
  inputs: ProgramInputs;
  /** Inputs that are quiz seeds: no action may write one. */
  seeds: ReadonlySet<string>;
  controlLabel: ReturnType<typeof createControlLabelRenderer>;
  constantControlValue: ConstantControlValueFn;
  restoreSource: ReturnType<typeof createDirectiveRecovery>['restoreSource'];
};

const ACTION_KEYS = ['apply', 'require', 'message'];
const TOGGLE_RANGE = 'numeric controls sharing a checkbox input need min=0 max=1 step=1 (the range can come from calc)';
const TOGGLE_DOMAIN = 'radio and select controls sharing a checkbox input must offer exactly 0 and 1';

/**
 * The renderers of every control of one document. It owns what the controls of one input must agree on: the options that
 * a radio or select offers, the range of a number box or slider, and whether the input has a checkbox.
 */
export function createControlRenderers(ctx: ControlRenderersContext) {
  const { file, program, session, locale, inputs, seeds, controlLabel, constantControlValue, restoreSource, showError, brokenNote, at, report, isVisible } = ctx;
  const choiceDomains: ChoiceContext['choiceDomains'] = new Map();
  const sharedRanges = createSharedRanges();
  const toggleNames = new Set<string>();
  const disabledConditions = createDisabledConditions(session);

  const { numbers: inputNames, arrays: arrayInputNames, texts: textInputs, single: controlInputs } = inputs;
  const controlName = (node: Directive) => controlNameIn(node, file);
  const { showChoice, checkDomain, binaryDomain } = createChoiceDomainHelpers({ report, at });
  const choiceOptions = createChoiceOptions({
    program, session, file, textInputs, controlLabel, constantControlValue, showChoice, brokenNote,
    generatedOptions: optionRows(program, session, inputs.dependent), at, report,
  });
  const { choice, arrayChoice } = createChoiceRenderers({
    program, textInputs, inputNames, arrayInputNames, toggleNames, choiceDomains, actionKeys: ACTION_KEYS,
    controlName, showError, brokenNote, controlLabel, choiceOptions, checkDomain, binaryDomain,
    toggleDomainError: TOGGLE_DOMAIN, applyProps, setControl, showChoice,
  });
  const input = createInputRenderer({
    program, textInputs, arrayInputNames, controlName, showError, brokenNote, applyProps,
    setControl, session, locale, controlInputs, sharedRanges, toggleNames, toggleRangeError: TOGGLE_RANGE,
    constantControlValue, disabledConditions, at, report, isVisible,
  });
  const checkboxCtx: CheckboxContext = {
    program, textInputs, actionKeys: ACTION_KEYS, controlName, showError, brokenNote, controlLabel,
    checkDomain, choiceDomains, binaryDomain, toggleDomainError: TOGGLE_DOMAIN, applyProps, sharedRanges,
    toggleNames, toggleRangeError: TOGGLE_RANGE, stringToggle, arrayInputNames, inputNames, at, report, restoreSource,
  };

  return {
    renderers: {
      actionKeys: ACTION_KEYS,
      handleAction: createActionHandler({
        actionKeys: ACTION_KEYS, controlName, showError, controlLabel, applyProps, session, boundSeeds: seeds, isChoice, applyGuard,
      }),
      validateControl: createControlValidators({ showError, controlLabel, controlName, actionKeys: ACTION_KEYS, input }),
      checkboxCtx,
      controlGroupCtx: { showError, controlLabel },
      choice,
      arrayChoice,
    },
    /** The condition of disabled=, for a control that has one. */
    disabledCheck: (node: Directive): WhenCheck | undefined => disabledConditions.checkOf(node),
    /** After the walk: a numeric control that comes later may narrow the range, and every option must still fit. */
    checkOptionRanges(controls: readonly Directive[]): void {
      for (const node of controls) {
        if (!isChoice(node) || !isRenderedControl(node)) continue;
        const name = controlName(node), range = sharedRanges.get(name);
        if (range && [...(choiceDomains.get(name) ?? [])].some(value => typeof value === 'number' && (
          (range.lo !== undefined && value < range.lo) || (range.hi !== undefined && value > range.hi)))) {
          showError(node, `${node.name} options must fit the range of numeric controls sharing its input`);
        }
      }
    },
  };
}

/** A checkbox switches a number between 0 and 1; a string input holds one of several texts (#603). */
function stringToggle(name: string): string {
  return `${name} is a string input; use :::radio or :::select for a choice`;
}

function applyGuard(node: Directive): { require: string; message: string } | undefined {
  const attrs = node.attributes;
  if (attrs?.require === undefined && attrs?.message === undefined) return undefined;
  return { require: attrs.require?.trim() ?? '', message: attrs.message?.trim() ?? '' };
}

/**
 * The action of a control. The expression goes on the same element as data-active-input, never on an option or its
 * label. Only the runtime evaluates it, when the reader acts.
 */
function applyProps(node: Directive): ReturnType<InputContext['applyProps']> {
  const expression = node.attributes?.apply?.trim();
  const guard = applyGuard(node);
  return expression ? { dataActiveApply: expression,
    ...(guard ? { dataActiveRequire: guard.require, dataActiveMessage: guard.message } : {}) } : {};
}

/**
 * A standalone control (::edit, ::slider, :::select) is its own paragraph, so it gets block spacing and a
 * line of its own in any host stylesheet; inline controls stay a bare label inside their sentence (#184).
 */
function setControl(node: Directive, label: Element): void {
  if (node.type === 'textDirective') node.data = { hName: label.tagName, hProperties: label.properties, hChildren: label.children };
  else node.data = { hName: 'p', hProperties: { className: ['active-control'] }, hChildren: [label] };
}
