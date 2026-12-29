/** Makes layers of the files that somebody has chosen. */
import type { ShapefileLayer } from "@map-worker/shapefile";

import { nameOf } from "../files.js";

/** Easy to tell apart, on the map and beside each other. */
const COLORS = ["#7c3aed", "#be123c", "#15803d", "#a16207", "#0e7490"] as const;
let count = 0;

function layerOf(title: string, data: File | readonly File[], path?: string) {
  const color = COLORS[count % COLORS.length] ?? COLORS[0];
  count += 1;
  return {
    name: `own-${count}`,
    title,
    data,
    ...(path !== undefined && { path }),
    style: { fill: `${color}33`, stroke: color },
  };
}

/** One for each zip, and one for each `.shp` with the files beside it. */
export function layersOf(
  files: Iterable<File>,
): readonly (ShapefileLayer & { readonly title: string })[] {
  const all = [...files];
  const loose = all.filter(({ name }) => !/\.zip$/i.test(name));
  return [
    ...all.filter((file) => !loose.includes(file)).map((file) => layerOf(file.name, file)),
    ...loose
      .filter(({ name }) => /\.shp$/i.test(name))
      .map(({ name }) => layerOf(name, loose, nameOf(name))),
  ];
}
