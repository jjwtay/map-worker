/** Finds the styles and rules in a document, in the same way for both versions of SLD. */
import type { Style } from "@sld-ts/evaluate";
import type { Sld } from "@sld-ts/parser";

type Style100 = Extract<Style, { readonly FeatureTypeStyle: unknown }>;
type Style110 = Exclude<Style, Style100>;
type Pass100 = Style100["FeatureTypeStyle"][number];
type Pass110 = Extract<Style110["items"][number], { readonly kind: "FeatureTypeStyle" }>;
type Pass = Pass100 | Pass110;
type Rule100 = Pass100["Rule"][number];
type Rule110 = Extract<Pass110["items"][number], { readonly kind: "Rule" }>;

/** A rule, of either version. */
export type SldRule = Rule100 | Rule110;
export type SldFilter = NonNullable<SldRule["Filter"]>;

/** A part with the options that GeoServer adds. */
interface Optional {
  readonly VendorOption?: SldRule["VendorOption"];
}

/** One `FeatureTypeStyle`. All features are drawn with one before any is with the next. */
export interface FoundPass {
  /** Its place in the style. */
  readonly place: number;
  /** By their place. There is nothing for those that are in another document. */
  readonly rules: readonly (SldRule | undefined)[];
  /** Whether only the first rule that fits is used, as here, and not all of them. */
  readonly isOnlyFirst: boolean;
  /** The function that changes the features first. */
  readonly transformation?: string;
}

/** A style, or the name of one that only the server has. */
export interface FoundStyle {
  readonly name: string | undefined;
  readonly title: string | undefined;
  readonly layer: string | undefined;
  readonly style: Style | undefined;
}

/** All styles of a document, with their layers. */
export function stylesIn(sld: Sld): readonly FoundStyle[] {
  return (sld.items ?? []).flatMap((layer) =>
    (layer.kind === "UserLayer" ? layer.UserStyle : (layer.items ?? [])).map((style) => ({
      name: style.Name?.trim() || undefined,
      title: titleOf(style),
      layer: layer.Name?.trim() || undefined,
      style: style.kind === "UserStyle" ? style : undefined,
    })),
  );
}

function titleOf(style: object): string | undefined {
  const title =
    "Title" in style
      ? style.Title
      : "Description" in style &&
          typeof style.Description === "object" &&
          style.Description !== null &&
          "Title" in style.Description
        ? style.Description.Title
        : undefined;
  return typeof title === "string" ? title.trim() || undefined : undefined;
}

function optionOf({ VendorOption = [] }: Optional, wanted: string): string | undefined {
  const content = VendorOption.find(({ name }) => name === wanted)?.content ?? [];
  const text = content.map((part) => (typeof part === "string" ? part : "")).join("");
  return text.trim().toLowerCase();
}

/** Whether a part is drawn on the map, and not only in the legend. */
export const isOnMap = (part: Optional): boolean => optionOf(part, "inclusion") !== "legendonly";

/** Without the option that keeps a part out of the map or the legend. */
const inAll = <T extends Optional>(part: T): T => ({
  ...part,
  VendorOption: (part.VendorOption ?? []).filter(({ name }) => name !== "inclusion"),
});

const rule100 = (rule: Rule100): Rule100 => ({
  ...inAll(rule),
  Symbolizer: rule.Symbolizer.filter(isOnMap).map(inAll),
});
const rule110 = (rule: Rule110): Rule110 => ({
  ...inAll(rule),
  Symbolizer: rule.Symbolizer.filter(isOnMap).map(inAll),
});

/**
 * The style as the map has it, for `drawRules`, which is made for legends and leaves out what is only for
 * the map. All rules keep their places.
 */
export function forMap(style: Style): Style {
  return "FeatureTypeStyle" in style
    ? {
        ...style,
        FeatureTypeStyle: style.FeatureTypeStyle.map((pass) => ({
          ...inAll(pass),
          Rule: pass.Rule.map(rule100),
        })),
      }
    : {
        ...style,
        items: style.items.map((item) =>
          item.kind === "FeatureTypeStyle"
            ? {
                ...inAll(item),
                items: item.items.map((rule) => (rule.kind === "Rule" ? rule110(rule) : rule)),
              }
            : item,
        ),
      };
}

function passOf(pass: Pass, place: number): readonly FoundPass[] {
  const transformation = pass.Transformation?.Function.name;
  const rules: readonly (SldRule | undefined)[] =
    "Rule" in pass
      ? pass.Rule
      : pass.items.map((rule) => (rule.kind === "Rule" ? rule : undefined));
  return isOnMap(pass)
    ? [
        {
          place,
          rules,
          isOnlyFirst: optionOf(pass, "ruleEvaluation") === "first",
          ...(transformation !== undefined && { transformation }),
        },
      ]
    : [];
}

/** What a style draws, one after the other. */
export function passesIn(style: Style): readonly FoundPass[] {
  return "FeatureTypeStyle" in style
    ? style.FeatureTypeStyle.flatMap(passOf)
    : style.items.flatMap((item, place) =>
        item.kind === "FeatureTypeStyle" ? passOf(item, place) : [],
      );
}
