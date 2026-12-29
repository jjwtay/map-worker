import { describe, expect, it } from "vitest";

import { Turns } from "../src/internal/turns.ts";

/** Keeps the thread busy. */
function work(milliseconds: number): void {
  const end = performance.now() + milliseconds;
  while (performance.now() < end);
}

describe("Turns", () => {
  it("lets messages through after a turn of all files together, and not of each", async () => {
    const turns = new Turns();
    const done: string[] = [];
    const file = async (name: string): Promise<void> => {
      for (let piece = 0; piece < 6; piece += 1) {
        work(5);
        done.push(name);
        await turns.next();
      }
    };
    const reading = [file("a"), file("b"), file("c"), file("d")];
    const before: number[] = [];
    const { port1, port2 } = new MessageChannel();
    port1.addEventListener("message", () => {
      before.push(done.length);
      port2.postMessage(0);
    });
    port1.start();
    port2.postMessage(0);
    await Promise.all(reading);
    port1.close();
    expect(done).toHaveLength(24);
    const pieces = before.slice(1).map((count, i) => count - (before[i] ?? 0));
    // Four files with three pieces each would be 12.
    expect(Math.max(...pieces)).toBeLessThan(8);
  });
});
