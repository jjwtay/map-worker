import { yieldToMessages } from "@map-worker/core/plugin";

/** For how many milliseconds messages wait at most, about. */
const LONGEST = 4;

/** Lets messages through while there is much to do, and ends the work when it is stopped. */
export class Pace {
  readonly #signal: AbortSignal;
  #since = performance.now();

  constructor(signal: AbortSignal) {
    this.#signal = signal;
  }

  /** Whether it is time for a pause. */
  get isDue(): boolean {
    return performance.now() - this.#since > LONGEST;
  }

  /** @throws the reason of the signal, when the work is stopped by now. */
  async pause(): Promise<void> {
    await yieldToMessages();
    this.#signal.throwIfAborted();
    this.#since = performance.now();
  }
}
