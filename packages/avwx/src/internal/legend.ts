/** What the symbols of each product mean, drawn as on the map. */
import {
  type AreaStyle,
  gairmetStyle,
  type MapSymbol,
  pirepSymbol,
  sigmetStyle,
  stationSymbol,
  type StationWeather,
} from "@avwx-ts/symbols";
import type { LegendEntry, LegendRequest } from "@map-worker/core/plugin";

import type { AvwxPirepLayer } from "../types.js";
import { paintArea } from "./area-paint.js";
import { contextOf } from "./canvas.js";
import { upcomingStyle } from "./sigmets.js";
import { drawSymbol } from "./symbol-image.js";

/** Makes the entries for the size that is asked for. */
export type Legend = (request: LegendRequest) => readonly LegendEntry[];

/** The circle of a station plot with its edge is this large, and in the middle of the image. */
const CIRCLE = 20;

/** A box, or a line for a style without a filling, all of it in the image. */
function areaImage(
  style: AreaStyle,
  { width, height, pixelRatio }: LegendRequest,
): OffscreenCanvas {
  const context = contextOf(width, height);
  const inset = Math.min((style.width / 2 + 1) * pixelRatio, width / 2, height / 2);
  const isArea = style.fillOpacity > 0;
  const path = new Path2D();
  if (isArea) {
    path.rect(inset, inset, width - 2 * inset, height - 2 * inset);
  } else {
    path.moveTo(inset, height / 2);
    path.lineTo(width - inset, height / 2);
  }
  paintArea(context, style, { inside: path, edge: path, isArea }, pixelRatio);
  return context.canvas;
}

/** The middle of a symbol, of which `part` pixels fill the image. */
function symbolImage(
  symbol: MapSymbol,
  part: number,
  { width, height }: LegendRequest,
): OffscreenCanvas {
  const context = contextOf(width, height);
  const scale = Math.min(width, height) / part;
  context.translate(width / 2, height / 2);
  context.scale(scale, scale);
  context.translate(-symbol.width / 2, -symbol.height / 2);
  drawSymbol(context, symbol);
  return context.canvas;
}

type Titled<T> = readonly (readonly [title: string, value: T])[];

const areas =
  (styles: Titled<AreaStyle>): Legend =>
  (request) =>
    styles.map(([title, style]) => ({ title, image: areaImage(style, request) }));

/** The hazards with the same color are one entry. The codes are the texts on the map. */
export const sigmetLegend: Legend = areas([
  ["Thunderstorms (TS, CONV)", sigmetStyle({ hazard: "TS" })],
  ["Turbulence (TURB), mountain waves (MTW)", sigmetStyle({ hazard: "TURB" })],
  ["Icing (ICE)", sigmetStyle({ hazard: "ICE" })],
  ["Low ceiling or visibility (IFR)", sigmetStyle({ hazard: "IFR" })],
  ["Tropical cyclone (TC)", sigmetStyle({ hazard: "TC" })],
  ["Volcanic ash (VA), radioactive cloud (RDOACT CLD)", sigmetStyle({ hazard: "VA" })],
  ["Duststorm (DS), sandstorm (SS)", sigmetStyle({ hazard: "DS" })],
  ["Another hazard", sigmetStyle({})],
  ["Dotted edge: begins later", upcomingStyle(sigmetStyle({}))],
]);

export const gairmetLegend: Legend = areas([
  ["Turbulence (TURB)", gairmetStyle({ hazard: "TURB-HI" })],
  ["Icing (ICE)", gairmetStyle({ hazard: "ICE" })],
  ["Low ceiling or visibility (IFR)", gairmetStyle({ hazard: "IFR" })],
  ["Mountains hidden (MTN OBSC)", gairmetStyle({ hazard: "MT_OBSC" })],
  ["Low-level wind shear (LLWS)", gairmetStyle({ hazard: "LLWS" })],
  ["Strong surface wind (SFC WND)", gairmetStyle({ hazard: "SFC_WND" })],
  ["Freezing level, with its height", gairmetStyle({ hazard: "FZLVL" })],
  ["Several freezing levels (FZLVL)", gairmetStyle({ hazard: "M_FZLVL" })],
  ["Another hazard", gairmetStyle({})],
]);

/** From the weakest to the strongest. Those that look like another one are not here. */
const TURBULENCE = ["NEG", "SMTH-LGT", "LGT", "LGT-MOD", "MOD", "MOD-SEV", "SEV", "EXTM", ""];
const ICING = [
  "NEG",
  "NEGclr",
  "TRC",
  "TRC-LGT",
  "LGT",
  "LGT-MOD",
  "MOD",
  "MOD-SEV",
  "SEV",
  // Its intensity is not known.
  "",
];

/** The symbols say themselves what they are. */
export function pirepLegend({
  plainReports = false,
}: Pick<AvwxPirepLayer, "plainReports">): Legend {
  return (request) => {
    const size = Math.min(request.width, request.height);
    const hazards = [
      ...TURBULENCE.map((intensity) => pirepSymbol({ turbulence: [{ intensity }] }, { size })),
      pirepSymbol({ turbulence: [{ type: "LLWS" }] }, { size }),
      ...ICING.map((intensity) => pirepSymbol({ icing: [{ intensity }] }, { size })),
    ];
    const symbols: Titled<MapSymbol> = [
      ...hazards.map((symbol) => [symbol.label, symbol] as const),
      [
        plainReports ? "Report of something else" : "Urgent report of something else",
        pirepSymbol({}, { size }),
      ],
    ];
    return symbols.map(([title, symbol]) => ({ title, image: symbolImage(symbol, size, request) }));
  };
}

const CLEAR = [{ cover: "CLR" }];
const STATIONS: Titled<StationWeather> = [
  ["VFR: visual flight rules", { flightCategory: "VFR", clouds: CLEAR }],
  ["MVFR: marginal visual flight rules", { flightCategory: "MVFR", clouds: CLEAR }],
  ["IFR: instrument flight rules", { flightCategory: "IFR", clouds: CLEAR }],
  ["LIFR: low instrument flight rules", { flightCategory: "LIFR", clouds: CLEAR }],
  ["Clear sky", { clouds: CLEAR }],
  ["Few clouds", { clouds: [{ cover: "FEW" }] }],
  ["Scattered clouds", { clouds: [{ cover: "SCT" }] }],
  ["Broken clouds", { clouds: [{ cover: "BKN" }] }],
  ["Overcast", { clouds: [{ cover: "OVC" }] }],
  ["Sky hidden", { clouds: [{ cover: "OVX" }] }],
  ["Sky not known", {}],
];

/** Only the circle: its color and its filling. */
export const metarLegend: Legend = (request) =>
  STATIONS.map(([title, weather]) => ({
    title,
    image: symbolImage(stationSymbol(weather), CIRCLE, request),
  }));
