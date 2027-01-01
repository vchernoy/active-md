import { arrayFunction, builtin } from './builtins.js';
import { checkCall, type Signatures } from './infer.js';
import { calleeName } from './internal-names.js';
import { moduleArguments } from './module-arguments.js';
import { whole } from './record-form.js';
import { resolveBuiltin } from './resolve-builtin.js';
import type { Report } from './resolve-report.js';
import type { Scope } from './resolve-scope.js';
import { ofType, typeOf, unresolved, type Resolve, type Resolved } from './resolved.js';
import { isShape, type Type } from './shapes.js';
import type { Expr } from './types.js';

type Call = Extract<Expr, { kind: 'call' }>;

/** A call: of a built-in, or of a function of the document or a module, checked against its signature (`sigs`). */
export function resolveCall(e: Call, sigs: Signatures, resolve: Resolve, scope: Scope, report: Report): Resolved {
  if (e.qualifier) {
    if (scope.isLocal(e.qualifier)) report.error(e.span, `"${e.qualifier}" is a local name here, not a module`);
  // A record local of the same name hides the function (#298); flattening removes it from later scope checks, so check here.
  } else if (scope.hidesFunction(e.fn, e.span)) report.error(e.span, `"${e.fn}" is a record here, not a function`);
  // A user function with the name of an array function, defined above, takes precedence (#376), also when it has an error (#675).
  if (arrayFunction(e.fn) ? sigs(e.fn) === undefined : builtin(e.fn)) return resolveBuiltin(e, resolve, report);
  return resolveUserCall(e, sigs, resolve, report);
}

/** A user function (#316): records and arrays (#406) pass as run-time values. */
function resolveUserCall(e: Call, sigs: Signatures, resolve: Resolve, report: Report): Resolved {
  const { args, expr } = moduleArguments<Type>(e, arg => {
    const r = resolve(arg);
    return { t: typeOf(r), e: whole(r) };
  }, t => isShape(t) ? t : undefined, report.error);
  const sig = sigs(e.fn);
  // A function with an error, or a wrong number of arguments: other checks report it.
  if (!sig || sig.params.length !== args.length) return { t: 'unknown', expr };
  // `[]` fits an array of any element type, so it is checked as one (#507).
  const { result, problems } = checkCall(calleeName(e), sig, args.map(a => a.t), e.authored?.hidden);
  for (const p of problems) report.error(p.index === undefined ? e.span : e.args[e.moduleKeys ? 0 : p.index]!.span, p.message);
  if (problems.length) return unresolved(e.span);
  // A result's fields are counted only where they become names (`tooManyFields`): reading one stays cheap.
  return ofType(result, expr, e.span);
}
