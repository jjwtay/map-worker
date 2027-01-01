/** Public types of projections: between degrees, in which features are kept, and the CRSs of maps. */
import type { MapEdge } from "@mapez/geometry";
import type { BoundingBox } from "@map-worker/core/plugin";

/** A place, with x or the longitude first. */
export type Position = readonly [x: number, y: number];

/**
 * How a plugin goes from degrees to the units of a CRS and back. `projectionOf` gives it.
 *
 * Both always need the whole position: on a map of a pole, x depends on the longitude and the latitude.
 */
export interface Projection {
  /**
   * Gives the place of a longitude and latitude on the map. A longitude past 180 is in the next copy
   * of the world, if the map repeats it. Where the map cannot show it, the numbers are not finite.
   */
  readonly project: (longitude: number, latitude: number) => Position;
  /** Gives the longitude and latitude of a place, or `undefined` where the map has no earth. */
  readonly unproject: (x: number, y: number) => Position | undefined;
  /** Gives the box on the map around all that is in a box of degrees. It can be somewhat larger. */
  readonly projectBox: (box: BoundingBox) => BoundingBox;
  /** Gives the box of degrees around all that is in a box of the map. It can be somewhat larger. */
  readonly unprojectBox: (box: BoundingBox) => BoundingBox;
  /**
   * Whether all meridians are vertical lines and all parallels horizontal ones, as on most maps of
   * the web. Then a box of degrees is a box on the map too.
   */
  readonly isCylindrical: boolean;
  /** Whether the map shows the world again and again to the left and right. */
  readonly isRepeated: boolean;
  /** How many meters a unit has, at the equator. */
  readonly meters: number;
  /**
   * Where a map ends that shows each place once: at a circle, beyond which it has no places, or at a
   * meridian. All that draws cuts shapes there.
   */
  readonly edge?: MapEdge | undefined;
}

/**
 * What an application gives for a coordinate system that is not built in. `Proj4Projection` of
 * `@mapez/mapi-proj4` is one, for all that proj4js knows.
 */
export interface MapProjection {
  /** How wide the world is in its units, when the map repeats it to the left and right. */
  readonly worldWidth: number | undefined;
  /**
   * How many meters a unit has, for the scale of a map.
   *
   * @defaultValue `1`, or that of a degree at the equator when the world is 360 wide
   */
  readonly metersPerUnit?: number;
  /**
   * Where the map ends, if shapes have to be cut there: at a meridian, or at a circle around its middle.
   * It is only asked for once something is drawn, and not when there is a `worldWidth`.
   *
   * @defaultValue Nothing is cut
   */
  readonly edge?: MapEdge | undefined;
  /** Gives the place of a position on the map. It is not finite where the map cannot show it. */
  readonly project: (place: { readonly lat: number; readonly lng: number }) => {
    readonly x: number;
    readonly y: number;
  };
  /** Gives the position of a place, from -180 to 180, or `undefined` where there is no earth. */
  readonly unproject: (point: {
    readonly x: number;
    readonly y: number;
  }) => { readonly lat: number; readonly lng: number } | undefined;
}

/**
 * The default export of a module of yours that gives the projections of coordinate systems. It runs in
 * the worker.
 *
 * @param definition - A code such as `EPSG:5041`, or the text of the `.prj` of a shapefile.
 * @returns The projection, or `undefined` for one that it does not know.
 *
 * @example
 * ```ts
 * import { Proj4Projection } from "@mapez/mapi-proj4";
 * import type { Projections } from "@map-worker/toolkit";
 *
 * const projections: Projections = (definition) => new Proj4Projection(definition);
 * export default projections;
 * ```
 */
export type Projections = (definition: string) => MapProjection | undefined;
