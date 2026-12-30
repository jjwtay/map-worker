/** Makes the function that shows errors in an element of the page. */
export function errorsIn(output: HTMLOutputElement): (error: unknown) => void {
  return (error) => {
    // An image that is not needed any more is no failure.
    if (!(error instanceof DOMException && error.name === "AbortError")) {
      output.value = error instanceof Error ? error.message : String(error);
    }
  };
}
