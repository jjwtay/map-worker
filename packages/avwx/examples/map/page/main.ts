/** The weather on a map of `@mapez/leaflet-wc`. A web worker loads, keeps and draws it. */
import "leaflet/dist/leaflet.css";
import { avwx, type AvwxContract } from "@map-worker/avwx";
import { MapWorker } from "@map-worker/core";
import { wms } from "@map-worker/wms";
import { defineLeafletElements, MapElement, WMSWorkerLayerElement } from "@mapez/leaflet-wc";

import { find } from "./find.js";
import { showFound } from "./found.js";
import { LayerList, type ListedLayer } from "./layer-list.js";
import { legendOf } from "./legend.js";

/** The lowest first. */
const LAYERS: readonly ListedLayer[] = [
  { name: "gairmet", title: "G-AIRMETs", isShown: false },
  { name: "sigmet", title: "SIGMETs", isShown: true },
  { name: "metar", title: "METARs", isShown: true },
  { name: "pirep", title: "PIREPs", isShown: false },
];

defineLeafletElements();

const tiles = find("#tiles", WMSWorkerLayerElement);
const errorOutput = find("#error", HTMLOutputElement);
const found = find("#found", HTMLElement);

function showError(error: unknown): void {
  // An image that is not needed any more is no failure.
  if (!(error instanceof DOMException && error.name === "AbortError")) {
    errorOutput.value = error instanceof Error ? error.message : String(error);
  }
}

const worker = new MapWorker();
worker.on("error", showError);
const weather = await worker.use(
  avwx({
    url: new URL(import.meta.env["VITE_AVWX_PLUGIN"], document.baseURI),
    layers: LAYERS.map(({ name }) => name),
    proxy: import.meta.env["VITE_AVWX_PROXY"],
  }),
);
const maps = await worker.addProtocol(wms());
await maps.addLayers(weather);

const list = new LayerList(find("#layers", HTMLElement), LAYERS, showLayers);

function showLayers(): void {
  tiles.layers = list.shown.length === 0 ? undefined : list.shown.join(",");
}

weather.on("message", ({ layer, status }) => list.show(layer, status));
// Some can have come before this listened.
for (const { name } of LAYERS) {
  list.show(name, await weather.request({ type: "status", layer: name }));
}
showLayers();
tiles.client = maps;
for (const { name } of LAYERS) {
  legendOf(maps, name)
    .then((legend) => list.append(name, legend))
    .catch(showError);
}

find("#proxy-note", HTMLElement).hidden = import.meta.env.DEV;
find("#refresh", HTMLButtonElement).addEventListener("click", () => {
  weather.request({ type: "refresh" }).catch(showError);
});

// The element itself gets the clicks of the browser, which do not say where on the map they are.
find("#map", MapElement).leaflet?.on("click", ({ latlng }) => {
  const at = tiles.mapAt(latlng);
  if (at === undefined) {
    return;
  }
  errorOutput.value = "";
  maps
    .getFeatureInfo({ ...at, infoFormat: "application/geo+json", featureCount: 10 })
    .then(({ answers }) => {
      // The plugin gives this for GeoJSON.
      const contents = answers.map(
        ({ content }) => content as AvwxContract["info"]["application/geo+json"],
      );
      showFound(
        found,
        contents.flatMap(({ features }) => features.map(({ properties }) => properties)),
      );
    })
    .catch(showError);
});
