import { areaPainter } from "@map-worker/features/drawing";

import type { AvwxLayer, AvwxProduct } from "../types.js";
import { GAIRMET_FIELDS, readGairmets } from "./gairmets.js";
import { gairmetLegend, metarLegend, pirepLegend, sigmetLegend } from "./legend.js";
import { METAR_FIELDS, readMetars, readTafStations, STATION_ROOM } from "./metars.js";
import { PIREP_FIELDS, readPireps } from "./pireps.js";
import { readSigmets, SIGMET_FIELDS } from "./sigmets.js";
import { symbolPainter } from "./symbol-painter.js";
import { WeatherLayer, type WeatherLayerOptions, type WeatherSource } from "./weather-layer.js";

/** All that the plugin can show. */
export const PRODUCTS: readonly AvwxProduct[] = ["gairmet", "metar", "pirep", "sigmet"];

const DAY = 24 * 3_600_000;

/** Makes the layer of a product. */
export function openLayer(layer: AvwxLayer, options: WeatherLayerOptions): WeatherSource {
  switch (layer.product) {
    case "gairmet":
      return new WeatherLayer(
        {
          title: "G-AIRMETs",
          fields: GAIRMET_FIELDS,
          read: readGairmets,
          painter: areaPainter(),
          legend: gairmetLegend,
        },
        options,
      );
    case "metar":
      return new WeatherLayer(
        {
          title: "METARs",
          fields: METAR_FIELDS,
          read: async (xml, signal) => readMetars(xml, signal, layer),
          painter: symbolPainter(STATION_ROOM),
          legend: metarLegend,
          preferred: { product: "station", everyMs: DAY, read: readTafStations },
        },
        options,
      );
    case "pirep":
      return new WeatherLayer(
        {
          title: "PIREPs",
          fields: PIREP_FIELDS,
          read: (xml) => readPireps(xml, layer),
          painter: symbolPainter(),
          legend: pirepLegend(layer),
        },
        options,
      );
    case "sigmet":
      return new WeatherLayer(
        {
          title: "SIGMETs",
          fields: SIGMET_FIELDS,
          read: readSigmets,
          painter: areaPainter(),
          legend: sigmetLegend,
        },
        options,
      );
  }
}
