/** Makes reports that are symbols, for tests. */
import type { SymbolReport } from "@map-worker/features/drawing";

export interface TestSymbol extends Partial<Omit<SymbolReport, "geometry" | "symbol">> {
  /** Longitude and latitude. */
  readonly at?: readonly [number, number];
  readonly color?: string;
}

/** A filled square of 20 pixels at 0 and 0, unless `size` says otherwise. */
export function symbolOf({
  id = "1",
  at = [0, 0],
  color = "#ff0000",
  size = { width: 20, height: 20 },
  ...more
}: TestSymbol = {}): SymbolReport {
  const { width, height } = size;
  return {
    id,
    geometry: { type: "Point", coordinates: at },
    properties: {},
    size,
    symbol: () => ({
      width,
      height,
      marks: [
        {
          type: "path",
          transform: [width, 0, 0, height, 0, 0],
          data: "M0 0H1V1H0Z",
          fill: color,
        },
      ],
    }),
    rank: 0,
    time: 0,
    ...more,
  };
}
