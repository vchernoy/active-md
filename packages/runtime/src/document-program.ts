import { parse, type Limits, type Program } from '@vchernoy/calc';
import { normalizeSelection } from '@vchernoy/remark-active/selection';

/** Read the calc sources the renderer left on the document root. Anything malformed means "no calc". */
function readBlocks(doc: HTMLElement): { id: string; text: string; line?: number; module?: string }[] {
  try {
    const raw: unknown = JSON.parse(doc.dataset.activeCalc ?? '[]');
    if (!Array.isArray(raw)) return [];
    const lines = blockLines(doc);
    return raw.filter((t): t is string => typeof t === 'string').map((text, i) => {
      const line = lines[i];
      // Only a host's module has line 1: a block of the document starts below its opening fence. Its errors name the module (#783).
      const module = line === 1 ? /^module ([^\s{]+) \{\n/.exec(text)?.[1] : undefined;
      return { id: `calc-${i + 1}`, text, ...(Number.isSafeInteger(line) && (line as number) >= 1 ? { line: line as number } : {}), ...(module ? { module } : {}) };
    });
  } catch {
    return [];
  }
}

/** Each block's first document line (`data-active-calc-lines`, #286), so errors in functions name the renderer's lines. Optional. */
function blockLines(doc: HTMLElement): unknown[] {
  try {
    const lines: unknown = JSON.parse(doc.dataset.activeCalcLines ?? '[]');
    return Array.isArray(lines) ? lines : [];
  } catch {
    return [];
  }
}

export function findDoc(root: HTMLElement): HTMLElement {
  const doc = root.matches('.active-doc') ? root : root.querySelector<HTMLElement>('.active-doc');
  if (!doc) throw new Error('active-md: no .active-doc element to mount');
  return doc;
}

/** The calc program of a rendered document, with the bindings its checkbox groups and multiple selects need. */
export function readDocumentProgram(doc: HTMLElement, options: { locale?: string; limits?: Limits }): { blocks: { id: string; text: string }[]; program: Program } {
  const blocks = readBlocks(doc);
  const bindings = new Map<string, typeof normalizeSelection>();
  for (const name of doc.dataset.activeSelections?.split(' ') ?? []) bindings.set(name, normalizeSelection);
  // Also support markup rendered before the root carried selection names.
  for (const el of doc.querySelectorAll<HTMLElement>('fieldset.active-input-checkbox[data-active-input], select[multiple][data-active-input]')) {
    bindings.set(el.dataset.activeInput!, normalizeSelection);
  }
  return { blocks, program: parse(blocks, options.limits, bindings, options.locale) };
}
