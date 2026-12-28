/** What is done while the page asks for nothing. */
import { yieldToMessages } from "../yield.js";

/** How long there have to be no requests, in milliseconds. */
const IDLE_FOR = 100;
/** How many jobs wait at most. */
const MOST_WAITING = 1000;

export interface Job {
  /** The same for jobs that do the same, of which only the last is kept. */
  readonly key: string;
  /** Does it until the signal is aborted. When it fails, it is not tried again. */
  readonly run: (signal: AbortSignal) => Promise<void>;
}

interface Running {
  /** Nothing when it is done or dropped, so that it does not wait again. */
  job: Job | undefined;
  readonly abort: AbortController;
}

export class Later {
  #waiting: readonly Job[] = [];
  #requests = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running: Running | undefined;

  /**
   * Adds jobs, which are done before those that wait already.
   *
   * @returns A function that drops those that are not done yet.
   */
  add(jobs: readonly Job[]): () => void {
    const added = new Map(jobs.map((job) => [job.key, job]));
    const others = this.#waiting.filter(({ key }) => !added.has(key));
    this.#waiting = [...added.values(), ...others].slice(0, MOST_WAITING);
    this.#plan();
    const isDropped = (job: Job): boolean => added.get(job.key) === job;
    return () => {
      this.#waiting = this.#waiting.filter((job) => !isDropped(job));
      const running = this.#running;
      if (running?.job !== undefined && isDropped(running.job)) {
        running.job = undefined;
        running.abort.abort();
      }
    };
  }

  /** A request has come. What is being done is stopped, and waits again. */
  pause(): void {
    this.#requests += 1;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const running = this.#running;
    this.#running = undefined;
    const job = running?.job;
    if (job !== undefined && !this.#waiting.some(({ key }) => key === job.key)) {
      this.#waiting = [job, ...this.#waiting];
    }
    running?.abort.abort();
  }

  /** A request has its answer. Call it once for each `pause`. */
  resume(): void {
    this.#requests -= 1;
    this.#plan();
  }

  #plan(): void {
    const isBusy = this.#requests > 0 || this.#running !== undefined;
    if (!isBusy && this.#timer === undefined && this.#waiting.length > 0) {
      this.#timer = setTimeout(() => {
        this.#timer = undefined;
        void this.#run();
      }, IDLE_FOR);
    }
  }

  /** Does one job after another, until there are none or a request comes. */
  async #run(): Promise<void> {
    for (let [job] = this.#waiting; job !== undefined; [job] = this.#waiting) {
      this.#waiting = this.#waiting.slice(1);
      const running: Running = { job, abort: new AbortController() };
      this.#running = running;
      try {
        await job.run(running.abort.signal);
      } catch {
        // Nobody has asked for it. When somebody does, they get the error.
      }
      running.job = undefined;
      // Jobs that do not yield themselves would keep the requests waiting until all are done.
      await yieldToMessages();
      if (this.#running !== running) {
        return;
      }
      this.#running = undefined;
    }
  }
}
