"use client";

import { Check, ChevronsUpDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { TicketTypeIcon } from "./TicketTypeIcon";

export type EpicOption = { id: string; key: string; title: string };

/** Parent picker restricted to epics of the same project (TKT-4). */
export function EpicPicker({
  epics,
  value,
  onChange,
  disabled,
  id,
}: {
  epics: EpicOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
  id?: string;
}) {
  const t = useTranslations("tickets");
  const [open, setOpen] = useState(false);
  const selected = epics.find((e) => e.id === value) ?? null;

  function pick(next: string | null) {
    setOpen(false);
    if (next !== value) onChange(next);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className="w-full justify-between font-normal"
          data-testid="epic-picker"
        >
          <span className="flex min-w-0 items-center gap-2">
            {selected ? (
              <>
                <TicketTypeIcon type="epic" />
                <span className="font-mono text-xs text-muted-foreground">
                  {selected.key}
                </span>
                <span className="truncate">{selected.title}</span>
              </>
            ) : (
              <span className="text-muted-foreground">{t("noParent")}</span>
            )}
          </span>
          <ChevronsUpDown className="size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-(--radix-popover-trigger-width) min-w-64 p-0"
        align="start"
      >
        <Command>
          <CommandInput placeholder={t("epicPicker.placeholder")} />
          <CommandList>
            <CommandEmpty>{t("epicPicker.empty")}</CommandEmpty>
            <CommandGroup>
              <CommandItem
                value={`__none ${t("noParent")}`}
                onSelect={() => pick(null)}
              >
                {t("noParent")}
                <Check
                  className={cn(
                    "ml-auto size-4",
                    value === null ? "opacity-100" : "opacity-0",
                  )}
                />
              </CommandItem>
              {epics.map((epic) => (
                <CommandItem
                  key={epic.id}
                  value={`${epic.key} ${epic.title}`}
                  onSelect={() => pick(epic.id)}
                >
                  <TicketTypeIcon type="epic" />
                  <span className="font-mono text-xs text-muted-foreground">
                    {epic.key}
                  </span>
                  <span className="truncate">{epic.title}</span>
                  <Check
                    className={cn(
                      "ml-auto size-4",
                      value === epic.id ? "opacity-100" : "opacity-0",
                    )}
                  />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
