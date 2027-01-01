/**
 * Reads the calc blocks of a document into statements. A statement continues across a newline for as long as the next
 * token can continue it (#361); a newline or `;` ends it only where nothing can follow. Errors are per statement: after
 * one, reading resumes at the next newline or `;` outside braces.
 */
import { createDeclarations, type Declarations } from './declarations.js';
import { ExprParser } from './expression-parser.js';
import { gluesOf, type Glue } from './line-continuation.js';
import { tokenize } from './lexer.js';
import type { BlockLines } from './line-names.js';
import { parseModule } from './module-syntax.js';
import { ParseError } from './parse-error.js';
import type { Statement } from './statement.js';
import { parseStatement } from './statement-parser.js';
import { recover } from './statement-recovery.js';
import { isWord } from './token-cursor.js';
import type { Diagnostic, Limits, ModuleCalls } from './types.js';

/** `line`: the document line where the text starts. `module`: the host's module that the block holds (#783). */
export type SourceBlock = { readonly id: string; readonly text: string; readonly line?: number; readonly module?: string };

type ParsedDocument = {
  readonly statements: readonly Statement[];
  /** The errors of the statements that define no name; the others are `broken` statements. */
  readonly diagnostics: readonly Diagnostic[];
  readonly glues: readonly Glue[];
  readonly calculators: ModuleCalls;
  readonly modules: readonly string[];
};

const firstLine = (b: SourceBlock): number | undefined => Number.isSafeInteger(b.line) && b.line! >= 1 ? b.line : undefined;

/** Where the blocks start in the document, for the lines that messages name (#772). */
export function blockLines(blocks: readonly SourceBlock[]): BlockLines {
  const modules = new Map<string, string>(blocks.flatMap(b => b.module ? [[b.id, b.module] as const] : []));
  return Object.assign(
    new Map(blocks.flatMap(b => { const line = firstLine(b); return line === undefined ? [] : [[b.id, line] as const]; })),
    modules.size ? { modules } : {},
  );
}

export function parseDocument(blocks: readonly SourceBlock[], limits: Limits, locale: string | undefined): ParsedDocument {
  const scope = createDeclarations();
  const parsed = blocks.map(b => readBlock(b, scope, limits, locale));
  return { statements: parsed.flatMap(b => b.statements), diagnostics: parsed.flatMap(b => b.diagnostics), glues: parsed.flatMap(b => b.glues), calculators: scope.calculators, modules: scope.modules };
}

function readBlock(block: SourceBlock, scope: Declarations, limits: Limits, locale: string | undefined): Omit<ParsedDocument, 'calculators' | 'modules'> {
  const line = firstLine(block) ?? 1;
  const p = new ExprParser(tokenize(block.id, block.text), { maxDepth: limits.maxDepth, firstLine: line, calculators: scope.calculators, locale, module: block.module });
  const statements: Statement[] = [], diagnostics: Diagnostic[] = [], glues: Glue[] = [];
  for (;;) {
    while (p.peek().t === 'nl' || p.peek().t === 'sep') p.next();
    if (p.peek().t === 'eof') break;
    const begin = p.pos, glued = p.glued.length;
    let read: readonly Statement[];
    try { read = parseNext(p, scope); }
    catch (e) {
      if (!(e instanceof ParseError)) throw e;
      read = recover(p, begin, e);
      if (!read.length) diagnostics.push({ severity: 'error', message: e.message, span: e.span });
    }
    for (const s of read) {
      scope.declare(s.name, s.kind === 'function' || (s.kind === 'broken' && s.function === true));
      statements.push(s);
    }
    glues.push(...gluesOf(p, p.glued.slice(glued), p.pos, block.id, line));
  }
  return { statements, diagnostics, glues };
}

/** The next statement or module, as the definitions it makes. */
function parseNext(p: ExprParser, scope: Declarations): readonly Statement[] {
  if (isWord(p.peek(), 'module') && p.at(p.pos + 1).t === 'name') return parseModule(p, scope);
  const parsed = parseStatement(p, scope.names);
  const read = Array.isArray(parsed) ? parsed : [parsed];
  for (const s of read) if (scope.isModule(s.name)) throw new ParseError(`"${s.name}" is already a module`, s.nameSpan);
  return read;
}
