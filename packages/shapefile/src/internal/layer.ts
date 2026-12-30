/** One layer: which of its files is for which scale, and how its shapes look. */
import type {
  FeatureDescription,
  LegendEntry,
  LegendRequest,
  MapStyle,
} from "@map-worker/core/plugin";
import type { NamedStyle } from "@map-worker/toolkit";
import {
  LayerStyles,
  legendEntries,
  type ProjectedRequest,
  projectionOf,
  resolutionOf,
  type ScaleStyle,
  type SeenArea,
  type SeenDots,
  union,
  visibleShape,
} from "@map-worker/toolkit/drawing";
import { Pace } from "@map-worker/toolkit/loading";
import type { Shape } from "@map-worker/toolkit/store";

import type { FoundRecord, ShapefileLayer, ShapefileLevel, ShapefileStatus } from "../types.js";
import { LoadedFile } from "./loaded-file.js";
import type { Shared } from "./open-file.js";
import type { Records } from "./records.js";

/** The size of a pixel in meters by which OGC defines the scale of a map. */
const PIXEL = 0.000_28;
/** Tiles of the same zoom differ by rounding, and must not get different files. */
const TOLERANCE = 1e-6;

interface Level {
  readonly file: LoadedFile;
  readonly max: number;
}

type Loaded = Extract<ShapefileStatus, { type: "loaded" }>;

function levelsOf(layer: ShapefileLayer): readonly ShapefileLevel[] {
  if (layer.levels === undefined) {
    return [layer];
  }
  if (layer.levels.length === 0) {
    throw new TypeError(`The layer "${layer.name}" has no levels`);
  }
  let last = 0;
  for (const { maxScaleDenominator = Infinity } of layer.levels) {
    if (!(maxScaleDenominator > last)) {
      throw new TypeError(
        `The levels of the layer "${layer.name}" are not in order: the maxScaleDenominator of each has to be larger than that of the one before, and only the last can have none`,
      );
    }
    last = maxScaleDenominator;
  }
  return layer.levels;
}

/** How many meters a pixel of the page has at the equator. */
function metersOf(request: ProjectedRequest): number {
  return resolutionOf(request) * projectionOf(request).meters;
}

/** What several files are together. */
function combined(all: readonly Loaded[]): Loaded | undefined {
  const [first, ...others] = all;
  return others.reduce<Loaded | undefined>((sum, one) => {
    const { bbox: a } = sum ?? {};
    const { bbox: b } = one;
    const bbox = a === undefined || b === undefined ? (a ?? b) : union(a, b);
    return (
      sum && {
        type: "loaded",
        milliseconds: Math.max(sum.milliseconds, one.milliseconds),
        features: Math.max(sum.features, one.features),
        problems: sum.problems + one.problems,
        read: sum.read + one.read,
        warnings: [...new Set([...sum.warnings, ...one.warnings])],
        ...(bbox !== undefined && { bbox }),
      }
    );
  }, first);
}

export class Layer {
  readonly name: string;
  readonly title: string;
  readonly #source: ShapefileLayer;
  #styles: LayerStyles;
  /** The latest request for other styles. The next one waits for it, so that the last one counts. */
  #restyling: Promise<void> = Promise.resolve();
  readonly #levels: readonly Level[];

  /** @param onChange - As for a {@link LoadedFile}. */
  constructor(source: ShapefileLayer, shared: Shared, onChange: (isNew: boolean) => void) {
    this.name = source.name;
    this.title = source.title ?? source.name;
    this.#source = source;
    this.#styles = new LayerStyles(source);
    this.#levels = levelsOf(source).map((level) => ({
      file: new LoadedFile(level, source, shared, onChange),
      max: (level.maxScaleDenominator ?? Infinity) * (1 - TOLERANCE),
    }));
  }

  /** The names of its styles, for people who choose one. */
  get styles(): readonly MapStyle[] {
    return this.#styles.names;
  }

  /**
   * Replaces the styles with a name, once the files are there that are loading.
   *
   * @throws Error when a rule is wrong, or a file cannot be loaded. Then the styles stay as they were.
   */
  async restyle(styles: readonly NamedStyle[]): Promise<void> {
    const before = this.#restyling;
    const done = (async () => {
      await before;
      const made = new LayerStyles({ ...this.#source, styles });
      await Promise.all(this.#levels.map(async ({ file }) => file.checkStyles(styles)));
      for (const { file } of this.#levels) {
        file.setStyles(styles);
      }
      this.#styles = made;
    })();
    this.#restyling = done.catch(() => {});
    return done;
  }

  /** Failed when any file is, or else loading as long as any is. Those that wait do not count. */
  get status(): ShapefileStatus {
    const all = this.#levels.map(({ file }) => file.status);
    const failed = all.findIndex(({ type }) => type === "failed");
    const status = all[failed];
    const loaded = combined(all.filter((one) => one.type === "loaded"));
    if (status?.type === "failed") {
      const { message } = status;
      return this.#levels.length === 1
        ? status
        : {
            type: "failed",
            message: `Level ${failed + 1}: ${message}`,
            features: loaded?.features ?? 0,
          };
    }
    return all.find((one) => one.type === "loading") ?? loaded ?? { type: "loading", bytes: 0 };
  }

  /** Begins to load the file for the furthest scales. The others wait until the map needs them. */
  start(): void {
    this.#levels.at(-1)?.file.start();
  }

  /** What WFS can ask for: the records of the first file. It is loaded for that. */
  get description(): FeatureDescription {
    const file = this.#levels[0]?.file;
    file?.start();
    return file?.description ?? { fields: [], filters: [] };
  }

  /** The records of the first file, which is the one for the nearest scales. */
  async withRecords<T>(work: (records: Records) => Promise<T>, signal: AbortSignal): Promise<T> {
    const [first] = this.#levels;
    if (first === undefined) {
      throw new Error(`The layer "${this.name}" has no files`);
    }
    return first.file.withRecords(work, signal);
  }

  stop(): void {
    for (const { file } of this.#levels) {
      file.stop();
    }
  }

  /** How to draw it at the scale of an image. Without any looks, nothing is drawn. */
  styleAt(request: ProjectedRequest): ScaleStyle {
    return this.#styles.of(request.style).at(metersOf(request));
  }

  /** The symbols for a scale, or for all. A file is loaded for that, to know what its shapes are. */
  async legend(request: LegendRequest, signal: AbortSignal): Promise<readonly LegendEntry[]> {
    const { scaleDenominator: scale } = request;
    const last = this.#levels.at(-1);
    if (last === undefined || (scale !== undefined && scale >= last.max)) {
      return [];
    }
    return legendEntries(
      this.#styles.of(request.style).legend(scale),
      async () => last.file.kind(signal),
      request,
      signal,
    );
  }

  /** What can be seen of the shapes in a part of an image, the first at the bottom. */
  async shapes(
    request: ProjectedRequest,
    { filters, looks }: ScaleStyle,
    area: SeenArea,
    signal: AbortSignal,
    dots?: SeenDots,
  ): Promise<readonly Shape[]> {
    if (looks.length === 0) {
      return [];
    }
    const { isAhead = false } = request;
    const near = await this.#levelFor(request)?.file.near(area.box, signal, {
      isAhead,
      ...(filters !== undefined && { filters }),
    });
    const found: Shape[] = [];
    const pace = new Pace(signal);
    for (const { shape, rule } of near ?? []) {
      const seen = visibleShape(shape, area, dots && { dots, rule });
      if (seen !== undefined) {
        found.push({ id: String(shape.number), rule, ...seen });
      }
      if (pace.isTired()) {
        await pace.rest();
      }
    }
    return found;
  }

  /** The records with some numbers, which {@link shapes} gave for the same image. */
  async records(
    request: ProjectedRequest,
    ids: readonly string[],
    signal: AbortSignal,
  ): Promise<readonly FoundRecord[]> {
    const level = this.#levelFor(request);
    const found = await Promise.all(
      ids.map(async (id): Promise<readonly FoundRecord[]> => {
        const properties = await level?.file.attributes(Number(id), signal);
        // It is deleted, which only the table says.
        return properties === undefined
          ? []
          : [
              {
                type: "Feature",
                ...(level === this.#levels[0] && { id }),
                geometry: null,
                properties,
              },
            ];
      }),
    );
    return found.flat();
  }

  /** The level for the scale of an image, or one for further away until that is loaded. */
  #levelFor(request: ProjectedRequest): Level | undefined {
    const scale = metersOf(request) / PIXEL;
    const index = this.#levels.findIndex(({ max }) => scale < max);
    if (index === -1) {
      return undefined;
    }
    this.#levels[index]?.file.start();
    return this.#levels.slice(index).find(({ file }) => file.isLoaded);
  }
}
