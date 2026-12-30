/** A layer on the map: tells the map what is to be drawn again, and the page what is new. */
import type { BoundingBox, PluginHost, RenderRequest } from "@map-worker/core/plugin";
import {
  fromDegrees,
  projectionOf,
  reachOf,
  resolutionOf,
  WEB_MERCATOR,
} from "@map-worker/toolkit/drawing";
import { Redraws } from "@map-worker/toolkit/loading";

import type { KmlContract, KmlStatus } from "../types.js";
import { reachOfIcon } from "./icon.js";
import type { LoadedFile } from "./loaded-file.js";
import { OUTLINE_REACH } from "./overlay-drawing.js";

/** How long to wait before the map shows more of a file that is loading. It doubles. */
const FIRST_LOOK = 400;
const LONGEST_WAIT = 10_000;
/** How often the page hears how far a file is. */
const PROGRESS = 200;

export class FileOnMap {
  readonly file: LoadedFile;
  readonly #host: PluginHost<KmlContract>;
  /** What is new since the map was drawn again. */
  readonly #redraws = new Redraws((box) => this.redraw(box));
  /** Whether the map has shown something of it. */
  #isSeen = false;
  #isStopped = false;
  /** The most units of web mercator that a pixel had in any image. */
  #coarsest = 0;

  constructor(file: LoadedFile, host: PluginHost<KmlContract>) {
    this.file = file;
    this.#host = host;
  }

  get name(): string {
    return this.file.name;
  }

  /** How far a shape can reach past its geometry, in pixels of the page. */
  get reach(): number {
    const { looks, icons } = this.file;
    const most = looks.reduce((before, look) => Math.max(before, reachOf(look)), OUTLINE_REACH);
    return [...icons.values()].reduce((before, icon) => Math.max(before, reachOfIcon(icon)), most);
  }

  get status(): KmlStatus {
    const { status, box: bbox } = this.file;
    const isPlaced = status.type !== "failed" && bbox !== undefined && this.#isSeen;
    return isPlaced ? { ...status, bbox } : status;
  }

  /** Reads the file, and says how far it is. */
  read(): void {
    let [lastLook, wait, lastProgress] = [performance.now(), FIRST_LOOK, 0];
    const onPiece = (): void => {
      if (this.#isStopped) {
        return;
      }
      const now = performance.now();
      if (now - lastLook > wait && this.file.box !== undefined) {
        [lastLook, wait] = [now, Math.min(wait * 2, LONGEST_WAIT)];
        this.#isSeen = true;
        this.redraw();
      }
      if (now - lastProgress > PROGRESS) {
        lastProgress = now;
        if (this.file.status.type === "loading") {
          this.#sendStatus();
        } else {
          this.#sendLinks();
        }
      }
    };
    const onLinks = (hasEnded: boolean, area?: BoundingBox): void => {
      if (this.#isStopped) {
        return;
      }
      if (hasEnded) {
        this.#isSeen = true;
        this.arrived(area);
      }
      this.#sendLinks();
    };
    this.file.onLook = (area) => this.arrived(area);
    void this.file.load(onPiece, onLinks).then(() => {
      if (!this.#isStopped) {
        this.#isSeen = true;
        this.redraw();
        this.#sendStatus();
      }
    });
  }

  stop(): void {
    this.#isStopped = true;
    this.file.stop();
    this.#redraws.stop();
  }

  /** An image is drawn. Gives what is to be called at its end. */
  drawing(request: RenderRequest): () => void {
    if (request.crs === WEB_MERCATOR) {
      this.#coarsest = Math.max(this.#coarsest, resolutionOf(request));
    }
    // The map does not wait for an image that is drawn ahead.
    return request.isAhead === true ? () => {} : this.#redraws.drawing();
  }

  /** Something that was loaded is to be drawn. What a person does is drawn at once instead. */
  arrived(area: BoundingBox | undefined): void {
    this.#redraws.add(area);
  }

  /** Draws an area again, or all of it without one. */
  redraw(area?: BoundingBox): void {
    const layer = this.name;
    if (area === undefined) {
      this.#host.invalidate({ layer });
      return;
    }
    const projection = projectionOf({ crs: WEB_MERCATOR });
    const bbox = fromDegrees(projection, area, this.reach * this.#coarsest);
    this.#host.invalidate({ layer, crs: WEB_MERCATOR, bbox });
  }

  /** Tells the page that the state of an image is another one. */
  sendImages(): void {
    this.#host.send({ type: "images", layer: this.name });
  }

  #sendStatus(): void {
    this.#host.send({ type: "status", layer: this.name, status: this.status });
  }

  #sendLinks(): void {
    this.#host.send({ type: "links", layer: this.name });
  }
}
