import { Alarm } from "./alarm.js";

const MINUTE = 60_000;
/** The longest that loading can take. */
const LIMIT = MINUTE;

interface FeedOptions {
  /** From the end of one loading to the start of the next. */
  readonly everyMs: number;
  /** Loads, and rejects when that fails. After its signal is aborted, it must change nothing. */
  readonly load: (signal: AbortSignal) => Promise<void>;
  /** Is told of each failure, and when it is tried again. */
  readonly onFailed: (error: unknown, retryAt: number) => void;
}

/** Loads something again and again. After a failure it waits longer each time, but never longer than usual. */
export class Feed {
  readonly #options: FeedOptions;
  readonly #alarm = new Alarm();
  readonly #stopped = new AbortController();
  #running: Promise<void> | undefined;
  #startedAt = -Infinity;
  #failures = 0;

  constructor(options: FeedOptions) {
    this.#options = options;
  }

  start(): void {
    void this.refresh();
  }

  /** Loads now, unless that was less than a minute ago. It never rejects. */
  async refresh(): Promise<void> {
    if (this.#running !== undefined) {
      return this.#running;
    }
    const since = Date.now() - this.#startedAt;
    // The clock can have been put back.
    if (this.#stopped.signal.aborted || (since >= 0 && since < MINUTE)) {
      return;
    }
    this.#startedAt = Date.now();
    this.#running = this.#load().finally(() => {
      this.#running = undefined;
    });
    return this.#running;
  }

  stop(): void {
    this.#stopped.abort();
    this.#alarm.clear();
  }

  async #load(): Promise<void> {
    const { everyMs, onFailed } = this.#options;
    let wait = everyMs;
    try {
      await this.#limited();
      this.#failures = 0;
    } catch (error) {
      if (!this.#stopped.signal.aborted) {
        wait = Math.min(everyMs, MINUTE * 2 ** this.#failures);
        this.#failures += 1;
        onFailed(error, Date.now() + wait);
      }
    }
    if (!this.#stopped.signal.aborted) {
      this.#alarm.set(Date.now() + wait, () => void this.refresh());
    }
  }

  /** Loads, but not forever: a function of an application may not listen to its signal. */
  async #limited(): Promise<void> {
    const controller = new AbortController();
    const stop = (): void => controller.abort(this.#stopped.signal.reason);
    this.#stopped.signal.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(
      () => controller.abort(new Error("The download took too long")),
      LIMIT,
    );
    const { signal } = controller;
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    try {
      await Promise.race([this.#options.load(signal), aborted]);
    } finally {
      clearTimeout(timer);
      this.#stopped.signal.removeEventListener("abort", stop);
    }
  }
}
