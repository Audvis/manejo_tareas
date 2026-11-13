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
import type { TicketType } from "@/lib/domain/enums";
import { SUBTASK_PARENT_TYPES } from "@/lib/domain/subtasks";
import { cn } from "@/lib/utils";
import { TicketTypeIcon } from "./TicketTypeIcon";

export type ParentOption = {
  id: string;
  key: string;
  title: string;
  type: TicketType;
};

/** The options a ticket of `type` may pick as its parent (same project). */
export function parentOptionsFor(
  type: TicketType,
  options: ParentOption[],
): ParentOption[] {
  if (type === "epic") return [];
  if (type === "subtask") {
    return options.filter((o) =>
      (SUBTASK_PARENT_TYPES as readonly TicketType[]).includes(o.type),
    );
  }
  return options.filter((o) => o.type === "epic");
}

/**
 * Parent picker (TKT-4): epics of the same project for bug/task/story, or a
 * bug/task/story of the same project for a subtask (required, no "none").
 */
export function ParentPicker({
  mode,
  options,
  value,
  onChange,
  disabled,
  id,
}: {
  mode: "epic" | "subtask";
  options: ParentOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
  id?: string;
}) {
  const t = useTranslations("tickets");
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.id === value) ?? null;
  const strings =
    mode === "epic"
      ? {
          none: t("noParent"),
          placeholder: t("epicPicker.placeholder"),
          empty: t("epicPicker.empty"),
        }
      : {
          none: t("subtasks.parentPicker.none"),
          placeholder: t("subtasks.parentPicker.placeholder"),
          empty: t("subtasks.parentPicker.empty"),
        };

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
          data-testid={mode === "epic" ? "epic-picker" : "parent-picker"}
        >
          <span className="flex min-w-0 items-center gap-2">
            {selected ? (
              <>
                <TicketTypeIcon type={selected.type} />
                <span className="font-mono text-xs text-muted-foreground">
                  {selected.key}
                </span>
                <span className="truncate">{selected.title}</span>
              </>
            ) : (
              <span className="text-muted-foreground">{strings.none}</span>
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
          <CommandInput placeholder={strings.placeholder} />
          <CommandList>
            <CommandEmpty>{strings.empty}</CommandEmpty>
            <CommandGroup>
              {mode === "epic" ? (
                <CommandItem
                  value={`__none ${strings.none}`}
                  onSelect={() => pick(null)}
                >
                  {strings.none}
                  <Check
                    className={cn(
                      "ml-auto size-4",
                      value === null ? "opacity-100" : "opacity-0",
                    )}
                  />
                </CommandItem>
              ) : null}
              {options.map((option) => (
                <CommandItem
                  key={option.id}
                  value={`${option.key} ${option.title}`}
                  onSelect={() => pick(option.id)}
                  data-testid={`parent-option-${option.key}`}
                >
                  <TicketTypeIcon type={option.type} />
                  <span className="font-mono text-xs text-muted-foreground">
                    {option.key}
                  </span>
                  <span className="truncate">{option.title}</span>
                  <Check
                    className={cn(
                      "ml-auto size-4",
                      value === option.id ? "opacity-100" : "opacity-0",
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
