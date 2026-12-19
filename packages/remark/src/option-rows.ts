import {
  MAX_ARRAY_INPUT_LENGTH, MAX_STRING_RESULT_BYTES, structuredInputsRead, utf8Bytes,
  type Program, type Session,
} from '@vchernoy/calc';
import type { ContainerDirective } from 'mdast-util-directive';

export type ChoiceOption = { value: number | string; label: string };

/** Per-document limits also bound the cost of repeating the same short template. */
export function optionRows(program: Program, session: Session, inputDependent: ReadonlySet<string>) {
  let controls = 0, count = 0, bytes = 0;
  return (node: ContainerDirective, strings: boolean): ChoiceOption[] | string => {
    if (++controls > 64) return 'too many controls with options= (limit 64)';
    const source = node.attributes?.options?.trim() ?? '';
    const shape = program.rowShapes?.get(source);
    if (!shape) return 'options= must name a constant array of records';
    const child = node.children[1];
    const syntax = 'options= needs exactly one ::option{value=row.field label=row.field} template without a bracket label';
    if (node.children.length !== 2 || child?.type !== 'leafDirective' || child.name !== 'option' || child.children.length) return syntax;
    const attrs = child.attributes ?? {};
    const value = attrs.value?.trim(), label = attrs.label?.trim();
    if (!value?.startsWith('row.') || !label?.startsWith('row.') || Object.keys(attrs).length !== 2) return syntax;
    const type = strings ? 'string' : 'number';
    if (shape.get(value.slice(4)) !== type) return `option value= must read a ${type} field of row`;
    if (shape.get(label.slice(4)) !== 'string') return 'option label= must read a string field of row';

    // Use the bounded row evaluator. Both fields are direct reads and no generated text is parsed as source.
    const rows = session.compileRows({ rows: source, cells: [value, label], displayColumns: 2 });
    if (rows.problems.length) return 'options: ' + rows.problems[0]!.diagnostic.message;
    if ([...rows.deps].some(name => inputDependent.has(name)) || structuredInputsRead(program, rows.deps).length)
      return 'options= must be constant and cannot depend on inputs';
    const result = rows.evaluate(MAX_ARRAY_INPUT_LENGTH + 1);
    if (result.end.kind === 'error') return 'options: ' + result.end.message;
    if (!result.count || result.count > MAX_ARRAY_INPUT_LENGTH) return `options= needs 1 to ${MAX_ARRAY_INPUT_LENGTH} records`;
    count += result.count;
    if (count > 2048) return 'too many generated options in this document (limit 2048)';

    const options: ChoiceOption[] = [];
    for (const [index, cells] of result.cells.entries()) {
      const v = cells[0]!, l = cells[1]!;
      if (v.kind === 'error') return `option ${index + 1} value: ${v.message}`;
      if (l.kind === 'error') return `option ${index + 1} label: ${l.message}`;
      if (typeof v.value !== type || l.kind !== 'string' || !l.value.trim() || l.value.includes('\0'))
        return `option ${index + 1} needs a ${type} value and a nonempty string label without NUL`;
      bytes += utf8Bytes(l.value) + (typeof v.value === 'string' ? utf8Bytes(v.value) : 0);
      if (bytes > MAX_STRING_RESULT_BYTES) return 'generated options exceed 256 KiB of text';
      options.push({ value: v.value, label: l.value });
    }
    return options;
  };
}
