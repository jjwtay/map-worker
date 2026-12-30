# Contributing

map-worker is an npm workspaces monorepo: every package lives in `packages/*`, and this site lives
in `docs/`. The conventions are in
[AGENTS.md](https://github.com/jjwtay/map-worker/blob/main/AGENTS.md). In short, changes are
test-driven, strictly typed, linted with oxlint and formatted with oxfmt.

Why a package is as it is, and what was measured, is in its `DESIGN.md`, such as
[that of the core](https://github.com/jjwtay/map-worker/blob/main/packages/core/DESIGN.md).
[PLAN.md](https://github.com/jjwtay/map-worker/blob/main/PLAN.md) has what is still to come.

## Commands

```sh
npm install
npm test             # vitest: what needs no browser, and types
npm run test:browser # the tests with real workers, in Chromium, Firefox and WebKit
npm run typecheck    # tsc --noEmit for every package, the scripts and this site
npm run lint         # oxlint, zero warnings
npm run format       # oxfmt
npm run build        # tsc -> packages/*/dist
npm run docs:dev     # this site, while editing
npm run docs:build   # this site, into docs/.vitepress/dist
npm run docs:demo    # the demos, into that site, after build and docs:build
npm run check        # all of the above but test:browser
```

The browsers are needed once: `npx playwright install --only-shell chromium firefox webkit`. On a
system that Playwright does not support, `npm run test:browser:docker` runs the tests in its image.

The API reference comes from the doc comments in the source. The page of each package is its
`README.md`.

## Releasing

All `@map-worker/*` packages share one version, managed with
[changesets](https://github.com/changesets/changesets):

```sh
npm run changeset   # describe a change that should be released; commit the file
npm run version     # apply pending changesets: versions, changelogs, lockfile
npm run release     # npm run check, then publish what is not on npm yet
```

Packages are published with only `dist`. In this repository each package's `exports` also has a
`@map-worker/source` condition pointing at its TypeScript source, so that tests never need a build.
`scripts/source-condition.ts` removes it from `package.json` while a package is packed, and puts it
back afterwards.
