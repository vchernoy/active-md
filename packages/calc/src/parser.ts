/** Parses the calc blocks of a document, in document order, into one program. Each step is a module of its own. */
import { checkAssertion } from './assertion-check.js';
import { defineStatements } from './define-statements.js';
import { blockLines, parseDocument, type SourceBlock } from './document-parser.js';
import { Budget } from './evaluate.js';
import { checkLengths } from './lengths.js';
import { withGlueHint } from './line-continuation.js';
import { spanKey } from './local-uses.js';
import { keepAnalysis, mentionsNone, MissingAnalysis } from './missing.js';
import { resolveStatements } from './resolve-statements.js';
import { simplifyProgram } from './simplify.js';
import type { Statement, StatementOf } from './statement.js';
import { DEFAULT_LIMITS, type ArrayNormalizer, type Diagnostic, type Limits, type Program, type Span } from './types.js';

export { parseExpression, parseRowExpression, type RowType } from './host-expressions.js';

/**
 * Parse calc blocks, in document order, into one program.
 * Rules: each name is defined once; an expression may use only names defined above it.
 *
 * `line` (optional): the document line where a block's text starts, so an error inside a function
 * names the document line of its call (#286), as every line in a message is one (#772). Without it, lines count from
 * 1 in each block, and a message about another block names that block.
 * `module` (optional): the name of the host's module that the block holds; a message about the document names it instead of a line (#783).
 * `bindings`: the host's rules for the array inputs that it binds to a selection control.
 * `locale`: what `text` prints numbers with (#551), here and in every expression later compiled against the program;
 * give the one the host formats values with. Without it, en-US, never the environment's.
 */
export function parse(blocks: readonly SourceBlock[], limits: Limits = DEFAULT_LIMITS, bindings?: ReadonlyMap<string, ArrayNormalizer>, locale?: string): Program {
  const given = locale !== undefined ? { locale } : {};
  const rejected = (message: string, found: readonly Diagnostic[] = []): Program => ({ definitions: [], inputs: [], names: new Map(), broken: new Map(),
    diagnostics: [...found, { severity: 'error', message, span: startOf(blocks) }], ...given });
  const length = blocks.reduce((n, b) => n + b.text.length, 0);
  if (length > limits.maxSourceLength) return rejected(`calc source is too long (${length} characters, limit ${limits.maxSourceLength})`);

  const lines = blockLines(blocks);
  const source = parseDocument(blocks, limits, locale);
  const resolved = resolveStatements(source.statements, lines);
  const { statements, untyped } = resolved;
  const early = [...source.diagnostics, ...resolved.diagnostics];
  const count = countDefinitions(source.statements, statements);
  if (count > limits.maxDefinitions) return rejected(`too many definitions (${count}, limit ${limits.maxDefinitions})`, early);

  // Without a `none` in the text, nothing can be missing (#547).
  const missing = blocks.some(b => mentionsNone(b.text)) ? new MissingAnalysis(source.modules) : undefined;
  const defined = defineStatements(statements, { limits, lines, modules: source.modules, bindings, missing });
  const assertions = statements.filter((s): s is StatementOf<'assert'> => s.kind === 'assert').map(s => s.span);
  const program = simplifyProgram({
    ...defined.program, ...given,
    ...(source.calculators.size ? { moduleCalls: source.calculators } : {}), ...(untyped.size ? { untyped } : {}), ...(assertions.length ? { assertions } : {}),
    ...(missing ? { optional: new Set([...missing.names.keys()].filter(name => !/[@:]/.test(name))) } : {}),
    diagnostics: withoutRepeats([...early, ...defined.diagnostics]).map(d => withGlueHint(d, source.glues)),
  }, new Budget(DEFAULT_LIMITS.maxSteps, undefined, true));
  if (missing) keepAnalysis(program, missing);
  // Index checks from the length analysis (CALC-NESTED "Checks"): diagnostics only, evaluation is unchanged.
  const diagnostics = program.diagnostics as Diagnostic[];
  diagnostics.push(...checkLengths(program));
  for (const a of defined.assertions) diagnostics.push(...checkAssertion(program, a, limits));
  return program;
}

/** Where a message about the whole source is. */
const startOf = (blocks: readonly SourceBlock[]): Span => ({ block: blocks[0]?.id ?? '', start: 0, end: 0, line: 1, column: 1 });

/** Every definition counts, with those inside a module's functions as parsed, and those inside record and array inputs as resolved. */
const countDefinitions = (parsed: readonly Statement[], resolved: readonly Statement[]): number =>
  parsed.reduce((n, s) => n + (s.kind === 'function' ? s.memberCount ?? 0 : 0), 0)
  + resolved.reduce((n, s) => n + 1 + (s.kind === 'input' ? s.template?.definitionCount ?? 0 : 0), 0);

/** The names of one destructuring (#357) share their source expression: its problem is reported once. */
function withoutRepeats(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  const reported = new Set<string>();
  return diagnostics.filter(d => {
    const key = JSON.stringify([d.severity, d.message, d.span ? spanKey(d.span) : '']);
    if (reported.has(key)) return false;
    reported.add(key);
    return true;
  });
}
