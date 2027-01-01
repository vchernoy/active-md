import { canonicalStructuredInput, type Session } from '@vchernoy/calc';
import { domainProblem, type DocumentControls } from './document-controls.js';

/**
 * Choice domains constrain this mounted session, including host setters and scalar peers.
 * Pure calc sessions retain their model range; widgets do not alter compiler proofs.
 */
export function guardSet(session: Session, found: DocumentControls): void {
  const setInput = session.set.bind(session);
  session.set = (name, value) => {
    // Like apply and restoration, compare the exact snapshot that will be committed.
    // A host proxy can report different values through indexing and property descriptors.
    if (found.arrayControls.has(name)) {
      const snapshot = canonicalStructuredInput(found.selectionInputs.get(name)!, value);
      if (typeof snapshot === 'string') return snapshot;
      value = snapshot;
    }
    return domainProblem(found, name, value) ?? setInput(name, value);
  };
}

/**
 * The same for changes of several inputs at once, which also may not touch a mounted quiz group's seed.
 * `applied` gets every input an accepted action wrote, also one whose value stayed the same.
 */
export function guardChanges(session: Session, found: DocumentControls, seeds: ReadonlySet<string>, applied: (name: string) => void): void {
  // The typed host transaction must not bypass mounted widget domains or protected quiz seeds.
  // Calc supplies the exact canonical copy and keeps every edit staged until all checks pass.
  const setInputs = session.setMany.bind(session);
  session.setMany = (changes, validate) => setInputs(changes, (name, value) => {
    if (seeds.has(name)) return 'cannot update a quiz seed';
    return domainProblem(found, name, value) ?? validate?.(name, value);
  });
  // An action (including a host action) must fit every destination before publishing any change.
  // Disabled and hidden widgets remain views of their inputs, just as on restore.
  const applyInputs = session.apply.bind(session);
  session.apply = (expression, edit, validate, guard) => {
    const targets = new Set<string>();
    const problem = applyInputs(expression, edit, (name, value) => {
      if (seeds.has(name)) return 'cannot update a quiz seed';
      targets.add(name);
      return domainProblem(found, name, value, true) ?? validate?.(name, value);
    }, guard);
    // A preset can also repair an invalid draft whose last accepted value already
    // matches the preset. Such a field is absent from the change notification.
    if (problem === undefined) for (const name of targets) applied(name);
    return problem;
  };
}
