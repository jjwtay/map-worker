import { yieldToMessages } from "@map-worker/core/plugin";

/** How long to work before looking whether anybody still waits for it, in milliseconds. */
const TURN = 12;
/** Looking at the clock takes longer than some of the steps. */
const STEPS = 8;

/** Lets other messages through now and then, so that long work can be stopped. */
export class Pace {
  readonly #signal: AbortSignal;
  #steps = 0;
  #since = performance.now();

  constructor(signal: AbortSignal) {
    this.#signal = signal;
  }

  /** Whether to wait for {@link rest} now, after one more step. */
  isTired(): boolean {
    this.#steps += 1;
    return this.#steps % STEPS === 0 && performance.now() - this.#since > TURN;
  }

  /** Lets messages through. Throws when the work was stopped by one of them. */
  async rest(): Promise<void> {
    await yieldToMessages();
    this.#signal.throwIfAborted();
    this.#since = performance.now();
  }

  /** Waits when it is time to. */
  async restIfTired(): Promise<void> {
    if (this.isTired()) {
      await this.rest();
    }
  }
}
