/** Cuts lines and rings in degrees where a map ends. */
import { cutArea, cutLines, type MapEdge, type Rings } from "@mapez/geometry";

/** Longitudes and latitudes, one after the other. */
export type Flat = ArrayLike<number>;

/** In degrees. A longer step gets positions in between, since `@mapez/geometry` takes the short way. */
const LONG = 90;

/** The same line, on which the short way between two positions is the one that is written. */
function inShortSteps(positions: Flat): Flat {
  let isShort = true;
  for (let at = 2; at < positions.length; at += 2) {
    isShort &&= Math.abs((positions[at] ?? 0) - (positions[at - 2] ?? 0)) <= LONG;
  }
  if (isShort) {
    return positions;
  }
  const all: number[] = [];
  let [lastX, lastY] = [positions[0] ?? 0, positions[1] ?? 0];
  for (let at = 0; at < positions.length; at += 2) {
    const [x, y] = [positions[at] ?? 0, positions[at + 1] ?? 0];
    const steps = Math.ceil(Math.abs(x - lastX) / LONG);
    for (let step = 1; step < steps; step += 1) {
      all.push(lastX + ((x - lastX) * step) / steps, lastY + ((y - lastY) * step) / steps);
    }
    all.push(x, y);
    [lastX, lastY] = [x, y];
  }
  return all;
}

const only = (positions: Flat): Rings => {
  const lngLats = inShortSteps(positions);
  return { lngLats, ringEnds: [lngLats.length / 2] };
};

const partsOf = ({ lngLats, ringEnds }: { lngLats: Float64Array; ringEnds: Uint32Array }) =>
  Array.from(ringEnds, (end, index): Flat =>
    lngLats.subarray(2 * (ringEnds[index - 1] ?? 0), 2 * end),
  );

/** The parts of a line that are on the map. */
export const cutLine = (line: Flat, edge: MapEdge): readonly Flat[] =>
  partsOf(cutLines(only(line), edge));

/**
 * The rings around what a ring has inside, as far as it is on the map. They are led along the edge.
 *
 * Each ring of a shape is cut by itself. Counted together, as all shapes are filled, a hole is a hole
 * then too, and nobody has to know which rings belong together.
 */
export const cutRing = (ring: Flat, edge: MapEdge): readonly Flat[] =>
  cutArea(only(ring), edge).flatMap(partsOf);
