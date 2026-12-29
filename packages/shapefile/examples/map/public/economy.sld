<?xml version="1.0" encoding="UTF-8"?>
<!-- An example for the demo. The fields are those of the countries of Natural Earth. -->
<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc">
  <NamedLayer>
    <Name>countries</Name>
    <UserStyle>
      <Name>economy</Name>
      <Title>By economy</Title>
      <FeatureTypeStyle>
        <Rule>
          <Title>Developed: G7</Title>
          <ogc:Filter>
            <ogc:PropertyIsLike wildCard="*" singleChar="?" escape="!">
              <ogc:PropertyName>ECONOMY</ogc:PropertyName>
              <ogc:Literal>1.*</ogc:Literal>
            </ogc:PropertyIsLike>
          </ogc:Filter>
          <PolygonSymbolizer><Fill><CssParameter name="fill">#4c1d95</CssParameter></Fill></PolygonSymbolizer>
        </Rule>
        <Rule>
          <Title>Developed: others</Title>
          <ogc:Filter>
            <ogc:PropertyIsLike wildCard="*" singleChar="?" escape="!">
              <ogc:PropertyName>ECONOMY</ogc:PropertyName>
              <ogc:Literal>2.*</ogc:Literal>
            </ogc:PropertyIsLike>
          </ogc:Filter>
          <PolygonSymbolizer><Fill><CssParameter name="fill">#6636b5</CssParameter></Fill></PolygonSymbolizer>
        </Rule>
        <Rule>
          <Title>Emerging</Title>
          <ogc:Filter>
            <ogc:Or>
              <ogc:PropertyIsLike wildCard="*" singleChar="?" escape="!">
                <ogc:PropertyName>ECONOMY</ogc:PropertyName>
                <ogc:Literal>3.*</ogc:Literal>
              </ogc:PropertyIsLike>
              <ogc:PropertyIsLike wildCard="*" singleChar="?" escape="!">
                <ogc:PropertyName>ECONOMY</ogc:PropertyName>
                <ogc:Literal>4.*</ogc:Literal>
              </ogc:PropertyIsLike>
              <ogc:PropertyIsLike wildCard="*" singleChar="?" escape="!">
                <ogc:PropertyName>ECONOMY</ogc:PropertyName>
                <ogc:Literal>5.*</ogc:Literal>
              </ogc:PropertyIsLike>
            </ogc:Or>
          </ogc:Filter>
          <PolygonSymbolizer><Fill><CssParameter name="fill">#7f55cc</CssParameter></Fill></PolygonSymbolizer>
        </Rule>
        <Rule>
          <Title>Developing</Title>
          <ogc:Filter>
            <ogc:PropertyIsLike wildCard="*" singleChar="?" escape="!">
              <ogc:PropertyName>ECONOMY</ogc:PropertyName>
              <ogc:Literal>6.*</ogc:Literal>
            </ogc:PropertyIsLike>
          </ogc:Filter>
          <PolygonSymbolizer><Fill><CssParameter name="fill">#9a78de</CssParameter></Fill></PolygonSymbolizer>
        </Rule>
        <Rule>
          <Title>Least developed</Title>
          <ElseFilter/>
          <PolygonSymbolizer><Fill><CssParameter name="fill">#b59bee</CssParameter></Fill></PolygonSymbolizer>
        </Rule>
      </FeatureTypeStyle>
      <FeatureTypeStyle>
        <Rule>
          <Title>Borders and names</Title>
          <LineSymbolizer><Stroke><CssParameter name="stroke">#ffffff</CssParameter></Stroke></LineSymbolizer>
          <TextSymbolizer><Label><ogc:PropertyName>NAME</ogc:PropertyName></Label></TextSymbolizer>
        </Rule>
      </FeatureTypeStyle>
    </UserStyle>
  </NamedLayer>
</StyledLayerDescriptor>
