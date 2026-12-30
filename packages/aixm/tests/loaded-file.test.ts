import { Web } from "@map-worker/toolkit/loading";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

import { LoadedFile } from "../src/internal/loaded-file.ts";
import { messageOf, navaid } from "./aixm-xml.ts";

const xml = messageOf(navaid(1, "KAV", [0, 0]));

const onEnd = async () => ({ features: 0, problems: 0, bbox: undefined });

async function load(data: Blob) {
  const file = new LoadedFile({ id: "a", data });
  const onPiece = vi.fn<() => Promise<void>>(async () => {});
  await file.load({ web: new Web(), maxBytes: 1_000_000, onPiece, onEnd });
  return { status: file.status.status, pieces: onPiece.mock.calls.length };
}

describe("a file", () => {
  it("is read in pieces", async () => {
    expect(await load(new Blob([xml]))).toMatchObject({ status: { type: "loaded" }, pieces: 1 });
  });

  it("says that a zip has to be unpacked, and does not read it as text", async () => {
    const zip = new Blob([zipSync({ "country.xml": strToU8(xml) }).slice()]);
    expect(await load(zip)).toEqual({
      status: {
        type: "failed",
        message: "This is a zip file. Unpack it first, and load the files that are in it",
        features: 0,
      },
      pieces: 0,
    });
  });
});
