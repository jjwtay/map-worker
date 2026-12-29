/** The layers that the demo begins with. */
import type { ShapefileLayer } from "@map-worker/shapefile";

import { COASTS, ROADS } from "../files.js";

export interface FirstLayer {
  readonly layer: ShapefileLayer & { readonly title: string };
  /** How many bytes its files have together. */
  readonly bytes: number;
  readonly hint: string;
}

/** The lowest first. */
export const FIRST_LAYERS: readonly FirstLayer[] = [
  {
    layer: {
      name: "coast",
      title: "Coast",
      style: { stroke: "#0369a1", strokeWidth: 1.5 },
      levels: [
        { data: COASTS[0], maxScaleDenominator: 10_000_000 },
        { data: COASTS[1], maxScaleDenominator: 50_000_000 },
        { data: COASTS[2] },
      ],
    },
    bytes: 8_500_000,
    hint: "Three files, each for some scales.",
  },
  {
    layer: {
      name: "roads",
      title: "Roads",
      data: ROADS,
      style: { stroke: "#78716c", strokeWidth: 1 },
      rules: [
        {
          title: "Major highways",
          filter: { op: "=", field: "type", value: "Major Highway" },
          maxScaleDenominator: 10_000_000,
          style: { stroke: "#c2410c", strokeWidth: 2.5 },
        },
        {
          title: "Ferries",
          filter: { op: "like", field: "type", pattern: "Ferry%" },
          maxScaleDenominator: 10_000_000,
          style: { stroke: "#2563eb" },
        },
        { title: "Other roads", maxScaleDenominator: 5_000_000 },
      ],
    },
    bytes: 56_900_000,
    hint: "From zoom 6 on, all of them from zoom 7.",
  },
];
