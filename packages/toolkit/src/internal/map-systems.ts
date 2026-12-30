/** The coordinate systems that a plugin can draw in: what is built in, and those of the application. */
import type { RenderRequest } from "@map-worker/core/plugin";

import type { Projection, Projections } from "../projection-types.js";
import { importSystems } from "./import-function.js";
import { DRAWABLE_CRSS, projectionOf } from "./projection.js";
import { projectionFrom } from "./projection-from.js";

/** What an application gives, for {@link MapSystems}. */
export interface MapSystemsOptions {
  /** Gives the projection of a system. */
  readonly projections: Projections;
  /** The systems that the layers can be drawn in, such as `EPSG:5041`. */
  readonly crs?: readonly string[];
}

/** A request together with its projection, as `viewOf` of {@link MapSystems} gives it. */
export type ProjectedRequest = RenderRequest & { readonly projection: Projection };

function projectionFor(crs: string, projections: Projections): Projection {
  let given: ReturnType<Projections>;
  try {
    given = projections(crs);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`The projections failed for the coordinate system "${crs}": ${reason}`, {
      cause: error,
    });
  }
  if (given === undefined) {
    throw new Error(`The projections do not know the coordinate system "${crs}"`);
  }
  return projectionFrom(given);
}

/**
 * The coordinate systems that the layers of a plugin can be drawn in. Web mercator and degrees are
 * always there, and an application can add all others.
 *
 * @example
 * ```ts
 * async init() {
 *   this.#systems = await MapSystems.open(this.#options.projections);
 * }
 * layers = () => [mapLayer({ name: "towns", title: "Towns", crs: this.#systems.names })];
 * render = async (request, signal) =>
 *   drawShapes(this.#shapes, LOOKS, this.#systems.viewOf(request), signal);
 * ```
 */
export class MapSystems {
  /** The function of the application, also for systems that are not in the list. */
  readonly projections: Projections | undefined;
  readonly #added = new Map<string, Projection>();

  /** @throws Error with the name of a system that the application lists, but does not know. */
  constructor({ projections, crs = [] }: Partial<MapSystemsOptions> = {}) {
    this.projections = projections;
    if (projections === undefined) {
      return;
    }
    for (const name of crs) {
      if (!DRAWABLE_CRSS.includes(name) && !this.#added.has(name)) {
        this.#added.set(name, projectionFor(name, projections));
      }
    }
  }

  /**
   * Makes them from the option of a plugin.
   *
   * @param url - The complete URL of a module of the application. Its default export is of the type
   * `Projections`, and its export `crs` lists the systems that the layers can be drawn in.
   * @throws Error when the module cannot be used, or does not know a system that it lists.
   */
  static async open(url: string | undefined): Promise<MapSystems> {
    return new MapSystems(url === undefined ? {} : await importSystems(url));
  }

  /** Their names, for `crs` of a layer. */
  get names(): readonly string[] {
    return [...DRAWABLE_CRSS, ...this.#added.keys()];
  }

  /**
   * Gives a request together with its projection, which all that draws and finds needs.
   *
   * @throws Error when its system is not one of these.
   */
  viewOf<T extends { readonly crs: string }>(request: T): T & { readonly projection: Projection } {
    const { crs } = request;
    return { ...request, projection: projectionOf({ crs, projection: this.#added.get(crs) }) };
  }
}
