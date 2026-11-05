"use client";

import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { parseTicketKey } from "@/lib/domain/ticket-key";

/** Global jump: typing OPS-123 opens /[orgSlug]/browse/OPS-123 (design §10). */
export function TicketKeyJump({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations("shell.jump");
  const router = useRouter();
  const [value, setValue] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const key = parseTicketKey(value);
    if (!key) {
      toast.error(t("invalid"));
      return;
    }
    setValue("");
    router.push(`/${orgSlug}/browse/${key}`);
  }

  return (
    <form onSubmit={submit} role="search" className="relative w-full max-w-64">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={t("placeholder")}
        aria-label={t("label")}
        className="h-9 pl-8"
        data-testid="ticket-jump"
      />
    </form>
  );
}
