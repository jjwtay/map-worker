/** Makes documents as the Aviation Weather Center sends them. */

export interface TestMetar {
  readonly station?: string;
  readonly at?: readonly [longitude: number, latitude: number];
  /** In minutes. */
  readonly age?: number;
  readonly temperature?: number;
  /** Where the wind comes from, in degrees. */
  readonly wind?: number;
  /** What comes after the station in the text of the report. */
  readonly text?: string;
  /** The codes that the Aviation Weather Center finds in it. */
  readonly weather?: string;
}

const MINUTE = 60_000;
/** The same for a whole run, so that the same report is the same in several documents. */
const NOW = Date.now();

function metar({
  station = "EHAM",
  at: [x, y] = [0, 0],
  age = 10,
  temperature = 10,
  wind = 270,
  text,
  weather,
}: TestMetar): string {
  const raw = ["METAR", station, ...(text === undefined ? [] : [text])].join(" ");
  const codes = weather === undefined ? "" : `<wx_string>${weather}</wx_string>`;
  return `<METAR><raw_text>${raw}</raw_text><station_id>${station}</station_id>
    <observation_time>${new Date(NOW - age * MINUTE).toISOString()}</observation_time>
    <latitude>${y}</latitude><longitude>${x}</longitude><temp_c>${temperature}</temp_c>
    <wind_dir_degrees>${wind}</wind_dir_degrees><wind_speed_kt>15</wind_speed_kt>
    <visibility_statute_mi>10+</visibility_statute_mi><altim_in_hg>30.02</altim_in_hg>${codes}
    <sky_condition sky_cover="OVC" cloud_base_ft_agl="800"/><flight_category>IFR</flight_category>
    <metar_type>METAR</metar_type></METAR>`;
}

const response = (source: string, count: number, data: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?><response version="2.0"><request_index>1</request_index>
  <data_source name="${source}"/><request type="retrieve"/><errors/><warnings/>
  <time_taken_ms>0</time_taken_ms><data num_results="${count}">${data}</data></response>`;

export const metarXml = (metars: readonly TestMetar[]): string =>
  response("metar", metars.length, metars.map(metar).join(""));

/** Stations, and whether they send TAFs. */
export const stationXml = (stations: Readonly<Record<string, boolean>>): string =>
  response(
    "station",
    Object.keys(stations).length,
    Object.entries(stations)
      .map(
        ([id, hasTaf]) => `<Station><station_id>${id}</station_id><latitude>1</latitude>
          <longitude>1</longitude><elevation_m>1</elevation_m><site>${id}</site>
          <site_type><METAR/>${hasTaf ? "<TAF/>" : ""}</site_type></Station>`,
      )
      .join(""),
  );
