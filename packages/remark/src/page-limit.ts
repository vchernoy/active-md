/**
 * A limit that all blocks of one kind on a page share, such as the cells of its generated tables. A block counts only if it
 * renders, and then with the most that it can ever show.
 */
export class PageLimit {
  private used = 0;

  /** At most `max` of `what`, which is how the message calls them. */
  constructor(private readonly max: number, private readonly what: string) {}

  /** Counts `cost`. If that is too much for the page, nothing is counted, and the result says so. `block`: what can show that many, if the page doesn't tell. */
  take(cost: number, block?: string): string | undefined {
    if (this.used + cost > this.max) return `document exceeds ${this.max} ${this.what} in total${block ? ` (this ${block} can show ${cost})` : ''}`;
    this.used += cost;
    return undefined;
  }
}
