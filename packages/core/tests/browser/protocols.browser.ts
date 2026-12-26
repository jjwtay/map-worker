import { MapWorker, type PluginHandle } from "@map-worker/core";
import { describe, expect, expectTypeOf, it, onTestFinished, vi } from "vitest";

import type { PaintContract } from "./plugins/paint-contract.js";
import { type SquaresClient, squares, type SquaresOptions } from "./plugins/squares-client.js";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const urlOf = (name: string): string => new URL(`./plugins/${name}.ts`, here).href;

function start(): MapWorker {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  return worker;
}

const addPaint = (worker: MapWorker, ...names: string[]): Promise<PluginHandle<PaintContract>> =>
  worker.addPlugin<PaintContract>({ url: urlOf("paint"), options: { names } });

const addSquares = (worker: MapWorker, options?: SquaresOptions): Promise<SquaresClient> =>
  worker.addProtocol(squares(urlOf("squares"), options));

const drawn = (paint: PluginHandle<PaintContract>): Promise<number> =>
  paint.request({ type: "paint:count" });

describe("a protocol", () => {
  it("turns its requests into images and questions", async () => {
    const worker = start();
    const client = await addSquares(worker);
    expectTypeOf(client).toEqualTypeOf<SquaresClient>();
    await client.link.addLayers(await addPaint(worker, "red"));
    const { image, failed } = await client.draw("red");
    expect(image).toBeInstanceOf(ImageBitmap);
    expect(image).toMatchObject({ width: 10, height: 10 });
    expect(failed).toEqual([]);
    expect(await client.ask("red")).toEqual({
      answers: [{ layer: "red", infoFormat: "text/plain", content: "red 1 2 1" }],
      failed: [],
    });
  });

  it("shares the plugins and their images with the others", async () => {
    const worker = start();
    const paint = await addPaint(worker, "red");
    const [one, two] = [await addSquares(worker), await addSquares(worker)];
    await one.link.addLayers(paint);
    await two.link.addLayers(paint);
    await one.draw("red");
    await two.draw("red");
    expect(await drawn(paint)).toBe(1);
    const outdated = vi.fn();
    worker.on("outdated", outdated);
    paint.send({ type: "paint:again" });
    await two.draw("red");
    await one.draw("red");
    expect(await drawn(paint)).toBe(2);
    expect(outdated).toHaveBeenCalledExactlyOnceWith({ layer: "red" });
  });

  it("only has the layers that were added to it, also when they are in the cache", async () => {
    const worker = start();
    const [red, blue] = [await addPaint(worker, "red"), await addPaint(worker, "blue")];
    const [one, two] = [await addSquares(worker), await addSquares(worker)];
    await one.link.addLayers(red);
    await two.link.addLayers(blue);
    await one.draw("red");
    await expect(two.draw("red")).rejects.toMatchObject({ code: "LayerNotDefined", layer: "red" });
    await expect(two.ask("red")).rejects.toMatchObject({ code: "LayerNotDefined" });
    await two.draw("blue");
  });

  it("knows the layers, with the details that it was given", async () => {
    const worker = start();
    const client = await addSquares(worker);
    const paint = await addPaint(worker, "red");
    const { plugin } = await client.link.addLayers(paint, { color: "dark" });
    await client.link.addLayers(paint, { color: "light" });
    expect(await client.link.request({ type: "layers" })).toEqual([
      {
        plugin,
        layers: [{ name: "red", crs: ["EPSG:3857"], queryable: true }],
        infoFormats: ["text/plain"],
        details: { color: "light" },
      },
    ]);
  });

  it("follows the layers that a plugin gets later, until they are taken out", async () => {
    const worker = start();
    const [one, two] = [await addSquares(worker), await addSquares(worker)];
    const paint = await addPaint(worker, "red");
    const [ofOne, ofTwo] = [vi.fn(), vi.fn()];
    one.link.on("message", ofOne);
    two.link.on("message", ofTwo);
    const added = await one.link.addLayers(paint);
    await two.link.addLayers(paint);
    await paint.request({ type: "paint:names", names: ["red", "blue"] });
    await one.draw("blue");
    await added.remove();
    await added.remove();
    await expect(one.draw("red")).rejects.toMatchObject({ code: "LayerNotDefined" });
    await two.draw("blue");
    await paint.remove();
    await expect(two.draw("blue")).rejects.toMatchObject({ code: "LayerNotDefined" });
    expect(ofOne.mock.calls).toEqual([[["red"]], [["red", "blue"]], [[]]]);
    expect(ofTwo.mock.calls).toEqual([[["red"]], [["red", "blue"]], [[]]]);
  });

  it("hears when images of its own layers are outdated, and nothing about those of others", async () => {
    const worker = start();
    const [red, blue] = [await addPaint(worker, "red"), await addPaint(worker, "blue")];
    const [one, two] = [await addSquares(worker), await addSquares(worker)];
    const [ofAll, ofOne, ofTwo] = [vi.fn(), vi.fn(), vi.fn()];
    worker.on("outdated", ofAll);
    const stop = one.link.on("outdated", ofOne);
    two.link.on("outdated", ofTwo);
    const added = await one.link.addLayers(red);
    await two.link.addLayers(red);
    await two.link.addLayers(blue);
    red.send({ type: "paint:again" });
    blue.send({ type: "paint:again" });
    await drawn(blue);
    expect(ofAll.mock.calls).toEqual([[{ layer: "red" }], [{ layer: "blue" }]]);
    expect(ofOne.mock.calls).toEqual([[{ layer: "red" }]]);
    expect(ofTwo.mock.calls).toEqual([[{ layer: "red" }], [{ layer: "blue" }]]);
    await added.remove();
    red.send({ type: "paint:again" });
    await drawn(red);
    expect(ofOne).toHaveBeenCalledOnce();
    await one.link.addLayers(red);
    stop();
    // A layer that is gone was still one of the protocol.
    await red.remove();
    expect(ofOne).toHaveBeenCalledOnce();
    expect(ofTwo).toHaveBeenLastCalledWith({ layer: "red" });
    expect(ofTwo).toHaveBeenCalledTimes(4);
  });

  it("that fails on its layers does not stop the others", async () => {
    const worker = start();
    const failed = vi.fn();
    worker.on("error", failed);
    const [bad, good] = [await addSquares(worker, { fails: "layers" }), await addSquares(worker)];
    const paint = await addPaint(worker, "red");
    await bad.link.addLayers(paint);
    await good.link.addLayers(paint);
    await paint.request({ type: "paint:names", names: ["blue"] });
    await good.draw("blue");
    expect(failed).toHaveBeenCalledTimes(2);
    expect(failed.mock.calls[0]?.[0]).toMatchObject({
      code: "PluginFailed",
      message: expect.stringContaining("too many"),
    });
  });

  it("refuses a limit that cannot be one", async () => {
    const { link } = await addSquares(start());
    await expect(link.request({ type: "layers" }, { timeoutMs: -1 })).rejects.toBeInstanceOf(
      RangeError,
    );
  });
});

describe("addProtocol", () => {
  it("says why a protocol cannot be loaded", async () => {
    const worker = start();
    await expect(worker.addProtocol(squares(urlOf("missing")))).rejects.toMatchObject({
      code: "PluginNotLoaded",
      message: expect.stringContaining("missing"),
    });
    await expect(addSquares(worker, { fails: "init" })).rejects.toMatchObject({
      code: "PluginNotLoaded",
      message: expect.stringContaining("no squares"),
    });
  });
});

describe("addLayers", () => {
  it("says why a protocol cannot have the layers, and leaves it and the others as they were", async () => {
    const worker = start();
    const [picky, other] = [await addSquares(worker, { fails: "check" }), await addSquares(worker)];
    const paint = await addPaint(worker, "red");
    const told = vi.fn();
    picky.link.on("message", told);
    await expect(picky.link.addLayers(paint)).rejects.toMatchObject({
      name: "MapWorkerError",
      code: "InvalidLayer",
      message: "no details for red",
    });
    await expect(picky.draw("red")).rejects.toMatchObject({ code: "LayerNotDefined" });
    expect(told).not.toHaveBeenCalled();
    await other.link.addLayers(paint);
    await other.draw("red");
    await picky.link.addLayers(paint, {});
    await picky.draw("red");
  });

  it("refuses a plugin that was removed, or is of another worker", async () => {
    const worker = start();
    const { link } = await addSquares(worker);
    const paint = await addPaint(worker, "red");
    await paint.remove();
    await expect(link.addLayers(paint)).rejects.toMatchObject({ code: "Closed" });
    const other = await addPaint(start(), "red");
    await expect(link.addLayers(other)).rejects.toBeInstanceOf(TypeError);
  });
});
