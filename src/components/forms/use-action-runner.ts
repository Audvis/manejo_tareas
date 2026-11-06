"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/lib/domain/result";

/** Translated message of a failed ActionResult (first field error wins). */
export function useErrorMessage() {
  const t = useTranslations();
  return (error: Extract<ActionResult<unknown>, { ok: false }>["error"]) => {
    const field = Object.values(error.fieldErrors ?? {})[0]?.[0];
    const key = field?.key ?? error.messageKey;
    return t.has(key) ? t(key, field?.values) : t("errors.internal_error");
  };
}

/**
 * Runs a server action in a transition, toasts the translated error, and
 * refreshes the server components on success (unless `refresh: false`).
 */
export function useActionRunner() {
  const router = useRouter();
  const message = useErrorMessage();
  const [pending, startTransition] = useTransition();

  function run<T>(
    action: () => Promise<ActionResult<T>>,
    options: {
      onSuccess?: (data: T) => void;
      onError?: () => void;
      refresh?: boolean;
    } = {},
  ) {
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        options.onSuccess?.(result.data);
        if (options.refresh !== false) router.refresh();
        return;
      }
      toast.error(message(result.error));
      options.onError?.();
    });
  }

  return { pending, run };
}
