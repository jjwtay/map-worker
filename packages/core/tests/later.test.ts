import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Later } from "../src/internal/server/later.ts";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => vi.useRealTimers());

/** Jobs that end when they are told to, and say when they begin and are stopped. */
function start() {
  const log: string[] = [];
  const ends = new Map<string, () => void>();
  const job = (key: string) => ({
    key,
    run: async (signal: AbortSignal): Promise<void> => {
      log.push(key);
      await new Promise<void>((resolve, reject) => {
        ends.set(key, resolve);
        signal.addEventListener("abort", () => {
          log.push(`${key} stopped`);
          reject(new Error("stopped"));
        });
      });
    },
  });
  const quick = (key: string) => ({ key, run: async () => void log.push(key) });
  return { later: new Later(), log, job, quick, end: (key: string) => ends.get(key)?.() };
}
const becomes = async (log: readonly string[], expected: readonly string[]): Promise<void> =>
  vi.waitFor(() => expect(log).toEqual(expected));
const idle = (): void => void vi.advanceTimersByTime(100);

describe("what is done later", () => {
  it("begins after a while without requests, the last that were given first", async () => {
    const { later, log, quick } = start();
    later.pause();
    later.add([quick("a"), quick("b")]);
    later.add([quick("c")]);
    vi.advanceTimersByTime(1000);
    expect(log).toEqual([]);
    later.resume();
    vi.advanceTimersByTime(99);
    expect(log).toEqual([]);
    later.pause();
    later.resume();
    vi.advanceTimersByTime(99);
    expect(log).toEqual([]);
    vi.advanceTimersByTime(1);
    await becomes(log, ["c", "a", "b"]);
    // Also when there was nothing to do for a long time.
    vi.advanceTimersByTime(5000);
    later.add([quick("d")]);
    expect(log).toHaveLength(3);
    idle();
    await becomes(log, ["c", "a", "b", "d"]);
  });

  it("is done one after another, and goes on after one that fails", async () => {
    const { later, log, job, quick, end } = start();
    const fails = { key: "bad", run: async () => Promise.reject(new Error("bad")) };
    later.add([job("a"), fails, quick("b")]);
    idle();
    await becomes(log, ["a"]);
    end("a");
    await becomes(log, ["a", "b"]);
  });

  it("is stopped by a request, and begins again after it", async () => {
    const { later, log, job, quick } = start();
    later.add([job("a"), quick("b")]);
    idle();
    await becomes(log, ["a"]);
    later.pause();
    expect(log).toEqual(["a", "a stopped"]);
    later.add([quick("c")]);
    later.resume();
    idle();
    await becomes(log, ["a", "a stopped", "c", "a"]);
  });

  it("has each only once, and forgets those that are dropped", async () => {
    const { later, log, job, quick } = start();
    const drop = later.add([quick("a"), quick("b")]);
    later.add([quick("b"), quick("c")]);
    drop();
    idle();
    await becomes(log, ["b", "c"]);
    const dropRunning = later.add([job("d")]);
    idle();
    await becomes(log, ["b", "c", "d"]);
    dropRunning();
    later.pause();
    later.resume();
    idle();
    await vi.advanceTimersByTimeAsync(200);
    expect(log).toEqual(["b", "c", "d", "d stopped"]);
  });

  it("has 1000 at most, and leaves out the oldest", async () => {
    const { later, log, quick } = start();
    later.add([quick("old")]);
    later.add(Array.from({ length: 1000 }, (_, index) => quick(`${index}`)));
    idle();
    await vi.waitFor(() => expect(log).toHaveLength(1000));
    await vi.advanceTimersByTimeAsync(200);
    expect(log).not.toContain("old");
  });
});
