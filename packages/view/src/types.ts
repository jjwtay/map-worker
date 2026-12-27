/** Shared public types of @map-worker/view. */
import type { DrawOptions } from "@map-worker/core/protocol";

/**
 * What every camera has: the size of the screen in pixels of the page. The rest is between the
 * application and its layer plugins, since this package passes the camera on as it is. It is sent
 * to the worker, so it can only have what the structured clone algorithm copies.
 */
export interface ViewCamera {
  /** The width of the screen, in pixels of the page. */
  readonly width: number;
  /** The height of the screen, in pixels of the page. */
  readonly height: number;
}

/**
 * Tells a layer plugin where the camera is. It comes just before the plugin has to draw for it, so
 * keep the last one, and read it once at the start of `render`: the next one can come while an
 * image is still being drawn.
 */
export interface ViewMessage<Camera extends ViewCamera = ViewCamera> {
  readonly type: "view";
  /** The camera, as `getView` was given it. */
  readonly camera: Camera;
}

/** The options of `getView`: which layers, for which camera, and how to draw them. */
export interface GetViewOptions<Camera extends ViewCamera = ViewCamera> extends Omit<
  DrawOptions,
  "crs" | "bbox" | "width" | "height" | "pixelRatio" | "format" | "cache"
> {
  /** The camera to draw for. */
  readonly camera: Camera;
  /**
   * How many pixels of the image there are for one of the page, such as `devicePixelRatio`. The
   * image is this much larger than the screen of the camera.
   *
   * @defaultValue `1`
   */
  readonly pixelRatio?: number;
  /**
   * How long the image can take, in milliseconds.
   *
   * @defaultValue That of `view()`.
   */
  readonly timeoutMs?: number;
  /** Aborts the request. The promise is rejected with the reason of the signal. */
  readonly signal?: AbortSignal;
}

/** The layers of a plugin that were added to a view. */
export interface ViewLayers {
  /** Takes the layers out of the view. The plugin stays in the worker, for other protocols. */
  readonly remove: () => Promise<void>;
}
