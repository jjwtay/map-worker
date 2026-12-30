/** Reads a file in pieces, and keeps their text, to read one again when something in it changes. */
import { type AixmDocument, parseAixm, parseAixmStream } from "@aixm-ts/parser";
import { saxAdapter } from "@xmlez/adapter-sax";

/** What the archive has to know of a file. */
export interface ArchiveFile {
  readonly id: string;
}

/** A part of a file, which is a small message. Its text needs far less memory than its objects. */
export interface Piece {
  readonly file: ArchiveFile;
  readonly xml: Uint8Array;
}

export interface ReadPiece {
  readonly piece: Piece;
  readonly document: AixmDocument;
}

export interface ReadPiecesOptions {
  readonly file: ArchiveFile;
  readonly pieceLength?: number;
  /** Is called for each part that could not be read. */
  readonly onProblem?: () => void;
}

/** What is left out because it is wrong, and not only because it is unknown or empty. */
const WRONG: ReadonlySet<string> = new Set(["invalid", "tooMany"]);

/** Reads the pieces of a file. Each is read when it is asked for. */
export async function* readPieces(
  input: Parameters<typeof parseAixmStream>[0],
  { file, pieceLength, onProblem }: ReadPiecesOptions,
): AsyncGenerator<ReadPiece, void, undefined> {
  let xml = "";
  const adapter: typeof saxAdapter = {
    ...saxAdapter,
    parse: (text) => {
      xml = text;
      return saxAdapter.parse(text);
    },
  };
  const encoder = new TextEncoder();
  const documents = parseAixmStream(input, adapter, {
    errors: "report",
    onReport: ({ reason }) => {
      if (WRONG.has(reason)) {
        onProblem?.();
      }
    },
    ...(pieceLength !== undefined && { pieceLength }),
  });
  for await (const document of documents) {
    yield { piece: { file, xml: encoder.encode(xml) }, document };
  }
}

/** The text of a piece. */
export const textOf = ({ xml }: Piece): string => new TextDecoder().decode(xml);

/** Reads a piece again. */
export const reread = (piece: Piece): AixmDocument =>
  parseAixm(textOf(piece), saxAdapter, { errors: "ignore" });
