import type { BoundingBox } from "@map-worker/core/plugin";
import { AtOnce, Redraws, type RedrawsOptions } from "@map-worker/toolkit/loading";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const start = (options?: RedrawsOptions) => {
  const redraw = vi.fn<(area: BoundingBox | undefined) => void>();
  return { redraw, redraws: new Redraws(redraw, options) };
};

/** When it was drawn while something new comes every 10 milliseconds. */
function timesOf(milliseconds: number, options?: RedrawsOptions): readonly number[] {
  const { redraw, redraws } = start(options);
  const begin = Date.now();
  const times: number[] = [];
  redraw.mockImplementation(() => times.push(Date.now() - begin));
  for (let time = 0; time < milliseconds; time += 10) {
    redraws.add([0, 0, 1, 1]);
    vi.advanceTimersByTime(10);
  }
  redraws.stop();
  return times;
}

describe("Redraws", () => {
  it("draws the first at once, and those right after it together", () => {
    const { redraw, redraws } = start();
    redraws.add([0, 0, 1, 1]);
    expect(redraw.mock.calls).toEqual([[[0, 0, 1, 1]]]);
    redraws.add([2, 2, 3, 3]);
    redraws.add([-1, 5, 0, 6]);
    vi.advanceTimersByTime(249);
    expect(redraw).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(redraw.mock.calls.slice(1)).toEqual([[[-1, 2, 3, 6]]]);
    vi.advanceTimersByTime(1000);
    expect(redraw).toHaveBeenCalledTimes(2);
  });

  it("waits longer while there is more, up to a second or as long as it is told", () => {
    expect(timesOf(4000)).toEqual([0, 250, 750, 1750, 2750, 3750]);
    expect(timesOf(12_000, { longestPauseMs: 4000 })).toEqual([
      0, 250, 750, 1750, 3750, 7750, 11_750,
    ]);
  });

  it("begins with short pauses again when nothing came for a while", () => {
    const { redraw, redraws } = start();
    for (let time = 0; time < 4000; time += 10) {
      redraws.add([0, 0, 1, 1]);
      vi.advanceTimersByTime(10);
    }
    vi.advanceTimersByTime(3000);
    redraw.mockClear();
    redraws.add([0, 0, 1, 1]);
    redraws.add([0, 0, 1, 1]);
    vi.advanceTimersByTime(250);
    expect(redraw).toHaveBeenCalledTimes(2);
  });

  it("draws everything when something has no area", () => {
    const { redraw, redraws } = start();
    redraws.add([0, 0, 1, 1]);
    redraws.add(undefined);
    redraws.add([2, 2, 3, 3]);
    vi.advanceTimersByTime(250);
    expect(redraw).toHaveBeenLastCalledWith(undefined);
  });

  it("draws what waits at once when nothing more will come", () => {
    const { redraw, redraws } = start();
    redraws.now();
    expect(redraw).not.toHaveBeenCalled();
    redraws.add([0, 0, 1, 1]);
    redraws.add([2, 2, 3, 3]);
    redraws.now();
    redraws.now();
    expect(redraw.mock.calls).toEqual([[[0, 0, 1, 1]], [[2, 2, 3, 3]]]);
  });

  it("waits until the map is drawn, and then as long again for what is still loading", () => {
    const { redraw, redraws } = start();
    redraws.add([0, 0, 1, 1]);
    const ends = [redraws.drawing(), redraws.drawing()];
    redraws.add([0, 0, 1, 1]);
    vi.advanceTimersByTime(1000);
    ends[0]?.();
    vi.advanceTimersByTime(1000);
    expect(redraw).toHaveBeenCalledTimes(1);
    ends[1]?.();
    // It took two seconds.
    vi.advanceTimersByTime(1900);
    expect(redraw).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(200);
    expect(redraw).toHaveBeenCalledTimes(2);
  });

  it("does not wait forever for a map that is always drawn", () => {
    const { redraw, redraws } = start();
    redraws.add([0, 0, 1, 1]);
    redraws.drawing();
    redraws.add([0, 0, 1, 1]);
    vi.advanceTimersByTime(9000);
    expect(redraw).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1100);
    expect(redraw).toHaveBeenCalledTimes(2);
  });

  it("draws nothing after it is stopped", () => {
    const { redraw, redraws } = start();
    redraws.add([0, 0, 1, 1]);
    redraws.add([0, 0, 1, 1]);
    redraws.stop();
    redraws.add([0, 0, 1, 1]);
    redraws.now();
    vi.advanceTimersByTime(60_000);
    expect(redraw).toHaveBeenCalledTimes(1);
  });
});

describe("AtOnce", () => {
  it("runs only some at the same time, in their order", async () => {
    vi.useRealTimers();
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
