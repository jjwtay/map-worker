/** Two projections of a sphere by simple formulas, for tests. Their units are degrees at the middle. */
const RADIANS = Math.PI / 180;

/** Equal areas: each parallel is as long as it is on the globe, so meridians are curves. */
export const sinusoidal = {
  forward: ([x = 0, y = 0]: readonly number[]): number[] => [x / Math.cos(y * RADIANS), y],
  inverse: ([lon = 0, lat = 0]: readonly number[]): number[] => [
    lon * Math.cos(lat * RADIANS),
    lat,
  ],
};

/** The south pole is in the middle at 0, 0, and the north is up along the meridian of Greenwich. */
export const polar = {
  forward: ([x = 0, y = 0]: readonly number[]): number[] => [
    Math.atan2(x, y) / RADIANS,
    Math.hypot(x, y) - 90,
  ],
  inverse: ([lon = 0, lat = 0]: readonly number[]): number[] => [
    (90 + lat) * Math.sin(lon * RADIANS),
    (90 + lat) * Math.cos(lon * RADIANS),
  ],
};

/** A `.prj` with a name that a projector of a test knows. */
export const projected = (name: string): string =>
  `PROJCS["${name}",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["Degree",0.0174532925199433]],PROJECTION["${name}"],UNIT["Meter",1]]`;
