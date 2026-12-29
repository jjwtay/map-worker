import { Feed } from "@map-worker/features/live";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MINUTE = 60_000;

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-28T12:00:00Z") }));
afterEach(() => vi.useRealTimers());

function start(load: (signal: AbortSignal) => Promise<void> = async () => {}) {
  const loads = vi.fn(load);
  const failures: { message: string; inMinutes: number }[] = [];
  const feed = new Feed({
    everyMs: 5 * MINUTE,
    load: loads,
    onFailed: (error, retryAt) =>
      failures.push({
        message: error instanceof Error ? error.message : "",
        inMinutes: (retryAt - Date.now()) / MINUTE,
      }),
  });
  feed.start();
  return { feed, loads, failures };
}

describe("Feed", () => {
  it("loads at once, and again after each interval", async () => {
    const { loads } = start();
    expect(loads).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * MINUTE - 1);
    expect(loads).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(loads).toHaveBeenCalledTimes(2);
  });

  it("tries again after a failure, waiting longer each time, but not longer than usual", async () => {
    const { loads, failures } = start(async () => Promise.reject(new Error("no")));
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    expect(failures.map(({ inMinutes }) => inMinutes)).toEqual([1, 2, 4, 5, 5, 5]);
    loads.mockResolvedValue();
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    loads.mockRejectedValue(new Error("again"));
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(failures[6]).toEqual({ message: "again", inMinutes: 1 });
  });

  it("loads when it is asked to, but not twice in a minute or at the same time", async () => {
    const done: (() => void)[] = [];
    const { feed, loads } = start(
      async () =>
        new Promise((resolve) => {
          done.push(resolve);
        }),
    );
    const refreshed = feed.refresh();
    done[0]?.();
    await refreshed;
    await feed.refresh();
    expect(loads).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(MINUTE);
    void feed.refresh();
    expect(loads).toHaveBeenCalledTimes(2);
  });

  it("gives up on what never ends, also when that does not listen to its signal", async () => {
    const { loads, failures } = start(async () => new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(failures[0]?.message).toMatch(/took too long/);
    expect(loads.mock.calls[0]?.[0].aborted).toBe(true);
    expect(loads).toHaveBeenCalledTimes(2);
  });

  it("gives a loading as much time as it is said to need", async () => {
    const failed = vi.fn();
    const feed = new Feed({
      everyMs: 5 * MINUTE,
      limitMs: 3 * MINUTE,
      load: async () => new Promise(() => {}),
      onFailed: failed,
    });
    feed.start();
    await vi.advanceTimersByTimeAsync(3 * MINUTE - 1);
    expect(failed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(failed).toHaveBeenCalledTimes(1);
    feed.stop();
  });

  it("loads as soon as a computer that slept is awake again", async () => {
    const { loads } = start();
    await vi.advanceTimersByTimeAsync(MINUTE);
    // The clock goes on while timers sleep.
    vi.setSystemTime(Date.now() + 60 * MINUTE);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(loads).toHaveBeenCalledTimes(2);
  });

  it("stops, and says nothing after that", async () => {
    const { feed, loads, failures } = start(async () => new Promise(() => {}));
    feed.stop();
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    expect(loads).toHaveBeenCalledTimes(1);
    expect(loads.mock.calls[0]?.[0].aborted).toBe(true);
    expect(failures).toEqual([]);
  });
});
