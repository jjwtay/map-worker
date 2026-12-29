/** Public types of reports that come and go, for `@map-worker/features/live`. */
import type { FeatureGeometry, FeatureValue } from "@map-worker/core/plugin";

/** Something that is true for a time, such as a warning, as a `ReportLayer` keeps it. */
export interface Report {
  /** The same for the same report the next time. Two can have it when one ends as the other begins. */
  readonly id: string;
  /** In degrees. One without a place is not drawn, and protocols still find it. */
  readonly geometry: FeatureGeometry | null;
  /** What protocols can ask for. */
  readonly properties: Readonly<Record<string, FeatureValue>>;
  /** From when it is shown, in milliseconds. Without it, at once. */
  readonly startsAt?: number;
  /** When it is over, in milliseconds. Without it, it stays until another list does not have it. */
  readonly endsAt?: number;
}

/** A report with its geometry as the store has it. */
export interface DrawnReport<R extends Report> {
  /** As Well-Known Binary, in degrees. */
  readonly wkb: Uint8Array;
  /** The report itself. */
  readonly report: R;
}

/** How a `Feed` loads. */
export interface FeedOptions {
  /** From the end of one loading to the start of the next, in milliseconds. */
  readonly everyMs: number;
  /**
   * The longest that a loading can take, in milliseconds. Then it has failed.
   *
   * @defaultValue One minute.
   */
  readonly limitMs?: number;
  /** Loads, and rejects when that fails. After its signal is aborted, it must change nothing. */
  readonly load: (signal: AbortSignal) => Promise<void>;
  /** Is told of each failure, and when it is tried again, in milliseconds. */
  readonly onFailed: (error: unknown, retryAt: number) => void;
}
