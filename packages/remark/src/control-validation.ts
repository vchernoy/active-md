import { parseFormat, type Format } from '@vchernoy/calc';
import type { ControlContext } from './control-context.js';
import type { Directive as ControlDirective } from './directive-context.js';
import type { createInputRenderer } from './input-directives.js';

/** Shared helpers and the original document-scoped input renderer (#775). */
export type ControlValidationContext = Pick<ControlContext,
  'showError' | 'controlLabel' | 'controlName' | 'actionKeys'> & {
  input: ReturnType<typeof createInputRenderer>;
};

export function createControlValidators(ctx: ControlValidationContext) {
  const { showError, controlLabel, controlName, actionKeys, input } = ctx;

  function legacyInput(node: ControlDirective, attrs: Record<string, string | null | undefined>): void {
    // Legacy :input (#144): format= formats a slider's readout, as on :slider; a number box keeps its plain field.
    const spec = attrs.format;
    if (spec !== undefined && (attrs.widget ?? 'number') === 'number') showError(node, 'format on :input formats a slider\'s number (widget=slider); for a formatted number box use :edit{input=… format=…}');
    else if (spec !== undefined && typeof parseFormat(spec ?? undefined) === 'string') showError(node, parseFormat(spec ?? undefined) as string);
    else input(node, attrs);
  }

  function editOrSlider(node: ControlDirective, attrs: Record<string, string | null | undefined>): void {
    if (!attrs.input?.trim()) showError(node, `${node.name} needs input= naming a declared calc input`);
    else if (attrs.range !== undefined) showError(node, `${node.name} has no range attribute; give the range in calc, such as input n = 2 in 1..10, or narrow it with min= and max=`);
    else if (Object.keys(attrs).some(key => !['input', 'min', 'max', 'step', 'format', 'disabled', ...actionKeys, ...(node.name === 'slider' ? ['output'] : ['prefix', 'suffix', 'help'])].includes(key)))
      showError(node, node.name === 'slider'
        ? 'slider accepts only input, min, max, step, output, format, disabled, apply, require and message; labels go in brackets and defaults in calc'
        : 'edit accepts only input, min, max, step, format, prefix, suffix, help, disabled, apply, require and message; labels go in brackets and defaults in calc');
    else if (attrs.output !== undefined && attrs.output !== 'none') showError(node, `unknown output "${attrs.output ?? ''}" (use output=none to hide the slider's number)`);
    else if (attrs.output === 'none' && attrs.format !== undefined) showError(node, 'format has no effect with output=none; show the number with :value[…]{format=…} instead');
    else if (attrs.format !== undefined && typeof parseFormat(attrs.format ?? undefined) === 'string') showError(node, parseFormat(attrs.format ?? undefined) as string);
    else if (node.name === 'edit' && attrs.format !== undefined && !['int', 'fixed'].includes((parseFormat(attrs.format ?? undefined) as Format).kind))
      showError(node, `edit shows typed numbers as format=int or format=fixed:N, not "${attrs.format ?? ''}"`);
    else {
      const label = controlLabel(node).trim();
      input(node, { ...attrs, widget: node.name === 'slider' ? 'slider' : 'number' }, label || controlName(node),
        node.type === 'leafDirective' ? label || undefined : undefined);
    }
  }

  return { legacyInput, editOrSlider };
}
