/** The files that are being saved. The browser puts them on the disk. */
import { type KmlSource, originalOf } from "./original.js";
import { savedProxy } from "./proxy-field.js";

export interface Progress {
  readonly bytes: number;
  readonly total?: number;
}

/** How often to show how far it is, in milliseconds. */
const OFTEN = 200;

function toDisk(name: string, file: Blob): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  // The browser needs it until it has begun, and does not say when that is.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export class Saves {
  readonly #onError: (error: unknown) => void;
  readonly #now = new Map<string, { readonly control: AbortController; progress: Progress }>();
  readonly #listeners = new Set<() => void>();

  constructor(onError: (error: unknown) => void) {
    this.#onError = onError;
  }

  onChange(listener: () => void): void {
    this.#listeners.add(listener);
  }

  /** How far it is, when it is being saved. */
  get(saving: string): Progress | undefined {
    return this.#now.get(saving)?.progress;
  }

  /** Saves a file, or stops that when it is being saved. */
  toggle(saving: string, source: KmlSource): void {
    if (this.#now.has(saving)) {
      this.cancel(saving);
    } else {
      void this.#save(saving, source);
    }
  }

  cancel(saving: string): void {
    this.#now.get(saving)?.control.abort();
  }

  async #save(saving: string, source: KmlSource): Promise<void> {
    const control = new AbortController();
    const state = { control, progress: { bytes: 0 } as Progress };
    this.#now.set(saving, state);
    this.#changed();
    let last = 0;
    const onProgress = (bytes: number, total: number | undefined): void => {
      state.progress = { bytes, ...(total !== undefined && { total }) };
      if (performance.now() - last > OFTEN) {
        last = performance.now();
        this.#changed();
      }
    };
    try {
      const { name, file } = await originalOf(source, savedProxy(), onProgress, control.signal);
      toDisk(name, file);
    } catch (error) {
      if (!control.signal.aborted) {
        this.#onError(error);
      }
    } finally {
      this.#now.delete(saving);
      this.#changed();
    }
  }

  #changed(): void {
    for (const listener of this.#listeners) {
      listener();
    }
  }
}
