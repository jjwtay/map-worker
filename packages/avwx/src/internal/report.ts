import type { Report } from "@map-worker/toolkit/live";

/** What a file has. */
export interface ReadReports<R extends Report> {
  readonly reports: readonly R[];
  /** How many reports, or parts of them, could not be read. */
  readonly problems: number;
}
