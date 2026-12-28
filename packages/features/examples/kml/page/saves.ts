/** The files that are being saved. The worker gets them, and the browser puts them on the disk. */
import type { PluginHandle } from "@map-worker/core";

import type { KmlContract, KmlSource } from "../contract.js";

export interface Progress {
  readonly bytes: number;
  readonly total?: number;
}

function toDisk(name: string, file: Blob): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  // The browser needs it until it has begun, and does not say when that is.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export class Saves {
  readonly #kml: PluginHandle<KmlContract>;
  readonly #onError: (error: unknown) => void;
  readonly #now = new Map<string, Progress>();
  readonly #listeners = new Set<() => void>();
  #cancelled = new Set<string>();

  constructor(kml: PluginHandle<KmlContract>, onError: (error: unknown) => void) {
    this.#kml = kml;
    this.#onError = onError;
    kml.on("message", (event) => {
      if (event.type === "kml:saving" && this.#now.has(event.saving)) {
        const { bytes, total } = event;
        this.#set(event.saving, { bytes, ...(total !== undefined && { total }) });
      }
    });
  }

  onChange(listener: () => void): void {
    this.#listeners.add(listener);
  }

  /** How far it is, when it is being saved. */
  get(saving: string): Progress | undefined {
    return this.#now.get(saving);
  }

  /** Saves a file, or stops that when it is being saved. */
  toggle(saving: string, from: KmlSource | number): void {
    if (this.#now.has(saving)) {
      this.cancel(saving);
    } else {
      void this.#save(saving, from);
    }
  }

  cancel(saving: string): void {
    if (this.#now.has(saving) && !this.#cancelled.has(saving)) {
      this.#cancelled.add(saving);
      this.#kml.request({ type: "kml:cancel", saving }).catch(this.#onError);
    }
  }

  async #save(saving: string, from: KmlSource | number): Promise<void> {
    this.#set(saving, { bytes: 0 });
    try {
      const { name, file } = await this.#kml.request({ type: "kml:save", saving, from });
      if (!this.#cancelled.has(saving)) {
        toDisk(name, file);
      }
    } catch (error) {
      if (!this.#cancelled.has(saving)) {
        this.#onError(error);
      }
    } finally {
      this.#cancelled.delete(saving);
      this.#set(saving, undefined);
    }
  }

  #set(saving: string, progress: Progress | undefined): void {
    if (progress === undefined) {
      this.#now.delete(saving);
    } else {
      this.#now.set(saving, progress);
    }
    for (const listener of this.#listeners) {
      listener();
    }
  }
}
