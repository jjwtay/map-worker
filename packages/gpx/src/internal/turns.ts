import { yieldToMessages } from "@map-worker/core/plugin";

/** How long to work before other messages get through, in milliseconds. */
const TURN = 12;

/**
 * Lets other messages through now and then while files are read. All files share the time, since
 * otherwise a message would wait for a turn of each.
 */
export class Turns {
  #since = performance.now();
  #rest: Promise<void> | undefined;

  /** To be called after each step. It waits when there was work for long enough. */
  async next(): Promise<void> {
    if (this.#rest === undefined && performance.now() - this.#since > TURN) {
      this.#rest = this.#pause();
    }
    await this.#rest;
  }

  async #pause(): Promise<void> {
    await yieldToMessages();
    this.#since = performance.now();
    this.#rest = undefined;
  }
}
