/**
 * Takes the place of an agency: it gives a feed and alerts that are made up, and says so in each. Their
 * times are from when the worker began. The worker loads this as its `fetcher`.
 */
import type { CapAlertsFetcher } from "@map-worker/cap-alerts";

interface Example {
  readonly event: string;
  readonly severity: "Extreme" | "Severe" | "Moderate" | "Minor" | "Unknown";
  readonly certainty: "Observed" | "Likely" | "Possible";
  readonly area: string;
  /** The codes of zones and counties, with a space in between. */
  readonly codes?: string;
  /** A shape of its own, as CAP writes it: latitude, longitude. */
  readonly polygon?: string;
  /** In minutes from the beginning. */
  readonly begins?: number;
  readonly ends: number;
}

const EXAMPLES: readonly Example[] = [
  {
    event: "Blizzard Warning",
    severity: "Extreme",
    certainty: "Likely",
    area: "Central North Dakota",
    codes: "NDZ035 NDZ020 NDZ036 NDZ060 NDZ034 NDZ058 NDZ022 NDZ046 NDZ062 NDZ059 NDZ047 NDZ023",
    ends: 600,
  },
  {
    event: "Winter Storm Warning",
    severity: "Severe",
    certainty: "Likely",
    area: "Eastern South Dakota and western Minnesota",
    codes:
      "MNZ046 SDZ008 MNZ039 SDZ021 MNZ047 MNZ054 MNZ040 MNZ055 SDZ020 SDZ023 MNZ048 SDZ011 SDZ007 MNZ056 MNZ041 MNZ029 NDZ053 SDZ022 NDZ052 MNZ064 MNZ030 MNZ071",
    begins: 180,
    ends: 900,
  },
  {
    event: "High Wind Watch",
    severity: "Severe",
    certainty: "Possible",
    area: "Central Montana",
    codes: "MTZ318 MTZ063 MTZ314 MTZ313 MTZ042 MTZ228 MTZ115 MTZ117 MTZ127 MTZ124 MTZ317 MTZ310",
    begins: 720,
    ends: 1440,
  },
  {
    event: "Dense Fog Advisory",
    severity: "Moderate",
    certainty: "Observed",
    area: "San Joaquin Valley",
    codes: "CAZ306 CAZ307 CAZ302 CAZ303 CAZ305 CAZ301 CAZ580 CAZ317",
    ends: 300,
  },
  {
    event: "Flood Advisory",
    severity: "Minor",
    certainty: "Likely",
    area: "Counties and parishes along the lower Mississippi",
    codes: "LAC125 LAC077 MSC157 LAC037 LAC009 LAC029 MSC001 MSC005 LAC121 MSC037 LAC091 LAC033",
    ends: 1200,
  },
  {
    event: "Tornado Warning",
    severity: "Extreme",
    certainty: "Observed",
    area: "A part of central Oklahoma, over in three minutes",
    polygon: "35.05,-97.95 35.45,-97.95 35.75,-97.05 35.25,-96.95 35.05,-97.95",
    ends: 3,
  },
  {
    event: "Severe Thunderstorm Watch",
    severity: "Severe",
    certainty: "Possible",
    area: "Four counties of central Oklahoma",
    codes: "OKC027 OKC051 OKC109 OKC087",
    ends: 240,
  },
  {
    event: "Gale Watch",
    severity: "Moderate",
    certainty: "Possible",
    area: "Coastal waters of southern Oregon",
    codes: "PZZ376 PZZ356",
    ends: 1000,
  },
  {
    event: "Air Quality Alert",
    severity: "Unknown",
    certainty: "Likely",
    area: "Maricopa and Pinal counties",
    codes: "AZC013 AZC021",
    ends: 700,
  },
  {
    event: "Special Weather Statement",
    severity: "Minor",
    certainty: "Likely",
    area: "A zone whose code is not in the file with the shapes",
    codes: "XXZ999",
    ends: 700,
  },
];

const BEGAN = Date.now();
const FEED = "https://example.com/alerts";

/** As CAP wants it, without fractions of a second. */
const timeAt = (minutes: number): string =>
  new Date(BEGAN + minutes * 60_000).toISOString().replace(/\.\d+Z$/, "-00:00");

const NOTICE = "This is a made-up example of the demo of map-worker, and not a real warning.";

function alertOf(example: Example, index: number): string {
  const { event, severity, certainty, area, codes = "", polygon, begins = 0, ends } = example;
  const geocodes = codes
    .split(" ")
    .filter((code) => code !== "")
    .map((code) => `<geocode><valueName>UGC</valueName><value>${code}</value></geocode>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
  <identifier>example-${index}</identifier><sender>examples@example.com</sender>
  <sent>${timeAt(0)}</sent><status>Actual</status><msgType>Alert</msgType><scope>Public</scope>
  <info>
    <language>en-US</language><category>Met</category><event>${event}</event>
    <urgency>${begins === 0 ? "Immediate" : "Future"}</urgency>
    <severity>${severity}</severity><certainty>${certainty}</certainty>
    <onset>${timeAt(begins)}</onset><expires>${timeAt(ends)}</expires>
    <senderName>Example, no agency</senderName>
    <headline>EXAMPLE: ${event}</headline>
    <description>${NOTICE}</description>
    <instruction>Nothing is to be done.</instruction>
    <area><areaDesc>${area}</areaDesc>${polygon === undefined ? "" : `<polygon>${polygon}</polygon>`}${geocodes.join("")}</area>
  </info>
</alert>`;
}

const FILES: ReadonlyMap<string, string> = new Map(
  EXAMPLES.map((example, index) => [`${FEED}/${index}`, alertOf(example, index)]),
);

const feed = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Examples</title>${[...FILES.keys()]
  .map(
    (link) =>
      `<entry><id>${link}</id><link href="${link}"/><updated>${timeAt(0)}</updated></entry>`,
  )
  .join("")}</feed>`;

/** Nothing is asked of any server. */
const examples: CapAlertsFetcher = async (url) => {
  const file = url === FEED ? feed : FILES.get(url);
  return new Response(file ?? null, { status: file === undefined ? 404 : 200 });
};

export default examples;
