/** Gets what is on other sites in its own way. */
export default async (url: string): Promise<Response> =>
  url.endsWith(".kml")
    ? new Response(
        `<kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>${url}</name><Point>
        <coordinates>0,0</coordinates></Point></Placemark></kml>`,
      )
    : new Response("", { status: 404 });
