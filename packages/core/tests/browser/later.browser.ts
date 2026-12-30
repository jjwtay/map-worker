import { type ImageCacheOptions, MapWorker } from "@map-worker/core";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import type { SlowContract } from "./plugins/slow-contract.js";
import { squares } from "./plugins/squares-client.js";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const urlOf = (name: string): string => new URL(`./plugins/${name}.ts`, here).href;

/** A worker with a slow layer, and what happens to its squares. */
async function start({
  milliseconds = 1,
  cache,
}: { readonly milliseconds?: number; readonly cache?: ImageCacheOptions | false } = {}) {
  const worker = new MapWorker(cache === undefined ? {} : { cache });
  onTestFinished(() => worker.close());
  const errors = vi.fn<(error: unknown) => void>();
  worker.on("error", errors);
  const slow = await worker.addPlugin<SlowContract>({
    url: urlOf("slow"),
    options: { milliseconds },
  });
  const client = await worker.addProtocol(squares(urlOf("squares")));
  await client.link.addLayers(slow);
  const log: string[] = [];
  slow.on("message", ({ type, square }) => log.push(`${type} ${square}`));
  const has = async (...expected: readonly string[]): Promise<void> =>
    vi.waitFor(() => expect(log).toEqual(expected), { timeout: 5000 });
  return { client, slow, log, has, errors };
}
const wait = async (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

describe("drawLater", () => {
  it("draws into the cache when there is nothing else to do", async () => {
    const { client, log, has } = await start();
    await client.draw("slow", 0);
    await client.later("slow", 0, 1, 2);
    expect(log).toEqual(["begin 0", "end 0"]);
    await has("begin 0", "end 0", "begin 1", "end 1", "begin 2", "end 2");
    // The last image can still be on its way into the cache.
    await wait(50);
    expect((await client.draw("slow", 2)).image).toMatchObject({ width: 10 });
    await client.draw("slow", 1);
    expect(log).toHaveLength(6);
  });

  it("tells the plugin that nobody waits for the image", async () => {
    const { client, slow, has } = await start();
    const begun: unknown[] = [];
    slow.on("message", ({ type, ...rest }) => type === "begin" && begun.push(rest));
    await client.draw("slow", 0);
    await client.later("slow", 1);
    await has("begin 0", "end 0", "begin 1", "end 1");
    expect(begun).toEqual([{ square: 0 }, { square: 1, isAhead: true }]);
  });

  it("stops for a request, and goes on after it", async () => {
    const { client, log, has } = await start({ milliseconds: 300 });
    await client.later("slow", 1);
    await has("begin 1");
    await client.draw("slow", 5);
    expect(log.toSorted()).toEqual(["begin 1", "begin 5", "end 5", "stopped 1"]);
    await vi.waitFor(() => expect(log.slice(4)).toEqual(["begin 1", "end 1"]), { timeout: 5000 });
  });

  it("gives the image that it is drawing to a request for it", async () => {
    const { client, log, has } = await start({ milliseconds: 300 });
    await client.later("slow", 1);
    await has("begin 1");
    await client.draw("slow", 1);
    await wait(200);
    expect(log).toEqual(["begin 1", "end 1"]);
  });

  it("forgets what is dropped", async () => {
    const { client, log } = await start();
    await client.later("slow", 1, 2);
    await client.drop();
    await wait(300);
    expect(log).toEqual([]);
  });

  it("goes on when one fails, and says nothing of it", async () => {
    const { client, has, errors } = await start();
    await client.later("nowhere", 1);
    await client.later("slow", 13, 1);
    await has("begin 13", "begin 1", "end 1");
    expect(errors).not.toHaveBeenCalled();
  });

  it("does nothing without a cache", async () => {
    const { client, log } = await start({ cache: false });
    await client.later("slow", 1);
    await wait(300);
    expect(log).toEqual([]);
  });

  it("leaves nothing that is outdated", async () => {
    const { client, slow, log, has } = await start();
    await client.later("slow", 1);
    await has("begin 1", "end 1");
    await wait(50);
    slow.send({ type: "slow:again" });
    await client.draw("slow", 1);
    expect(log).toEqual(["begin 1", "end 1", "begin 1", "end 1"]);
  });

  it("tells a cache of one's own, which only gives images that the page asks for", async () => {
    const name = crypto.randomUUID();
    const channel = new BroadcastChannel(name);
    onTestFinished(() => channel.close());
    const told: unknown[] = [];
    channel.addEventListener("message", ({ data }) => told.push(data));
    const cache = { url: urlOf("told-cache"), options: { channel: name } };
    const { client } = await start({ cache });
    // Nothing waits for a cache, so what is drawn before it is there is not kept.
    await vi.waitFor(() => expect(told.splice(0)).toEqual(["loaded"]), { timeout: 5000 });
    await client.later("slow", 1);
    await vi.waitFor(() => expect(told).toEqual(["set ahead"]), { timeout: 5000 });
    await client.later("slow", 1);
    await wait(300);
    expect(told).toEqual(["set ahead"]);
    await client.draw("slow", 1);
    await client.draw("slow", 2);
    await vi.waitFor(() => expect(told).toEqual(["set ahead", "get image", "get nothing", "set"]));
  });
});
