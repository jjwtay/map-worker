/** How much of the shapes of large files stays in memory, for all layers together. */

/** Something that keeps shapes in memory, and can let go of them one by one. */
export interface Spender {
  readonly bytes: number;
  /** Whether something is being read that relies on what it has. */
  readonly isBusy: boolean;
  readonly entries: () => Iterable<{
    readonly number: number;
    readonly bytes: number;
    /** When it was used, as {@link Budget.now} says. */
    readonly used: number;
  }>;
  readonly delete: (number: number) => void;
}

export class Budget {
  readonly #limit: number;
  readonly #caches = new Set<Spender>();
  #clock = 0;

  /** @param limit - In bytes. */
  constructor(limit: number) {
    this.#limit = limit;
  }

  add(cache: Spender): void {
    this.#caches.add(cache);
  }

  delete(cache: Spender): void {
    this.#caches.delete(cache);
  }

  /** A number that is larger each time, to say when something was used. */
  now(): number {
    this.#clock += 1;
    return this.#clock;
  }

  /** Lets go of what was not used for longest, when there is too much. */
  trim(): void {
    let bytes = Array.from(this.#caches).reduce((sum, cache) => sum + cache.bytes, 0);
    if (bytes <= this.#limit) {
      return;
    }
    // One that is being read relies on what it has.
    const all = Array.from(this.#caches)
      .filter((cache) => !cache.isBusy)
      .flatMap((cache) => Array.from(cache.entries(), (entry) => ({ cache, ...entry })))
      .toSorted((a, b) => a.used - b.used);
    for (const { cache, number, bytes: size } of all) {
      if (bytes <= this.#limit) {
        break;
      }
      cache.delete(number);
      bytes -= size;
    }
  }
}
