/** The address of a proxy, such as `https://example.com/proxy?url={url}`. */

const PLACE = "{url}";

/** What is wrong with the address of a proxy, or nothing when it can be used. */
export function proxyProblem(address: string, base: string): string | undefined {
  if (!address.includes(PLACE)) {
    return `It needs ${PLACE} where the link goes, such as https://example.com/proxy?url=${PLACE}`;
  }
  const url = URL.parse(address, base);
  return url === null || !/^https?:$/.test(url.protocol)
    ? "It is not an address of the web"
    : undefined;
}

/** The address to load `link` from. */
export function throughProxy(address: string, link: string, base: string): string {
  return new URL(
    address.replaceAll(PLACE, () => encodeURIComponent(link)),
    base,
  ).href;
}
