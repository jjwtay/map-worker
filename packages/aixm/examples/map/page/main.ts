/** AIXM files on a map of `@mapez/leaflet-wc`. A web worker reads and draws them. */
import "leaflet/dist/leaflet.css";
import { aixm, type AixmContract } from "@map-worker/aixm";
import { type BoundingBox, MapWorker } from "@map-worker/core";
import { wfs, type WfsFeature } from "@map-worker/wfs";
import { wms } from "@map-worker/wms";
import { defineLeafletElements, MapElement, WMSWorkerLayerElement } from "@mapez/leaflet-wc";

import { boxOf, union } from "./box.js";
import { DONLON, fileOf, type Notam, NOTAMS } from "./donlon.js";
import { onDrop } from "./drop.js";
import { element } from "./element.js";
import { dateText, showFeatures } from "./facts.js";
import { showFiles, statusText } from "./files.js";
import { find } from "./find.js";
import { LAYERS } from "./layers.js";
import { legendOf } from "./legend.js";

/** How long to wait for more news before the page is brought up to date, in milliseconds. */
const PAUSE = 150;
/** The slider has minutes. */
const MINUTE = 60_000;

defineLeafletElements();

const tiles = find("#tiles", WMSWorkerLayerElement);
const map = find("#map", MapElement);
const statusOutput = find("#status", HTMLOutputElement);
const errorOutput = find("#error", HTMLOutputElement);
const input = find("#input", HTMLInputElement);
const slider = find("#date", HTMLInputElement);

function showError(error: unknown): void {
  // An image that is not needed any more is no failure.
  if (!(error instanceof DOMException && error.name === "AbortError")) {
    errorOutput.value = error instanceof Error ? error.message : String(error);
  }
}

const worker = new MapWorker();
worker.on("error", showError);
const data = await worker.use(
  aixm({
    url: new URL(import.meta.env["VITE_AIXM_PLUGIN"], document.baseURI),
    files: [DONLON],
    layers: LAYERS,
  }),
);
const [maps, features] = await Promise.all([worker.addProtocol(wms()), worker.addProtocol(wfs())]);
await Promise.all([maps.addLayers(data), features.addLayers(data)]);
tiles.layers = LAYERS.map(({ name }) => name).join(",");
tiles.client = maps;

function zoomTo([west, south, east, north]: BoundingBox): void {
  map.leaflet?.fitBounds(
    [
      [south, west],
      [north, east],
    ],
    { maxZoom: 14, padding: [40, 40] },
  );
}

/** The layers that are switched on. */
const shown = new Set(LAYERS.map(({ name }) => name));

function layerRow({ name, title }: (typeof LAYERS)[number]): HTMLElement {
  const box = element("input", { type: "checkbox", checked: true });
  box.addEventListener("change", () => {
    if (box.checked) {
      shown.add(name);
    } else {
      shown.delete(name);
    }
    // A map needs a layer, so without any it is only invisible.
    tiles.opacity = shown.size === 0 ? 0 : 1;
    if (shown.size > 0) {
      tiles.layers = LAYERS.map((layer) => layer.name)
        .filter((one) => shown.has(one))
        .join(",");
    }
  });
  const row = element("div", {}, element("label", {}, box, title));
  legendOf(maps, name)
    .then((legend) => row.append(legend))
    .catch(showError);
  return row;
}
// The highest one first, as it is on the map.
find("#layers", HTMLElement).append(...LAYERS.toReversed().map(layerRow));

let chosen: Notam | undefined;
/** Whether the map still has to go to what the NOTAM changes. */
let isFar = false;

/** What the chosen NOTAM changes, or adds, at the date that is shown. */
async function changedNow({ id }: Notam): Promise<readonly WfsFeature[]> {
  const found = await Promise.all(
    LAYERS.map(async ({ name }) =>
      features.getFeature({
        typeName: name,
        filter: {
          op: "or",
          filters: [
            { op: "=", field: "isChanged", value: true },
            { op: "like", field: "changedBy", pattern: "%" },
            { op: "=", field: "file", value: id },
          ],
        },
      }),
    ),
  );
  return found.flatMap((one) => one.features);
}

async function showChanges(notam: Notam): Promise<void> {
  const changed = await changedNow(notam);
  // Another one can have been chosen in the meantime.
  if (chosen !== notam) {
    return;
  }
  const own = changed.filter(
    // The surface of a taxiway changes with it, and says nothing more.
    ({ properties: { isChanged, changedBy, file } }) =>
      (isChanged === true && changedBy === null) || file === notam.id,
  );
  showFeatures(find("#changes", HTMLElement), own, "Nothing is changed at this time.");
  const box = changed.map(({ geometry }) => boxOf(geometry?.coordinates)).reduce(union, undefined);
  if (isFar && box !== undefined) {
    isFar = false;
    zoomTo(box);
  }
}

async function update(): Promise<void> {
  const files = await data.request({ type: "status" });
  showFiles(
    find("#files", HTMLElement),
    files.filter(({ file }) => NOTAMS.every(({ id }) => id !== file)),
    {
      onShow: (file, isShown) => {
        data.request({ type: "show", file, shown: isShown }).then(refresh).catch(showError);
      },
      onRemove: (file) => {
        data.request({ type: "remove", file }).then(refresh).catch(showError);
      },
    },
  );
  statusOutput.value = files
    .filter(({ status }) => status.type === "loading")
    .map(statusText)
    .join("\n");
  const failed = files.filter(({ status }) => status.type === "failed");
  if (failed.length > 0) {
    errorOutput.value = failed.map(statusText).join("\n");
  }
  if (chosen !== undefined) {
    await showChanges(chosen);
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** Brings the page up to date a bit later, once for all that happens until then. */
function refresh(): void {
  timer ??= setTimeout(() => {
    timer = undefined;
    update().catch(showError);
  }, PAUSE);
}

/** Shows the time of the slider. */
function goToTime(): void {
  const date = new Date(Number(slider.value) * MINUTE);
  find("#date-text", HTMLOutputElement).value = dateText(date);
  data.request({ type: "date", date }).then(refresh).catch(showError);
}

/** Shows only one NOTAM, at its begin, or none and what is now. */
async function choose(notam: Notam | undefined): Promise<void> {
  chosen = notam;
  isFar = true;
  errorOutput.value = "";
  find("#changes", HTMLElement).replaceChildren();
  find("#time", HTMLElement).hidden = notam === undefined;
  if (notam !== undefined) {
    const [begin, end] = [notam.begin.getTime() / MINUTE, notam.end.getTime() / MINUTE];
    const around = Math.round((end - begin) / 3);
    slider.min = String(begin - around);
    slider.max = String(end + around);
    slider.value = String(begin);
    find("#first", HTMLElement).textContent = dateText(new Date((begin - around) * MINUTE));
    find("#last", HTMLElement).textContent = dateText(new Date((end + around) * MINUTE));
    goToTime();
  } else {
    await data.request({ type: "date" });
  }
  const files = await data.request({ type: "status" });
  // Another one can have been chosen in the meantime.
  if (chosen !== notam) {
    return;
  }
  const loaded = new Set(files.map(({ file }) => file));
  const requests: Promise<void>[] = NOTAMS.filter(({ id }) => loaded.has(id)).map(async (one) =>
    data.request({ type: "show", file: one.id, shown: one === notam }),
  );
  if (notam !== undefined && !loaded.has(notam.id)) {
    requests.push(data.request({ type: "load", files: [fileOf(notam)] }));
  }
  await Promise.all(requests);
  refresh();
}

function notamRow(title: string, notam?: Notam): HTMLElement {
  const button = element("input", { type: "radio", name: "notam", checked: notam === undefined });
  button.addEventListener("change", () => {
    choose(notam).catch(showError);
  });
  return element("label", {}, button, title);
}
find("#notams", HTMLElement).append(
  notamRow("None: what is now"),
  ...NOTAMS.map((notam) => notamRow(notam.title, notam)),
);
slider.addEventListener("input", goToTime);

/** The files of the user that are still loading, and the box around those that are there. */
const waiting = new Set<string>();
let around: BoundingBox | undefined;

data.on("message", ({ file, status }) => {
  refresh();
  if (status.type === "loading" || !waiting.delete(file)) {
    return;
  }
  if (status.type === "loaded") {
    around = union(around, status.bbox);
  }
  if (waiting.size === 0 && around !== undefined) {
    zoomTo(around);
    around = undefined;
  }
});

async function open(files: readonly File[]): Promise<void> {
  errorOutput.value = "";
  const taken = new Set((await data.request({ type: "status" })).map(({ file }) => file));
  const named = files.map((file) => {
    let id = file.name;
    // Files of two folders can have the same name.
    for (let number = 2; taken.has(id); number += 1) {
      id = `${file.name} (${number})`;
    }
    taken.add(id);
    waiting.add(id);
    return { id, data: file };
  });
  await data.request({ type: "load", files: named });
  refresh();
}

onDrop(find("#drop", HTMLElement), (files) => void open([...files]).catch(showError));
find("#open", HTMLButtonElement).addEventListener("click", () => input.click());
input.addEventListener("change", () => {
  open([...(input.files ?? [])]).catch(showError);
  // So that the same files can be chosen again.
  input.value = "";
});

// The element itself gets the clicks of the browser, which do not say where on the map they are.
map.leaflet?.on("click", ({ latlng }) => {
  const at = tiles.mapAt(latlng);
  if (at === undefined || shown.size === 0) {
    return;
  }
  maps
    .getFeatureInfo({ ...at, infoFormat: "application/geo+json", featureCount: 10 })
    .then(({ answers }) => {
      // The plugin gives this for GeoJSON. The highest layer is the last one.
      const here = answers
        .toReversed()
        .flatMap(
          ({ content }) => (content as AixmContract["info"]["application/geo+json"]).features,
        );
      showFeatures(find("#found", HTMLElement), here, "There is nothing here.");
    })
    .catch(showError);
});
refresh();
