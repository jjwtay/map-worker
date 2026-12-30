# Bundlers

Three kinds of files run in the worker: the server of the core, the small server of each protocol,
and your plugins. The packages find their own files with `new URL("./server.js", import.meta.url)`,
which bundlers know. Your plugins are up to you.

## Your plugins

`addPlugin` takes the URL of a module, so a plugin has to end up as a file of its own that still has
its default export. The configuration for Vite in [Getting started](/guide/getting-started) makes
it an input of the build. In development, the URL is that of the source.

::: warning
Do not import the URL with `?worker&url`. That works in the development server of Vite, but its
build drops the export, since a worker has none. The plugin is then an empty file.
:::

A plugin can also come from elsewhere, such as another server. It runs with the rights of the page,
so only load one that you trust.

The `fetcher` of [`kml()`](/packages/kml#files-from-other-sites), of [`avwx()`](/packages/avwx#loading), of
[`shapefile()`](/packages/shapefile#files-from-other-sites), of [`capAlerts()`](/packages/cap-alerts#loading), of
[`gpx()`](/packages/gpx#files-from-other-sites) and of [`aixm()`](/packages/aixm#files-from-other-sites) is the URL of a module as well, so the same goes for it. So it does for the
[`projections`](/packages/shapefile#where-the-shapes-are) of `shapefile()`.

## When a file of a package is not found

Give its URL yourself, such as that of a copy:

```ts
const worker = new MapWorker({
  worker: new Worker("/map-worker/server.js", { type: "module" }),
});
const client = await worker.addProtocol(xyz({ url: "/map-worker/xyz-server.js" }));
```

The file for `worker` has to be bundled from `@map-worker/core/server`, since it imports other files.
That of a protocol, such as `@map-worker/xyz/server`, can be copied as it is.

## Content Security Policy

Vite and others put small files into `data:` URLs, and the servers of the protocols are small. A page
whose policy does not allow `data:` for scripts needs the option `url` as above, or a build that
leaves files alone, such as `build.assetsInlineLimit: 0` of Vite.
