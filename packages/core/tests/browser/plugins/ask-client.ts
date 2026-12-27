import type {
  EditAnswer,
  FeatureDescription,
  FeatureEdit,
  FeaturePage,
  FeatureQuery,
  FeatureSelection,
  OfferedLayers,
  Protocol,
  ProtocolLink,
  RequestLimits,
} from "@map-worker/core/protocol";

export type AskRequest =
  | { readonly type: "offered" }
  | { readonly type: "describe"; readonly layer: string }
  | { readonly type: "query"; readonly query: FeatureQuery }
  | { readonly type: "count"; readonly selection: FeatureSelection }
  | { readonly type: "edit"; readonly edits: readonly FeatureEdit[] };

/** The half on the page of the protocol in `ask.ts`. */
export interface AskClient {
  readonly link: ProtocolLink;
  readonly offered: () => Promise<readonly OfferedLayers[]>;
  readonly describe: (layer: string) => Promise<FeatureDescription>;
  readonly query: (query: FeatureQuery, limits?: RequestLimits) => Promise<FeaturePage>;
  readonly count: (selection: FeatureSelection) => Promise<number>;
  readonly edit: (...edits: readonly FeatureEdit[]) => Promise<EditAnswer>;
}

export const ask = (url: string): Protocol<AskClient> => ({
  url,
  connect: (link) => {
    // The server always answers so.
    const request = async <T>(message: AskRequest, limits?: RequestLimits): Promise<T> =>
      (await link.request(message, limits)) as T;
    return {
      link,
      offered: () => request({ type: "offered" }),
      describe: (layer) => request({ type: "describe", layer }),
      query: (query, limits) => request({ type: "query", query }, limits),
      count: (selection) => request({ type: "count", selection }),
      edit: (...edits) => request({ type: "edit", edits }),
    };
  },
});
