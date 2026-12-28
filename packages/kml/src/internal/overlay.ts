/** An image on the ground: where it is, and where its image comes from. */
import { type KmlDocument, parseColor, type RgbaColor } from "@kml-ts/parser";
import type { BoundingBox } from "@map-worker/core/plugin";
import type { Geometry } from "./geometry.js";

export type KmlFeature = NonNullable<KmlDocument["kml"]["AbstractFeatureGroup"]>;
export type GroundOverlay = Extract<KmlFeature, { readonly kind: "GroundOverlay" }>;

export type NetworkLink = Extract<KmlFeature, { readonly kind: "NetworkLink" }>;

/** In degrees. The longitude can be more than 180, for what goes over the antimeridian. */
export type Corner = readonly [longitude: number, latitude: number];
/** The lower left corner of the image, and the others counterclockwise. */
export type Corners = readonly [Corner, Corner, Corner, Corner];

export interface Overlay {
  readonly node: number;
  readonly corners: Corners;
  readonly bbox: BoundingBox;
  /** The link to the image. Without one, the area has a color only. */
  readonly href: string | undefined;
  readonly color: string;
  /** From 0 to 1. */
  readonly opacity: number;
  /** Which are on top of which: the higher ones. */
  readonly order: number;
}

const WHITE: RgbaColor = { red: 255, green: 255, blue: 255, alpha: 1 };

function colorOf(color: string | undefined): RgbaColor {
  try {
    return color === undefined ? WHITE : parseColor(color);
  } catch {
    return WHITE;
  }
}

function boxAround(corners: Corners): BoundingBox {
  const [x, y] = [corners.map(([longitude]) => longitude), corners.map(([, latitude]) => latitude)];
  const [west, east] = [Math.min(...x), Math.max(...x)];
  // What goes over the antimeridian is on both sides of the map.
  const isSplit = west < -180 || east > 180;
  return [isSplit ? -180 : west, Math.min(...y), isSplit ? 180 : east, Math.max(...y)];
}

/** The overlay of a feature, or nothing when it does not say where it is. */
export function overlayOf(
  node: number,
  { Icon, color, drawOrder = 0 }: GroundOverlay,
  geometry: Geometry | null,
): Overlay | undefined {
  // The GeoJSON has its corners, already turned by its rotation.
  const ring = geometry?.type === "Polygon" ? geometry.coordinates[0] : undefined;
  const [a, b, c, d] = (ring ?? []).map(([x = 0, y = 0]): Corner => [x, y]);
  if (a === undefined || b === undefined || c === undefined || d === undefined) {
    return undefined;
  }
  const corners = [a, b, c, d] as const;
  const { red, green, blue, alpha } = colorOf(color);
  return {
    node,
    corners,
    bbox: boxAround(corners),
    href: Icon?.href?.trim() || undefined,
    color: `rgb(${red} ${green} ${blue})`,
    opacity: alpha,
    order: drawOrder,
  };
}
