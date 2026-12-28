import type { BoundingBox } from "@map-worker/core/plugin";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Arrivals } from "../src/internal/arrivals.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

const start = () => {
  const redraw = vi.fn<(area: BoundingBox | undefined) => void>();
  return { redraw, arrivals: new Arrivals(redraw) };
};

it("draws the first again at once, and those right after it together", () => {
  const { redraw, arrivals } = start();
  arrivals.add([0, 0, 1, 1]);
  expect(redraw.mock.calls).toEqual([[[0, 0, 1, 1]]]);
  arrivals.add([2, 2, 3, 3]);
  arrivals.add([5, 1, 6, 2]);
  expect(redraw).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(250);
  expect(redraw.mock.calls.slice(1)).toEqual([[[2, 1, 6, 3]]]);
  vi.advanceTimersByTime(1000);
  expect(redraw).toHaveBeenCalledTimes(2);
  arrivals.add([7, 7, 8, 8]);
  expect(redraw).toHaveBeenLastCalledWith([7, 7, 8, 8]);
});

it("waits longer while there is more, up to a second, since drawing slows down the rest", () => {
  const { redraw, arrivals } = start();
  const begin = Date.now();
  const times: number[] = [];
  redraw.mockImplementation(() => times.push(Date.now() - begin));
  for (let count = 0; count < 400; count += 1) {
    arrivals.add([0, 0, 1, 1]);
    vi.advanceTimersByTime(10);
  }
  expect(times).toEqual([0, 250, 750, 1750, 2750, 3750]);
  // After a pause without anything, it is as at the start.
  vi.advanceTimersByTime(3000);
  redraw.mockClear();
  arrivals.add([0, 0, 1, 1]);
  arrivals.add([0, 0, 1, 1]);
  vi.advanceTimersByTime(250);
  expect(redraw).toHaveBeenCalledTimes(2);
});

it("draws all again when one of them has no area", () => {
  const { redraw, arrivals } = start();
  arrivals.add([0, 0, 1, 1]);
  arrivals.add(undefined);
  arrivals.add([2, 2, 3, 3]);
  vi.advanceTimersByTime(250);
  expect(redraw).toHaveBeenLastCalledWith(undefined);
});

it("draws nothing after it is stopped", () => {
  const { redraw, arrivals } = start();
  arrivals.add([0, 0, 1, 1]);
  arrivals.add([0, 0, 1, 1]);
  arrivals.stop();
  arrivals.add([0, 0, 1, 1]);
  vi.advanceTimersByTime(1000);
  expect(redraw).toHaveBeenCalledTimes(1);
});

it("waits until the map is drawn, and then as long again for what is still loading", () => {
  const { redraw, arrivals } = start();
  arrivals.add([0, 0, 1, 1]);
  const ends = [arrivals.drawing(), arrivals.drawing()];
  arrivals.add([0, 0, 1, 1]);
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
  const { redraw, arrivals } = start();
  arrivals.add([0, 0, 1, 1]);
  arrivals.drawing();
  arrivals.add([0, 0, 1, 1]);
  vi.advanceTimersByTime(9000);
  expect(redraw).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1100);
  expect(redraw).toHaveBeenCalledTimes(2);
});
