/** The two bytes that every gzip file begins with. */
const GZIP = [0x1f, 0x8b] as const;

/**
 * The text of a file that can be packed with gzip. Its bytes say so, and not its headers, since a
 * proxy can have unpacked it on its way.
 */
export async function textOf(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (bytes[0] !== GZIP[0] || bytes[1] !== GZIP[1]) {
    return new TextDecoder().decode(bytes);
  }
  const unpacked = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(unpacked).text();
}
