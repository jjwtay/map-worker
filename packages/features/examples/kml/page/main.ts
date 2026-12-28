/**
 * KML files on a map of `@mapez/leaflet-wc`. A web worker reads, keeps and draws them. The page has
 * the images, the rows of the tree that can be seen, and the one placemark that is selected.
 */
import "leaflet/dist/leaflet.css";
import type { BoundingBox } from "@map-worker/core";
import {
  defineLeafletElements,
  MapElement,
  PaneElement,
  WMSWorkerLayerElement,
} from "@mapez/leaflet-wc";

import type { KmlContract, KmlSource, NodeRef } from "../contract.js";
import { showDetails } from "./details.js";
import { onDrop } from "./drop.js";
import { find } from "./find.js";
import { listenToProxy, savedProxy } from "./proxy-field.js";
import { Saves } from "./saves.js";
import { showSelection } from "./selection.js";
import { startServer } from "./server.js";
import { listSuggestions } from "./suggestion-list.js";
import { LARGE, SMALL, sourceOf } from "./suggestions.js";
import { TreeView } from "./tree-view.js";

type Found = KmlContract["info"]["application/geo+json"];

defineLeafletElements();

const mapElement = find("#map", MapElement);
const tiles = find("#tiles", WMSWorkerLayerElement);
const selection = find("#selection", PaneElement);
const files = find("#files", HTMLInputElement);
const errorOutput = find("#error", HTMLOutputElement);
const stats = find("#stats", HTMLElement);

function showError(error: unknown): void {
  // An image that is not needed any more is no failure.
  if (!(error instanceof DOMException && error.name === "AbortError")) {
    errorOutput.value = error instanceof Error ? error.message : String(error);
  }
}

/** Does what a person asked for, and says so when it is not possible. */
function run(action: () => Promise<unknown>): void {
  errorOutput.value = "";
  action().catch(showError);
}

const { kml, maps, features } = await startServer(savedProxy(), showError);
const saves = new Saves(kml, showError);
const savingOf = (file: number): string => `file/${file}`;

function zoomTo([west, south, east, north]: BoundingBox): void {
  mapElement.leaflet?.fitBounds(
    [
      [Math.max(-85, south), west],
      [Math.min(85, north), east],
    ],
    { maxZoom: 16, padding: [30, 30] },
  );
}

const tree = new TreeView(
  find("#tree", HTMLElement),
  {
    rows: (offset, limit) => kml.request({ type: "kml:rows", offset, limit }),
    open: ({ file, node }, open) => run(() => kml.request({ type: "kml:open", file, node, open })),
    show: ({ file, node }, shown) =>
      run(() => kml.request({ type: "kml:show", file, node, shown })),
    select: (node) => run(() => select(node, true)),
    save: (file) => {
      errorOutput.value = "";
      saves.toggle(savingOf(file), file);
    },
    saving: (file) => saves.get(savingOf(file)),
    remove: (file) =>
      run(async () => {
        saves.cancel(savingOf(file));
        await kml.request({ type: "kml:remove", file });
        if (selected?.file === file) {
          deselect();
        }
      }),
  },
  showError,
);

saves.onChange(() => tree.refresh());

listenToProxy(find("#proxy-form", HTMLFormElement), find("#proxy", HTMLInputElement), (proxy) =>
  run(() => kml.request({ type: "kml:proxy", proxy })),
);

let selected: NodeRef | undefined;

function deselect(): void {
  selected = undefined;
  tree.selected = undefined;
  selection.replaceChildren();
  showDetails(undefined);
}

async function select({ file, node }: NodeRef, zoom: boolean): Promise<void> {
  const now = { file, node };
  selected = now;
  tree.selected = now;
  const { layer, ids, bbox, highlight } = await kml.request({ type: "kml:place", file, node });
  const found =
    ids.length === 0 ? [] : (await features.getFeature({ typeName: layer, ids })).features;
  // Another one can have been selected in the meantime.
  if (selected === now) {
    showSelection(selection, found, highlight);
    showDetails(found[0]);
    if (zoom && bbox !== undefined) {
      zoomTo(bbox);
    }
  }
}

/** Whether the map was moved since the last file, so that it should stay where it is. */
let wasMoved = false;
find("#drop", HTMLElement).addEventListener("pointerdown", () => {
  wasMoved = true;
});
find("#drop", HTMLElement).addEventListener(
  "wheel",
  () => {
    wasMoved = true;
  },
  { passive: true },
);

function load(source: KmlSource): void {
  wasMoved = false;
  run(() => kml.request({ type: "kml:load", source }));
}

function loadFiles(list: Iterable<File>): void {
  for (const file of list) {
    // This is only a reference to the file. The worker reads it.
    load({ name: file.name, from: file });
  }
}

kml.on("message", (event) => {
  switch (event.type) {
    case "kml:changed":
      tiles.layers = event.layers.length === 0 ? undefined : event.layers.join(",");
      tree.refresh();
      break;
    case "kml:placed":
      if (!wasMoved) {
        zoomTo(event.bbox);
      }
      break;
    case "kml:drawn":
      stats.textContent = `The last image has ${event.shapes.toLocaleString()} shapes, drawn in ${Math.round(event.milliseconds)} ms.`;
      break;
  }
});
tiles.client = maps;

find("#load", HTMLButtonElement).addEventListener("click", () => files.click());
files.addEventListener("change", () => {
  loadFiles(files.files ?? []);
  // So that the same file can be chosen again.
  files.value = "";
});
onDrop(find("#drop", HTMLElement), loadFiles);

for (const [selector, list] of [
  ["#small", SMALL],
  ["#large", LARGE],
] as const) {
  listSuggestions(find(selector, HTMLElement), list, saves, (one) => {
    load(sourceOf(one));
    // The tree needs the room now.
    find("#suggestions", HTMLDetailsElement).open = false;
  });
}

// The element itself gets the clicks of the browser, which do not say where on the map they are.
mapElement.leaflet?.on("click", ({ latlng }) => {
  const at = tiles.mapAt(latlng);
  if (at === undefined) {
    return;
  }
  run(async () => {
    const { answers } = await maps.getFeatureInfo({ ...at, infoFormat: "application/geo+json" });
    const [top] = answers;
    // The KML plugin gives this for GeoJSON.
    const node = (top?.content as Found | undefined)?.features[0]?.properties["node"];
    if (top === undefined || typeof node !== "number") {
      deselect();
    } else {
      await select({ file: Number(top.layer.replace("kml-", "")), node }, false);
    }
  });
});
