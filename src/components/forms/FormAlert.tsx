"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription } from "@/components/ui/alert";

/** A translated form-level message (`messageKey` from an ActionResult or a page key). */
export function FormAlert({
  messageKey,
  variant = "destructive",
}: {
  messageKey: string | null | undefined;
  variant?: "destructive" | "success";
}) {
  const t = useTranslations();
  if (!messageKey) return null;
  const text = t.has(messageKey) ? t(messageKey) : t("errors.internal_error");
  const Icon = variant === "success" ? CircleCheck : CircleAlert;
  return (
    <Alert
      variant={variant === "success" ? "default" : "destructive"}
      role={variant === "success" ? "status" : "alert"}
      data-testid="form-alert"
    >
      <Icon className="size-4" />
      <AlertDescription>{text}</AlertDescription>
    </Alert>
  );
}
