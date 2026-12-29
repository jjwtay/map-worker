/** GPX files around Lake Constance that nobody has recorded. */
import type { GpxFile } from "@map-worker/gpx";

type Place = readonly [longitude: number, latitude: number, elevation: number];

interface Activity {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly start: string;
  /** In meters per second, on the flat. */
  readonly speed: number;
  /** How far one position is from the next, in meters. */
  readonly step: number;
  /** The places that each segment goes through. */
  readonly segments: readonly (readonly Place[])[];
}

/** Meters in a degree of latitude. */
const DEGREE = 111_195;
/** How long the pause between two segments is, in seconds. */
const PAUSE = 1_500;

const ACTIVITIES: readonly Activity[] = [
  {
    id: "lake.gpx",
    name: "Around the lake, with the ferry",
    type: "cycling",
    start: "2026-05-02T07:30:00Z",
    speed: 6.5,
    step: 40,
    segments: [
      [
        [9.178, 47.657, 402],
        [9.205, 47.642, 405],
        [9.27, 47.619, 412],
        [9.378, 47.562, 408],
        [9.433, 47.514, 401],
        [9.492, 47.474, 402],
        [9.59, 47.464, 404],
        [9.665, 47.483, 399],
        [9.747, 47.502, 400],
        [9.72, 47.553, 420],
        [9.6, 47.592, 432],
        [9.482, 47.658, 403],
        [9.39, 47.678, 438],
        [9.271, 47.695, 404],
      ],
      [
        [9.211, 47.682, 399],
        [9.19, 47.669, 406],
        [9.178, 47.657, 402],
      ],
    ],
  },
  {
    id: "mountain.gpx",
    name: "Over the Säntis",
    type: "hiking",
    start: "2026-06-13T05:45:00Z",
    speed: 1.25,
    step: 12,
    segments: [
      [
        [9.428, 47.283, 868],
        [9.4, 47.268, 1143],
        [9.385, 47.262, 1590],
        [9.365, 47.253, 2080],
        [9.343, 47.249, 2502],
        [9.334, 47.252, 2050],
        [9.325, 47.255, 1640],
        [9.318, 47.256, 1352],
      ],
    ],
  },
  {
    id: "evening.gpx",
    name: "Evening run",
    type: "running",
    start: "2026-06-16T17:10:00Z",
    speed: 2.9,
    step: 10,
    segments: [
      [
        [9.433, 47.514, 401],
        [9.412, 47.522, 418],
        [9.395, 47.514, 452],
        [9.402, 47.5, 470],
        [9.421, 47.501, 431],
        [9.433, 47.514, 401],
      ],
    ],
  },
];

/** Between `b` and `c`, on a smooth line through all four. */
function between([a, b, c, d]: readonly [number, number, number, number], share: number): number {
  const [square, cube] = [share ** 2, share ** 3];
  return (
    b +
    ((c - a) * share + (2 * a - 5 * b + 4 * c - d) * square + (3 * b - a - 3 * c + d) * cube) / 2
  );
}

function distance([lon, lat]: Place, [otherLon, otherLat]: Place): number {
  const east = (otherLon - lon) * Math.cos((lat * Math.PI) / 180);
  return Math.hypot(east, otherLat - lat) * DEGREE;
}

/** A place each `step` meters or so, with some bends and hills. */
function pathOf(places: readonly Place[], step: number): readonly Place[] {
  const path: Place[] = [];
  for (const [index, from] of places.entries()) {
    const to = places[index + 1];
    if (to === undefined) {
      path.push(from);
      break;
    }
    const [before, after] = [places[index - 1] ?? from, places[index + 2] ?? to];
    const count = Math.max(1, Math.round(distance(from, to) / step));
    for (let i = 0; i < count; i += 1) {
      const share = i / count;
      // Nothing at both ends, so that the parts fit together.
      const bend = Math.sin(share * Math.PI) * Math.sin(i / 9) * 0.000_02 * step;
      const hill = Math.sin(share * Math.PI) * Math.sin(i / 23) * step * 0.25;
      const at = (axis: 0 | 1 | 2) =>
        between([before[axis], from[axis], to[axis], after[axis]], share);
      path.push([at(0) + bend, at(1) - bend / 2, from[2] + (to[2] - from[2]) * share + hill]);
    }
  }
  return path;
}

const escaped = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

function trackOf({ name, type, start, speed, step, segments }: Activity): string {
  let time = Date.parse(start);
  let heart = 95;
  const written = segments.map((places) => {
    let last: Place | undefined;
    const points = pathOf(places, step).map((place, index) => {
      const [lon, lat, ele] = place;
      if (last !== undefined) {
        const way = distance(last, place);
        const slope = (ele - last[2]) / Math.max(way, 1);
        // Slower uphill, and on steep ways down too.
        time += (way / speed) * (1 + Math.abs(slope) * 6 + Math.max(0, slope) * 4) * 1000;
        const effort =
          128 + 220 * Math.max(-0.12, Math.min(0.18, slope)) + 5 * Math.sin(index / 31);
        heart += (effort - heart) * 0.03;
      }
      last = place;
      return (
        `<trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${ele.toFixed(1)}</ele>` +
        `<time>${new Date(time).toISOString()}</time><extensions><t:TrackPointExtension>` +
        `<t:hr>${Math.round(heart)}</t:hr></t:TrackPointExtension></extensions></trkpt>`
      );
    });
    time += PAUSE * 1000;
    return `<trkseg>${points.join("")}</trkseg>`;
  });
  return `<trk><name>${escaped(name)}</name><type>${type}</type>${written.join("")}</trk>`;
}

const PLAN = `
<wpt lat="47.249" lon="9.343"><ele>2502</ele><name>Säntis</name><sym>Summit</sym></wpt>
<wpt lat="47.268" lon="9.4"><ele>1143</ele><name>Seealpsee</name></wpt>
<wpt lat="47.503" lon="9.747"><ele>398</ele><name>Bregenz</name></wpt>
<rte><name>Plan for next week</name>
${pathOf(
  [
    [9.433, 47.514, 401],
    [9.455, 47.447, 780],
    [9.42, 47.41, 900],
    [9.41, 47.332, 785],
    [9.428, 47.283, 868],
  ],
  400,
)
  .map(([lon, lat, ele]) => `<rtept lat="${lat}" lon="${lon}"><ele>${ele}</ele></rtept>`)
  .join("")}</rte>`;

function fileOf(id: string, content: string): GpxFile {
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="map-worker demo"
  xmlns:t="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">${content}</gpx>`;
  return { id, data: new Blob([gpx], { type: "application/gpx+xml" }) };
}

export function madeUpFiles(): readonly GpxFile[] {
  return [
    ...ACTIVITIES.map((activity) => fileOf(activity.id, trackOf(activity))),
    fileOf("plan.gpx", PLAN),
  ];
}
