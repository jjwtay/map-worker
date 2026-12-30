import { defineConfig } from "vitest/config";

const TESTS = [
  "packages/*/tests/**/*.test.ts",
  "scripts/tests/**/*.test.ts",
  "docs/tests/**/*.test.ts",
  "examples/tests/**/*.test.ts",
];

export default defineConfig({
  resolve: {
    // Resolve workspace packages to their TypeScript sources so tests never
    // depend on a prior build. Mirrors the "@map-worker/source" export condition.
    conditions: ["@map-worker/source"],
  },
  ssr: {
    resolve: {
      conditions: ["@map-worker/source"],
    },
  },
  test: {
    include: TESTS,
    typecheck: {
      enabled: true,
      include: TESTS,
    },
  },
});
