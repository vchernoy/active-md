import type { ControlContext } from './control-context.js';
import type { Directive, Session } from './directive-context.js';

/** Existing control/action helpers and seed restrictions are shared with document traversal (#775). */
export type ActionContext = Pick<ControlContext,
  'actionKeys' | 'controlName' | 'showError' | 'controlLabel' | 'applyProps'> & {
  session: Session;
  boundSeeds: ReadonlySet<string>;
  isChoice: (node: Directive) => boolean;
  applyGuard: (node: Directive) => { require: string; message: string } | undefined;
};

/** True continues ordinary control rendering; undefined means an error or button already handled it. */
export function createActionHandler(ctx: ActionContext): (
  node: Directive, attrs: Record<string, string | null | undefined>
) => true | undefined {
  const { actionKeys, controlName, showError, controlLabel, applyProps, session, boundSeeds,
    isChoice, applyGuard } = ctx;
  let applyBindings = 0;

  return function handleAction(node: Directive, attrs: Record<string, string | null | undefined>): true | undefined {
    const button = node.type === 'leafDirective' && node.name === 'button';
    const control = isChoice(node) || (node.type !== 'containerDirective' && ['edit', 'slider', 'checkbox'].includes(node.name));
    if (button || (actionKeys.some(key => attrs[key] !== undefined) && (control || node.name === 'input'))) {
      const fail = (message: string) => { showError(node, message); node.children = []; return undefined; };
      if (node.name === 'input') return fail('apply needs :edit or :slider instead of :input');
      if (button && Object.keys(attrs).some(key => !actionKeys.includes(key))) return fail('button accepts only apply=, require= and message=');
      const expression = attrs.apply?.trim();
      if (!expression) return fail(`${node.name} needs apply= with a Calc record expression`);
      if (++applyBindings > 256) return fail('too many apply bindings (limit 256)');
      const problem = session.checkApply(expression, button ? undefined : controlName(node), boundSeeds, applyGuard(node));
      if (problem) return fail(`apply: ${problem}`);
      if (button) {
        const title = controlLabel(node).trim();
        if (!title) return fail('button needs a nonempty bracket label');
        node.children = [];
        node.data = { hName: 'button', hProperties: { type: 'button', disabled: true, className: ['active-apply'], ...applyProps(node) },
          hChildren: [{ type: 'text', value: title }] };
        return undefined;
      }
    }
    return true;
  };
}
