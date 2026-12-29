/** Small GPX files, written in the tests. */
type Position = readonly [longitude: number, latitude: number, more?: string];

export const gpxOf = (content: string, version = "1.1"): string =>
  `<gpx xmlns="http://www.topografix.com/GPX/${version.replace(".", "/")}" version="${version}"
  creator="test">${content}</gpx>`;

const pointsOf = (name: string, positions: readonly Position[]): string =>
  positions
    .map(([lon, lat, more = ""]) => `<${name} lat="${lat}" lon="${lon}">${more}</${name}>`)
    .join("");

export const segment = (...positions: readonly Position[]): string =>
  `<trkseg>${pointsOf("trkpt", positions)}</trkseg>`;
export const track = (name: string, ...content: readonly string[]): string =>
  `<trk><name>${name}</name>${content.join("")}</trk>`;
export const route = (name: string, ...positions: readonly Position[]): string =>
  `<rte><name>${name}</name>${pointsOf("rtept", positions)}</rte>`;
export const waypoint = (lon: number, lat: number, more = ""): string =>
  pointsOf("wpt", [[lon, lat, more]]);
/** The line style of TopoGrafix. */
export const colored = (color: string): string =>
  `<extensions><line xmlns="http://www.topografix.com/GPX/gpx_style/0/2"><color>${color}</color></line></extensions>`;
/** A position each 10 seconds, with an elevation. */
export const at = (seconds: number, ele: number): string =>
  `<ele>${ele}</ele><time>${new Date(Date.UTC(2026, 4, 1) + seconds * 1000).toISOString()}</time>`;
