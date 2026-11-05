import type { z } from "zod";
import type { FieldError } from "./result";

// design §6.3: shared zod schemas carry no message text. The UI translates
// each issue by its structure. `input` is never returned, so submitted values
// are not echoed back or logged.

type Issue = z.core.$ZodIssue;

function sizeOrigin(origin: unknown): "string" | "number" | "array" {
  if (origin === "string") return "string";
  if (origin === "array" || origin === "set") return "array";
  return "number";
}

const FORMATS = new Set(["email", "url", "uuid", "regex", "date"]);

export function issueToMessage(issue: Issue): FieldError {
  switch (issue.code) {
    case "invalid_type":
      return issue.input === undefined
        ? { key: "validation.required" }
        : { key: "validation.invalid_type" };
    case "too_small": {
      const origin = sizeOrigin(issue.origin);
      const minimum = Number(issue.minimum);
      if (origin === "string" && minimum === 1) {
        return { key: "validation.required" };
      }
      return { key: `validation.too_small.${origin}`, values: { minimum } };
    }
    case "too_big":
      return {
        key: `validation.too_big.${sizeOrigin(issue.origin)}`,
        values: { maximum: Number(issue.maximum) },
      };
    case "invalid_format": {
      const format = FORMATS.has(issue.format) ? issue.format : "other";
      return { key: `validation.invalid_format.${format}` };
    }
    case "invalid_value":
    case "invalid_union":
    case "invalid_key":
    case "invalid_element":
    case "unrecognized_keys":
    case "not_multiple_of":
      return { key: "validation.invalid_value" };
    case "custom": {
      const i18nKey = (issue.params as { i18nKey?: unknown } | undefined)
        ?.i18nKey;
      return {
        key: typeof i18nKey === "string" ? i18nKey : "validation.custom",
      };
    }
    default:
      return { key: "validation.invalid_value" };
  }
}

export type UiParseResult<T> =
  | { success: true; data: T }
  | { success: false; fieldErrors: Record<string, FieldError[]> };

/** Parses with `reportInput: true` and maps issues to `{ key, values }` per path. */
export function parseForUi<S extends z.ZodType>(
  schema: S,
  data: unknown,
): UiParseResult<z.output<S>> {
  const result = schema.safeParse(data, { reportInput: true });
  if (result.success) return { success: true, data: result.data };
  const fieldErrors: Record<string, FieldError[]> = {};
  for (const issue of result.error.issues) {
    const path = issue.path.map(String).join(".") || "_form";
    (fieldErrors[path] ??= []).push(issueToMessage(issue));
  }
  return { success: false, fieldErrors };
}
