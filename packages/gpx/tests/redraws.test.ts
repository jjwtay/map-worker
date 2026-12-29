import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AtOnce } from "../src/internal/at-once.ts";
import { Redraws } from "../src/internal/redraws.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("Redraws", () => {
  it("draws the first at once, and others together after a while", () => {
    const redraw = vi.fn();
    const redraws = new Redraws(redraw);
    redraws.add([0, 0, 1, 1]);
    expect(redraw.mock.calls).toEqual([[[0, 0, 1, 1]]]);
    redraws.add([2, 2, 3, 3]);
    redraws.add([-1, 5, 0, 6]);
    vi.advanceTimersByTime(249);
    expect(redraw).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(redraw).toHaveBeenLastCalledWith([-1, 2, 3, 6]);
    expect(redraw).toHaveBeenCalledTimes(2);
  });

  it("waits longer as long as there is more, and not at the end", () => {
    const redraw = vi.fn();
    const redraws = new Redraws(redraw);
    for (let time = 0; time < 60_000; time += 50) {
      redraws.add([0, 0, 1, 1]);
      vi.advanceTimersByTime(50);
    }
    expect(redraw.mock.calls.length).toBeLessThan(25);
    const before = redraw.mock.calls.length;
    redraws.add([0, 0, 1, 1]);
    redraws.now();
    redraws.now();
    expect(redraw).toHaveBeenCalledTimes(before + 1);
    vi.advanceTimersByTime(60_000);
    redraws.add([0, 0, 1, 1]);
    expect(redraw).toHaveBeenCalledTimes(before + 2);
  });

  it("does nothing without an area, or after it was stopped", () => {
    const redraw = vi.fn();
    const redraws = new Redraws(redraw);
    redraws.add(undefined);
    expect(redraw).not.toHaveBeenCalled();
    redraws.add([0, 0, 1, 1]);
    redraws.add([0, 0, 1, 1]);
    redraws.stop();
    vi.advanceTimersByTime(60_000);
    expect(redraw).toHaveBeenCalledTimes(1);
  });
});

describe("AtOnce", () => {
  it("runs only some at the same time, in their order", async () => {
    const queue = new AtOnce(2);
    const [begun, end]: [number[], (() => void)[]] = [[], []];
    for (const number of [1, 2, 3, 4]) {
      queue.add(async () => {
        begun.push(number);
        await new Promise<void>((resolve) => end.push(resolve));
      });
    }
    expect(begun).toEqual([1, 2]);
    end[1]?.();
    await vi.waitFor(() => expect(begun).toEqual([1, 2, 3]));
    end[0]?.();
    await vi.waitFor(() => expect(begun).toEqual([1, 2, 3, 4]));
  });
});
