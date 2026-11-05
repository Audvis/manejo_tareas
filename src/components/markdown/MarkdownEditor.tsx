"use client";

import { useTranslations } from "next-intl";
import type { ComponentProps } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Markdown } from "./Markdown";

/** Textarea + preview tabs (Q13). */
export function MarkdownEditor({
  value,
  onChange,
  id,
  rows = 8,
  ...rest
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  rows?: number;
} & Omit<ComponentProps<typeof Textarea>, "value" | "onChange">) {
  const t = useTranslations("common.markdown");
  return (
    <Tabs defaultValue="write" className="gap-2">
      <TabsList>
        <TabsTrigger value="write">{t("write")}</TabsTrigger>
        <TabsTrigger value="preview">{t("preview")}</TabsTrigger>
      </TabsList>
      <TabsContent value="write">
        <Textarea
          id={id}
          rows={rows}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t("placeholder")}
          className="font-mono text-sm"
          {...rest}
        />
        <p className="mt-1 text-xs text-muted-foreground">{t("hint")}</p>
      </TabsContent>
      <TabsContent value="preview">
        <div className="min-h-32 rounded-md border p-3">
          {value.trim() ? (
            <Markdown source={value} />
          ) : (
            <p className="text-sm text-muted-foreground">{t("empty")}</p>
          )}
        </div>
      </TabsContent>
    </Tabs>
  );
}
