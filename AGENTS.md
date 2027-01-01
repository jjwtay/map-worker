# AGENTS.md

## Project Overview

This repository houses `map-worker`: a map server that runs in a web worker, whose layers and protocols are plugins. [PLAN.md](PLAN.md) has what is ahead, and in which order it is built. [The design of the core](packages/core/DESIGN.md) has the idea of the whole. Read both first.

- **`@map-worker/core`** (`packages/core`): the worker, with its plugins, drawing, cache and messages. It has no dependencies.
- **`@map-worker/wms`** (`packages/wms`): WMS on the core. It uses the types of [wms-ts](https://github.com/jjwtay/wms-ts).
- **`@map-worker/xyz`** (`packages/xyz`): XYZ tiles on the core, with the grids of [wmts-ts](https://github.com/jjwtay/wmts-ts).
- **`@map-worker/wmts`** (`packages/wmts`): WMTS on the core, with the grids, types and capabilities of wmts-ts.
- **`@map-worker/view`** (`packages/view`): images of a whole 3D view on the core, for the camera of any globe. It has no dependencies.
- **`@map-worker/wfs`** (`packages/wfs`): WFS on the core: the features of layers, as typed objects without XML. It has no dependencies.
- **`@map-worker/toolkit`** (`packages/toolkit`): what the layer plugins have in common: drawing, stores for features, loading files, and data that is loaded again. It cuts shapes with `@mapez/geometry` of [MapEZ](https://github.com/jjwtay/MapEZ).
- **`@map-worker/features`** (`packages/features`): a layer plugin that stores, draws and edits vector features, with the toolkit.
- **`@map-worker/kml`** (`packages/kml`): a layer plugin that reads and draws KML and KMZ files, with [kml-ts](https://github.com/jjwtay/kml-ts).
- **`@map-worker/avwx`** (`packages/avwx`): a layer plugin that loads and draws the weather for aviation, with [avwx-ts](https://github.com/jjwtay/avwx-ts).
- **`@map-worker/shapefile`** (`packages/shapefile`): a layer plugin that reads and draws shapefiles, with [shapefile-ts](https://github.com/jjwtay/shapefile-ts).
- **`@map-worker/cap-alerts`** (`packages/cap-alerts`): a layer plugin that loads and draws public alerts, such as weather warnings, with [cap-alerts-ts](https://github.com/jjwtay/cap-alerts-ts).
- **`@map-worker/gpx`** (`packages/gpx`): a layer plugin that reads and draws GPX files, with [gpx-ts](https://github.com/jjwtay/gpx-ts).
- **`@map-worker/aixm`** (`packages/aixm`): a layer plugin that reads aeronautical data in AIXM and draws it as charts do, with [aixm-ts](https://github.com/jjwtay/aixm-ts).
- **`@map-worker/sld`** (`packages/sld`): turns map styles in SLD into the styles of layers, on the page, with [sld-ts](https://github.com/jjwtay/sld-ts).

Each package has a `README.md`, which says how to use it, and most have a `DESIGN.md`, which says why it is as it is and what was measured. Read that before you change the package. What there is to say about `wms`, `xyz` and `wmts` is in that of the core.

A package that does nothing yet is `private`. The change that implements it removes that, adds it to `docs/scripts/api/packages.ts`, and gives it a page in `docs/packages/`.

## Tech Stack & Tooling

- **Language:** TypeScript (strict mode enabled)
- **Linter:** `oxlint`
- **Formatter:** `oxfmt`
- **Test Runner:** Vitest, in a real browser for what needs a worker or a canvas (`*.browser.ts`)
- **Bundler / Compiler:** `tsc` (per-package `tsconfig.build.json`)
- **Documentation:** VitePress, in `docs/`, deployed to GitHub Pages by `.github/workflows/docs.yml`

## Repository Structure

```text
├── packages/core/            # The worker, the plugin API and the protocol API
│   ├── src/                  # `index`, `plugin`, `protocol` and `server` are the entry points
│   └── tests/browser/        # Tests with real workers, and a protocol of their own
├── packages/wms/             # WMS: `index` for the page, `server` for the worker
│   ├── tests/browser/        # Tests of WMS, and through it of the whole core
│   └── examples/             # Not published
├── packages/xyz/             # XYZ, with the same structure
├── packages/wmts/            # WMTS, with the same structure
├── packages/view/            # 3D views, with the same structure and `plugin` for layer plugins
├── packages/wfs/             # WFS, with the same structure as WMS
├── packages/toolkit/         # What the layer plugins share: `drawing`, `store`, `loading` and `live` for the worker, `index` has types only
│   └── tests/                # Tests in Node.js, and of drawing and saving in browsers
├── packages/features/        # Vector features: `index` for the page, `plugin` for the worker
├── packages/kml/             # KML files: `index` for the page, `plugin` for the worker
│   └── examples/viewer/      # A map with a tree of the files. Not published
├── packages/avwx/            # Weather for aviation: `index` for the page, `plugin` for the worker
│   └── examples/map/         # A map with all of its layers. Not published
├── packages/shapefile/       # Shapefiles: `index` for the page, `plugin` for the worker
│   └── examples/map/         # A map with files that are read in parts. Not published
├── packages/cap-alerts/      # Public alerts: `index` for the page, `plugin` for the worker
│   └── examples/map/         # A map with examples, and the file of the US zones. Not published
├── packages/gpx/             # GPX files: `index` for the page, `plugin` for the worker
│   └── examples/map/         # A map with a list of tracks, and their profiles. Not published
├── packages/aixm/            # Aeronautical data: `index` for the page, `plugin` for the worker
│   └── examples/map/         # A map with a made-up country, and NOTAMs. Not published
├── packages/sld/             # Map styles in SLD: `index` for the page
├── examples/shared/          # What the demos share: helpers for the page, styles, and settings for Vite. No package
├── docs/                     # The documentation site. `docs/scripts/` writes its API reference
├── scripts/                  # Repository tooling, with tests
├── PLAN.md                   # What is ahead, and the order of the work
└── AGENTS.md
```

- **All Packages in `packages/*`:** Do not place source packages at the repository root.
- **Few, Cohesive Packages:** One for the core and one for each protocol. The agreed exceptions are `toolkit`, `features`, the [stores for databases](PLAN.md#on-hold-stores-for-databases), `kml`, `avwx`, `shapefile`, `cap-alerts`, `gpx`, `aixm` and `sld`. No others unless explicitly requested.
- **Small Files:** Each file holds a single idea or feature, or a small group of related ones. At most 250 lines of code, without comments and empty lines, is a goal and no rule: look at it when you clean up, and split a file where it has two ideas, not where it is long.
- **Public Entry Points:** Re-export all public APIs explicitly from the entry points. No deep imports across packages.
- **No Circular Dependencies:** Neither within a package nor between packages.

## Map Worker Conventions

- **The Core Knows No Protocol,** and what only one plugin needs stays out of it. Discuss an addition to its API before building it.
- **Server Plugins Are One File** that imports nothing but types, since bundlers copy it as it is. A test checks it.
- **Layer Plugins Know No Protocol** either: they get a CRS, a box and a size in pixels. The only exception is `@map-worker/view/plugin`, with the message about the camera.
- **What Several Plugins Need Is in the Toolkit,** once. Look there before writing a helper, and move one there when a second plugin needs it.
- **Boxes Have x First,** as west, south, east and north, for every CRS.
- **Plugins Are Classes** with an optional `init()`. A function that returns the plugin works too; the documentation has one example of that, and classes otherwise.
- **The Main Thread Stays Free:** work belongs in the worker, and yields so that it can be stopped.

## Strict Test-Driven Development (TDD) Workflow

Every feature, bug fix, or refactor **must** follow the **Red-Green-Refactor** cycle: a failing test first, that fails for the right reason, then the least code that makes it pass, then cleaning up. Test behavior through the public API whenever possible. Include type-level assertions (`expectTypeOf`) for generic or complex public types.

## Coding Conventions

- **Strict TypeScript:** Never use `any`, `@ts-ignore`, or `@ts-expect-error` without an explicit, documented justification. Prefer `unknown` and type guards over `as`.
- **Explicit Exports:** Explicitly type all exported functions, classes, and constants, with a TSDoc comment on each public one.
- **Immutability:** Prefer `readonly` properties, `as const`, and pure functions where practical.
- **Dependency Hygiene:** Shared tooling is in the root `package.json`. Do not add runtime dependencies unless explicitly requested.
- **No Inline Suppressions:** Do not disable rules of `oxlint` in comments. Fix the code instead.

## Documentation

- **Doc Comments on Every Export** of an entry point: `npm run docs:api` fails without one. The API reference comes from them, and `docs/api/` is never edited.
- **Package Pages Are READMEs.** Guides are in `docs/guide/`. Try the code of a guide in a real application, built and in development, when you change it.
- **Plans Become Designs:** `PLAN.md` has only what is ahead. A large feature can have a plan of its own while it is built. The change that finishes it puts what was decided, why, and what was measured into the `DESIGN.md` of the package, in short, and deletes the plan.
- **A New Entry Point** goes into `docs/scripts/api/packages.ts`. A test checks it.

## Before Every Push

Several sessions work on this repository at once, so `main` can move at any time. Before **every** push, also to a branch with an open pull request:

1. `git fetch origin`, then `git log --oneline HEAD..origin/main` shows what is new on `main`.
2. If there is anything, `git merge origin/main` into the branch, and solve the conflicts. Never force a push for this.
3. `npm install`, since dependencies and versions can have changed. A new package has to have the version of the others, also in what it needs of them: a release may have raised it in the meantime.
4. Run the checks below again on the result, and only then push. If `main` has moved again by then, start over.

Look once more before merging a pull request: its checks ran on `main` as it was then.

## Definition of Done (Completion Gate)

1. `npm run check` passes: `oxfmt --check`, `oxlint` without warnings, type-checking, tests, build and documentation.
2. `npm run test:browser` passes in Chromium, Firefox and WebKit. `npm run test:browser:docker` does the same where they cannot be installed.
3. The `README.md` files and the guides in `docs/guide/` are updated to reflect any changes to packages, public APIs, behavior, or examples.
4. A change that affects a published package has a changeset: `npm run changeset`, and commit the file.
