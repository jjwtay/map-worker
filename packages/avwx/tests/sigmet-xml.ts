/** Makes documents as the Aviation Weather Center sends them. */

export interface TestSigmet {
  readonly series?: string;
  readonly hazard?: string;
  /** In minutes from now. Without it, it began some time ago. */
  readonly startsIn?: number;
  /** In minutes from now. */
  readonly endsIn?: number;
  readonly top?: number;
  /** Longitudes and latitudes. */
  readonly area?: readonly (readonly [number, number])[];
}

const SQUARE = [
  [-10, -10],
  [10, -10],
  [10, 10],
  [-10, 10],
  [-10, -10],
] as const;

const MINUTE = 60_000;
/** All begin at the same time, so that the same SIGMET is the same in several documents. */
const START = "2026-12-28T00:00:00.000Z";

function sigmet({
  series = "1",
  hazard = "TURB",
  startsIn,
  endsIn = 60,
  top = 39_000,
  area = SQUARE,
}: TestSigmet): string {
  const points = area
    .map(([x, y]) => `<point><longitude>${x}</longitude><latitude>${y}</latitude></point>`)
    .join("");
  const start =
    startsIn === undefined ? START : new Date(Date.now() + startsIn * MINUTE).toISOString();
  return `<SIGMET><raw_text>SIGMET ${series}</raw_text><fir>EHAA</fir>
    <fir_name>EHAA AMSTERDAM</fir_name><series_id>${series}</series_id>
    <valid_time_from>${start}</valid_time_from>
    <valid_time_to>${new Date(Date.now() + endsIn * MINUTE).toISOString()}</valid_time_to>
    <altitude base_ft_msl="25000" top_ft_msl="${top}"/><hazard type="${hazard}" qualifier="SEV"/>
    <area num_points="${area.length}">${points}</area></SIGMET>`;
}

export const sigmetXml = (sigmets: readonly TestSigmet[]): string =>
  `<?xml version="1.0" encoding="UTF-8"?><response version="1.1"><request_index>1</request_index>
  <data_source name="sigmet"/><request type="retrieve"/><errors/><warnings/>
  <time_taken_ms>0</time_taken_ms><data num_results="${sigmets.length}">${sigmets
    .map(sigmet)
    .join("")}</data></response>`;
