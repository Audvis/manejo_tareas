import type { FieldErrors, FieldValues, Resolver } from "react-hook-form";
import type { z } from "zod";
import type { FieldError } from "@/lib/domain/result";
import { parseForUi } from "@/lib/domain/zod-i18n";

// design §6.3: a react-hook-form resolver built on parseForUi. Each error's
// `message` is JSON `{ key, values }`, rendered by TranslatedFormMessage.

export function encodeFieldError(error: FieldError): string {
  return JSON.stringify(error);
}

function setPath(
  target: Record<string, unknown>,
  path: string,
  value: unknown,
) {
  const parts = path.split(".");
  let node = target;
  for (const part of parts.slice(0, -1)) {
    node[part] ??= {};
    node = node[part] as Record<string, unknown>;
  }
  node[parts[parts.length - 1]!] ??= value;
}

/** Converts server-side fieldErrors into react-hook-form errors. */
export function toFormErrors(
  fieldErrors: Record<string, FieldError[]>,
): FieldErrors {
  const errors: Record<string, unknown> = {};
  for (const [path, list] of Object.entries(fieldErrors)) {
    const first = list[0];
    if (!first) continue;
    setPath(errors, path, {
      type: first.key,
      message: encodeFieldError(first),
    });
  }
  return errors as FieldErrors;
}

export function i18nZodResolver<S extends z.ZodType<FieldValues, FieldValues>>(
  schema: S,
): Resolver<z.input<S>, unknown, z.output<S>> {
  return async (values) => {
    const result = parseForUi(schema, values);
    if (result.success) return { values: result.data, errors: {} };
    return {
      values: {},
      errors: toFormErrors(result.fieldErrors) as FieldErrors<z.input<S>>,
    };
  };
}
