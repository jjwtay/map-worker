/** Alerts on a map of `@mapez/leaflet-wc`. A web worker loads, keeps and draws them. */
import "leaflet/dist/leaflet.css";
import { capAlerts, type CapAlertsContract, type CapAlertsStatus } from "@map-worker/cap-alerts";
import { MapWorker } from "@map-worker/core";
import { wfs } from "@map-worker/wfs";
import { wms } from "@map-worker/wms";
import { defineLeafletElements, MapElement, WMSWorkerLayerElement } from "@mapez/leaflet-wc";

import { showAlerts } from "./alerts.js";
import { find } from "./find.js";
import { legendOf } from "./legend.js";
import { statusText } from "./status.js";

const LAYER = "alerts";

defineLeafletElements();

const tiles = find("#tiles", WMSWorkerLayerElement);
const errorOutput = find("#error", HTMLOutputElement);
const statusOutput = find("#status", HTMLOutputElement);
const found = find("#found", HTMLElement);
const unplaced = find("#unplaced", HTMLElement);

function showError(error: unknown): void {
  // An image that is not needed any more is no failure.
  if (!(error instanceof DOMException && error.name === "AbortError")) {
    errorOutput.value = error instanceof Error ? error.message : String(error);
  }
}

const worker = new MapWorker();
worker.on("error", showError);
const alerts = await worker.use(
  capAlerts({
    url: new URL(import.meta.env["VITE_ALERTS_PLUGIN"], document.baseURI),
    // It makes the examples up. Without it, the feed can be that of an agency.
    fetcher: new URL(import.meta.env["VITE_ALERTS_EXAMPLES"], document.baseURI),
    layers: [
      { name: LAYER, feed: "https://example.com/alerts", shapes: { UGC: "./us-zones.json" } },
    ],
  }),
);
const [maps, features] = await Promise.all([worker.addProtocol(wms()), worker.addProtocol(wfs())]);
await Promise.all([maps.addLayers(alerts), features.addLayers(alerts)]);

async function showStatus(status: CapAlertsStatus): Promise<void> {
  statusOutput.value = statusText(status);
  statusOutput.dataset["status"] = status.type;
  if (status.type === "loading") {
    return;
  }
  const all = await features.getFeature({ typeName: LAYER });
  const without = all.features.filter(({ geometry }) => geometry === null);
  showAlerts(unplaced, without, "All alerts are on the map.");
}

alerts.on("message", ({ status }) => {
  showStatus(status).catch(showError);
});
// It can have loaded before this listened.
alerts.request({ type: "status", layer: LAYER }).then(showStatus).catch(showError);

tiles.layers = LAYER;
tiles.client = maps;
legendOf(maps, LAYER)
  .then((legend) => find("#legend", HTMLElement).append(legend))
  .catch(showError);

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
        ({ content }) => content as CapAlertsContract["info"]["application/geo+json"],
      );
      const here = contents.flatMap((content) => content.features);
      showAlerts(found, here, "There is no alert here.");
    })
    .catch(showError);
});
