const SETTING = 'active-md.playground.auto-indent.v1';

export interface EnterEdit {
  text: string;
  replaceStart?: number;
  replaceEnd?: number;
  caretOffset?: number;
}

/**
 * Text for Enter in a textarea (which normalizes line endings to LF).
 * Only inherit the whitespace before the selection, never characters after it.
 * Without indentation, leave Enter to the browser.
 */
export function indentedNewline(text: string, start: number): string | undefined {
  const lineStart = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
  const indent = /^[ \t]*/.exec(text.slice(lineStart, start))![0];
  return indent ? '\n' + indent : undefined;
}

/** Return the lowercased first word of the enclosing fenced code block, or undefined outside fences.
 *  Opening/closing fence lines themselves return undefined so they use plain inherited indent. */
export function fenceLanguageAt(text: string, lineStart: number): string | undefined {
  let open: { char: '`' | '~'; length: number; lang: string } | undefined;
  let pos = 0;
  while (pos < lineStart) {
    const nl = text.indexOf('\n', pos);
    const end = nl < 0 || nl >= lineStart ? lineStart : nl;
    const line = text.slice(pos, end);
    if (!open) {
      const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (m) {
        const fence = m[1]!;
        const info = m[2]!;
        if (fence[0] !== '`' || !info.includes('`')) {
          open = { char: fence[0] as '`' | '~', length: fence.length, lang: info.trim().split(/\s+/)[0]?.toLowerCase() ?? '' };
        }
      }
    } else {
      const m = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (m && m[1]![0] === open.char && m[1]!.length >= open.length) open = undefined;
    }
    if (nl < 0 || nl >= lineStart) break;
    pos = nl + 1;
  }
  if (!open) return undefined;
  const nl = text.indexOf('\n', lineStart);
  const currentLine = text.slice(lineStart, nl < 0 ? text.length : nl);
  const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(currentLine);
  if (close && close[1]![0] === open.char && close[1]!.length >= open.length) return undefined;
  return open.lang;
}

/** Strip double-quoted Calc strings and trailing line comments from one logical line prefix. */
function stripCalcStringsAndComments(line: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inString) {
      if (ch === '\\' && i + 1 < line.length) i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '/' && line[i + 1] === '/') break;
    out += ch;
  }
  return out;
}

function listContinuation(line: string, before: string, after: string, lineStart: number, lineEnd: number, start: number, end: number): EnterEdit | undefined {
  // Never treat thematic breaks (---, ***, ___, - - -) or Setext underlines as lists.
  if (/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line)) return undefined;
  const task = /^([ \t]*)([-*+])([ \t]+\[[ xX]\][ \t]+)/.exec(before);
  if (task) {
    const [marker, indent, bullet] = task;
    if (start < lineStart + marker!.length) return undefined;
    if (start === end && before === marker && after.trim() === '') return { replaceStart: lineStart, replaceEnd: lineEnd, text: '' };
    return { text: `\n${indent}${bullet} [ ] ` };
  }
  const ordered = /^([ \t]*)(\d{1,9})([.)])([ \t]+)/.exec(before);
  if (ordered) {
    const [marker, indent, num, delim, sep] = ordered;
    if (start < lineStart + marker!.length) return undefined;
    if (start === end && before === marker && after.trim() === '') return { replaceStart: lineStart, replaceEnd: lineEnd, text: '' };
    const nextNum = Math.min(Number(num) + 1, 999_999_999);
    return { text: `\n${indent}${nextNum}${delim}${sep}` };
  }
  const unordered = /^([ \t]*)([-*+])([ \t]+)/.exec(before);
  if (unordered) {
    const [marker, indent, bullet, sep] = unordered;
    if (start < lineStart + marker!.length) return undefined;
    if (start === end && before === marker && after.trim() === '') return { replaceStart: lineStart, replaceEnd: lineEnd, text: '' };
    return { text: `\n${indent}${bullet}${sep}` };
  }
  return undefined;
}

/**
 * Compute the replacement for Enter inside the editor (#688):
 * - Inside `calc` fences: indent one unit after a line ending with an unclosed `{`
 *   (ignoring strings and `//` comments), and align a trailing `}` on the next line.
 * - Inside other fences: inherit leading whitespace only.
 * - Outside fences: continue Markdown bullet/task/ordered lists, exit on an empty marker,
 *   or inherit leading whitespace.
 */
export function enterEdit(text: string, start: number, end = start): EnterEdit | undefined {
  const lineStart = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
  const nl = text.indexOf('\n', end);
  const lineEnd = nl < 0 ? text.length : nl;
  const before = text.slice(lineStart, start);
  const after = text.slice(end, lineEnd);
  const indent = /^[ \t]*/.exec(before)![0];
  const lang = fenceLanguageAt(text, lineStart);

  if (lang === 'calc') {
    const code = stripCalcStringsAndComments(before).trimEnd();
    if (code.endsWith('{')) {
      const unit = indent.includes('\t') ? '\t' : '    ';
      const inner = indent + unit;
      if (/^[ \t]*\}/.test(after)) {
        return { text: `\n${inner}\n${indent}`, caretOffset: 1 + inner.length };
      }
      return { text: `\n${inner}` };
    }
    return indent ? { text: '\n' + indent } : undefined;
  }
  if (lang !== undefined) {
    return indent ? { text: '\n' + indent } : undefined;
  }

  const lineNl = text.indexOf('\n', lineStart);
  const fullLine = text.slice(lineStart, lineNl < 0 ? text.length : lineNl);
  const list = listContinuation(fullLine, before, after, lineStart, lineEnd, start, end);
  if (list) return list;
  return indent ? { text: '\n' + indent } : undefined;
}

/** Preserve native editing history and the single existing input-event path. */
export function enableAutoIndent(source: HTMLTextAreaElement, onInput: () => void, option?: HTMLInputElement): void {
  const view = source.ownerDocument.defaultView;
  if (option) {
    try { option.checked = view?.localStorage.getItem(SETTING) !== 'off'; } catch { option.checked = true; }
    option.addEventListener('change', () => {
      try { view?.localStorage.setItem(SETTING, option.checked ? 'on' : 'off'); } catch { /* ignore storage errors */ }
    });
  }
  let inserting = false;
  source.addEventListener('input', () => { if (!inserting) onInput(); });
  source.addEventListener('keydown', event => {
    if (option && !option.checked) return;
    // Let the browser handle modified Enter (including Shift+Enter as a literal newline)
    // and IME confirmation. The latter may be reported as key code 229.
    if (event.defaultPrevented || event.key !== 'Enter' || event.shiftKey || event.ctrlKey
      || event.metaKey || event.altKey || event.isComposing || event.keyCode === 229) return;
    const start = source.selectionStart;
    const end = source.selectionEnd;
    const edit = enterEdit(source.value, start, end);
    if (edit === undefined) return;
    // insertText retains the browser's undo history and emits input, unlike setRangeText.
    // An engine without this command keeps its normal Enter behavior.
    const replaceStart = edit.replaceStart ?? start;
    const replaceEnd = edit.replaceEnd ?? end;
    const before = source.value;
    let handled = false;
    inserting = true;
    try {
      if (replaceStart !== start || replaceEnd !== end) {
        source.setSelectionRange(replaceStart, replaceEnd);
      }
      handled = source.ownerDocument.execCommand?.('insertText', false, edit.text) ?? false;
      if ((handled || source.value !== before) && edit.caretOffset !== undefined) {
        const caret = replaceStart + edit.caretOffset;
        source.setSelectionRange(caret, caret);
      }
    } catch { /* unsupported command: keep the browser's ordinary Enter behavior */ }
    finally { inserting = false; }
    const changed = source.value !== before;
    if (!changed && !handled && (replaceStart !== start || replaceEnd !== end)) {
      source.setSelectionRange(start, end);
    }
    // Chromium may emit two input events for the newline and whitespace despite making
    // a single undo transaction. Save/check once, from the completed source.
    if (handled || changed) event.preventDefault();
    if (changed) onInput();
  });
}
