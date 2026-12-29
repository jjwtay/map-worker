import { yieldToMessages } from "@map-worker/core/plugin";

/** How long to work before looking whether anybody still waits for it, in milliseconds. */
const TURN = 12;
/** Looking at the clock takes longer than some of the steps. */
const STEPS = 8;

/**
 * Lets other messages through now and then, so that long work can be stopped, and does not hold up
 * the rest.
 *
 * @example
 * ```ts
 * const pace = new Pace(signal);
 * for (const shape of shapes) {
 *   if (pace.isTired()) {
 *     await pace.rest();
 *   }
 *   draw(shape);
 * }
 * ```
 */
export class Pace {
  readonly #signal: AbortSignal;
  #steps = 0;
  #since = performance.now();

  /** @param signal - Stops the work. */
  constructor(signal: AbortSignal) {
    this.#signal = signal;
  }

  /** Whether to wait for {@link rest} now. It is to be called once in each step. */
  isTired(): boolean {
    this.#steps += 1;
    return this.#steps % STEPS === 0 && performance.now() - this.#since > TURN;
  }

  /**
   * Lets messages through.
   *
   * @throws The reason of the signal, when the work was stopped.
   */
  async rest(): Promise<void> {
    await yieldToMessages();
    this.#signal.throwIfAborted();
    this.#since = performance.now();
  }
}
