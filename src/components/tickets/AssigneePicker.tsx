"use client";

import { Check, ChevronsUpDown, UserRoundX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { UserAvatar } from "@/components/shell/UserAvatar";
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

export type PersonOption = {
  id: string;
  displayName: string;
  avatarUrl: string | null;
};

export function AssigneePicker({
  people,
  value,
  onChange,
  disabled,
  emptyLabel,
  id,
}: {
  people: PersonOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
  /** Label for "nobody" (defaults to "Unassigned"). */
  emptyLabel?: string;
  id?: string;
}) {
  const t = useTranslations("tickets");
  const [open, setOpen] = useState(false);
  const selected = people.find((p) => p.id === value) ?? null;
  const noneLabel = emptyLabel ?? t("unassigned");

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
          data-testid="assignee-picker"
        >
          <span className="flex min-w-0 items-center gap-2">
            {selected ? (
              <>
                <UserAvatar
                  name={selected.displayName}
                  url={selected.avatarUrl}
                  className="size-5"
                />
                <span className="truncate">{selected.displayName}</span>
              </>
            ) : (
              <span className="text-muted-foreground">{noneLabel}</span>
            )}
          </span>
          <ChevronsUpDown className="size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-(--radix-popover-trigger-width) min-w-56 p-0"
        align="start"
      >
        <Command>
          <CommandInput placeholder={t("assigneePicker.placeholder")} />
          <CommandList>
            <CommandEmpty>{t("assigneePicker.empty")}</CommandEmpty>
            <CommandGroup>
              <CommandItem
                value={`__none ${noneLabel}`}
                onSelect={() => pick(null)}
              >
                <UserRoundX className="size-4 text-muted-foreground" />
                {noneLabel}
                <Check
                  className={cn(
                    "ml-auto size-4",
                    value === null ? "opacity-100" : "opacity-0",
                  )}
                />
              </CommandItem>
              {people.map((person) => (
                <CommandItem
                  key={person.id}
                  value={`${person.displayName} ${person.id}`}
                  onSelect={() => pick(person.id)}
                >
                  <UserAvatar
                    name={person.displayName}
                    url={person.avatarUrl}
                    className="size-5"
                  />
                  <span className="truncate">{person.displayName}</span>
                  <Check
                    className={cn(
                      "ml-auto size-4",
                      value === person.id ? "opacity-100" : "opacity-0",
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
