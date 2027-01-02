const OPENER: Record<string, string> = { ')': '(', '}': '{', ']': '[' };

/** The brackets that are open at a place in a block. The innermost one decides whether a statement can end there. */
export function createOpenBrackets() {
  const open: string[] = [];
  const innermost = () => open[open.length - 1];
  return {
    /** Not inside `( )` and an array's `[ ]` (#376), where newlines are spaces and `;` is an error. */
    canEndStatement: (): boolean => innermost() !== '(' && innermost() !== '[',
    /** Goes past an operator. A mismatched closer is left to the parser to report; it doesn't change what is open. */
    pass(op: string): void {
      if (op === '(' || op === '{' || op === '[') open.push(op);
      else if (open.length && innermost() === OPENER[op]) open.pop();
    },
  };
}
