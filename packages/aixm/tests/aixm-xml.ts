/** Small AIXM files, for tests. */

export interface TestSlice {
  readonly begin?: string;
  readonly end?: string;
  readonly isDelta?: boolean;
  /** What is in the time slice after its interpretation. */
  readonly content: string;
}

export interface TestFeature {
  /** Such as `Navaid`. */
  readonly type: string;
  /** The last digits of its UUID. */
  readonly id: number;
  readonly slices: readonly TestSlice[];
}

const START = "2020-01-01T00:00:00Z";
const srs = 'srsName="urn:ogc:def:crs:EPSG::4326"';
export const uuidOf = (id: number): string =>
  `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`;

let nextId = 0;
const gmlId = (): string => `gml:id="x${(nextId += 1)}"`;

/** One feature in a member of its own, whose `gml:id` is `f` and its number. */
export function memberOf({ type, id, slices }: TestFeature): string {
  const all = slices.map(({ begin = START, end, isDelta = false, content }) => {
    const until =
      end === undefined
        ? '<gml:endPosition indeterminatePosition="unknown"/>'
        : `<gml:endPosition>${end}</gml:endPosition>`;
    return `<aixm:timeSlice><aixm:${type}TimeSlice ${gmlId()}>
      <gml:validTime><gml:TimePeriod ${gmlId()}>
        <gml:beginPosition>${begin}</gml:beginPosition>${until}
      </gml:TimePeriod></gml:validTime>
      <aixm:interpretation>${isDelta ? "TEMPDELTA" : "BASELINE"}</aixm:interpretation>
      ${content}</aixm:${type}TimeSlice></aixm:timeSlice>`;
  });
  return `<m:hasMember><aixm:${type} gml:id="f${id}">
    <gml:identifier codeSpace="urn:uuid:">${uuidOf(id)}</gml:identifier>
    ${all.join("")}</aixm:${type}></m:hasMember>`;
}

export function messageOf(...members: readonly string[]): string {
  return `<m:AIXMBasicMessage gml:id="m" xmlns:m="http://www.aixm.aero/schema/5.1.1/message"
    xmlns:aixm="http://www.aixm.aero/schema/5.1.1" xmlns:gml="http://www.opengis.net/gml/3.2"
    xmlns:xlink="http://www.w3.org/1999/xlink">${members.join("")}</m:AIXMBasicMessage>`;
}

/** The same message in AIXM 5.2. */
export const as52 = (xml: string): string => xml.replaceAll("schema/5.1.1", "schema/5.2");

/** The same message as the FAA writes it, in AIXM 5.1 and without UUIDs. */
export const asFaa = (xml: string): string =>
  xml
    .replaceAll("schema/5.1.1", "schema/5.1")
    .replace(
      'xmlns:m="http://www.aixm.aero/schema/5.1/message"',
      'xmlns:m="http://www.faa.gov/aixm5.1"',
    )
    .replaceAll("m:AIXMBasicMessage", "m:SubscriberFile")
    .replaceAll("m:hasMember", "m:Member")
    .replaceAll(/<gml:identifier.*?<\/gml:identifier>/g, "");

type Place = readonly [longitude: number, latitude: number];
const turned = ([longitude, latitude]: Place): string => `${latitude} ${longitude}`;

export const point = (at: Place): string =>
  `<aixm:ElevatedPoint ${srs} ${gmlId()}><gml:pos>${turned(at)}</gml:pos></aixm:ElevatedPoint>`;

export const navaid = (id: number, designator: string, at: Place, type = "VOR"): string =>
  memberOf({
    type: "Navaid",
    id,
    slices: [
      {
        content: `<aixm:type>${type}</aixm:type><aixm:designator>${designator}</aixm:designator>
          <aixm:location>${point(at)}</aixm:location>`,
      },
    ],
  });

export const waypoint = (id: number, designator: string, at: Place): string =>
  memberOf({
    type: "DesignatedPoint",
    id,
    slices: [
      {
        content: `<aixm:designator>${designator}</aixm:designator>
          <aixm:location>${point(at).replaceAll("ElevatedPoint", "Point")}</aixm:location>`,
      },
    ],
  });

/** A segment that begins at a point, where a report is compulsory. */
export const segmentFrom = (id: number, start: number, line: readonly Place[]): string =>
  memberOf({
    type: "RouteSegment",
    id,
    slices: [
      {
        content: `<aixm:upperLimit uom="FL">195</aixm:upperLimit>
          <aixm:upperLimitReference>STD</aixm:upperLimitReference>
          <aixm:lowerLimit uom="M">900</aixm:lowerLimit>
          <aixm:lowerLimitReference>MSL</aixm:lowerLimitReference>
          <aixm:start><aixm:EnRouteSegmentPoint ${gmlId()}>
            <aixm:reportingATC>COMPULSORY</aixm:reportingATC>
            <aixm:pointChoice_fixDesignatedPoint xlink:href="urn:uuid:${uuidOf(start)}"/>
          </aixm:EnRouteSegmentPoint></aixm:start>
          <aixm:curveExtent><aixm:Curve ${srs} ${gmlId()}><gml:segments><gml:GeodesicString>
            <gml:posList>${line.map(turned).join(" ")}</gml:posList>
          </gml:GeodesicString></gml:segments></aixm:Curve></aixm:curveExtent>`,
      },
    ],
  });

export const ring = (places: readonly Place[]): string =>
  `<aixm:Surface ${srs} ${gmlId()}><gml:patches><gml:PolygonPatch><gml:exterior><gml:LinearRing>
    <gml:posList>${places.map(turned).join(" ")}</gml:posList>
  </gml:LinearRing></gml:exterior></gml:PolygonPatch></gml:patches></aixm:Surface>`;

/** A surface whose edge is one curve: its own with an `id`, or a link to that of another surface. */
export const edged = (curve: string): string =>
  `<aixm:Surface ${srs} ${gmlId()}><gml:patches><gml:PolygonPatch><gml:exterior><gml:Ring>
    ${curve}</gml:Ring></gml:exterior></gml:PolygonPatch></gml:patches></aixm:Surface>`;

export const curveOf = (id: string, places: readonly Place[]): string =>
  `<gml:curveMember><gml:Curve gml:id="${id}"><gml:segments><gml:LineStringSegment>
    <gml:posList>${places.map(turned).join(" ")}</gml:posList>
  </gml:LineStringSegment></gml:segments></gml:Curve></gml:curveMember>`;

export const square = (half: number): readonly Place[] => [
  [-half, -half],
  [half, -half],
  [half, half],
  [-half, half],
  [-half, -half],
];

export interface TestAirspace {
  readonly id: number;
  readonly designator: string;
  readonly type?: string;
  readonly surface?: string;
}

/** A danger area of 10 by 10 degrees around 0, unless it says otherwise. */
export const airspace = ({
  id,
  designator,
  type = "D",
  surface = ring(square(5)),
}: TestAirspace): string =>
  memberOf({
    type: "Airspace",
    id,
    slices: [
      {
        content: `<aixm:type>${type}</aixm:type><aixm:designator>${designator}</aixm:designator>
          <aixm:geometryComponent><aixm:AirspaceGeometryComponent ${gmlId()}>
            <aixm:theAirspaceVolume><aixm:AirspaceVolume ${gmlId()}>
              <aixm:upperLimit uom="FT">5000</aixm:upperLimit>
              <aixm:upperLimitReference>MSL</aixm:upperLimitReference>
              <aixm:lowerLimit>GND</aixm:lowerLimit>
              <aixm:horizontalProjection>${surface}</aixm:horizontalProjection>
            </aixm:AirspaceVolume></aixm:theAirspaceVolume>
          </aixm:AirspaceGeometryComponent></aixm:geometryComponent>`,
      },
    ],
  });

/** A NOTAM that gives a feature another designator, in 2026 and later unless it says otherwise. */
export const renamed = (
  id: number,
  designator: string,
  { type = "Navaid", begin = "2026-01-01T00:00:00Z", end = "2199-01-01T00:00:00Z" } = {},
): string =>
  memberOf({
    type,
    id,
    slices: [
      {
        isDelta: true,
        begin,
        end,
        content: `<aixm:designator>${designator}</aixm:designator>`,
      },
    ],
  });

/** A link to a feature by its UUID, in a property such as `usedRunway`. */
export const linkTo = (property: string, id: number): string =>
  `<aixm:${property} xlink:href="urn:uuid:${uuidOf(id)}"/>`;

/** The surface of a part of a runway, a taxiway or an apron. */
export const element = (type: string, id: number, link: string, half: number): string =>
  memberOf({
    type,
    id,
    slices: [
      {
        content: `${link}<aixm:extent>${ring(square(half)).replaceAll(
          "aixm:Surface",
          "aixm:ElevatedSurface",
        )}</aixm:extent>`,
      },
    ],
  });

/** A feature that has no place, such as a `Runway`. */
export const placeless = (type: string, id: number, designator: string, link = ""): string =>
  memberOf({
    type,
    id,
    slices: [{ content: `<aixm:designator>${designator}</aixm:designator>${link}` }],
  });
