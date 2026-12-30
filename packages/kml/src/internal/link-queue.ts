/** Loads only so many links at the same time, and first those that the map needs first. */
import { regionFor } from "./activity.js";
import type { Link } from "./link.js";

/** How many are loaded at the same time. */
const AT_ONCE = 4;

/** Whether a link is to be loaded before another one: those on the map are, and then the newest. */
const isBefore = (a: Link, b: Link): boolean =>
  a.seen === b.seen ? a.used > b.used : a.seen > b.seen;

export class LinkQueue {
  readonly #waiting: Link[] = [];
  #running = 0;
  readonly #load: (link: Link, ended: () => void) => Promise<void>;

  /** @param load - Loads a link, never fails, and calls `ended` once another one can begin. */
  constructor(load: (link: Link, ended: () => void) => Promise<void>) {
    this.#load = load;
  }

  add(link: Link): void {
    this.#waiting.push(link);
  }

  /** Begins with as many as there is room for. */
  next(): void {
    while (this.#running < AT_ONCE) {
      const link = this.#take();
      if (link === undefined) {
        return;
      }
      if (!link.stopping.signal.aborted) {
        this.#running += 1;
        void this.#run(link);
      }
    }
  }

  async #run(link: Link): Promise<void> {
    await this.#load(link, () => {
      this.#running -= 1;
    });
    this.next();
  }

  /** The map can have moved on, so of those with a region the one that it needed last is first. */
  #take(): Link | undefined {
    const next =
      this.#waiting.find(({ node }) => regionFor(node) === undefined) ??
      this.#waiting.reduce<Link | undefined>(
        (best, link) => (best === undefined || isBefore(link, best) ? link : best),
        undefined,
      );
    if (next !== undefined) {
      this.#waiting.splice(this.#waiting.indexOf(next), 1);
    }
    return next;
  }
}
