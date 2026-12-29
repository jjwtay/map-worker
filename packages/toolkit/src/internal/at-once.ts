/** Lets only some of many downloads run at the same time, the first ones first. */
export class AtOnce {
  readonly #most: number;
  readonly #waiting: (() => Promise<void>)[] = [];
  #running = 0;

  constructor(most: number) {
    this.#most = most;
  }

  /** @param work - It must not fail. */
  add(work: () => Promise<void>): void {
    this.#waiting.push(work);
    this.#next();
  }

  #next(): void {
    const work = this.#running < this.#most ? this.#waiting.shift() : undefined;
    if (work !== undefined) {
      this.#running += 1;
      void work().finally(() => {
        this.#running -= 1;
        this.#next();
      });
    }
  }
}
