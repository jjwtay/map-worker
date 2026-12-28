/** The fields whose value can stand in for the name that a placemark does not have, the best first. */
const TITLES = [
  /^(?:data\.)?name$/i,
  /^(?!.*file).*(?:name|title|label)/i,
  /address|street|class/i,
];

/**
 * The name of a placemark, or what is most like one in its data, with a number to tell it from
 * others that have the same.
 */
export function titleOf(
  name: string | undefined,
  data: Readonly<Record<string, unknown>>,
  number: number,
): string {
  const own = name?.trim() ?? "";
  if (own !== "") {
    return own;
  }
  for (const pattern of TITLES) {
    for (const [key, value] of Object.entries(data)) {
      if (pattern.test(key) && typeof value === "string" && value.trim() !== "") {
        return `${value.trim()} · ${number}`;
      }
    }
  }
  return `Placemark ${number}`;
}
