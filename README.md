# map-worker

A map server that runs in a web worker. Drawing thousands of shapes does not block the page, and what was drawn once comes from a cache.

**In progress, and not on npm yet.** The [plan](PLAN.md) has what comes next.

| Package                             | What it is                                                            |
| ----------------------------------- | --------------------------------------------------------------------- |
| [`@map-worker/core`](packages/core) | The worker, with its plugins, drawing and cache. It knows no protocol |
| [`@map-worker/xyz`](packages/xyz)   | XYZ tiles, in any tile grid                                           |
| [`@map-worker/wms`](packages/wms)   | WMS: capabilities, maps, and what is at a pixel                       |

It began as the WMS worker of [wms-ts](https://github.com/jjwtay/wms-ts) ([#54](https://github.com/jjwtay/wms-ts/pull/54), [#55](https://github.com/jjwtay/wms-ts/pull/55)).

## Development

Needs Node.js 24.

```sh
npm install
npm run check         # formatting, lint, types, tests and build
npx playwright install --only-shell chromium firefox webkit   # once, for the next command
npm run test:browser  # the tests that need a real browser, in all three
```

`npm run test:browser -- --project firefox` runs them in one browser. On a system that Playwright does not support, `npm run test:browser:docker` runs them in its Docker image.

[AGENTS.md](AGENTS.md) has the conventions.

## License

[MIT](LICENSE)
