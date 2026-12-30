/** The icon of a point: which image it has, and how that is placed. */
import type { KmlStyle } from "./kml-style.js";

type IconStyle = NonNullable<KmlStyle["IconStyle"]>;

/** What Google Earth shows for a point without an icon. Its tip is at the point. */
const PUSHPIN = "https://maps.google.com/mapfiles/kml/pushpin/ylw-pushpin.png";
const PUSHPIN_TIP: HotSpot = { x: 20, y: 2, xunits: "pixels", yunits: "pixels" };

/** The longer side of an icon with the scale 1, in pixels of the page. */
const SIZE = 32;
const LARGEST_SCALE = 10;

type HotSpot = NonNullable<IconStyle["hotSpot"]>;

export interface Icon {
  readonly href: string;
  /** Its longer side, in pixels of the page. */
  readonly size: number;
  /** Clockwise, in degrees. */
  readonly heading: number;
  /** The image is multiplied with it, as CSS. */
  readonly color: string;
  readonly opacity: number;
  /** What of the image is at the point. Without it, that is the middle. */
  readonly hotSpot?: HotSpot;
  /** The part of an image that has many icons, from the lower left corner. */
  readonly part?: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
}

/** The icon of a style, or nothing when the style says that there is none. */
export function iconOf(
  { Icon: link, scale = 1, heading = 0, hotSpot }: IconStyle,
  color: { readonly css: string; readonly opacity: number },
): Icon | undefined {
  const href = link === undefined ? PUSHPIN : (link.href?.trim() ?? "");
  if (href === "" || scale <= 0) {
    return undefined;
  }
  const spot = hotSpot ?? (link === undefined ? PUSHPIN_TIP : undefined);
  const part = { x: 0, y: 0, w: 0, h: 0 };
  // Only the KML of Google Earth has it, and not KML 2.3.
  const cut = link !== undefined && "BasicLinkSimpleExtensionGroup" in link ? link : undefined;
  for (const { kind, value } of cut?.BasicLinkSimpleExtensionGroup ?? []) {
    switch (kind) {
      case "gx:x":
        part.x = value;
        break;
      case "gx:y":
        part.y = value;
        break;
      case "gx:w":
        part.w = value;
        break;
      case "gx:h":
        part.h = value;
        break;
    }
  }
  return {
    href,
    size: SIZE * Math.min(LARGEST_SCALE, scale),
    heading,
    color: color.css,
    opacity: color.opacity,
    ...(spot !== undefined && { hotSpot: spot }),
    ...(part.w > 0 && part.h > 0 && { part }),
  };
}

/** How far an icon can reach from its point, in pixels of the page, whatever its hot spot is. */
export const reachOfIcon = ({ size }: Icon): number => size * Math.SQRT2 + 1;
