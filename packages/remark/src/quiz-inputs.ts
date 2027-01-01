import { structuredInputsRead, type Program } from '@vchernoy/calc';
import type { LeafDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import { controlName } from './control-nodes.js';
import type { Directive, ReportFn } from './directive-context.js';
import { at } from './document-report.js';
import type { ProgramInputs } from './program-inputs.js';

/** Why a quiz can't read these names, or undefined. Quiz snapshots copy numeric inputs only (#86, #578). */
export type QuizInputProblem = (names: ReadonlySet<string>) => string | undefined;

export function createQuizInputProblem(program: Program, { texts }: Pick<ProgramInputs, 'texts'>): QuizInputProblem {
  return names => {
    const name = structuredInputsRead(program, names)[0];
    return name === undefined ? undefined : `quizzes can't read the ${program.records?.has(name) ? 'record' : texts.has(name) ? 'string' : 'array'} input "${name}" yet`;
  };
}

export type QuizSeedContext = {
  file: VFile;
  program: Program;
  inputs: Pick<ProgramInputs, 'numbers'>;
  submits: readonly LeafDirective[];
  controls: readonly Directive[];
  report: ReportFn;
};

/** The inputs that quiz groups use as seeds (seed= on ::quiz-submit). Each group needs its own, and readers can't edit one. */
export function bindQuizSeeds({ file, program, inputs, submits, controls, report }: QuizSeedContext): ReadonlySet<string> {
  const seeds = new Set<string>();
  const fail = (node: Directive, message: string) => report({ message, severity: 'error' }, at(node));
  for (const node of submits) {
    const seed = node.attributes?.seed;
    if (seed === undefined) continue;
    if (typeof seed !== 'string' || !inputs.numbers.has(seed)) {
      // A seed input whose declaration failed has its own error (#603).
      if (typeof seed === 'string' && program.broken.has(seed)) continue;
      fail(node, 'quiz seed must name a declared calc input');
    } else if (seeds.has(seed)) {
      fail(node, 'each quiz group must use its own seed input');
    } else if (program.inputs.find(input => input.name === seed)?.domain) {
      // Variants draw whole numbers from the seed's range (#566 doesn't cover drawing from a list yet).
      fail(node, 'a quiz seed input can\'t have a finite domain yet; declare a range, such as in 0..20');
    } else seeds.add(seed);
  }
  for (const node of controls) {
    if (seeds.has(controlName(node, file))) fail(node, 'quiz seed inputs cannot have reader-editable controls');
  }
  return seeds;
}
