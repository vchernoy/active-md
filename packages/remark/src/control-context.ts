import type { Program } from '@vchernoy/calc';
import type { Element } from 'hast';
import type { ControlLabelFn, Directive, ShowErrorFn } from './directive-context.js';
import type { ActionProperties } from './input-element.js';
import type { TextInput } from './input-text.js';

/** What the renderers of a document's controls have in common; each picks what it needs. Everything is shared by reference, never copied. */
export type ControlContext = {
  program: Program;
  textInputs: ReadonlyMap<string, TextInput>;
  inputNames: ReadonlySet<string>;
  arrayInputNames: ReadonlySet<string>;
  /** apply= and its guard, which every control but :input takes. */
  actionKeys: readonly string[];
  controlName: (node: Directive) => string;
  showError: ShowErrorFn;
  /** True if `name` has an error of its own; the control then has a note already. */
  brokenNote: (node: Directive, name: string) => boolean;
  controlLabel: ControlLabelFn;
  applyProps: (node: Directive) => ActionProperties;
  setControl: (node: Directive, label: Element) => void;
};
