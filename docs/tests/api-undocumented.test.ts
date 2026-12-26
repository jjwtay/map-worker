import { describe, expect, it } from "vitest";

import { API_PACKAGES, extractApi, undocumented } from "../scripts/api.ts";
import { extractSample, ROOT } from "./sample.ts";

describe("undocumented", () => {
  it("names exports without a doc comment", () => {
    expect(undocumented(extractSample())).toEqual(["Undocumented"]);
  }, 60_000);

  it("finds none in the packages", () => {
    const missing = extractApi(API_PACKAGES, { root: ROOT }).flatMap((entry) =>
      undocumented(entry).map((name) => `${entry.name}: ${name}`),
    );
    expect(missing).toEqual([]);
  }, 60_000);
});
