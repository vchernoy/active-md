import { depthOf, type Missing, type Values } from './missing-values.js';
import { elementType, isArrayType, isShape, isUnknown, type Type } from './shapes.js';

/**
 * `v`, a value of type `type`, without what can be missing more than `depth` arrays and records deep in a part whose type is
 * unknown. Everything in the parts with a known type stays, however deep: a type is finite, while each step of a loop
 * could nest an unknown part deeper.
 */
export function cutUnknown(v: Missing, type: Type, depth: number, values: Values): Missing {
  if (depthOf(v) <= depth) return v;
  if (v.k === 'rec' && isShape(type)) {
    const typeOf = (name: string): Type => (isUnknown(type, name) ? 'unknown' : type.get(name) ?? 'unknown');
    return values.recordOf(new Map([...v.fields].map(([name, f]) => [name, cutUnknown(f, typeOf(name), depth, values)])));
  }
  if (v.k === 'arr' && isArrayType(type)) return values.arrayOf(cutUnknown(v.of, elementType(type), depth, values));
  return values.upTo(v, depth);
}
