"use client";

import { useTranslations } from "next-intl";
import { useFormField } from "@/components/ui/form";
import type { FieldError } from "@/lib/domain/result";
import { cn } from "@/lib/utils";

function decode(message: unknown): FieldError | null {
  if (typeof message !== "string" || message === "") return null;
  try {
    const parsed = JSON.parse(message) as FieldError;
    return typeof parsed.key === "string" ? parsed : null;
  } catch {
    return { key: "validation.invalid_value" };
  }
}

/**
 * Drop-in for shadcn's FormMessage: decodes the `{ key, values }` stored by
 * i18nZodResolver and renders `t(key, values)` (design §6.3).
 */
export function TranslatedFormMessage({ className }: { className?: string }) {
  const t = useTranslations();
  const { error, formMessageId } = useFormField();
  const decoded = decode(error?.message);
  if (!decoded) return null;
  const text = t.has(decoded.key)
    ? t(decoded.key, decoded.values)
    : t("validation.invalid_value");
  return (
    <p
      data-slot="form-message"
      id={formMessageId}
      className={cn("text-sm text-destructive", className)}
    >
      {text}
    </p>
  );
}
