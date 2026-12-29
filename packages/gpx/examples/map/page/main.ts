/** GPX files on a map of `@mapez/leaflet-wc`. A web worker reads and draws them. */
import "leaflet/dist/leaflet.css";
import { type BoundingBox, MapWorker } from "@map-worker/core";
import { gpx, type GpxContract, type GpxFileStatus } from "@map-worker/gpx";
import { wfs, type WfsFeature } from "@map-worker/wfs";
import { wms } from "@map-worker/wms";
import { defineLeafletElements, MapElement, WMSWorkerLayerElement } from "@mapez/leaflet-wc";
import { CircleMarker } from "leaflet";

import { onDrop } from "./drop.js";
import { find } from "./find.js";
import { LAYER } from "./layer.js";
import { legendOf } from "./legend.js";
import { ProfilePanel } from "./profile-panel.js";
import { showTracks, titleOf } from "./track-list.js";

/** How long to wait for more news before the page is brought up to date, in milliseconds. */
const PAUSE = 250;
/** How many tracks the list has at the most. */
const MOST = 1000;
const layer = LAYER.name;

defineLeafletElements();

const tiles = find("#tiles", WMSWorkerLayerElement);
const map = find("#map", MapElement);
const list = find("#tracks", HTMLElement);
const statusOutput = find("#status", HTMLOutputElement);
const errorOutput = find("#error", HTMLOutputElement);
const input = find("#files", HTMLInputElement);

function showError(error: unknown): void {
  // An image that is not needed any more is no failure.
  if (!(error instanceof DOMException && error.name === "AbortError")) {
    errorOutput.value = error instanceof Error ? error.message : String(error);
  }
}

const worker = new MapWorker();
worker.on("error", showError);
const rides = await worker.use(
  gpx({ url: new URL(import.meta.env["VITE_GPX_PLUGIN"], document.baseURI), layers: [LAYER] }),
);
const [maps, features] = await Promise.all([worker.addProtocol(wms()), worker.addProtocol(wfs())]);
await Promise.all([maps.addLayers(rides), features.addLayers(rides)]);
tiles.client = maps;
legendOf(maps, layer)
  .then((legend) => find("#legend", HTMLElement).append(legend))
  .catch(showError);

function zoomTo([west, south, east, north]: BoundingBox): void {
  map.leaflet?.fitBounds(
    [
      [south, west],
      [north, east],
    ],
    { maxZoom: 15, padding: [20, 20] },
  );
}

const marker = new CircleMarker([0, 0], {
  radius: 7,
  color: "#ffffff",
  weight: 2,
  fillColor: "#191919",
  fillOpacity: 1,
  interactive: false,
  // Above the layers of the page, which are above the pane that it would be in.
  pane: "markerPane",
});

let tracks: readonly WfsFeature[] = [];
let chosen: string | undefined;

/** @param isFar - Whether the track can be anywhere, so that the map has to go there. */
function choose(track: WfsFeature | undefined, isFar = false): void {
  chosen = track?.id;
  panel.hide();
  showList();
  if (track !== undefined) {
    showProfile(track, isFar).catch(showError);
  }
}

const panel: ProfilePanel = new ProfilePanel(find("#profile", HTMLElement), {
  onPoint: (place) => {
    if (place === undefined || map.leaflet === undefined) {
      marker.remove();
    } else {
      marker.setLatLng([place[1], place[0]]).addTo(map.leaflet);
    }
  },
  onClose: () => choose(undefined),
});

/** Shows the values along a track, two for each pixel of the chart. */
async function showProfile(track: WfsFeature, isFar: boolean): Promise<void> {
  const { id } = track;
  const most = 2 * Math.round(find("#drop", HTMLElement).clientWidth);
  const profile = await rides.request({ type: "profile", layer, id, most });
  // Another one can have been chosen in the meantime.
  if (chosen === id) {
    panel.show(titleOf(track), profile);
    if (isFar) {
      const { longitude, latitude } = profile;
      const box: BoundingBox = [
        Math.min(...longitude),
        Math.min(...latitude),
        Math.max(...longitude),
        Math.max(...latitude),
      ];
      // The map has another size once the charts are there.
      requestAnimationFrame(() => {
        map.leaflet?.invalidateSize();
        zoomTo(box);
      });
    }
  }
}

function showList(): void {
  showTracks(list, tracks, chosen, {
    onChoose: (track) => choose(track, true),
    onRemove: (file) => {
      if (tracks.some((track) => track.id === chosen && track.properties["file"] === file)) {
        choose(undefined);
      }
      rides.request({ type: "remove", layer, file }).then(refresh).catch(showError);
    },
  });
}

function showStatus(files: readonly GpxFileStatus[]): void {
  const loading = files.filter(({ status }) => status.type === "loading").length;
  statusOutput.value =
    `${files.length} ${files.length === 1 ? "file" : "files"}` +
    (loading === 0 ? "" : `, ${loading} still loading`);
  const failed = files.flatMap(({ file, status }) =>
    status.type === "failed" ? [`${file}: ${status.message}`] : [],
  );
  if (failed.length > 0) {
    errorOutput.value = failed.join("\n");
  }
}

async function update(): Promise<void> {
  const [files, found] = await Promise.all([
    rides.request({ type: "status", layer }),
    features.getFeature({
      typeName: layer,
      filter: { op: "not", filter: { op: "=", field: "kind", value: "waypoint" } },
      geometry: false,
      sortBy: [{ field: "start", descending: true }],
      count: MOST,
    }),
  ]);
  tracks = found.features;
  showStatus(files);
  showList();
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** Brings the page up to date a bit later, once for all that happens until then. */
function refresh(): void {
  timer ??= setTimeout(() => {
    timer = undefined;
    update().catch(showError);
  }, PAUSE);
}

/** The files of the user that are still loading, and the box around those that are there. */
const waiting = new Set<string>();
let around: BoundingBox | undefined;

rides.on("message", ({ file, status }) => {
  refresh();
  if (status.type === "loading" || !waiting.delete(file)) {
    return;
  }
  if (status.type === "loaded" && status.bbox !== undefined) {
    const [west, south, east, north] = status.bbox;
    const [w, s, e, n] = around ?? status.bbox;
    around = [Math.min(w, west), Math.min(s, south), Math.max(e, east), Math.max(n, north)];
  }
  if (waiting.size === 0 && around !== undefined) {
    zoomTo(around);
    around = undefined;
  }
});

async function open(chosenFiles: Iterable<File>): Promise<void> {
  errorOutput.value = "";
  const taken = new Set((await rides.request({ type: "status", layer })).map(({ file }) => file));
  const files = Array.from(chosenFiles, (data) => {
    let id = data.name;
    // Files of two folders can have the same name.
    for (let number = 2; taken.has(id); number += 1) {
      id = `${data.name} (${number})`;
    }
    taken.add(id);
    waiting.add(id);
    return { id, data };
  });
  await rides.request({ type: "load", layer, files });
  refresh();
}

onDrop(find("#drop", HTMLElement), (files) => void open(files).catch(showError));
find("#open", HTMLButtonElement).addEventListener("click", () => input.click());
input.addEventListener("change", () => {
  open([...(input.files ?? [])]).catch(showError);
  // So that the same files can be chosen again.
  input.value = "";
});

// The element itself gets the clicks of the browser, which do not say where on the map they are.
map.leaflet?.on("click", ({ latlng }) => {
  const at = tiles.mapAt(latlng);
  if (at === undefined) {
    return;
  }
  maps
    .getFeatureInfo({ ...at, infoFormat: "application/geo+json", featureCount: 5 })
    .then(({ answers }) => {
      const ids = answers.flatMap(({ content }) =>
        // The plugin gives this for GeoJSON.
        (content as GpxContract["info"]["application/geo+json"]).features.map(({ id }) => id),
      );
      const track = tracks.find(({ id }) => ids.includes(id));
      if (track !== undefined) {
        choose(track);
      }
    })
    .catch(showError);
});
refresh();
