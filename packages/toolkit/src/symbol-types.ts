/** Public types of symbols at places, for `@map-worker/toolkit/drawing`. */
import type { FeatureGeometry } from "@map-worker/core/plugin";

import type { Painter, Size } from "./drawing-types.js";
import type { Report } from "./live-types.js";

/** What the parts of a symbol have in common. */
interface MarkLook {
  /**
   * Turns the coordinates of the part into pixels of the symbol, by the six numbers that `transform`
   * of a canvas takes.
   */
  readonly transform: readonly [a: number, b: number, c: number, d: number, e: number, f: number];
  /** The color of the filling, as CSS writes it. Without it, it is not filled. */
  readonly fill?: string;
  /** The color of the lines. Without it, there are none. */
  readonly stroke?: string;
  /** The width of the lines, before `transform`. */
  readonly strokeWidth?: number;
}

/** Lines and areas of a symbol. They are filled first, and then their lines are drawn. */
export interface SymbolPath extends MarkLook {
  /** Which part it is. */
  readonly type: "path";
  /** The data of an SVG path. */
  readonly data: string;
  /** What is inside, as SVG has it. Without it, it is `nonzero`. */
  readonly fillRule?: "nonzero" | "evenodd";
  /** The lengths of dashes and gaps, before `transform`. Without it, the lines are solid. */
  readonly dashes?: readonly number[];
}

/** A text of a symbol. Its edge is drawn first, and then it is filled. */
export interface SymbolText extends MarkLook {
  /** Which part it is. */
  readonly type: "text";
  /** The text, in one line. */
  readonly text: string;
  /** The left side, the middle or the right side of the text, by `align`. */
  readonly x: number;
  /** The height of the line that the letters stand on. */
  readonly y: number;
  /** Where `x` is in the text. */
  readonly align: "left" | "center" | "right";
  /** The font, as CSS writes it. */
  readonly font: string;
}

/** A part of a symbol, as plain data. */
export type SymbolMark = SymbolPath | SymbolText;

/** A symbol as plain data. Those of `@avwx-ts/symbols` and `@aixm-ts/symbols` fit. */
export interface DrawnSymbol extends Size {
  /** Its parts, the lowest first. */
  readonly marks: readonly SymbolMark[];
}

/** A report that is a symbol at a place. */
export interface SymbolReport extends Report {
  /** The place, in degrees. */
  readonly geometry: Extract<FeatureGeometry, { readonly type: "Point" }>;
  /** The size of the symbol. */
  readonly size: Size;
  /** The pixel of the symbol that is at the place, from its left and its top. Without it, its middle is. */
  readonly anchor?: readonly [x: number, y: number];
  /**
   * Makes the symbol. It is only called when it is drawn.
   *
   * @param north - Where north is at its place, in whole degrees and clockwise from up. It is always 0
   * without `hasDirection`.
   */
  readonly symbol: (north: number) => DrawnSymbol;
  /** Whether it shows a direction, such as that of the wind, and turns with north. */
  readonly hasDirection?: boolean;
  /**
   * The same for the same image, when north is at the same side. Without it, the image is of no other
   * report, and is not kept.
   */
  readonly imageKey?: string;
  /** The higher one is drawn over the lower one. */
  readonly rank: number;
  /** A time in milliseconds. Of the same rank, the later one is on top. */
  readonly time: number;
}

/** Draws the symbols of a layer, and finds those at a pixel. */
export interface SymbolPainter extends Painter<SymbolReport> {
  /** Has reports that go first when there is no room for all, by their ids. */
  readonly prefer: (ids: ReadonlySet<string>) => void;
}
