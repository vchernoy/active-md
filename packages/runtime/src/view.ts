import { parseFormat, type Format, type Result, type Session } from '@vchernoy/calc';
import type { StringOutput } from '@vchernoy/remark-active/generator';

/** `readers`: views built from the text this one writes (a chart named by its live labels). */
export type View = { el: HTMLElement; deps: ReadonlySet<string>; update(): void; readers?: View[] };

/** Whether a condition hides the view, its own or one around it. A hidden view is not drawn until it appears. */
export const isHidden = ({ el }: View): boolean => !!el.closest('[data-active-when][hidden]');

/** What every family of views is built from. A family returns its views in page order and keeps no other state. */
export type ViewContext = {
  session: Session;
  locale: string | undefined;
  /** The scope's elements that match, in page order. */
  all<T extends HTMLElement>(selector: string): T[];
};

/** For the families that show strings: all scopes of a page share one budget for them. */
export type TextViewContext = ViewContext & { textOutput: StringOutput };

/** For the expressions the renderer lets show a missing number (#547); the others keep their error, as in the render. */
export const SHOWS_MISSING = { missing: true } as const;

/** A format attribute; one that does not parse shows numbers as they are. */
export const formatOf = (raw: string | undefined): Format => { const parsed = parseFormat(raw); return typeof parsed === 'string' ? { kind: 'auto' } : parsed; };

/** A finite number, or the reason there is none. */
export const numberOf = (r: Result): number | string => (r.kind === 'error' ? r.message : Number.isFinite(r.value) ? r.value : 'a value must be a finite number');
