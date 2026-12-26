/** A URL of the page for the worker, whose own base is another one. */
export function pageUrl(url: string | URL): string {
  return new URL(url, document.baseURI).href;
}
