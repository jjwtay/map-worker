/**
 * A map whose parcels can be edited. WMS draws them, and WFS changes them: after a transaction the
 * images are outdated, and the map asks for a new one.
 *
 * The parcels are saved in the browser, so they are still there after a reload.
 *
 * While a parcel is dragged, the page draws it itself, and saves it once at the end.
 */
import { MapWorker } from "@map-worker/core";
import { deleteSavedFeatures, type FeatureData, features } from "@map-worker/features";
import { wfs, type WfsFeature } from "@map-worker/wfs";
import { wms } from "@map-worker/wms";

import { MapView, type Position } from "./map-view.js";

function find<T extends Element>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) {
    throw new Error(`There is no ${selector}`);
  }
  return element;
}

const map = find("#map", HTMLElement);
const image = find("#image", HTMLCanvasElement);
const moving = find("#moving", HTMLCanvasElement);
const form = find("#form", HTMLFormElement);
const nameInput = find("#name", HTMLInputElement);
const peopleInput = find("#people", HTMLInputElement);
const errorOutput = find("#error", HTMLOutputElement);

const typeName = "parcels";
/** What the parcels are saved under. */
const persist = "map-worker-demo";
type Polygon = Extract<WfsFeature["geometry"], { readonly type: "Polygon" }>;

/** A square of 0.8 degrees. */
function squareAt([x, y]: Position): Polygon {
  const [w, s, e, n] = [x - 0.4, y - 0.4, x + 0.4, y + 0.4];
  return {
    type: "Polygon",
    coordinates: [
      [
        [w, s],
        [e, s],
        [e, n],
        [w, n],
        [w, s],
      ],
    ],
  };
}

const data: FeatureData = {
  type: "FeatureCollection",
  features: Array.from({ length: 60 }, (_, index) => ({
    id: index + 1,
    geometry: squareAt([(index % 10) - 4.5, Math.floor(index / 10) - 2.5]),
    properties: { name: `Parcel ${index + 1}`, people: (index * 37) % 100 },
  })),
};

const worker = new MapWorker();
const showError = (error: unknown): void => {
  errorOutput.value = String(error);
};
worker.on("error", showError);

const parcels = await worker
  .use(
    features({
      url: new URL("./features.ts", import.meta.url),
      persist,
      layers: [{ name: typeName, data, style: { fill: "#2a9d8f88", stroke: "#264653" } }],
    }),
  )
  .catch((error: unknown) => {
    // Such as when the demo is open in another tab, which has the parcels.
    showError(error);
    throw error;
  });
const maps = await worker.addProtocol(wms());
const client = await worker.addProtocol(wfs());
await maps.addLayers(parcels);
await client.addLayers(parcels);

const view = new MapView(map, [0, 0], 14);
let selected: WfsFeature | undefined;
let drawing = new AbortController();

/** Asks for the image of what is on the screen, and forgets the one before. */
async function draw(): Promise<void> {
  drawing.abort();
  drawing = new AbortController();
  const { signal } = drawing;
  const { width, height } = view.size;
  const pixelRatio = devicePixelRatio;
  const { image: bitmap } = await maps.getMap({
    layers: [typeName],
    crs: "EPSG:3857",
    bbox: view.bbox,
    width: Math.round(width * pixelRatio),
    height: Math.round(height * pixelRatio),
    pixelRatio,
    signal,
  });
  if (signal.aborted) {
    bitmap.close();
    return;
  }
  image.width = bitmap.width;
  image.height = bitmap.height;
  image.getContext("bitmaprenderer")?.transferFromImageBitmap(bitmap);
  outline();
}

let isWaiting = false;
/** Draws once in the next frame, however often it is asked for. */
function redraw(): void {
  if (!isWaiting) {
    isWaiting = true;
    requestAnimationFrame(() => {
      isWaiting = false;
      draw().catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          showError(error);
        }
      });
    });
  }
}

/** Draws the outline of the selected parcel, moved by some degrees. */
function outline([dx, dy]: Position = [0, 0]): void {
  const { width, height } = view.size;
  moving.width = width;
  moving.height = height;
  const context = moving.getContext("2d");
  if (context === null || selected?.geometry?.type !== "Polygon") {
    return;
  }
  context.beginPath();
  for (const ring of selected.geometry.coordinates) {
    for (const [x = 0, y = 0] of ring) {
      context.lineTo(...view.toPixel([x + dx, y + dy]));
    }
    context.closePath();
  }
  context.strokeStyle = "#e76f51";
  context.lineWidth = 3;
  context.stroke();
}

async function count(): Promise<void> {
  find("#count", HTMLElement).textContent = `${await client.countFeatures({ typeName })} parcels`;
}

async function select(id: string | undefined): Promise<void> {
  const found = id === undefined ? [] : (await client.getFeature({ typeName, ids: [id] })).features;
  selected = found[0];
  form.hidden = selected === undefined;
  find("#id", HTMLElement).textContent = selected === undefined ? "" : `Id ${selected.id}`;
  nameInput.value = `${selected?.properties["name"] ?? ""}`;
  peopleInput.value = `${selected?.properties["people"] ?? ""}`;
  outline();
}

/** The id of the parcel at a pixel: any small box finds what touches it. */
async function idAt(pixel: Position): Promise<string | undefined> {
  const [x, y] = view.toPlace(pixel);
  const found = await client.getFeature({ typeName, bbox: [x, y, x, y], geometry: false });
  return found.features.at(-1)?.id;
}

function moved(polygon: Polygon, [dx, dy]: Position): Polygon {
  return {
    ...polygon,
    coordinates: polygon.coordinates.map((ring) => ring.map(([x = 0, y = 0]) => [x + dx, y + dy])),
  };
}

/** Makes a change, and says why when that is not possible. */
async function change(make: () => Promise<string | undefined>): Promise<void> {
  try {
    errorOutput.value = "";
    await select(await make());
    await count();
  } catch (error) {
    showError(error);
  }
}

// What makes the map follow every edit, whoever makes it.
maps.on("outdated", redraw);

const pixelOf = ({ clientX, clientY }: MouseEvent): Position => {
  const { left, top } = map.getBoundingClientRect();
  return [clientX - left, clientY - top];
};

map.addEventListener("pointerdown", (down) => {
  const start = pixelOf(down);
  let last = start;
  // A parcel that is selected is moved, and the map otherwise.
  const parcel = selected;
  const isOn = idAt(start).then((id) => id !== undefined && id === parcel?.id);
  let onParcel: boolean | undefined;
  isOn.then((is) => (onParcel = is)).catch(showError);
  const degrees = (): Position => {
    const [from, to] = [view.toPlace(start), view.toPlace(last)];
    return [to[0] - from[0], to[1] - from[1]];
  };
  map.setPointerCapture(down.pointerId);
  const move = (event: PointerEvent): void => {
    const now = pixelOf(event);
    if (onParcel === true) {
      last = now;
      outline(degrees());
    } else if (onParcel === false) {
      view.move([now[0] - last[0], now[1] - last[1]]);
      last = now;
      redraw();
    }
  };
  const up = (event: PointerEvent): void => {
    map.removeEventListener("pointermove", move);
    const end = pixelOf(event);
    const isClick = Math.hypot(end[0] - start[0], end[1] - start[1]) < 4;
    void change(async () => {
      if (isClick) {
        return idAt(end);
      }
      if ((await isOn) && parcel?.geometry?.type === "Polygon") {
        last = end;
        const geometry = moved(parcel.geometry, degrees());
        await client.transaction({ update: [{ typeName, id: parcel.id, geometry }] });
      }
      return parcel?.id;
    });
  };
  map.addEventListener("pointermove", move);
  map.addEventListener("pointerup", up, { once: true });
});

map.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    view.zoom(event.deltaY > 0 ? 1.2 : 1 / 1.2, pixelOf(event));
    redraw();
  },
  { passive: false },
);

find("#add", HTMLButtonElement).addEventListener("click", () => {
  void change(async () => {
    const { width, height } = view.size;
    const { insertedIds } = await client.transaction({
      insert: [
        {
          typeName,
          geometry: squareAt(view.toPlace([width / 2, height / 2])),
          properties: { name: "New parcel", people: 0 },
        },
      ],
    });
    return insertedIds[0];
  });
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const id = selected?.id;
  if (id !== undefined) {
    const people = peopleInput.value === "" ? null : Number(peopleInput.value);
    const properties = { name: nameInput.value, people };
    void change(async () => {
      await client.transaction({ update: [{ typeName, id, properties }] });
      return id;
    });
  }
});

find("#delete", HTMLButtonElement).addEventListener("click", () => {
  const id = selected?.id;
  if (id !== undefined) {
    void change(async () => {
      await client.transaction({ delete: [{ typeName, id }] });
      return undefined;
    });
  }
});

find("#reset", HTMLButtonElement).addEventListener("click", () => {
  void change(async () => {
    // Only then nobody has the parcels any more.
    await parcels.remove();
    await deleteSavedFeatures(persist);
    location.reload();
    return undefined;
  });
});

new ResizeObserver(redraw).observe(map);
await count();
document.body.dataset["ready"] = "";
