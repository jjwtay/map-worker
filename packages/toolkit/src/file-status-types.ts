/** How the loading of files goes, the same for all plugins that have files. */
import type { BoundingBox } from "@map-worker/core/plugin";

/**
 * How the loading of a file goes, or of a layer that is one. An application can show it for all
 * plugins that have files with the same code.
 *
 * @typeParam Loaded - What a plugin says besides of one that is loaded.
 * @typeParam Loading - The same of one that is loading.
 */
export type FileStatus<Loaded = unknown, Loading = unknown> =
  | ({
      readonly type: "loading";
      /** How much was read. It is 0 while the file waits for others. */
      readonly bytes: number;
      /** How much there is, when that is known. */
      readonly total?: number;
    } & Loading)
  | ({
      readonly type: "loaded";
      /** How long it took, without the wait for others. */
      readonly milliseconds: number;
      /** How many features it has. */
      readonly features: number;
      /** How many parts of it could not be read. */
      readonly problems: number;
      /** The box around all of it, in degrees. There is none when nothing in it has a place. */
      readonly bbox?: BoundingBox;
    } & Loaded)
  | {
      readonly type: "failed";
      /** Why, for people. */
      readonly message: string;
      /** How many features were read before that. They stay on the map. */
      readonly features: number;
    };
