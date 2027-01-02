/** Thrown when the steps of an analysis are used up. `at`: the condition it was at. */
export class StepsExhausted extends Error {
  constructor(readonly at: number) { super('too many steps'); }
}

/** The steps that the analysis of a document's conditions may still take. All its parts share them. */
export class WhenSteps {
  private at = 0;

  constructor(private left: number) {}

  /** Counts a step before it is done. */
  take(): void { if (--this.left < 0) throw new StepsExhausted(this.at); }

  /** Which condition is looked at now, as the author is told where the steps ended. */
  moveTo(index: number): void { this.at = index; }
}
