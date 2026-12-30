import type { KmlStyleResolver } from "@kml-ts/parser";

/** The style of a placemark, with all that it has from shared ones. */
export type KmlStyle = ReturnType<KmlStyleResolver>["style"];

/** What of a style a shape needs. */
export type ShapeKind = "area" | "line" | "point";
