/** Shapefiles on a map of `@mapez/leaflet-wc`. A web worker reads and draws them. */
import "leaflet/dist/leaflet.css";
import { type BoundingBox, MapWorker } from "@map-worker/core";
import { shapefile, type ShapefileContract, type ShapefileLayer } from "@map-worker/shapefile";
import { wms } from "@map-worker/wms";
import { defineLeafletElements, MapElement, WMSWorkerLayerElement } from "@mapez/leaflet-wc";

import { onDrop } from "./drop.js";
import { find } from "./find.js";
import { showFound } from "./found.js";
import { LayerList } from "./layer-list.js";
import { legendOf } from "./legend.js";
import { FIRST_LAYERS } from "./natural-earth.js";
import { layersOf } from "./own-files.js";

/** How often to ask how much was read, in milliseconds. */
const EVERY = 500;
/** Web mercator ends here. */
const HIGHEST = 85;

defineLeafletElements();

const tiles = find("#tiles", WMSWorkerLayerElement);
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
    projector: moduleUrl(import.meta.env["VITE_SHAPEFILE_PROJECTOR"]),
    layers: FIRST_LAYERS.map(({ layer }) => layer),
  }),
);
const maps = await worker.addProtocol(wms());
await maps.addLayers(shapes);

const list: LayerList = new LayerList(find("#layers", HTMLElement), () => {
  tiles.layers = list.shown.length === 0 ? undefined : list.shown.join(",");
});

function addLegend(name: string): void {
  legendOf(maps, name)
    .then((legend) => list.append(name, legend))
    .catch(showError);
}

for (const { layer, bytes, hint } of FIRST_LAYERS) {
  list.add({ name: layer.name, title: layer.title, bytes, hint });
  addLegend(layer.name);
}
tiles.client = maps;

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

async function add(layer: ShapefileLayer & { readonly title: string }): Promise<void> {
  const { name, title } = layer;
  waiting.add(name);
  await shapes.request({ type: "load", layer });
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

function open(files: Iterable<File>): void {
  errorOutput.value = "";
  const layers = layersOf(files);
  if (layers.length === 0) {
    showError(new Error("There is no .shp and no zip among these files"));
  }
  for (const layer of layers) {
    add(layer).catch(showError);
  }
}

onDrop(find("#drop", HTMLElement), open);
find("#open", HTMLButtonElement).addEventListener("click", () => input.click());
input.addEventListener("change", () => {
  open(input.files ?? []);
  // So that the same files can be chosen again.
  input.value = "";
});

// The element itself gets the clicks of the browser, which do not say where on the map they are.
map.leaflet?.on("click", ({ latlng }) => {
  const at = tiles.mapAt(latlng);
  if (at === undefined) {
    return;
  }
  errorOutput.value = "";
  maps
    .getFeatureInfo({ ...at, infoFormat: "application/geo+json", featureCount: 5 })
    .then(({ answers }) =>
      showFound(
        found,
        answers.map(({ layer, content }) => ({
          title: list.titleOf(layer),
          // The plugin gives this for GeoJSON.
          records: (content as ShapefileContract["info"]["application/geo+json"]).features,
        })),
      ),
    )
    .catch(showError);
});
