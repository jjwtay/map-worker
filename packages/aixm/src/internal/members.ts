/** The members of messages, and which of them are one feature. */
import type { AixmDocument } from "@aixm-ts/parser";

export type Member = AixmDocument["message"]["hasMember"][number];

/** The members of one feature, and others that they can have links to. */
export interface Joined {
  readonly key: string;
  /** The names of the files that the members are from, in the same order. */
  readonly files: readonly string[];
  /** What the members are read as, and the message around them. */
  readonly document: AixmDocument;
  readonly members: readonly Member[];
  readonly others: readonly Member[];
}

/** The same for all members of a feature, in all files. */
export function keyOf(member: Member, file: string): string | undefined {
  const feature = member.AbstractAIXMFeature;
  return (
    feature && (feature.identifier?.value.trim().toLowerCase() || `${file}#${feature.id ?? ""}`)
  );
}
