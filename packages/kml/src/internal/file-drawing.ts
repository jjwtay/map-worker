/** Draws a file, and finds what is at a pixel: its overlays, then its shapes, and icons on top. */
import type { BoundingBox, InfoRequest, PluginImage } from "@map-worker/core/plugin";
import {
  CLICK_TOLERANCE,
  drawShapes,
  pixelBox,
  type ProjectedRequest,
  projectionOf,
  resolutionOf,
  shapesAt,
  toDegrees,
} from "@map-worker/toolkit/drawing";
import type { Shape } from "@map-worker/toolkit/store";

import type { FileOnMap } from "./file-on-map.js";
import { drawIcons, iconsAt, type Stamp } from "./icon-drawing.js";
import { Images } from "./images.js";
import type { LoadedFile } from "./loaded-file.js";
import { canvasOf, drawOutline, drawOverlay, OUTLINE_REACH } from "./overlay-drawing.js";
import type { Overlay } from "./overlay.js";
import { viewOf } from "./region.js";
import { Stamps } from "./stamps.js";

/** The points that have an icon now, and all else. A point whose icon is loading is in neither. */
function split(
  shapes: readonly Shape[],
  file: LoadedFile,
  stamps: ReadonlyMap<number, Stamp>,
): { readonly icons: readonly Shape[]; readonly others: readonly Shape[] } {
  const [icons, others]: [Shape[], Shape[]] = [[], []];
  for (const shape of shapes) {
    const { rule = -1 } = shape;
    const icon = file.icons.get(rule);
    if (icon === undefined || file.images.missing(icon.href)?.type === "failed") {
      others.push(shape);
    } else if (stamps.has(rule)) {
      icons.push(shape);
    }
  }
  return { icons, others };
}

/** A box of an image in degrees, with a margin in pixels of the page. */
const degreesOf = (request: ProjectedRequest, bbox: BoundingBox, margin: number): BoundingBox =>
  toDegrees(projectionOf(request), bbox, margin * resolutionOf(request));

/** An image that is there now is to be drawn, in an area or anywhere. */
const imageDone = (shown: FileOnMap, area?: BoundingBox) => (): void => {
  shown.arrived(area);
  shown.sendImages();
};

export class FileDrawing {
  /** Shared by all files, since only so many images are kept unpacked. */
  readonly images = new Images();
  readonly #stamps = new Stamps(this.images);

  async draw(
    shown: FileOnMap,
    request: ProjectedRequest,
    signal: AbortSignal,
  ): Promise<PluginImage> {
    const { file, reach } = shown;
    const { bbox, pixelRatio } = request;
    const view = viewOf(request);
    // The image does not wait for them. It is drawn again when they are there.
    file.loadIn(view, request.isAhead);
    const shapes = await file.shapes(degreesOf(request, bbox, reach), signal, view);
    const overlays = file.overlays(degreesOf(request, bbox, OUTLINE_REACH), view);
    const stamps = await this.#stamps.of(file, shapes, pixelRatio, imageDone(shown));
    signal.throwIfAborted();
    // Icons are on top of all else, as in Google Earth.
    const { icons, others } = split(shapes, file, stamps);
    let image = await drawShapes(others, file.looks, request, signal);
    if (overlays.length > 0) {
      image = await this.#under(image, shown, overlays, request, signal);
    }
    const context = icons.length === 0 ? null : image.getContext("2d");
    if (context !== null) {
      await drawIcons(context, request, icons, stamps, signal);
    }
    return image;
  }

  /** The ids of the features at a pixel, the topmost first. */
  async idsAt(
    shown: FileOnMap,
    request: InfoRequest<"application/geo+json"> & ProjectedRequest,
    signal: AbortSignal,
  ): Promise<readonly string[]> {
    const { file, reach } = shown;
    const { i, j, featureCount: count, pixelRatio } = request;
    const view = viewOf(request);
    // The image can be from before what it shows was let go of.
    file.loadIn(view);
    const box = degreesOf(request, pixelBox(request), reach + CLICK_TOLERANCE);
    const near = await file.shapes(box, signal, view);
    const stamps = await this.#stamps.of(file, near, pixelRatio, imageDone(shown));
    const { icons, others } = split(near, file, stamps);
    const ids = [...iconsAt(icons, stamps, request, { i, j, count })];
    ids.push(...shapesAt(others, file.looks, request, { i, j, count: count - ids.length }));
    return ids;
  }

  /** Puts the overlays of a file under its shapes. */
  async #under(
    shapes: PluginImage,
    shown: FileOnMap,
    overlays: readonly Overlay[],
    request: ProjectedRequest,
    signal: AbortSignal,
  ): Promise<OffscreenCanvas> {
    const { file } = shown;
    const context = canvasOf(request.width, request.height);
    for (const overlay of overlays) {
      const { href, bbox } = overlay;
      if (href === undefined) {
        drawOverlay(context, request, overlay, undefined);
        continue;
      }
      const onDone = imageDone(shown, bbox);
      // The shapes do not wait for a download. The image is drawn again when it is there.
      const isNew = file.missingImageOf(overlay.node) === undefined;
      const found = file.images.get(href, onDone);
      if (isNew && found.type === "loading") {
        // The page can say that it is loading.
        shown.sendImages();
      }
      if (found.type === "ready") {
        await this.images
          .use(found.blob, (picture) => drawOverlay(context, request, overlay, picture))
          .catch((error: unknown) => file.images.failed(href, error, onDone));
        signal.throwIfAborted();
      } else if (found.type === "failed") {
        drawOutline(context, request, overlay);
      }
    }
    context.drawImage(shapes, 0, 0);
    return context.canvas;
  }
}
