/** Checks what is asked of the features of a layer, so that plugins do not have to. */
import type {
  FeatureDescription,
  FeatureEdit,
  FeatureFilter,
  FeatureQuery,
  FeatureSelection,
} from "../../feature-types.js";
import { MapWorkerError } from "../error.js";

function hasField({ fields }: FeatureDescription, field: string): boolean {
  return fields.some(({ name }) => name === field);
}

function checkField(description: FeatureDescription, field: string, layer: string): void {
  if (!hasField(description, field)) {
    const message = `The features of "${layer}" have no field "${field}"`;
    throw new MapWorkerError("InvalidFilter", message, layer);
  }
}

function checkFilter(description: FeatureDescription, filter: FeatureFilter, layer: string): void {
  if (!description.filters.includes(filter.op)) {
    const message = `The layer "${layer}" cannot look for features with "${filter.op}"`;
    throw new MapWorkerError("InvalidFilter", message, layer);
  }
  if ("field" in filter) {
    checkField(description, filter.field, layer);
  }
  const inner = "filters" in filter ? filter.filters : "filter" in filter ? [filter.filter] : [];
  for (const one of inner) {
    checkFilter(description, one, layer);
  }
}

/** Throws when the layer does not have the conditions or their fields. */
export function checkSelection(
  description: FeatureDescription,
  { layer, filter }: FeatureSelection,
): void {
  if (filter !== undefined) {
    checkFilter(description, filter, layer);
  }
}

/** Throws when the layer does not have what is asked for, or the page cannot be one. */
export function checkQuery(description: FeatureDescription, query: FeatureQuery): void {
  checkSelection(description, query);
  const { layer, fields = [], sortBy = [], limit, offset = 0 } = query;
  for (const field of [...fields, ...sortBy.map((sort) => sort.field)]) {
    checkField(description, field, layer);
  }
  for (const [name, value] of Object.entries({ limit, offset })) {
    if (!Number.isSafeInteger(value) || value < 0) {
      const message = `The ${name} has to be a whole number from 0, and not ${value}`;
      throw new MapWorkerError("InvalidFilter", message, layer);
    }
  }
}

/** Throws when an edit has a property that the layer does not have. */
export function checkEdit(description: FeatureDescription, edit: FeatureEdit): void {
  const { layer } = edit;
  const properties =
    edit.type === "insert"
      ? edit.feature.properties
      : edit.type === "update"
        ? (edit.properties ?? {})
        : {};
  const unknown = Object.keys(properties).find((name) => !hasField(description, name));
  if (unknown !== undefined) {
    const message = `The features of "${layer}" have no field "${unknown}"`;
    throw new MapWorkerError("InvalidFeature", message, layer);
  }
}
