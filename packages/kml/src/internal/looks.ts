/** Turns the styles of KML into looks to draw with, and keeps each look once. */
import { type Look, lookOf } from "@map-worker/features/drawing";
import { parseColor, type KmlStyleResolver, type RgbaColor } from "@kml-ts/parser";

import { type Icon, iconOf } from "./icon.js";

export type KmlStyle = ReturnType<KmlStyleResolver>["style"];
export type ShapeKind = "area" | "line" | "point";

/** How many shades a random color can have, so that there are not as many looks as shapes. */
const SHADES = 12;

interface ColorStyle {
  readonly color?: string;
  readonly colorMode?: string;
}

const css = ({ red, green, blue, alpha }: RgbaColor): string =>
  `rgb(${red} ${green} ${blue} / ${alpha})`;

/** What KML has when a style does not say it. */
const WHITE = "ffffffff";

/**
 * The color of a style. A random one is a shade of it, which stays the same for a shape.
 */
function rgbaOf({ color = WHITE, colorMode }: ColorStyle, seed: number): RgbaColor {
  const rgba = parseColor(color);
  if (colorMode !== "random") {
    return rgba;
  }
  const shade = (value: number, step: number): number =>
    Math.round((value * (((seed * step) % SHADES) + 1)) / SHADES);
  return {
    red: shade(rgba.red, 5),
    green: shade(rgba.green, 7),
    blue: shade(rgba.blue, 11),
    alpha: rgba.alpha,
  };
}

const colorOf = (style: ColorStyle, seed: number): string => css(rgbaOf(style, seed));

/** How a shape is drawn. A point that has an icon is only drawn as a circle when that is missing. */
interface Drawing {
  readonly look: Look;
  readonly icon?: Icon;
}

const NOTHING = lookOf({ fill: "none", stroke: "none", strokeWidth: 0, pointRadius: 0 });

function drawingOf(style: KmlStyle, kind: ShapeKind, seed: number): Drawing {
  const { PolyStyle: area = {}, LineStyle: line = {}, IconStyle: point = {} } = style;
  const strokeWidth = line.width ?? 1;
  switch (kind) {
    case "area": {
      const fill = area.fill === false ? "none" : colorOf(area, seed);
      const stroke = area.outline === false ? "none" : colorOf(line, seed);
      return { look: lookOf({ fill, stroke, strokeWidth }) };
    }
    case "line":
      return { look: lookOf({ stroke: colorOf(line, seed), strokeWidth }) };
    case "point": {
      const { red, green, blue, alpha } = rgbaOf(point, seed);
      const icon = iconOf(point, { css: `rgb(${red} ${green} ${blue})`, opacity: alpha });
      const look = lookOf({
        // A white circle with a white line could not be seen.
        fill: point.color === undefined ? "#3388ff" : colorOf(point, seed),
        stroke: "white",
        strokeWidth: 1,
        pointRadius: 5 * Math.min(4, point.scale ?? 1),
      });
      return icon === undefined ? { look: NOTHING } : { look, icon };
    }
  }
}

/** The looks of a file. Shapes only have the number of theirs. */
export class Looks {
  readonly all: Look[] = [];
  /** The icons, by the numbers of their looks. */
  readonly icons = new Map<number, Icon>();
  readonly #numbers = new Map<string, number>();

  /** @param resolve - Gives the address of the image of an icon. */
  numberOf(
    style: KmlStyle,
    kind: ShapeKind,
    seed: number,
    resolve: (href: string) => string,
  ): number {
    const { look, icon } = drawingOf(style, kind, seed);
    const drawing: Drawing = {
      look,
      ...(icon !== undefined && { icon: { ...icon, href: resolve(icon.href) } }),
    };
    const key = JSON.stringify(drawing);
    const known = this.#numbers.get(key);
    if (known !== undefined) {
      return known;
    }
    const number = this.all.length;
    this.#numbers.set(key, number);
    this.all.push(drawing.look);
    if (drawing.icon !== undefined) {
      this.icons.set(number, drawing.icon);
    }
    return number;
  }
}
