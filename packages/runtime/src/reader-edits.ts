import type { InputValue, Session } from '@vchernoy/calc';
import type { Control } from './control-kinds.js';

/** The condition an action needs, and what to say when it doesn't hold. */
export const actionGuard = ({ dataset }: HTMLElement) => dataset.activeRequire === undefined && dataset.activeMessage === undefined
  ? undefined : { require: dataset.activeRequire ?? '', message: dataset.activeMessage ?? '' };

/** Send a control's value to the model. Only reader events invoke apply. Browser restoration and host writes stay ordinary sets. */
export const submitEdit = (session: Session, owner: Control, name: string, value: InputValue, reader: boolean): string | undefined =>
  reader && owner.dataset.activeApply !== undefined
    ? session.apply(owner.dataset.activeApply, { name, value }, undefined, actionGuard(owner))
    : session.set(name, value);
