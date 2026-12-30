/** Reads rows of the table, and keeps in mind which records are deleted. */
import { Pace } from "@map-worker/toolkit/loading";
import type { Attributes, OpenShapefile } from "@shapefile-ts/parser";

/** What is known about a row. Only reading it tells whether it is deleted. */
const [UNKNOWN, THERE, DELETED] = [0, 1, 2];

export type Rows = ReadonlyMap<number, Attributes>;

export class RecordRows {
  readonly #table: OpenShapefile | undefined;
  /** What is known of each row, so that the next page does not read those before it again. */
  readonly #known: Uint8Array;

  /**
   * @param table - Nothing when there is none that can be read.
   * @param count - How many records there are, also when the table has fewer.
   */
  constructor(table: OpenShapefile | undefined, count: number) {
    this.#table = table;
    this.#known = new Uint8Array(count + 1);
    // Rows that are not there cannot be deleted.
    this.#known.fill(THERE, (table?.count ?? 0) + 1);
  }

  /** Whether a record is there, or `undefined` before its row was read. */
  isThere(number: number): boolean | undefined {
    const known = this.#known[number];
    return known === UNKNOWN ? undefined : known !== DELETED;
  }

  /** The rows with some numbers, but for those that are there already. */
  async read(numbers: readonly number[], rows: Rows, signal: AbortSignal): Promise<Rows> {
    const table = this.#table;
    const missing = numbers.filter((number) => !rows.has(number) && number <= (table?.count ?? 0));
    if (table === undefined || missing.length === 0) {
      return rows;
    }
    const found = new Map(rows);
    const pace = new Pace(signal);
    for await (const { number, attributes } of table.records({ numbers: missing, signal })) {
      found.set(number, attributes);
      if (pace.isTired()) {
        await pace.rest();
      }
    }
    for (const number of missing) {
      this.#known[number] = found.has(number) ? THERE : DELETED;
    }
    return found;
  }
}
