/** A WMTS server for the tests of the proxy, as a part of the server of Vite. */
import type { Plugin } from "vite";

import { png } from "../../wms/tests/fake-wms.js";

const PATH = "/fake-wmts";

const matrix = (id: number, scale: number, count: number): string =>
  `<TileMatrix><ows:Identifier>L${id}</ows:Identifier><ScaleDenominator>${scale}</ScaleDenominator><TopLeftCorner>-20037508.3427892 20037508.3427892</TopLeftCorner><TileWidth>256</TileWidth><TileHeight>256</TileHeight><MatrixWidth>${count}</MatrixWidth><MatrixHeight>${count}</MatrixHeight></TileMatrix>`;

const layer = (name: string, url: string): string => `<Layer>
      <ows:Title>${name} of all</ows:Title><ows:Identifier>${name}</ows:Identifier>
      <ows:WGS84BoundingBox><ows:LowerCorner>-180 -85</ows:LowerCorner><ows:UpperCorner>180 85</ows:UpperCorner></ows:WGS84BoundingBox>
      <Style isDefault="true"><ows:Identifier>red</ows:Identifier></Style>
      <Format>image/png</Format><InfoFormat>text/plain</InfoFormat>
      <TileMatrixSetLink><TileMatrixSet>web</TileMatrixSet></TileMatrixSetLink>
      <TileMatrixSetLink><TileMatrixSet>odd</TileMatrixSet></TileMatrixSetLink>
      <ResourceURL format="image/png" resourceType="tile" template="${url}/${name}/{Style}/{TileMatrix}/{TileCol}/{TileRow}.png"/>
      <ResourceURL format="text/plain" resourceType="FeatureInfo" template="${url}/${name}/{Style}/{TileMatrix}/{TileCol}/{TileRow}/{I}/{J}.txt"/>
    </Layer>`;

const capabilities = (url: string): string => `<?xml version="1.0"?>
<Capabilities version="1.0.0" xmlns="http://www.opengis.net/wmts/1.0" xmlns:ows="http://www.opengis.net/ows/1.1">
  <Contents>
    ${layer("roads", url)}
    ${layer("broken", url)}
    <TileMatrixSet><ows:Identifier>web</ows:Identifier><ows:SupportedCRS>urn:ogc:def:crs:EPSG::3857</ows:SupportedCRS>${[0, 1, 2].map((id) => matrix(id, 559082264.0287178 / 2 ** id, 2 ** id)).join("")}</TileMatrixSet>
    <TileMatrixSet><ows:Identifier>odd</ows:Identifier><ows:SupportedCRS>MY:1</ows:SupportedCRS>${matrix(0, 1, 1)}</TileMatrixSet>
  </Contents>
</Capabilities>`;

const exception = `<?xml version="1.0"?>
<ExceptionReport version="1.1.0" xmlns="http://www.opengis.net/ows/1.1"><Exception exceptionCode="NoApplicableCode"><ExceptionText>out of order</ExceptionText></Exception></ExceptionReport>`;

/** The color of a tile says which one it is. */
const colorOf = (level: number, column: number, row: number): readonly number[] => [
  level * 100,
  column * 60,
  row * 60,
];

export function fakeWmts(): Plugin {
  return {
    name: "fake-wmts",
    configureServer(server) {
      server.middlewares.use(PATH, (request, response) => {
        const path = request.url ?? "";
        const send = (type: string, body: string | Buffer, status = 200): void => {
          response.statusCode = status;
          response.setHeader("content-type", type);
          response.end(body);
        };
        const tile = /^\/roads\/red\/L(\d)\/(\d)\/(\d)(\.png|\/\d+\/\d+\.txt)$/.exec(path);
        if (path === "/capabilities.xml") {
          send("text/xml", capabilities(`http://${request.headers.host}${PATH}`));
        } else if (tile === null) {
          send("text/xml", exception, 400);
        } else if (path.endsWith(".png")) {
          const [level = 0, column = 0, row = 0] = tile.slice(1).map(Number);
          send("image/png", png(256, 256, colorOf(level, column, row)));
        } else {
          send("text/plain", path);
        }
      });
    },
  };
}
