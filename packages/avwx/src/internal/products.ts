import type { AvwxProduct } from "../types.js";
import { areaPainter } from "./area-painter.js";
import { GAIRMET_FIELDS, readGairmets } from "./gairmets.js";
import { PIREP_FIELDS, readPireps } from "./pireps.js";
import type { Report } from "./report.js";
import { readSigmets, SIGMET_FIELDS } from "./sigmets.js";
import { symbolPainter } from "./symbol-painter.js";
import {
  type ProductReader,
  WeatherLayer,
  type WeatherLayerOptions,
  type WeatherSource,
} from "./weather-layer.js";

type OpenLayer = (options: WeatherLayerOptions) => WeatherSource;

/** Hides the type of the reports of a product, which only its layer has to know. */
const product =
  <R extends Report>(reader: ProductReader<R>): OpenLayer =>
  (options) =>
    new WeatherLayer(reader, options);

/** All that the plugin can show. */
export const PRODUCTS: Readonly<Record<AvwxProduct, OpenLayer>> = {
  gairmet: product({
    title: "G-AIRMETs",
    fields: GAIRMET_FIELDS,
    read: readGairmets,
    painter: areaPainter,
  }),
  pirep: product({
    title: "PIREPs",
    fields: PIREP_FIELDS,
    read: readPireps,
    painter: symbolPainter,
  }),
  sigmet: product({
    title: "SIGMETs",
    fields: SIGMET_FIELDS,
    read: readSigmets,
    painter: areaPainter,
  }),
};
