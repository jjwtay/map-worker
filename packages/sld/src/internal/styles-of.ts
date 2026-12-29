import type { NamedStyle } from "@map-worker/features";
import { drawRules, type Style } from "@sld-ts/evaluate";
import { parseSld } from "@sld-ts/parser";
import { saxAdapter } from "@xmlez/adapter-sax";

import type { SldOptions, SldStyles } from "../types.js";
import { type FoundPass, forMap, isOnMap, passesIn, type SldRule, stylesIn } from "./document.js";
import { filterOf, Untranslatable } from "./filter.js";
import { onTop, type Parts, partsOf, type Report } from "./parts.js";
import { layerRules, overlap, type ReadPass, type ReadRule } from "./rules.js";

/** Gives the first name that is free. */
function freeName(name: string, taken: ReadonlySet<string>): string {
  let free = name;
  for (let number = 2; taken.has(free); number += 1) {
    free = `${name} ${number}`;
  }
  return free;
}

/** Reads the filter of a rule. Gives nothing when it cannot be used, and says so. */
function readFilter(
  { Filter }: SldRule,
  report: Report,
): { readonly filter: ReadRule["filter"] } | undefined {
  try {
    return { filter: Filter && filterOf(Filter) };
  } catch (error) {
    if (!(error instanceof Untranslatable)) {
      throw error;
    }
    report(`it is left out, since its filter ${error.message}`);
    return undefined;
  }
}

const scalesOf = ({ MinScaleDenominator, MaxScaleDenominator }: SldRule) => ({
  from: MinScaleDenominator ?? 0,
  to: MaxScaleDenominator ?? Infinity,
});

/** The rules of a style, for a layer. */
function rulesOf(style: Style, report: Report): NonNullable<NamedStyle["rules"]> {
  const passes = passesIn(style);
  const places = passes.flatMap(({ place, rules }) => rules.map((_, rule) => `${place} ${rule}`));
  const reportOf = (pass: number, rule: number, title: string | undefined): Report => {
    const number = places.indexOf(`${pass} ${rule}`) + 1;
    return (message) =>
      report(`, rule ${number}${title === undefined ? "" : ` ("${title}")`}: ${message}`);
  };
  const titles = new Map<string, string>();
  const problems: { readonly pass: number; readonly rule: number; readonly message: string }[] = [];
  const drawn = new Map(
    drawRules(forMap(style), {
      onReport: ({ pass, rule = 0, message }) => problems.push({ pass, rule, message }),
    }).map((one) => {
      const title = (one.title ?? one.name)?.trim();
      if (title) {
        titles.set(`${one.pass} ${one.rule}`, title);
      }
      return [`${one.pass} ${one.rule}`, one];
    }),
  );

  const read = ({ place, rules, isOnlyFirst, transformation }: FoundPass): ReadPass => {
    if (transformation !== undefined) {
      report(`: a part is left out, since "${transformation}" changes its features first`);
      return { rules: [], isOnlyFirst };
    }
    const kept: ReadRule[] = [];
    const unknown: Pick<ReadRule, "from" | "to">[] = [];
    for (const [index, rule] of rules.entries()) {
      const key = `${place} ${index}`;
      const title = titles.get(key);
      const own = reportOf(place, index, title);
      if (rule !== undefined && !isOnMap(rule)) {
        continue;
      }
      const scales = rule === undefined ? { from: 0, to: Infinity } : scalesOf(rule);
      const found = rule && readFilter(rule, own);
      if (rule === undefined || found === undefined) {
        unknown.push(scales);
      }
      for (const { pass, rule: at, message } of problems) {
        if (pass === place && at === index && (found !== undefined || rule === undefined)) {
          own(rule === undefined ? message : `${message}, so the value of the standard is used`);
        }
      }
      if (rule === undefined || found === undefined) {
        continue;
      }
      if (rule.Symbolizer.some((one) => one.kind === "TextSymbolizer" && isOnMap(one))) {
        own("its labels are left out");
      }
      const parts = (drawn.get(key)?.drawings ?? []).reduce<Parts>(
        (sum, drawing) => onTop(sum, partsOf(drawing, own), own),
        {},
      );
      const isRest = rule.ElseFilter !== undefined;
      kept.push({ title, ...found, isRest, ...scales, parts, report: own });
    }
    return {
      isOnlyFirst,
      rules: kept.filter((rule) => {
        // It would be drawn for the features of the other rule, too.
        const isUnsafe =
          (rule.isRest || isOnlyFirst) && unknown.some((scales) => overlap(rule, scales));
        if (isUnsafe) {
          rule.report("it is left out, since it depends on a rule that is left out");
        }
        return !isUnsafe;
      }),
    };
  };
  return layerRules(passes.map(read), (message) => report(`: ${message}`));
}

/**
 * Turns a map style in SLD, of version 1.0.0 or 1.1.0, into styles for the layers of
 * `@map-worker/features` and `@map-worker/shapefile`. What they cannot draw is left out, and reported.
 *
 * @param xml - The text of the document.
 * @param options - Which layer of the document to look at; see {@link SldOptions}.
 * @returns The styles, and what is not as in the document.
 * @throws When the text is not XML, or not SLD.
 *
 * @example
 * ```ts
 * const { styles, reports } = stylesOf(await file.text());
 * await countries.request({ type: "styles", layer: "countries", styles });
 * ```
 */
export function stylesOf(xml: string, { layer }: SldOptions = {}): SldStyles {
  const reports = new Set<string>();
  const sld = parseSld(xml, saxAdapter, {
    onReport: ({ path, message }) => reports.add(`${path}: ${message}`),
  });
  const styles = new Map<string, NamedStyle>();
  const all = stylesIn(sld).filter((one) => layer === undefined || one.layer === layer);
  if (layer !== undefined && all.length === 0) {
    reports.add(`There is no layer "${layer}" in it`);
  }
  for (const { name: own, title, layer: ofLayer, style } of all) {
    const name = freeName(own ?? ofLayer ?? "sld", new Set(styles.keys()));
    if (style === undefined) {
      reports.add(`Style "${name}": it is only a name, and is left out`);
      continue;
    }
    const rules = rulesOf(style, (message) => reports.add(`Style "${name}"${message}`));
    if (rules.every(({ style: look }) => look?.fill === "none" && look.stroke === "none")) {
      reports.add(`Style "${name}": it is left out, since there is nothing to draw`);
      continue;
    }
    styles.set(name, { name, ...(title !== undefined && { title }), rules });
  }
  return { styles: [...styles.values()], reports: [...reports] };
}
