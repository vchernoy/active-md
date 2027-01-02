import { depthOf, type Missing, type Values } from './missing-values.js';
import { elementType, isArrayType, isShape, isUnknown, type Type } from './shapes.js';

/**
 * Takes out of a value of a given type what can be missing more than `depth` arrays and records deep in a part whose type
 * is unknown. Everything in the parts with a known type stays, however deep: a type is finite, while each step of a loop
 * could nest an unknown part deeper. Values and types can share their parts, so each pair of them is looked at once.
 */
export function unknownCutter(depth: number, values: Values): (v: Missing, type: Type) => Missing {
  const done = new Map<Missing, Map<Type, Missing>>();
  const cut = (v: Missing, type: Type): Missing => {
    if (depthOf(v) <= depth) return v;
    if (!done.has(v)) done.set(v, new Map());
    const results = done.get(v)!;
    let result = results.get(type);
    if (!result) results.set(type, result = cutParts(v, type) ?? values.upTo(v, depth));
    return result;
  };
  /** The value with its parts cut, if its type says what they are. */
  const cutParts = (v: Missing, type: Type): Missing | undefined => {
    if (v.k === 'rec' && isShape(type)) {
      const typeOf = (name: string): Type => (isUnknown(type, name) ? 'unknown' : type.get(name) ?? 'unknown');
      return values.recordOf(new Map([...v.fields].map(([name, f]) => [name, cut(f, typeOf(name))])));
    }
    return v.k === 'arr' && isArrayType(type) ? values.arrayOf(cut(v.of, elementType(type))) : undefined;
  };
  return cut;
}
