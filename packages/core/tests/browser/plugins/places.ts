import {
  type FeatureEdit,
  type FeatureSource,
  type MapFeature,
  MapWorkerError,
  type PluginFactory,
} from "@map-worker/core/plugin";

import type { PlacesContract } from "./places-contract.js";

/** As in an application, whose bundler gives each plugin a copy of the class. */
class OtherError extends Error {
  override readonly name = "MapWorkerError";
  readonly code = "InvalidFeature";
}

function change(all: readonly MapFeature[], edit: FeatureEdit): readonly MapFeature[] {
  if (edit.type === "insert") {
    if (edit.feature.id === "bad") throw new OtherError("a bad id");
    return [...all, { ...edit.feature, id: edit.feature.id ?? "new" }];
  }
  if (!all.some(({ id }) => id === edit.id)) {
    throw new MapWorkerError("FeatureNotFound", `There is no "${edit.id}"`, edit.layer);
  }
  return edit.type === "delete"
    ? all.filter(({ id }) => id !== edit.id)
    : all.map((town) =>
        town.id === edit.id
          ? { ...town, properties: { ...town.properties, ...edit.properties } }
          : town,
      );
}

/** One layer with towns, and another around it that has no features. */
const places: PluginFactory<PlacesContract> = (host, { name, readOnly = false }) => {
  let towns: readonly MapFeature[] = [1, 2, 3].map((id) => ({
    id: `${id}`,
    geometry: { type: "Point", coordinates: [id, 50] },
    properties: { people: id * 1000 },
  }));
  const calls: string[] = [];

  const features: FeatureSource = {
    describe: (layer) =>
      layer === name
        ? { fields: [{ name: "people", type: "integer" }], filters: ["and", "not", ">"] }
        : undefined,
    async query({ limit, offset = 0, filter }, signal) {
      calls.push("query");
      if (filter?.op === "not") {
        // Never ends by itself.
        await new Promise((resolve) => signal.addEventListener("abort", resolve));
        calls.push("stopped");
      }
      return { features: towns.slice(offset, offset + limit), more: towns.length > offset + limit };
    },
    async count() {
      calls.push("count");
      return towns.length;
    },
    ...(!readOnly && {
      async edit(edits) {
        calls.push("edit");
        towns = edits.reduce(change, towns);
        host.invalidate({ layer: name });
        return { ids: edits.map((edit) => (edit.type === "insert" ? "new" : edit.id)) };
      },
    }),
  };
  return {
    layers: () => [{ name: `${name}-group`, crs: ["EPSG:3857"], layers: [{ name }] }],
    render: ({ width, height }) => new OffscreenCanvas(width, height),
    onRequest: () => calls,
    features,
  };
};

export default places;
