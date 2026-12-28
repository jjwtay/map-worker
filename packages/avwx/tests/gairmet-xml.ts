/** Makes documents as the Aviation Weather Center sends them. */

export interface TestGairmet {
  readonly series?: string;
  readonly tag?: string;
  readonly hazard?: string;
  readonly severity?: string;
  readonly issued?: string;
  /** Such as `15:00`, on December 28, 2026. */
  readonly valid?: string;
  /** In place of `valid`, for any day. */
  readonly validAt?: Date | undefined;
  /** What is in the elements for heights. */
  readonly altitude?: string;
  readonly isLine?: boolean;
  /** Where it is, as the longitude of its western edge. */
  readonly west?: number;
}

const day = (time: string): string => `2026-12-28T${time}:00.000Z`;

function gairmet({
  series = "TANGO",
  tag = "1W",
  hazard = "TURB-LO",
  severity = "MOD",
  issued = "14:45",
  valid = "15:00",
  validAt,
  altitude = '<altitude min_ft_msl="SFC" max_ft_msl="12000"/>',
  isLine = false,
  west = -110,
}: TestGairmet): string {
  const corners = [[west, 30], [west + 10, 30], [west + 10, 40], ...(isLine ? [] : [[west, 30]])];
  const points = corners
    .map(([x, y]) => `<point><longitude>${x}</longitude><latitude>${y}</latitude></point>`)
    .join("");
  const hour = "roughly_the_number_of_hours_between_the_issue_time_and_the_valid_time";
  return `<GAIRMET><receipt_time>${day("14:40")}</receipt_time><issue_time>${day(issued)}</issue_time>
    <expire_time>${day("21:00")}</expire_time><product>${series}</product><tag>${tag}</tag>
    <${hour}>0</${hour}><valid_time>${validAt?.toISOString() ?? day(valid)}</valid_time>
    <hazard type="${hazard}" severity="${severity}"/>
    <geometry_type>${isLine ? "LINE" : "AREA"}</geometry_type>${altitude}
    <area num_points="${corners.length}">${points}</area></GAIRMET>`;
}

export const gairmetXml = (gairmets: readonly TestGairmet[]): string =>
  `<?xml version="1.0" encoding="UTF-8"?><response version="2.0"><request_index>1</request_index>
  <data_source name="gairmet"/><request type="retrieve"/><errors/><warnings/>
  <time_taken_ms>0</time_taken_ms><data num_results="${gairmets.length}">${gairmets
    .map(gairmet)
    .join("")}</data></response>`;
