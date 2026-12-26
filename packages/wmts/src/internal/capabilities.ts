/** Writes the capabilities, on the page: the half in the worker cannot import what this needs. */
import type { InnerLayer, OfferedLayers } from "@map-worker/core/protocol";
import type { TileGrid } from "@wmts-ts/grid";
import { tileMatrixSetOf } from "@wmts-ts/parser";
import type { Capabilities, Layer } from "@wmts-ts/wmts100";

import type { GetCapabilitiesOptions } from "../types.js";
import type { LayerDetails, Offered } from "./messages.js";

/** `layers` and those inside of them, each with what it has from the one around it. */
function flat(layers: readonly InnerLayer[], around?: InnerLayer): readonly InnerLayer[] {
  return layers.flatMap((layer) => {
    const { bounds = around?.bounds, queryable = around?.queryable } = layer;
    const styles = [...(around?.styles ?? []), ...(layer.styles ?? [])];
    const whole: InnerLayer = {
      ...layer,
      crs: [...(around?.crs ?? []), ...(layer.crs ?? [])],
      // A style of its own takes the place of one with the same name.
      styles: [...new Map(styles.map((style) => [style.name, style])).values()],
      ...(bounds !== undefined && { bounds }),
      ...(queryable !== undefined && { queryable }),
    };
    return [whole, ...flat(layer.layers ?? [], whole)];
  });
}

function stylesOf({ styles = [] }: InnerLayer): Layer["Style"] {
  return styles.length === 0
    ? // WMTS has to have one. This is what `getTile` takes for the default.
      [{ kind: "Style", Identifier: { value: "" }, isDefault: true }]
    : styles.map(({ name, title = name }) => ({
        kind: "Style",
        Identifier: { value: name },
        Title: [{ value: title }],
      }));
}

/** What WMTS says about a layer, or nothing when it is in none of the grids. */
function layerOf(
  layer: InnerLayer,
  { infoFormats, details: { grids, capabilities = {} } }: OfferedLayers<LayerDetails>,
): readonly Layer[] {
  const { name, title = name, crs = [], bounds, queryable = false } = layer;
  const links = grids.filter((grid) => crs.includes(grid.crs));
  if (links.length === 0) {
    return [];
  }
  return [
    {
      ...(Object.hasOwn(capabilities, name) && capabilities[name]),
      kind: "Layer",
      Identifier: { value: name },
      Title: [{ value: title }],
      ...(bounds !== undefined && {
        BoundingBox: [
          {
            kind: "WGS84BoundingBox",
            LowerCorner: [bounds[0], bounds[1]],
            UpperCorner: [bounds[2], bounds[3]],
          },
        ],
      }),
      Style: stylesOf(layer),
      Format: ["image/png"],
      ...(queryable && infoFormats.length > 0 && { InfoFormat: infoFormats }),
      TileMatrixSetLink: links.map(({ id }) => ({ kind: "TileMatrixSetLink", TileMatrixSet: id })),
    },
  ];
}

export function capabilitiesOf(
  title: string,
  { updateSequence, offered }: Offered,
  { crs = {} }: GetCapabilitiesOptions,
): Capabilities {
  const layers = offered.flatMap((one) => flat(one.layers).flatMap((layer) => layerOf(layer, one)));
  const used = new Set(
    layers.flatMap(({ TileMatrixSetLink }) => TileMatrixSetLink.map((link) => link.TileMatrixSet)),
  );
  const grids = new Map<string, TileGrid>(
    offered.flatMap(({ details }) => details.grids.map((grid) => [grid.id, grid])),
  );
  return {
    kind: "Capabilities",
    version: "1.0.0",
    updateSequence,
    ServiceIdentification: {
      kind: "ServiceIdentification",
      Title: [{ value: title }],
      ServiceType: { value: "OGC WMTS" },
      ServiceTypeVersion: ["1.0.0"],
    },
    Contents: {
      DatasetDescriptionSummary: layers,
      TileMatrixSet: [...grids.values()]
        .filter(({ id }) => used.has(id))
        .map((grid) =>
          tileMatrixSetOf(grid, Object.hasOwn(crs, grid.crs) ? crs[grid.crs] : undefined),
        ),
    },
  };
}
