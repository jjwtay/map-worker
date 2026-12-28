/** The field for the address of a proxy. It is kept in this browser. */

const KEY = "map-worker-kml-proxy";

/** The proxy that is used now. The server for development has one, and others have none. */
export function savedProxy(): string | undefined {
  const saved = localStorage.getItem(KEY) ?? (import.meta.env.DEV ? "/proxy?url={url}" : "");
  return saved === "" ? undefined : saved;
}

/** The address to load a link from: that of the proxy, for another site. */
export function throughProxy(proxy: string | undefined, link: string): string {
  const isOwn = link.startsWith("blob:") || new URL(link).origin === location.origin;
  return proxy === undefined || isOwn
    ? link
    : proxy.replaceAll("{url}", () => encodeURIComponent(link));
}

/** `use` gives the proxy to the worker, which refuses one that cannot be used. */
export function listenToProxy(
  form: HTMLFormElement,
  field: HTMLInputElement,
  use: (proxy: string | undefined) => Promise<void>,
): void {
  field.value = savedProxy() ?? "";
  field.addEventListener("input", () => field.setCustomValidity(""));
  field.addEventListener("change", () => {
    const proxy = field.value.trim();
    use(proxy === "" ? undefined : proxy).then(
      () => localStorage.setItem(KEY, proxy),
      (error: unknown) => {
        field.setCustomValidity(error instanceof Error ? error.message : String(error));
        field.reportValidity();
      },
    );
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    // Leaving the field has already done it when the text is another one.
  });
}

/** Copies a text of the page. Where the browser does not allow it, the text is selected instead. */
export function listenToCopy(button: HTMLButtonElement, source: HTMLElement): void {
  const label = button.textContent;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const say = (text: string): void => {
    button.textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => (button.textContent = label), 2000);
  };
  const copy = async (): Promise<void> => navigator.clipboard.writeText(source.textContent ?? "");
  button.addEventListener("click", () => {
    copy().then(
      () => say("Copied"),
      () => {
        getSelection()?.selectAllChildren(source);
        say("Selected");
      },
    );
  });
}
