import type { AvwxProduct } from "../types.js";
import type { ProductReader } from "./report.js";
import { readSigmets, SIGMET_FIELDS } from "./sigmets.js";

/** All that the plugin can show. */
export const PRODUCTS: Readonly<Record<AvwxProduct, ProductReader>> = {
  sigmet: { title: "SIGMETs", fields: SIGMET_FIELDS, read: readSigmets },
};
