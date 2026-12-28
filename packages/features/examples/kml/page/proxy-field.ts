/** The field for the address of a proxy. It is kept in this browser. */
import { proxyProblem } from "../proxy-address.js";

const KEY = "map-worker-kml-proxy";

/** The proxy that is used at first. The server for development has one, and others have none. */
export function savedProxy(): string | undefined {
  const saved = localStorage.getItem(KEY) ?? (import.meta.env.DEV ? "/proxy?url={url}" : "");
  return saved === "" || proxyProblem(saved, document.baseURI) !== undefined ? undefined : saved;
}

export function listenToProxy(
  form: HTMLFormElement,
  field: HTMLInputElement,
  onProxy: (proxy: string | undefined) => void,
): void {
  field.value = savedProxy() ?? "";
  field.addEventListener("input", () => field.setCustomValidity(""));
  const use = (): void => {
    const proxy = field.value.trim();
    const problem = proxy === "" ? undefined : proxyProblem(proxy, document.baseURI);
    field.setCustomValidity(problem ?? "");
    if (field.reportValidity()) {
      localStorage.setItem(KEY, proxy);
      onProxy(proxy === "" ? undefined : proxy);
    }
  };
  field.addEventListener("change", use);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    // Leaving the field has already done it when the text is another one.
  });
}
