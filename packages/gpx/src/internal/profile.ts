/** Makes the profile of a track or a route from what was recorded. */
import { distanceBetween } from "@gpx-ts/stats";

import type { GpxProfile } from "../types.js";
import type { Recording } from "./recording.js";

type List = Float32Array | Float64Array;

/** How far each position is from the beginning. Nothing is added from one segment to the next. */
function distancesOf({ positions, parts }: Recording): Float64Array {
  const distances = new Float64Array(positions.length / 2);
  const starts = new Set(parts);
  const at = (index: number) => ({
    lon: positions[2 * index] ?? 0,
    lat: positions[2 * index + 1] ?? 0,
  });
  let last = at(0);
  for (let index = 1; index < distances.length; index += 1) {
    const next = at(index);
    const step = starts.has(index) ? 0 : distanceBetween(last, next);
    distances[index] = (distances[index - 1] ?? 0) + step;
    last = next;
  }
  return distances;
}

/** Where the lowest and the highest value in a part of a list are, if there is any. */
function extremes(list: List, from: number, to: number): readonly number[] {
  let [lowest, highest]: [number | undefined, number | undefined] = [undefined, undefined];
  for (let index = from; index < to; index += 1) {
    const value = list[index] ?? Number.NaN;
    if (!Number.isNaN(value)) {
      lowest = lowest !== undefined && (list[lowest] ?? 0) <= value ? lowest : index;
      highest = highest !== undefined && (list[highest] ?? 0) >= value ? highest : index;
    }
  }
  return lowest === undefined || highest === undefined ? [] : [lowest, highest];
}

/** Chooses `most` positions at the most, in their order. */
function chosen({ values }: Recording, count: number, most: number): readonly number[] {
  // Those that matter most come first, for when there is no room for all.
  const all = [0, count - 1, ...values.flatMap(([, list]) => extremes(list, 0, count))];
  const kept = new Set([...new Set(all)].slice(0, most));
  // Two of each stretch, so that every hill is there that a chart has room for.
  const stretches = Math.floor((most - kept.size) / 2);
  const [, shape] = values[0] ?? [];
  for (let stretch = 0; stretch < stretches; stretch += 1) {
    const from = Math.floor((stretch * count) / stretches);
    const to = Math.floor(((stretch + 1) * count) / stretches);
    const found = shape === undefined ? [] : extremes(shape, from, to);
    for (const index of found.length === 0 ? [from] : found) {
      kept.add(index);
    }
  }
  return [...kept].toSorted((a, b) => a - b);
}

/**
 * The profile of what was recorded.
 *
 * @param most - How many positions it can have. Without it, it has all.
 */
export function profileOf(recording: Recording, most = Infinity): GpxProfile {
  if (!(most >= 2) || (most !== Infinity && !Number.isInteger(most))) {
    throw new RangeError(`most has to be a whole number from 2: ${most}`);
  }
  const { positions, parts, time, values } = recording;
  const count = positions.length / 2;
  const indexes =
    count <= most ? Array.from({ length: count }, (_, i) => i) : chosen(recording, count, most);
  const distances = distancesOf(recording);
  const from = (list: List): Float64Array =>
    Float64Array.from(indexes, (index) => list[index] ?? Number.NaN);
  const starts = Array.from(parts, (start) => indexes.findIndex((index) => index >= start));
  return {
    positions: count,
    // A short segment can have lost all of its positions.
    starts: Uint32Array.from(new Set(starts.filter((start) => start !== -1))),
    longitude: Float64Array.from(indexes, (index) => positions[2 * index] ?? 0),
    latitude: Float64Array.from(indexes, (index) => positions[2 * index + 1] ?? 0),
    distance: from(distances),
    ...(time !== undefined && { time: from(time) }),
    ...Object.fromEntries(values.map(([name, list]) => [name, Float32Array.from(from(list))])),
  };
}
