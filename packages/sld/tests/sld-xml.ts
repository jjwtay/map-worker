/** Writes documents for the tests. */

/** A document of SLD 1.0.0 with one style, made of what is in its `FeatureTypeStyle` elements. */
export const sld = (...passes: readonly string[]): string => `<?xml version="1.0"?>
<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld"
  xmlns:ogc="http://www.opengis.net/ogc" xmlns:xlink="http://www.w3.org/1999/xlink">
  <NamedLayer><Name>countries</Name><UserStyle><Name>test</Name><Title>A test</Title>
    ${passes.map((pass) => `<FeatureTypeStyle>${pass}</FeatureTypeStyle>`).join("")}
  </UserStyle></NamedLayer>
</StyledLayerDescriptor>`;

const parameter = (name: string, value: string | number): string =>
  `<CssParameter name="${name}">${value}</CssParameter>`;

export const fill = (color: string, opacity = 1): string =>
  `<Fill>${parameter("fill", color)}${parameter("fill-opacity", opacity)}</Fill>`;

export const stroke = (color: string, width = 1, more = ""): string =>
  `<Stroke>${parameter("stroke", color)}${parameter("stroke-width", width)}${more}</Stroke>`;

export const area = (...parts: readonly string[]): string =>
  `<PolygonSymbolizer>${parts.join("")}</PolygonSymbolizer>`;

export const line = (...parts: readonly string[]): string =>
  `<LineSymbolizer>${parts.join("")}</LineSymbolizer>`;

export const mark = (name: string, size: number, ...parts: readonly string[]): string =>
  `<PointSymbolizer><Graphic><Mark><WellKnownName>${name}</WellKnownName>${parts.join("")}</Mark><Size>${size}</Size></Graphic></PointSymbolizer>`;

export const label = `<TextSymbolizer><Label><ogc:PropertyName>NAME</ogc:PropertyName></Label></TextSymbolizer>`;

/** A rule: its title, its conditions and scales, and what it draws. */
export const rule = (title: string, conditions: string, ...drawn: readonly string[]): string =>
  `<Rule><Title>${title}</Title>${conditions}${drawn.join("")}</Rule>`;

export const filter = (condition: string): string => `<ogc:Filter>${condition}</ogc:Filter>`;

/** A comparison, such as with `EqualTo`. */
export const is = (operator: string, field: string, value: string | number): string =>
  `<ogc:PropertyIs${operator}><ogc:PropertyName>${field}</ogc:PropertyName><ogc:Literal>${value}</ogc:Literal></ogc:PropertyIs${operator}>`;

export const scales = (from?: number, to?: number): string =>
  (from === undefined ? "" : `<MinScaleDenominator>${from}</MinScaleDenominator>`) +
  (to === undefined ? "" : `<MaxScaleDenominator>${to}</MaxScaleDenominator>`);

export const REST = "<ElseFilter/>";
