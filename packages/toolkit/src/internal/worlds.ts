/** The copies of the world that an image shows, on a map that repeats it to the left and right. */
import type { PlacedLabel } from "@map-worker/core/plugin";

import type { Projection } from "../projection-types.js";
import { contextOf } from "./canvas.js";
import { projectionOf, toDegrees, worldWidthOf } from "./projection.js";
import { type DrawingView, resolutionOf } from "./view.js";

const WORLD = 360;
/** How far something can reach over the line at 180 degrees, in pixels of the page. */
const REACH = 256;
/** With more worlds, one is too small to see anything of it. */
const MOST_WORLDS = 50;

/** The same map, on which the longitudes are those of another copy of the world. */
function turned(projection: Projection, turns: number): Projection {
  const by = WORLD * turns;
  // Moving longitudes would put -180 degrees on the wrong side of the gap that some maps have there.
  const width = turns * worldWidthOf(projection);
  return {
    ...projection,
    project: (longitude, latitude) => {
      const [x, y] = projection.project(longitude, latitude);
      return [x + width, y];
    },
    unproject: (x, y) => {
      const place = projection.unproject(x, y);
      return place && [place[0] - by, place[1]];
    },
    projectBox: (box) => {
      const [west, south, east, north] = projection.projectBox(box);
      return [west + width, south, east + width, north];
    },
    unprojectBox: (box) => {
      const [west, south, east, north] = projection.unprojectBox(box);
      return [west - by, south, east - by, north];
    },
  };
}

/** Which copies an image shows, or reaches into. 0 is that of the longitudes from -180 to 180. */
function turnsOf(view: DrawingView, projection: Projection): readonly number[] {
  if (!projection.isRepeated) {
    return [0];
  }
  const [west, , east] = toDegrees(projection, view.bbox, REACH * resolutionOf(view));
  const first = Math.floor((west + WORLD / 2) / WORLD);
  const last = Math.ceil((east - WORLD / 2) / WORLD);
  if (!(last - first < MOST_WORLDS)) {
    return [0];
  }
  const turns = Array.from({ length: last - first + 1 }, (_, index) => first + index);
  // The longitudes of a feature can go on past 180, so those of the first world can be anywhere.
  return turns.includes(0) ? turns : [...turns, 0].toSorted((a, b) => a - b);
}

/**
 * Gives the view of each copy of the world that an image shows. In each, the features are where they
 * are in that copy, and `toDegrees` asks for longitudes from -180 to 180. Mostly it is only the view
 * itself: the others are there near 180 degrees and past them.
 *
 * {@link drawWorlds}, {@link idsInWorlds} and {@link labelsInWorlds} do what a plugin needs.
 */
export function worldsOf<T extends DrawingView>(view: T): readonly T[] {
  const projection = projectionOf(view);
  const all = turnsOf(view, projection);
  if (all.length === 1) {
    return [view];
  }
  const firsts = new Map<string, number>();
  return all.map((turns): T => {
    const isFirst = (what: string): boolean => {
      const first = firsts.get(what) ?? turns;
      firsts.set(what, first);
      return first === turns;
    };
    return {
      ...view,
      projection: turns === 0 ? projection : turned(projection, turns),
      world: { isFirst },
    };
  });
}

/**
 * Draws an image that can show the world more than once, such as one of the Pacific.
 *
 * @param view - What the plugin is asked for.
 * @param draw - Draws one copy of the world. It is called with the view itself when there is only one.
 *
 * @example
 * ```ts
 * render = async (request, signal) =>
 *   drawWorlds(this.#systems.viewOf(request), async (view) =>
 *     drawShapes(await this.#shapesIn(view), LOOKS, view, signal),
 *   );
 * ```
 */
export async function drawWorlds<T extends DrawingView>(
  view: T,
  draw: (view: T) => Promise<OffscreenCanvas>,
): Promise<OffscreenCanvas> {
  const worlds = worldsOf(view);
  if (worlds.length === 1) {
    return draw(view);
  }
  const context = contextOf(view.width, view.height);
  for (const world of worlds) {
    context.drawImage(await draw(world), 0, 0);
  }
  return context.canvas;
}

/**
 * Finds what is at a pixel of an image that can show the world more than once.
 *
 * @param view - What the plugin is asked for.
 * @param count - How many ids to give at most.
 * @param find - Gives the ids in one copy of the world, the topmost first.
 * @returns The ids, each once, and the topmost first.
 */
export async function idsInWorlds<T extends DrawingView>(
  view: T,
  count: number,
  find: (view: T, count: number) => Promise<readonly string[]>,
): Promise<readonly string[]> {
  const ids = new Set<string>();
  // The last one was drawn on top.
  for (const world of worldsOf(view).toReversed()) {
    if (ids.size < count) {
      for (const id of await find(world, count)) {
        ids.add(id);
      }
    }
  }
  return [...ids].slice(0, count);
}

/**
 * Gives the texts of an image that can show the world more than once, as data.
 *
 * @param view - What the plugin is asked for.
 * @param find - Gives the texts in one copy of the world.
 * @returns The texts, each once: their places in degrees are the same in all copies.
 */
export async function labelsInWorlds<T extends DrawingView>(
  view: T,
  find: (view: T) => readonly PlacedLabel[] | Promise<readonly PlacedLabel[]>,
): Promise<readonly PlacedLabel[]> {
  const labels = new Map<string, PlacedLabel>();
  for (const world of worldsOf(view)) {
    for (const label of await find(world)) {
      labels.set(label.id, label);
    }
  }
  return [...labels.values()];
}
