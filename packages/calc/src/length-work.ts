/** Levels of one expression that are followed. What is deeper is unknown. */
export const MAX_DEPTH = 64;
/** Unions of record fields read one inside another (a chain of `if`s between records) before the innermost is unknown. */
const MAX_UNIONS = 4000;
const COPIES_PER_VISIT = 64;
/** A `Map` entry or an expression node costs a few copied names. */
const ENTRY = 3;
/** A lazy value, and its place in a scope or a record. */
const LAZY = 4 * ENTRY;

/** Where the count of visits stood. */
export type Mark = { readonly visits: number; readonly kept: number };

/**
 * What one length analysis has done, against its budget: a visit for each expression, and more for what is copied
 * between two visits. A step that merges large sets, copies a long list of locals or reads a long condition for its
 * names costs more than one visit (#662).
 */
export class Work {
  private visits = 0;
  /** Names copied since the last visit was counted, or as many as what was copied costs. */
  private copied = 0;
  /** Of `visits`, those of document names analysed to the end: an abandoned analysis keeps them. */
  private kept = 0;
  /** Nesting of abandoned analyses, made again. Past the budget nothing more is put off, so all the work is bounded. */
  private wasted = 0;
  /** Unions of record fields being read, one inside another. */
  private unions = 0;

  constructor(private readonly budget: number) {}

  /** An analysis starts at an entry point, with nothing copied yet. */
  begin(): void { this.copied = 0; }
  /** Names of a set copied or read. */
  names(n: number): void { this.copied += n; }
  /** Entries of a map copied, or expressions read for their names. */
  entries(n: number): void { this.copied += ENTRY * n; }
  /** Lazy values made. */
  lazies(n: number): void { this.copied += LAZY * n; }

  /** Turns what was copied since the last visit into visits. */
  countCopies(): void {
    if (this.copied < COPIES_PER_VISIT) return;
    this.visits += Math.floor(this.copied / COPIES_PER_VISIT);
    this.copied %= COPIES_PER_VISIT;
  }
  /** Counts a visit. False past the budget: then nothing more is analysed. */
  visit(): boolean { return ++this.visits <= this.budget; }
  /** Whether the budget ran out. */
  isSpent(): boolean { return this.visits > this.budget; }

  mark(): Mark { return { visits: this.visits, kept: this.kept }; }
  /** What was analysed since `before` is remembered, so its visits count whatever becomes of the analysis around it. */
  keep(before: Mark): void { this.kept = before.kept + this.visits - before.visits; }
  /**
   * What was analysed since `before` is abandoned, and will be made again, but for what was kept. The visits made again
   * count once against the budget, as if nothing had been put off.
   */
  abandon(before: Mark): void {
    const keep = this.kept - before.kept;
    this.wasted += this.visits - before.visits - keep;
    this.visits = before.visits + keep;
  }
  /** Whether an analysis may still be abandoned. */
  canRepeat(): boolean { return this.wasted <= this.budget; }

  /** Starts reading a union of two record fields. False when it is inside too many others; otherwise `closeUnion` ends it. */
  openUnion(): boolean {
    if (this.unions >= MAX_UNIONS) return false;
    this.lazies(1);
    this.unions++;
    return true;
  }
  closeUnion(): void { this.unions--; }
}
