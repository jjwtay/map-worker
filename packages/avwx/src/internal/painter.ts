import type { Painter } from "@map-worker/features/drawing";
import type { Report } from "@map-worker/features/live";

/** Draws the reports of a layer, and finds those at a pixel. */
export interface WeatherPainter<R extends Report> extends Painter<R> {
  /** Has reports that go first when there is no room for all, by their ids. */
  readonly prefer?: (ids: ReadonlySet<string>) => void;
}
