/** The country of the demo, and what can change in it. The browser loads all of it from GitHub. */
import type { AixmFile } from "@map-worker/aixm";

/** Always the same version, so that the dates below fit. */
const FOLDER =
  "https://raw.githubusercontent.com/aixm/Donlon_2025/cee9597ee2b4f235ad9068d2a9599e3aca9e9f10/Donlon";

export const DONLON: AixmFile = {
  id: "Donlon",
  data: `${FOLDER}/ADM%20upload%20files/Donlon_ALL_Baseline_ADM_upload.xml`,
};

export interface Notam {
  /** What its file is called on the page. */
  readonly id: string;
  readonly title: string;
  readonly url: string;
  /** When it is in force. */
  readonly begin: Date;
  readonly end: Date;
}

const notam = (file: string, title: string, begin: string, end: string): Notam => ({
  id: `NOTAM: ${title}`,
  title,
  url: `${FOLDER}/Digital%20NOTAM/DN_${file}.xml`,
  begin: new Date(`${begin}Z`),
  end: new Date(`${end}Z`),
});

export const NOTAMS: readonly Notam[] = [
  notam(
    "RWY.CLS_1_full_runway_closure",
    "A runway is closed",
    "2025-11-17T03:00",
    "2025-11-17T06:30",
  ),
  notam(
    "TWY.CLS_2_multiple_twy_closure_with_description_reason_note",
    "Several taxiways are closed",
    "2026-01-08T04:00",
    "2026-01-10T05:00",
  ),
  notam("APN.CLS_1_apron_closed", "An apron is closed", "2026-02-16T04:50", "2026-02-16T10:00"),
  notam("AD.CLS_1_ad_closed", "An airport is closed", "2025-11-10T10:52", "2025-11-11T00:00"),
  notam(
    "NAV.UNS_1_VOR-DME_all_components_unserviceable",
    "A VOR/DME is out of service",
    "2026-03-28T05:00",
    "2026-03-28T07:30",
  ),
  notam("OBL.UNS_1", "The lights of an obstacle are out", "2025-12-22T10:30", "2025-12-23T05:00"),
  notam(
    "OBS.NEW_3_temp_crane_point_geometry_all_properties_1_airport_1_FIR",
    "A crane is there for some days",
    "2026-01-05T05:35",
    "2026-01-09T12:00",
  ),
  notam(
    "SAA.ACT_1_area_activation_0_airports_2_FIRs",
    "A special area is active",
    "2026-01-13T05:00",
    "2026-01-13T15:00",
  ),
  notam(
    "SAA.NEW_4_TSA_NAVAL-EXER_schedule_circle_0_airports_3_FIRs",
    "A new area, for a naval exercise",
    "2026-01-26T05:00",
    "2026-01-31T15:00",
  ),
  notam(
    "ATSA.ACT_1_sector_activation",
    "A sector is active",
    "2026-02-05T00:00",
    "2026-02-05T05:00",
  ),
];

export const fileOf = ({ id, url }: Notam): AixmFile => ({ id, data: url });
