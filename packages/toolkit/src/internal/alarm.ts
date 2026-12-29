/** The longest that a timer waits before it looks at the clock again. */
const LONGEST = 60_000;

/** Does something at a time of the clock, also when the computer slept in between. */
export class Alarm {
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** Calls `ring` at a time in milliseconds. Forgets what was set before. */
  set(time: number, ring: () => void): void {
    this.clear();
    const wait = Math.min(LONGEST, Math.max(0, time - Date.now()));
    this.#timer = setTimeout(() => {
      if (Date.now() >= time) {
        ring();
      } else {
        this.set(time, ring);
      }
    }, wait);
  }

  /** Forgets what was set. */
  clear(): void {
    clearTimeout(this.#timer);
  }
}
