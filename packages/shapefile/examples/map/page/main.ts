/** Shapefiles on a map of `@mapez/leaflet-wc`. A web worker reads and draws them. */
import "leaflet/dist/leaflet.css";
import { type BoundingBox, MapWorker } from "@map-worker/core";
import { shapefile, type ShapefileContract, type ShapefileLayer } from "@map-worker/shapefile";
import { wms } from "@map-worker/wms";
import { defineLeafletElements, MapElement, WMSWorkerLayerElement } from "@mapez/leaflet-wc";

import { colorPicker } from "./color-picker.js";
import { COLOR_SETS, COUNTRY_LAYER, shortened } from "./countries.js";
import { onDrop } from "./drop.js";
import { find } from "./find.js";
import { showFound } from "./found.js";
import { LayerList } from "./layer-list.js";
import { legendOf } from "./legend.js";
import { FIRST_LAYERS } from "./natural-earth.js";
import { layersOf } from "./own-files.js";
import { colorsOf, type FileColors, isStyleFile, reportList } from "./style-files.js";

/** How often to ask how much was read, in milliseconds. */
const EVERY = 500;
/** Web mercator ends here. */
const HIGHEST = 85;

defineLeafletElements();

const tiles = find("#tiles", WMSWorkerLayerElement);
const countries = find("#countries", WMSWorkerLayerElement);
const map = find("#map", MapElement);
const errorOutput = find("#error", HTMLOutputElement);
const found = find("#found", HTMLElement);
const input = find("#files", HTMLInputElement);

function showError(error: unknown): void {
  // An image that is not needed any more is no failure.
  if (!(error instanceof DOMException && error.name === "AbortError")) {
    errorOutput.value = error instanceof Error ? error.message : String(error);
  }
}

const moduleUrl = (path: string): URL => new URL(path, document.baseURI);
const worker = new MapWorker();
worker.on("error", showError);
const shapes = await worker.use(
  shapefile({
    url: moduleUrl(import.meta.env["VITE_SHAPEFILE_PLUGIN"]),
    fetcher: moduleUrl(import.meta.env["VITE_SHAPEFILE_FETCHER"]),
    projections: moduleUrl(import.meta.env["VITE_SHAPEFILE_PROJECTIONS"]),
    layers: [COUNTRY_LAYER, ...FIRST_LAYERS].map(({ layer }) => layer),
  }),
);
const maps = await worker.addProtocol(wms());
await maps.addLayers(shapes);

const COUNTRY_NAME = COUNTRY_LAYER.layer.name;
let colors = COLOR_SETS[0].name;

// The countries are on their own, so that another color does not draw the others again.
const list: LayerList = new LayerList(find("#layers", HTMLElement), () => {
  const others = list.shown.filter((name) => name !== COUNTRY_NAME);
  tiles.layers = others.length === 0 ? undefined : others.join(",");
  countries.layers = list.shown.includes(COUNTRY_NAME) ? COUNTRY_NAME : undefined;
});

function addLegend(name: string): void {
  legendOf(maps, name)
    .then((legend) => list.append(name, legend))
    .catch(showError);
}

let countryLegend: HTMLDetailsElement | undefined;
let countryReports: HTMLDetailsElement | undefined;
/** The sets of colors from files. */
let fileColors: readonly FileColors[] = [];

/** Shows the countries in a set of colors, with its legend. */
async function choose(name: string): Promise<void> {
  colors = name;
  countries.styles = name;
  const legend = await legendOf(maps, COUNTRY_NAME, name);
  // Another one can have been chosen in the meantime.
  if (colors === name) {
    legend.open = countryLegend?.open ?? true;
    countryLegend?.remove();
    list.append(COUNTRY_NAME, legend);
    countryLegend = legend;
    countryReports?.remove();
    const { reports = [] } = fileColors.find((one) => one.name === name) ?? {};
    countryReports = reports.length === 0 ? undefined : reportList(reports);
    if (countryReports !== undefined) {
      list.append(COUNTRY_NAME, countryReports);
    }
  }
}

list.add({
  name: COUNTRY_NAME,
  title: COUNTRY_LAYER.layer.title,
  bytes: COUNTRY_LAYER.bytes,
  hint: COUNTRY_LAYER.hint,
});
const picker = colorPicker(COLOR_SETS, (name) => {
  choose(name).catch(showError);
});
list.append(COUNTRY_NAME, picker.element);
choose(colors).catch(showError);

for (const { layer, bytes, hint } of FIRST_LAYERS) {
  list.add({ name: layer.name, title: layer.title, bytes, hint });
  addLegend(layer.name);
}
tiles.client = maps;
countries.client = maps;

function zoomTo([west, south, east, north]: BoundingBox): void {
  map.leaflet?.fitBounds(
    [
      [Math.max(-HIGHEST, south), west],
      [Math.min(HIGHEST, north), east],
    ],
    { maxZoom: 14 },
  );
}

/** The files of the user that are still loading. The map goes to each once it is there. */
const waiting = new Set<string>();

shapes.on("message", ({ layer, status }) => {
  list.show(layer, status);
  if (status.type !== "loading" && waiting.delete(layer) && status.type === "loaded") {
    if (status.bbox !== undefined) {
      zoomTo(status.bbox);
    }
  }
});

// The files are read further as the map needs them, and there is no event for that.
setInterval(() => {
  for (const name of document.hidden ? [] : list.names) {
    shapes
      .request({ type: "status", layer: name })
      .then((status) => list.show(name, status))
      // It was removed in the meantime.
      .catch(() => {});
  }
}, EVERY);

async function add(
  layers: readonly (ShapefileLayer & { readonly title: string })[],
): Promise<void> {
  for (const { name } of layers) {
    waiting.add(name);
  }
  await shapes.request({ type: "load", layers });
  for (const { name, title } of layers) {
    list.add({
      name,
      title,
      onRemove: () => {
        waiting.delete(name);
        list.remove(name);
        shapes.request({ type: "remove", layer: name }).catch(showError);
      },
    });
  }
}

/** Adds the styles of a file to the countries, which refuse those that do not fit them. */
async function addColors(file: File): Promise<void> {
  try {
    const colorSets = await colorsOf(file);
    const all = [...fileColors, ...colorSets];
    const styles = [...COLOR_SETS, ...all];
    await shapes.request({ type: "styles", layer: COUNTRY_NAME, styles });
    fileColors = all;
    picker.add(colorSets);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`"${file.name}" cannot be used for the countries: ${message}`, {
      cause: error,
    });
  }
}

/** One file after the other, since each request has the styles of all. */
let adding: Promise<void> = Promise.resolve();
function addAllColors(files: readonly File[]): void {
  for (const file of files) {
    adding = adding.then(async () => addColors(file)).catch(showError);
  }
}

function open(files: Iterable<File>): void {
  errorOutput.value = "";
  const all = [...files];
  const colorFiles = all.filter(isStyleFile);
  addAllColors(colorFiles);
  const layers = layersOf(all);
  if (layers.length === 0 && colorFiles.length === 0) {
    showError(new Error("There is no .shp, no zip and no .sld among these files"));
  }
  add(layers).catch(showError);
}

onDrop(find("#drop", HTMLElement), open);
find("#open", HTMLButtonElement).addEventListener("click", () => input.click());
find("#example", HTMLButtonElement).addEventListener("click", () => {
  errorOutput.value = "";
  fetch(moduleUrl("./economy.sld"))
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`The example cannot be loaded: ${response.status}`);
      }
      addAllColors([new File([await response.blob()], "economy.sld")]);
    })
    .catch(showError);
});
input.addEventListener("change", () => {
  open(input.files ?? []);
  // So that the same files can be chosen again.
  input.value = "";
});

// The element itself gets the clicks of the browser, which do not say where on the map they are.
map.leaflet?.on("click", ({ latlng }) => {
  const at = tiles.mapAt(latlng) ?? countries.mapAt(latlng);
  if (at === undefined) {
    return;
  }
  errorOutput.value = "";
  maps
    .getFeatureInfo({
      ...at,
      layers: list.shown,
      styles: list.shown.map((name) => (name === COUNTRY_NAME ? colors : "")),
      infoFormat: "application/geo+json",
      featureCount: 5,
    })
    .then(({ answers }) =>
      showFound(
        found,
        answers.map(({ layer, content }) => {
          // The plugin gives this for GeoJSON.
          const { features } = content as ShapefileContract["info"]["application/geo+json"];
          return {
            title: list.titleOf(layer),
            records: layer === COUNTRY_NAME ? features.map(shortened) : features,
          };
        }),
      ),
    )
    .catch(showError);
});
