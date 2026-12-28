/** Makes documents as the Aviation Weather Center sends them. */

export interface TestPirep {
  readonly aircraft?: string;
  readonly at?: readonly [longitude: number, latitude: number];
  /** In minutes. */
  readonly age?: number;
  readonly isUrgent?: boolean;
  /** Such as `MOD`. */
  readonly turbulence?: string;
  readonly turbulenceType?: string;
  readonly icing?: string;
  readonly clouds?: boolean;
}

const MINUTE = 60_000;
/** The same for a whole run, so that the same report is the same in several documents. */
const NOW = Date.now();

function pirep({
  aircraft = "B738",
  at: [x, y] = [0, 0],
  age = 10,
  isUrgent = false,
  turbulence,
  turbulenceType = "",
  icing,
  clouds = false,
}: TestPirep): string {
  const observed = new Date(NOW - age * MINUTE).toISOString();
  return `<AircraftReport><receipt_time>${observed}</receipt_time>
    <observation_time>${observed}</observation_time><aircraft_ref>${aircraft}</aircraft_ref>
    <latitude>${y}</latitude><longitude>${x}</longitude><altitude_ft_msl>32000</altitude_ft_msl>
    ${clouds ? '<sky_condition sky_cover="OVC" cloud_base_ft_msl="2000"/>' : ""}
    ${turbulence === undefined ? "" : `<turbulence_condition turbulence_type="${turbulenceType}" turbulence_intensity="${turbulence}"/>`}
    ${icing === undefined ? "" : `<icing_condition icing_intensity="${icing}"/>`}
    <report_type>${isUrgent ? "Urgent PIREP" : "PIREP"}</report_type>
    <raw_text>UA /TP ${aircraft}</raw_text></AircraftReport>`;
}

export const pirepXml = (pireps: readonly TestPirep[]): string =>
  `<?xml version="1.0" encoding="UTF-8"?><response version="2.0"><request_index>1</request_index>
  <data_source name="aircraftreport"/><request type="retrieve"/><errors/><warnings/>
  <time_taken_ms>0</time_taken_ms><data num_results="${pireps.length}">${pireps
    .map(pirep)
    .join("")}</data></response>`;
