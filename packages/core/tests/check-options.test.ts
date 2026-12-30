import { checkDrawOptions, checkInfoOptions } from "@map-worker/core/protocol";
import { describe, expect, it } from "vitest";

/** What `check` throws, as its class and message. */
function thrown(check: () => void): unknown {
  try {
    check();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("checkDrawOptions", () => {
  it.each([
    { layers: ["roads"] },
    { layers: ["roads", "rivers"], styles: ["night", ""] },
    { layers: ["roads"], pixelRatio: 1.5 },
    { layers: ["roads"], bgcolor: "#00fFa0" },
    { layers: ["roads"], styles: undefined, pixelRatio: undefined, bgcolor: undefined },
  ])("takes %o", (options) => {
    expect(thrown(() => checkDrawOptions(options))).toBeUndefined();
  });

  it.each([
    [{ layers: [] }, "layers has to have at least one item"],
    [
      { layers: ["roads"], styles: ["night", "day"] },
      "styles has to have an item for each of the 1 layers, got 2",
    ],
    [{ layers: ["roads"], pixelRatio: 0 }, "pixelRatio has to be more than 0, got 0"],
    [
      { layers: ["roads"], pixelRatio: Number.POSITIVE_INFINITY },
      "pixelRatio has to be more than 0, got Infinity",
    ],
    [{ layers: ["roads"], pixelRatio: Number.NaN }, "pixelRatio has to be more than 0, got NaN"],
    [{ layers: ["roads"], bgcolor: "red" }, 'bgcolor has to be #RRGGBB, got "red"'],
    [{ layers: ["roads"], bgcolor: "#00ff0" }, 'bgcolor has to be #RRGGBB, got "#00ff0"'],
    [{ layers: ["roads"], bgcolor: "0x00ff00" }, 'bgcolor has to be #RRGGBB, got "0x00ff00"'],
  ])("refuses %o", (options, message) => {
    expect(thrown(() => checkDrawOptions(options))).toEqual(new RangeError(message));
  });
});

describe("checkInfoOptions", () => {
  it.each([
    {},
    { queryLayers: ["roads"], featureCount: 10 },
    { queryLayers: undefined, featureCount: undefined },
  ])("takes %o", (options) => {
    expect(thrown(() => checkInfoOptions(options))).toBeUndefined();
  });

  it.each([
    [{ queryLayers: [] }, "queryLayers has to have at least one item"],
    [{ featureCount: 0 }, "featureCount has to be a whole number from 1, got 0"],
    [{ featureCount: 1.5 }, "featureCount has to be a whole number from 1, got 1.5"],
    [{ featureCount: Number.NaN }, "featureCount has to be a whole number from 1, got NaN"],
  ])("refuses %o", (options, message) => {
    expect(thrown(() => checkInfoOptions(options))).toEqual(new RangeError(message));
  });
});
