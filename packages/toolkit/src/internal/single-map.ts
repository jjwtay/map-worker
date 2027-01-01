import type { MapEdge } from "@mapez/geometry";
import type { BoundingBox } from "@map-worker/core/plugin";

import type { Position, Projection } from "../projection-types.js";
import { curved } from "./curved.js";
import { boxOfMap, mapEnd, type MapEnd, placesAlong } from "./map-end.js";

const NOWHERE: Position = [NaN, NaN];
/** In degrees and as a part of the size of the map, for what is between the places along the edge. */
const [DEGREES, PART] = [0.01, 0.01];

/** A map with an edge, and the boxes around all of it. */
interface Ended {
  readonly end: MapEnd;
  readonly limits: { readonly degrees: BoundingBox; readonly map: BoundingBox } | undefined;
}

function limitsOf(edge: MapEdge, project: Projection["project"]): Ended["limits"] {
  const places = placesAlong(edge).map((place) => project(...place));
  const [x, y] = [places.map(([at]) => at), places.map(([, at]) => at)];
  const [west, south, east, north] = [
    Math.min(...x),
    Math.min(...y),
    Math.max(...x),
    Math.max(...y),
  ];
  const [across, up] = [PART * (east - west), PART * (north - south)];
  if (!Number.isFinite(across) || !Number.isFinite(up)) {
    return undefined;
  }
  const [left, bottom, right, top] = boxOfMap(edge);
  return {
    degrees: [
      Math.max(-180, left - DEGREES),
      Math.max(-90, bottom - DEGREES),
      Math.min(180, right + DEGREES),
      Math.min(90, top + DEGREES),
    ],
    map: [west - across, south - up, east + across, north + up],
  };
}

/**
 * Makes the projection of a map that shows each place once, up to its edge.
 *
 * @param edgeOf - Gives the edge. It can take some time to find it, so it is only asked when something is
 * drawn: an application can list many systems.
 */
export function singleMap(
  { project, unproject, meters }: Pick<Projection, "project" | "unproject" | "meters">,
  edgeOf: () => MapEdge | undefined,
): Projection {
  let known: { readonly ended: Ended | undefined } | undefined;
  const ended = (): Ended | undefined => {
    if (known === undefined) {
      const edge = edgeOf();
      known = { ended: edge && { end: mapEnd(edge), limits: limitsOf(edge, project) } };
    }
    return known.ended;
  };
  const isOnMap = (longitude: number, latitude: number): boolean =>
    ended()?.end.has(longitude, latitude) ?? true;

  const projection = curved(
    {
      project: (longitude, latitude) =>
        isOnMap(longitude, latitude) ? project(longitude, latitude) : NOWHERE,
      unproject: (x, y) => {
        const place = unproject(x, y);
        return place !== undefined && isOnMap(...place) ? place : undefined;
      },
      meters,
    },
    { limits: () => ended()?.limits },
  );
  return {
    ...projection,
    get edge() {
      return ended()?.end.edge;
    },
  };
}
