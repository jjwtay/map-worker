/** One layer: its files, what they have, and how that looks. */
import {
  type BoundingBox,
  type FeatureEdit,
  type LegendEntry,
  type LegendRequest,
  MapWorkerError,
} from "@map-worker/core/plugin";
import {
  checkRules,
  type DrawingView,
  LayerStyle,
  legendEntries,
  type Look,
  lookOf,
  overlaps,
  type PreparedShape,
  projectionOf,
  resolutionOf,
  type ScaleStyle,
  type SeenArea,
  type SeenDots,
  visibleShape,
} from "@map-worker/toolkit/drawing";
import { LayerFiles, Pace } from "@map-worker/toolkit/loading";
import { MemoryStore, type Shape } from "@map-worker/toolkit/store";

import type { GpxFile, GpxFileStatus, GpxLayer, GpxProfile } from "../types.js";
import { FIELDS } from "./fields.js";
import { LoadedFile } from "./loaded-file.js";
import { profileOf } from "./profile.js";
import type { GpxFeature } from "./read-features.js";
import type { Recording } from "./recording.js";
import { symbolKindOf } from "./symbol-kinds.js";

/** A feature as it is drawn. */
interface Placed {
  readonly shape: PreparedShape;
  readonly color: string | undefined;
  readonly recording: Recording | undefined;
  readonly file: LoadedFile;
  /** Its place among the features of its file. */
  readonly order: number;
}

/** What to draw, the first at the bottom. The `rule` of a shape is the place of its look. */
export interface Drawing {
  readonly shapes: readonly Shape[];
  readonly looks: readonly Look[];
}

/** Lines are below points, and then the first file is at the bottom. */
function byHeight(a: Placed, b: Placed): number {
  return (
    Number(a.shape.kind === "point") - Number(b.shape.kind === "point") ||
    a.file.order - b.file.order ||
    a.order - b.order
  );
}

export class Layer {
  readonly name: string;
  readonly title: string;
  readonly store: MemoryStore;
  readonly #source: GpxLayer;
  readonly #style: LayerStyle;
  /** Whether the layer says nothing of how it looks, so that its files can. */
  readonly #isPlain: boolean;
  readonly #files: LayerFiles<GpxFile, LoadedFile>;
  readonly #placed = new Map<string, Placed>();
  /** The boxes of the lines that cross 180 degrees, by their ids. They are few. */
  readonly #across = new Map<string, BoundingBox>();
  #nextFile = 0;
  #nextFeature = 0;

  constructor(source: GpxLayer) {
    this.name = source.name;
    this.title = source.title ?? source.name;
    this.store = new MemoryStore([{ name: this.name, fields: FIELDS, features: [] }]);
    this.#source = source;
    this.#files = new LayerFiles((file: GpxFile) => {
      this.#nextFile += 1;
      return new LoadedFile(file, this.#nextFile);
    }, this.name);
    this.#style = new LayerStyle(source);
    this.#isPlain = source.style === undefined && source.rules === undefined;
  }

  /** How far any feature reaches past its geometry, in pixels of the page. */
  get reach(): number {
    return this.#style.reach;
  }

  get files(): readonly GpxFileStatus[] {
    return Array.from(this.#files, ({ id, status }) => ({ file: id, status }));
  }

  get isLoading(): boolean {
    return this.files.some(({ status }) => status.type === "loading");
  }

  /** Fails when a rule cannot be used, so that it is not the first image that fails. */
  async check(): Promise<void> {
    const description = this.store.describe(this.name) ?? { fields: FIELDS, filters: [] };
    const { signal } = new AbortController();
    await checkRules(this.#source, description, async (filter) =>
      // Without ids there is nothing to look at, so only the filter is tried.
      this.store.count({ layer: this.name, ids: [], filter }, signal),
    );
  }

  /** Adds all of the files, or none and throws. They are not read by that. */
  addFiles(sources: readonly GpxFile[]): readonly LoadedFile[] {
    return this.#files.add(sources);
  }

  /** Adds some of the features of a file. */
  async addFeatures(file: LoadedFile, features: readonly GpxFeature[]): Promise<void> {
    const edits = features.map(({ feature }): FeatureEdit => {
      return { type: "insert", layer: this.name, feature };
    });
    await this.store.edit(edits);
    for (const { feature, shape, color, recording } of features) {
      if (shape !== undefined) {
        this.#placed.set(feature.id, {
          shape,
          color,
          recording,
          file,
          order: this.#nextFeature,
        });
        this.#nextFeature += 1;
        if (shape.hasCopies === true) {
          this.#across.set(feature.id, shape.box);
        }
      }
    }
  }

  /** Takes a file away, and gives the box around what it had. */
  async remove(id: string): Promise<BoundingBox | undefined> {
    const file = this.#files.remove(id);
    file.stop();
    for (const feature of file.features) {
      this.#placed.delete(feature);
      this.#across.delete(feature);
    }
    await this.store.edit(
      file.features.map((feature) => ({ type: "delete", layer: this.name, id: feature })),
    );
    return file.box;
  }

  /** The values along a track or a route. */
  profile(id: string, most: number | undefined): GpxProfile {
    const recording = this.#placed.get(id)?.recording;
    if (recording === undefined) {
      throw new MapWorkerError(
        "FeatureNotFound",
        `"${id}" has no profile: it is no track or route with a line in the layer "${this.name}"`,
        this.name,
      );
    }
    return profileOf(recording, most);
  }

  stop(): void {
    for (const file of this.#files) {
      file.stop();
    }
  }

  /** What its rules mean at a scale, or at all of them. */
  async legend(request: LegendRequest, signal: AbortSignal): Promise<readonly LegendEntry[]> {
    return legendEntries(
      this.#style.legend(request.scaleDenominator),
      async ({ filter }) => symbolKindOf(this.store, this.name, filter, signal),
      request,
      signal,
    );
  }

  /** How to draw it at the scale of an image. */
  styleAt(view: DrawingView): ScaleStyle {
    return this.#style.at(resolutionOf(view) * projectionOf(view).meters);
  }

  /** The shapes of the store in a box, which it knows by the positions as they are in the file. */
  async #shapesIn(
    box: BoundingBox,
    filters: ScaleStyle["filters"],
    signal: AbortSignal,
  ): Promise<readonly Shape[]> {
    const { name } = this;
    const [, south, , north] = box;
    // Between its positions at 170 and -170 degrees, a line over the Pacific is on the other side of the
    // world for the store.
    const across = new Set(
      [...this.#across].flatMap(([id, around]) => (overlaps(around, box) ? [id] : [])),
    );
    const boxes = across.size === 0 ? [box] : [box, [-180, south, 180, north] as const];
    const [near = [], all = []] = await (filters === undefined
      ? this.store.shapes(name, boxes, signal)
      : this.store.shapes(name, boxes, signal, filters));
    return [...near.filter(({ id }) => !across.has(id)), ...all.filter(({ id }) => across.has(id))];
  }

  /**
   * What can be seen in a part of an image.
   *
   * @param dots - As for `visibleShape`.
   */
  async drawing(
    { filters, looks }: ScaleStyle,
    area: SeenArea,
    signal: AbortSignal,
    dots?: SeenDots,
  ): Promise<Drawing> {
    const near = await this.#shapesIn(area.box, filters, signal);
    const all = [...looks];
    const byColor = new Map<string, number>();
    const drawn = near.flatMap(({ id, rule = 0 }) => {
      const placed = this.#placed.get(id);
      if (placed === undefined) {
        return [];
      }
      const { color } = placed;
      if (!this.#isPlain || color === undefined) {
        return [{ id, rule, placed }];
      }
      const own = byColor.get(color) ?? all.push(lookOf({ stroke: color })) - 1;
      byColor.set(color, own);
      return [{ id, rule: own, placed }];
    });
    const shapes: Shape[] = [];
    const pace = new Pace(signal);
    for (const { id, rule, placed } of drawn.toSorted((a, b) => byHeight(a.placed, b.placed))) {
      const seen = visibleShape(placed.shape, area, dots && { dots, rule });
      if (seen !== undefined) {
        shapes.push({ id, rule, ...seen });
      }
      if (pace.isTired()) {
        await pace.rest();
      }
    }
    return { shapes, looks: all };
  }
}
