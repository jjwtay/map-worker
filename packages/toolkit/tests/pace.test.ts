import { Pace } from "@map-worker/toolkit/loading";
import { describe, expect, it } from "vitest";

/** Works for some milliseconds, without letting anything through. */
function work(milliseconds: number): void {
  const end = performance.now() + milliseconds;
  while (performance.now() < end);
}

/** How many steps until it wants to rest, or `most`. */
function stepsOf(pace: Pace, most: number): number {
  let steps = 1;
  while (!pace.isTired() && steps < most) {
    steps += 1;
  }
  return steps;
}

describe("Pace", () => {
  it("is tired after working for a while, and not before", async () => {
    const pace = new Pace(new AbortController().signal);
    expect(pace.isTired()).toBe(false);
    work(15);
    expect(stepsOf(pace, 100)).toBeLessThan(10);
    await pace.rest();
    expect(pace.isTired()).toBe(false);
  });

  it("lets messages through when it rests", async () => {
    const pace = new Pace(new AbortController().signal);
    const heard: string[] = [];
    const { port1, port2 } = new MessageChannel();
    port1.addEventListener("message", ({ data }) => heard.push(String(data)));
    port1.start();
    port2.postMessage("stop");
    // A message can take more than one turn to arrive.
    for (let turn = 0; turn < 50 && heard.length === 0; turn += 1) {
      await pace.rest();
    }
    port1.close();
    expect(heard).toEqual(["stop"]);
  });

  it("ends the work when it was stopped", async () => {
    const pace = new Pace(AbortSignal.abort(new Error("moved on")));
    await expect(pace.rest()).rejects.toThrow("moved on");
  });
});
