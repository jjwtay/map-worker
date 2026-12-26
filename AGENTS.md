# AGENTS.md

## Project Overview

This repository houses `map-worker`: a map server that runs in a web worker, whose layers and protocols are plugins. [PLAN.md](PLAN.md) has what was agreed, and in which order it is built. Read it first.

What is here now is **`@wms-ts/worker`** (`packages/worker`), as it was made in `wms-ts`: a WMS server whose layers are plugins, and its client. It is `private` until it is split into the core and the server plugin for WMS. [Its own plan](packages/worker/PLAN.md) has the reasons for its design.

## Tech Stack & Tooling

- **Language:** TypeScript (strict mode enabled)
- **Linter:** `oxlint`
- **Formatter:** `oxfmt`
- **Test Runner:** Vitest, in a real browser for what needs a worker or a canvas (`*.browser.ts`)
- **Bundler / Compiler:** `tsc` (per-package `tsconfig.build.json`)

## Repository Structure

```text
├── packages/worker/          # The worker, its client and the plugin API
│   ├── src/                  # `index.ts`, `plugin.ts` and `server.ts` are the entry points
│   ├── tests/browser/        # Tests with real workers
│   └── examples/             # Not published
├── scripts/                  # Repository tooling, with tests
├── PLAN.md                   # What was agreed, and the order of the work
└── AGENTS.md
```

- **All Packages in `packages/*`:** Do not place source packages at the repository root.
- **Few, Cohesive Packages:** One for the core and one for each protocol. No others unless explicitly requested.
- **Small Files:** Each file holds a single idea or feature, or a small group of related ones.
- **Public Entry Points:** Re-export all public APIs explicitly from the entry points. No deep imports across packages.
- **No Circular Dependencies:** Neither within a package nor between packages.

## Map Worker Conventions

- **The Core Knows No Protocol,** and what only one plugin needs stays out of it. Discuss an addition to its API before building it.
- **Layer Plugins Know No Protocol** either: they get a CRS, a box and a size in pixels.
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

## Definition of Done (Completion Gate)

1. `npm run check` passes: `oxfmt --check`, `oxlint` without warnings, type-checking, tests and build.
2. `npm run test:browser` passes.
3. The `README.md` files are updated to reflect any changes to packages, public APIs, behavior, or examples.
