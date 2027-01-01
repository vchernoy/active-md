/** Reads the loops: `for x in xs do e` (#376), and `fold`/`scan` with a state (#451). Each can take records apart with a pattern (#809). */
import type { ExprParser } from './expression-parser.js';
import { PLACEHOLDER, placeholder, UNREAD } from './internal-names.js';
import type { Token } from './lexer.js';
import { checkName, join, ParseError } from './parse-error.js';
import { bindsName, patternDefinitions, type RecordPattern } from './patterns.js';
import { isOp, isWord } from './token-cursor.js';
import type { Expr, LocalDefinition, Span } from './types.js';

const SKIP_HERE = 'if needs else here; an element can be skipped only by the result of the for body';
/**
 * Reject a skip (an `if` with no else in a `for` body, #396) anywhere but the body's result: the
 * body itself, a block's result, or the else-branch of an `if` that is itself the result. Nothing
 * else can leave the element out, since the value would be used.
 */
function checkSkips(e: Expr, tail: boolean): void {
  switch (e.kind) {
    case 'skip': if (!tail) throw new ParseError(SKIP_HERE, e.span); return;
    case 'if': {
      const last = e.args.length - 1;
      if (!tail && e.args[last]!.kind === 'skip') throw new ParseError(SKIP_HERE, e.span);
      e.args.forEach((a, i) => checkSkips(a, tail && i === last));
      return;
    }
    case 'block': for (const d of e.defs) checkSkips(d.expr, false); checkSkips(e.result, tail); return;
    // A nested for checked its own body; only its source and filter belong to this one.
    case 'for': checkSkips(e.source, false); if (e.filter) checkSkips(e.filter, false); return;
    // A loop's body is read with skipping off (#451); its initial value and source belong to this one.
    case 'loop': checkSkips(e.init, false); checkSkips(e.over, false); return;
    case 'str': case 'num': case 'none': case 'ref': case 'arrayRef': return;
    case 'coalesce': checkSkips(e.left, false); checkSkips(e.right, false); return;
    case 'neg': case 'not': checkSkips(e.arg, false); return;
    case 'bin': checkSkips(e.left, false); checkSkips(e.right, false); return;
    case 'call': for (const a of e.args) checkSkips(a, false); return;
    case 'record': for (const f of e.fields) checkSkips(f.expr, false); return;
    case 'field': checkSkips(e.of, false); return;
    case 'index': checkSkips(e.of, false); checkSkips(e.index, false); return;
    case 'with': checkSkips(e.base, false); checkSkips(e.rec, false); return;
    case 'array': for (const item of e.items) checkSkips(item, false); return;
  }
}

/** A name that a loop gives a value in each step, or the record pattern that takes that value apart; its names are then locals of the body (#809). */
type Binder = { value: string; span: Span; pattern?: RecordPattern };

/** The binder after `keyword`. A pattern or `_` (#818) is a hidden name. `usage`: the whole loop, as messages show it. */
function readBinder(p: ExprParser, role: 'item' | 'state', keyword: string, usage: string): Binder {
  if (isOp(p.peek(), '{')) {
    const pattern = p.recordPattern();
    // `fold { t: _ } = …` binds nothing the steps could read, like `fold _ = …` (#843).
    if (role === 'state' && !bindsName(pattern)) throw new ParseError(`the state is read by each step, so it needs a name: ${usage}`, join(pattern.open, pattern.close));
    return { value: `${UNREAD}${role}${p.pos}`, span: join(pattern.open, pattern.close), pattern };
  }
  p.rejectArrayPattern();
  const t = p.next();
  if (t.t !== 'name') throw new ParseError(`expected a name or a pattern { … } after "${keyword}": ${usage}`, t.span);
  if (t.value === PLACEHOLDER) {
    if (role === 'state') throw new ParseError(`the state is read by each step, so it needs a name: ${usage}`, t.span);
    return { value: placeholder(t.span), span: t.span }; // `for _ in A` (#818): the element is not read.
  }
  checkName(t.value, t.span);
  return t;
}
const shown = (b: Binder): string => b.pattern ? '{ … }' : b.value;
/** The names of a binder that the author wrote. */
function namesOf(b: Binder): { name: string; nameSpan: Span }[] {
  return b.pattern ? patternDefinitions(b.pattern, { kind: 'num', value: 0, span: b.span }, b.span, of => of) : [{ name: b.value, nameSpan: b.span }];
}
/** The locals that the pattern of a binder defines, read from its hidden name. */
function localsOf(p: ExprParser, b: Binder, binder: 'for' | 'fold' | 'scan'): LocalDefinition[] {
  if (!b.pattern) return [];
  return patternDefinitions(b.pattern, { kind: 'ref', name: b.value, span: b.span }, b.span, (of, f) => p.fieldOf(of, f)).map(d => ({ ...d, binder }));
}

/** The next word of a loop, on this line or the next. */
function expectWord(p: ExprParser, word: string, message: string): void {
  p.continueIf(n => isWord(n, word));
  const t = p.next();
  if (!isWord(t, word)) throw new ParseError(message, t.span);
}

/**
 * `for x in A do E`, `for x in A { … }`, `for x in A if C then E` (#376, #396); `for` has been read. The body extends to
 * the end of the expression, like an else-branch.
 */
export function parseFor(p: ExprParser, start: Token, depth: number): Expr {
  p.continueLine();
  // `for { x, y } in A …` (#809): the element is a hidden name, and the pattern's names are locals
  // of the filter and the body.
  const element = readBinder(p, 'item', 'for', 'for x in array do expression');
  const x = shown(element);
  expectWord(p, 'in', `expected "in" after "for ${x}": for ${x} in array do expression`);
  const source = p.expr(0, depth + 1);
  const { doFilter, ...read } = readForBody(p, x, depth);
  let { body, filter } = read;
  if (doFilter && isWord(p.peek(), 'else'))
    throw new ParseError('"else" doesn\'t follow "if … do"; write if condition then a else b', p.peek().span);
  checkSkips(body, true);
  if (filter) checkSkips(filter, false);
  checkSkips(source, false);
  if (element.pattern) {
    // The filter and the body each start with the pattern's names, read from the element. A body
    // that ends in `if` without `else` still leaves the element out: it is the block's result.
    body = p.withLocals(localsOf(p, element, 'for'), body);
    if (filter) filter = p.withLocals(localsOf(p, element, 'for'), filter);
  }
  return p.node({ kind: 'for', name: element.value, nameSpan: element.span, source, ...(filter ? { filter } : {}), body, span: join(start.span, body.span), ...(doFilter ? { doFilter } : {}) }, source, ...(filter ? [filter] : []), body);
}

/** What follows the source of a `for` over `x`. `filter`: the condition of the 0.23.0 form `if c do e`, with its `do` at `doFilter`. */
function readForBody(p: ExprParser, x: string, depth: number): { body: Expr; filter?: Expr; doFilter?: Span } {
  // The body follows "do", or starts right away with "{", "if" or "for" (#396): none of them can
  // continue an expression. A "{" right after "}" would be two blocks in a row, so it needs "do".
  const opens = (n: Token): boolean => isWord(n, 'do') || isWord(n, 'if') || isWord(n, 'for') || (isOp(n, '{') && !isOp(p.prev(), '}'));
  const body = (): Expr => p.body(true, () => p.expr(0, depth + 1));
  p.continueIf(opens);
  const next = p.peek();
  if (isWord(next, 'do')) p.next();
  else if (isWord(next, 'if')) {
    // `for x in a if c do e` is the 0.23.0 filter; `for x in a if c then e` is a body (#396). The
    // condition is read once either way: reading it again would double the work at every nested
    // level (#397 review). The call form `if(c, a, b)` is an ordinary body.
    const before = p.pos;
    const token = p.next();
    if (p.ifCall()) p.pos = before;
    else {
      const cond = p.expr(0, depth + 1);
      p.continueIf(n => isWord(n, 'do') || isWord(n, 'then'));
      if (!isWord(p.peek(), 'do')) return { body: p.body(true, () => p.ifThenElse(token, depth + 1, cond)) };
      const doFilter = p.next().span;
      return { filter: cond, doFilter, body: body() };
    }
  } else if (!opens(next)) {
    throw new ParseError(isOp(next, '{')
      ? `expected "do": "{" right after "}" needs it, for ${x} in array do { … }`
      : `expected "do": for ${x} in array do expression, or for ${x} in array { … }`, next.span);
  }
  return { body: body() };
}

/** After `fold` or `scan`: true when a name or a pattern and `=` follow, so that both words stay ordinary names elsewhere (#451, #809). An array pattern gets its hint (#844). */
export function startsLoop(p: ExprParser): boolean {
  const equals = (last: number): boolean => last >= 0 && isOp(p.at(last + 1), '=');
  return equals(p.peek().t === 'name' ? p.pos : -1) || equals(p.patternEnd()) || equals(p.arrayPatternEnd());
}

/**
 * `fold state = init for name in source do body` and `scan …` (#451); the keyword has been read
 * and is followed by `name =`. The body extends to the end of the expression, like a `for` body.
 */
export function parseLoop(p: ExprParser, start: Token, mode: 'fold' | 'scan', depth: number): Expr {
  const state = readBinder(p, 'state', mode, `${mode} s = initial for x in array do step`);
  const s = shown(state);
  p.next(); // "="
  const init = p.expr(0, depth + 1);
  expectWord(p, 'for', `expected "for" after the initial value: ${mode} ${s} = initial for x in array do step`);
  p.continueLine();
  const element = readBinder(p, 'item', 'for', `${mode} ${s} = initial for x in array do step`);
  const x = shown(element);
  // No name may be both state and element.
  const states = new Set(namesOf(state).map(d => d.name));
  for (const d of namesOf(element)) if (states.has(d.name))
    throw new ParseError(`the state and the element need different names${state.pattern || element.pattern ? `; "${d.name}" is in both` : ''}: ${mode} ${s} = initial for x in array do step`, d.nameSpan);
  expectWord(p, 'in', `expected "in" after "for ${x}": ${mode} ${s} = initial for ${x} in array do step`);
  const over = p.expr(0, depth + 1);
  expectWord(p, 'do', `expected "do" before the step: ${mode} ${s} = initial for ${x} in array do step`);
  // Every element gives a state, so an if in the body needs its else, even inside a for body (#451).
  let body = p.body(false, () => p.expr(0, depth + 1));
  checkSkips(init, false);
  checkSkips(over, false);
  const locals = [...localsOf(p, state, mode), ...localsOf(p, element, mode)];
  if (locals.length) body = p.withLocals(locals, body);
  return p.node({ kind: 'loop', mode, state: state.value, stateSpan: state.span, init, name: element.value, nameSpan: element.span, over, body, span: join(start.span, body.span) }, init, over, body);
}
