/** Two projections of a sphere by simple formulas, for tests. Their units are degrees at the middle. */
import type { MapProjection } from "@map-worker/toolkit";

const RADIANS = Math.PI / 180;

/** Equal areas: each parallel is as long as it is on the globe, so meridians are curves. */
export const sinusoidal: MapProjection = {
  worldWidth: undefined,
  project: ({ lng, lat }) => ({ x: lng * Math.cos(lat * RADIANS), y: lat }),
  unproject: ({ x, y }) => ({ lng: x / Math.cos(y * RADIANS), lat: y }),
};

/** The south pole is in the middle at 0, 0, and the north is up along the meridian of Greenwich. */
export const polar: MapProjection = {
  worldWidth: undefined,
  project: ({ lng, lat }) => ({
    x: (90 + lat) * Math.sin(lng * RADIANS),
    y: (90 + lat) * Math.cos(lng * RADIANS),
  }),
  unproject: ({ x, y }) => ({
    lng: Math.atan2(x, y) / RADIANS,
    lat: Math.hypot(x, y) - 90,
  }),
};

/** A `.prj` with a name that the projections of a test know. */
export const projected = (name: string): string =>
  `PROJCS["${name}",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["Degree",0.0174532925199433]],PROJECTION["${name}"],UNIT["Meter",1]]`;
