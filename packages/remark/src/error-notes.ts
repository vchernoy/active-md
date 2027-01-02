import type { Program } from '@vchernoy/calc';
import type { BlockErrors, Directive, DirectiveBaseContext, ShowErrorFn } from './directive-context.js';
import { at } from './document-report.js';

/** Puts a note in the place of a directive that can't be rendered. */
export function createErrorNotes({ program, isVisible, report }: Pick<DirectiveBaseContext, 'isVisible' | 'report'> & { program: Pick<Program, 'broken'> }) {
  const note = (node: Directive, text: string): void => {
    node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ ${text}` }] };
  };

  /** The problem goes to the author as well, but not for a directive in a hidden branch. `source`: where it is, if not at the node. */
  const showError: ShowErrorFn = (node, message, source = node) => {
    if (isVisible(node)) report({ message, severity: 'error' }, at(source));
    note(node, message);
  };

  const failBlock: BlockErrors['failBlock'] = (node, message, source) => {
    showError(node, message, source);
    node.children = [];
  };

  const overLimit: BlockErrors['overLimit'] = (node, message) => {
    report({ message, severity: 'error' }, at(node));
    note(node, message);
    node.children = [];
  };

  /**
   * A control whose input=, or whose options=, names a declaration that failed (#603): the declaration's own error
   * is already reported, so don't add a second, misleading one. A note marks the place on the page.
   */
  function brokenNote(node: Directive, name: string): boolean {
    if (!program.broken.has(name)) return false;
    node.children = [];
    note(node, `"${name}" has an error`);
    return true;
  }

  return { showError, failBlock, overLimit, brokenNote };
}
