import type { Parent } from 'mdast';
import type { Directive, ShowErrorFn } from './directive-context.js';
import { renderGrid, renderMeter, renderShape, type VisualContext } from './visual-directives.js';
import { renderNumberline, type NumberlineContext } from './numberline-directives.js';
import { SHAPE_ARGS, type ShapeKind } from './visuals.js';
import { renderPie, type PieContext } from './pie-directives.js';
import { renderBars, type BarsContext } from './bar-directives.js';
import { renderTable, type TableContext } from './table-directives.js';
import { renderLine, type LineContext } from './line-directives.js';
import { renderFlow, type FlowContext } from './flow-directives.js';
import { renderControlGroup, type ControlGroupContext } from './control-group-directives.js';
import { handleCheckbox, type CheckboxContext } from './checkbox-directives.js';
import { renderValue, type ValueContext } from './value-directives.js';
import { renderContainer, type ContainerContext } from './container-directives.js';
import type { createChoiceRenderers } from './choice-directives.js';
import type { createControlValidators } from './control-validation.js';
import type { createActionHandler } from './action-directives.js';
import type { createWhenRenderer } from './when-directives.js';
import type { createDirectiveRecovery } from './directive-recovery.js';

/** Prepared family contexts and traversal callbacks retain document-owned identity and order (#775). */
export type DirectiveRendererContext = {
  quizNodes: { has(node: Directive): boolean } | undefined;
  isChoice: (node: Directive) => boolean;
  actionKeys: readonly string[];
  showError: ShowErrorFn;
  handleAction: ReturnType<typeof createActionHandler>;
  renderWhen: ReturnType<typeof createWhenRenderer>;
  visualCtx: VisualContext;
  numberlineCtx: NumberlineContext;
  pieCtx: PieContext;
  barsCtx: BarsContext;
  tableCtx: TableContext;
  lineCtx: LineContext;
  flowCtx: FlowContext;
  controlGroupCtx: ControlGroupContext;
  checkboxCtx: CheckboxContext;
  choice: ReturnType<typeof createChoiceRenderers>['choice'];
  arrayChoice: ReturnType<typeof createChoiceRenderers>['arrayChoice'];
  validateControl: ReturnType<typeof createControlValidators>;
  valueCtx: ValueContext;
  containerCtx: ContainerContext;
  recoverDirective: ReturnType<typeof createDirectiveRecovery>['recoverDirective'];
};

export function createDirectiveRenderer(ctx: DirectiveRendererContext) {
  const { quizNodes, isChoice, actionKeys, showError, handleAction, renderWhen, visualCtx, numberlineCtx,
    pieCtx, barsCtx, tableCtx, lineCtx, flowCtx, controlGroupCtx, checkboxCtx, choice, arrayChoice,
    validateControl, valueCtx, containerCtx, recoverDirective } = ctx;
  const CALLOUTS = containerCtx.titles;
  return function directive(node: Directive, parent: Parent, index: number): number | undefined {
    if (quizNodes?.has(node)) return undefined;
    const attrs = node.attributes ?? {};
    if (node.type === 'containerDirective' && isChoice(node)) {
      for (const option of node.children) {
        if (option.type === 'leafDirective' && option.name === 'option' && actionKeys.some(key => option.attributes?.[key] !== undefined)) {
          showError(node, `put apply= and its guard on :::${node.name}, not on ::option`, option);
          node.children = [];
          return undefined;
        }
      }
    }
    if (!handleAction(node, attrs)) return undefined;
    if (node.type === 'containerDirective' && node.name === 'when') { renderWhen(node, parent); return undefined; }
    if (node.type === 'containerDirective' && node.name === 'pie') { renderPie(node, pieCtx); return undefined; }
    if (node.type === 'containerDirective' && node.name === 'bars') { renderBars(node, barsCtx); return undefined; }
    if (node.type === 'containerDirective' && node.name === 'table') { renderTable(node, tableCtx); return undefined; }
    if (node.type === 'containerDirective' && node.name === 'line') { renderLine(node, lineCtx); return undefined; }
    if (node.type === 'containerDirective' && node.name === 'flow') { renderFlow(node, flowCtx); return undefined; }
    if (node.type === 'containerDirective' && node.name === 'numberline') { renderNumberline(node, numberlineCtx); return undefined; }
    if ((node.type === 'leafDirective' || node.type === 'textDirective') && node.name === 'meter') { renderMeter(node, visualCtx); return undefined; }
    if (node.type === 'leafDirective' && node.name === 'grid') { renderGrid(node, visualCtx); return undefined; }
    if (node.type === 'leafDirective' && Object.hasOwn(SHAPE_ARGS, node.name)) { renderShape(node, node.name as ShapeKind, visualCtx); return undefined; }
    if (node.type === 'containerDirective' && (node.name === 'checkboxes' || node.name === 'controls')) { renderControlGroup(node, controlGroupCtx); return undefined; }
    if (node.type !== 'containerDirective' && node.name === 'checkbox') return handleCheckbox(node, parent, index, checkboxCtx);
    if (node.type === 'containerDirective' && node.name === 'checkbox') { arrayChoice(node); return undefined; }
    if (node.type === 'containerDirective' && isChoice(node)) { choice(node); return undefined; }
    if (node.type === 'textDirective' && node.name === 'input') { validateControl.legacyInput(node, attrs); return undefined; }
    if ((node.type === 'textDirective' || node.type === 'leafDirective') && (node.name === 'edit' || node.name === 'slider')) {
      validateControl.editOrSlider(node, attrs);
      return undefined;
    }
    if (node.type === 'textDirective' && node.name === 'value') { renderValue(node, attrs, valueCtx); return undefined; }
    if (node.type === 'textDirective' && node.name === 'mark') {
      const colors = ['red', 'green', 'blue', 'orange', 'purple', 'gray'];
      if (Object.keys(attrs).some(key => key !== 'color')) showError(node, 'mark accepts only the color attribute');
      else if (!attrs.color || !colors.includes(attrs.color)) showError(node, 'mark color must be red, green, blue, orange, purple or gray');
      else node.data = { hName: 'span', hProperties: { className: ['active-mark', `active-mark-${attrs.color}`] } };
      return undefined;
    }
    if (node.type === 'containerDirective' && (Object.hasOwn(CALLOUTS, node.name) || node.name === 'details')) {
      renderContainer(node, containerCtx);
      return undefined;
    }
    return recoverDirective(node, parent, index);
  };
}
