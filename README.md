# map-worker

A map server that runs in a web worker. Drawing thousands of shapes does not block the page, and what was drawn once comes from a cache.

**In progress, and not on npm yet.** What is here now is [`@wms-ts/worker`](packages/worker), a WMS server whose layers are plugins, as it was made in [wms-ts](https://github.com/jjwtay/wms-ts) ([#54](https://github.com/jjwtay/wms-ts/pull/54), [#55](https://github.com/jjwtay/wms-ts/pull/55)). It becomes a core that knows no protocol, with server plugins for WMS, XYZ and WMTS: see the [plan](PLAN.md).

## Development

Needs Node.js 24.

```sh
npm install
npm run check         # formatting, lint, types, tests and build
npx playwright install --only-shell chromium   # once, for the next command
npm run test:browser  # the tests that need a real browser
```

[AGENTS.md](AGENTS.md) has the conventions.

## License

[MIT](LICENSE)
