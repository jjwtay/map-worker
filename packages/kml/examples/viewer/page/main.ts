/**
 * KML files on a map of `@mapez/leaflet-wc`. A web worker reads, keeps and draws them. The page has
 * the images, the rows of the tree that can be seen, and the one placemark that is selected.
 */
import "leaflet/dist/leaflet.css";
import type { BoundingBox } from "@map-worker/core";
import type { KmlContract, KmlNodeRef, KmlStatus } from "@map-worker/kml";
import {
  defineLeafletElements,
  MapElement,
  PaneElement,
  WMSWorkerLayerElement,
} from "@mapez/leaflet-wc";

import { showDetails } from "./details.js";
import { onDrop } from "./drop.js";
import { find } from "./find.js";
import type { KmlSource } from "./original.js";
import { listenToCopy, listenToProxy, savedProxy } from "./proxy-field.js";
import { Saves } from "./saves.js";
import { showSelection } from "./selection.js";
import { startServer } from "./server.js";
import { listSuggestions } from "./suggestion-list.js";
import { LARGE, SMALL, sourceOf } from "./suggestions.js";
import { Tree } from "./tree.js";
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
const saves = new Saves(showError);
const savingOf = (layer: string): string => `file/${layer}`;

/** The files by the names of their layers, the lowest first. */
const sources = new Map<string, KmlSource>();
const nodes = new Tree((from) => kml.request({ type: "nodes", ...from }));
let nextNumber = 1;

function showLayers(): void {
  tiles.layers = sources.size === 0 ? undefined : [...sources.keys()].join(",");
}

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
    rows: async (offset, limit) => nodes.rows(offset, limit),
    open: (node, open) => {
      nodes.setOpen(node, open);
      tree.refresh();
    },
    show: ({ layer, node }, shown) =>
      run(async () => {
        await kml.request({ type: "show", layer, node, shown });
        tree.refresh();
      }),
    select: (node) => run(() => select(node, true)),
    save: (layer) => {
      const source = sources.get(layer);
      errorOutput.value = "";
      if (source !== undefined) {
        saves.toggle(savingOf(layer), source);
      }
    },
    saving: (layer) => saves.get(savingOf(layer)),
    remove: (layer) =>
      run(async () => {
        saves.cancel(savingOf(layer));
        // The map must not ask for a layer that is gone.
        sources.delete(layer);
        showLayers();
        nodes.remove(layer);
        await kml.request({ type: "remove", layer });
        tree.refresh();
        if (selected?.layer === layer) {
          deselect();
        }
      }),
  },
  showError,
);

saves.onChange(() => tree.refresh());

listenToProxy(find("#proxy-form", HTMLFormElement), find("#proxy", HTMLInputElement), (proxy) =>
  kml.request({ type: "proxy", proxy }),
);
listenToCopy(find("#copy-proxy", HTMLButtonElement), find("#public-proxy", HTMLElement));

let selected: KmlNodeRef | undefined;
/** The features of what is selected. They are others after a refresh. */
let selectedIds = "";

function deselect(): void {
  selected = undefined;
  tree.selected = undefined;
  selection.replaceChildren();
  showDetails(undefined);
}

async function select({ layer, node }: KmlNodeRef, zoom: boolean): Promise<void> {
  const now = { layer, node };
  selected = now;
  tree.selected = now;
  const { ids, bbox, highlight } = await kml.request({ type: "place", layer, node });
  if (selected === now) {
    selectedIds = ids.join();
  }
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

/** Shows what is selected as it is after a refresh, or nothing when it is gone. */
async function reselect(): Promise<void> {
  const now = selected;
  if (now === undefined) {
    return;
  }
  const place = await kml.request({ type: "place", ...now }).catch(() => undefined);
  if (selected !== now) {
    return;
  }
  if (place === undefined) {
    deselect();
  } else if (place.ids.join() !== selectedIds) {
    await select(now, false);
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
  const { title, data, bytes } = source;
  const name = `kml-${nextNumber}`;
  nextNumber += 1;
  run(async () => {
    const layer = { name, title, data, ...(bytes !== undefined && { bytes }) };
    await kml.request({ type: "load", layers: [layer] });
    sources.set(name, source);
    nodes.add(name);
    onStatus(name, await kml.request({ type: "status", layer: name }));
    showLayers();
  });
}

function loadFiles(list: Iterable<File>): void {
  for (const file of list) {
    // This is only a reference to the file. The worker reads it.
    load({ title: file.name, data: file });
  }
}

/** The files that the map has gone to, and whether these were loaded by then. */
const placed = new Map<string, boolean>();

function onStatus(layer: string, status: KmlStatus): void {
  nodes.setStatus(layer, status);
  tree.refresh();
  const isLoaded = status.type === "loaded";
  // It goes there when the first shapes can be seen, and once more when all of them can.
  if (status.type !== "failed" && status.bbox !== undefined && placed.get(layer) !== isLoaded) {
    placed.set(layer, isLoaded);
    if (!wasMoved) {
      zoomTo(status.bbox);
    }
  }
}

kml.on("message", (event) => {
  switch (event.type) {
    case "status":
      if (sources.has(event.layer)) {
        onStatus(event.layer, event.status);
      }
      break;
    case "images":
      tree.refresh();
      break;
    case "links":
      nodes.linksChanged(event.layer);
      tree.refresh();
      if (selected?.layer === event.layer) {
        reselect().catch(showError);
      }
      // A file that only has links has a place once one of them is loaded.
      kml.request({ type: "status", layer: event.layer }).then(
        (status) => onStatus(event.layer, status),
        // It can have been taken away in the meantime.
        () => {},
      );
      break;
    case "drawn":
      stats.textContent = `The last image was drawn in ${Math.round(event.milliseconds)} ms.`;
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
      await select({ layer: top.layer, node }, false);
    }
  });
});
