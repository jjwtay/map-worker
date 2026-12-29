/** Asks the plugins for features, and gives them edits, for one protocol. */
import type {
  EditAnswer,
  FeatureDescription,
  FeatureEdit,
  FeaturePage,
  FeatureQuery,
  FeatureSelection,
  FeatureSource,
} from "../../feature-types.js";
import type { RequestContext } from "../../protocol-types.js";
import { MapWorkerError } from "../error.js";
import { checkEdit, checkQuery, checkSelection } from "./check-features.js";
import { failure, wait } from "./plugin-call.js";
import type { Offered, Registry } from "./registry.js";

/** A layer that has features. */
interface Found {
  /** The number of its plugin. */
  readonly id: number;
  readonly source: FeatureSource;
  readonly description: FeatureDescription;
}

/** What an error is about. */
const WHAT = "The features";

export class Features {
  readonly #registry: Registry;
  readonly #offered: Offered;

  /** @param offered - The plugins whose layers the protocol has. */
  constructor(registry: Registry, offered: Offered) {
    this.#registry = registry;
    this.#offered = offered;
  }

  describe(layer: string): FeatureDescription {
    return this.#find(layer).description;
  }

  async query(query: FeatureQuery, context: RequestContext): Promise<FeaturePage> {
    const { source, description } = this.#find(query.layer);
    checkQuery(description, query);
    return wait(query.layer, WHAT, context, async (signal) => source.query(query, signal));
  }

  async count(selection: FeatureSelection, context: RequestContext): Promise<number> {
    const { source, description } = this.#find(selection.layer);
    checkSelection(description, selection);
    return wait(selection.layer, WHAT, context, async (signal) => source.count(selection, signal));
  }

  async edit(edits: readonly FeatureEdit[], context: RequestContext): Promise<EditAnswer> {
    const [first] = edits;
    if (first === undefined) {
      return { ids: [] };
    }
    const { id, source } = this.#find(first.layer);
    if (source.edit === undefined) {
      const message = `The features of "${first.layer}" can only be read`;
      throw new MapWorkerError("NotEditable", message, first.layer);
    }
    const make = source.edit.bind(source);
    for (const edit of edits) {
      const { layer } = edit;
      const found = this.#find(layer);
      if (found.id !== id) {
        const message = `"${first.layer}" and "${layer}" are of two plugins, and cannot be edited together`;
        throw new MapWorkerError("NotEditable", message, layer);
      }
      checkEdit(found.description, edit);
    }
    return wait(first.layer, WHAT, context, async () => make(edits));
  }

  /** The layer, when the protocol has it and it has features. */
  #find(layer: string): Found {
    const { id, plugin } = this.#registry.offered(layer, this.#offered);
    const source = plugin.features;
    let description: FeatureDescription | undefined;
    try {
      description = source?.describe(layer);
    } catch (error) {
      throw failure(error, layer, WHAT);
    }
    if (source === undefined || description === undefined) {
      const message = `The layer "${layer}" has no features to ask for`;
      throw new MapWorkerError("FeaturesNotSupported", message, layer);
    }
    return { id, source, description };
  }
}
