"use client";

import { Check, Plus, Tags, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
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

export const MAX_LABELS = 20;
const MAX_LABEL_LENGTH = 50;

export type LabelOption = { id: string; name: string; color: string | null };

export function LabelChip({
  name,
  color,
  onRemove,
}: {
  name: string;
  color?: string | null;
  onRemove?: () => void;
}) {
  const t = useTranslations("tickets.labelPicker");
  return (
    <Badge variant="secondary" className="gap-1.5 font-normal">
      <span
        aria-hidden
        className="size-2 rounded-full bg-muted-foreground/50"
        style={color ? { backgroundColor: color } : undefined}
      />
      {name}
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          className="-mr-1 rounded-sm opacity-60 hover:opacity-100"
          aria-label={t("remove", { name })}
        >
          <X className="size-3" />
        </button>
      ) : null}
    </Badge>
  );
}

/**
 * Multi-select by label name. Unknown names are created on the fly by
 * set_ticket_labels (case-insensitive, TKT-7).
 */
export function LabelPicker({
  available,
  value,
  onChange,
  disabled,
  id,
}: {
  available: LabelOption[];
  value: string[];
  onChange: (names: string[]) => void;
  disabled?: boolean;
  id?: string;
}) {
  const t = useTranslations("tickets");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = new Set(value.map((v) => v.toLowerCase()));
  const trimmed = query.trim().slice(0, MAX_LABEL_LENGTH);
  const exists =
    available.some((l) => l.name.toLowerCase() === trimmed.toLowerCase()) ||
    selected.has(trimmed.toLowerCase());
  const atLimit = value.length >= MAX_LABELS;

  function toggle(name: string) {
    const lower = name.toLowerCase();
    if (selected.has(lower))
      onChange(value.filter((v) => v.toLowerCase() !== lower));
    else if (!atLimit) onChange([...value, name]);
    setQuery("");
  }

  const colorOf = (name: string) =>
    available.find((l) => l.name.toLowerCase() === name.toLowerCase())?.color ??
    null;

  return (
    <div className="grid gap-2">
      {value.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {value.map((name) => (
            <LabelChip
              key={name.toLowerCase()}
              name={name}
              color={colorOf(name)}
              onRemove={disabled ? undefined : () => toggle(name)}
            />
          ))}
        </div>
      ) : null}
      {disabled ? null : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              id={id}
              type="button"
              variant="outline"
              size="sm"
              className="w-fit gap-1.5 font-normal"
              data-testid="label-picker"
            >
              <Tags className="size-4" />
              {t("fields.labels")}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64 p-0" align="start">
            <Command>
              <CommandInput
                placeholder={t("labelPicker.placeholder")}
                value={query}
                onValueChange={setQuery}
                maxLength={MAX_LABEL_LENGTH}
              />
              <CommandList>
                <CommandEmpty>{t("labelPicker.empty")}</CommandEmpty>
                {trimmed && !exists && !atLimit ? (
                  <CommandGroup>
                    <CommandItem
                      value={`__create ${trimmed}`}
                      onSelect={() => toggle(trimmed)}
                    >
                      <Plus className="size-4" />
                      {t("labelPicker.create", { name: trimmed })}
                    </CommandItem>
                  </CommandGroup>
                ) : null}
                <CommandGroup>
                  {available.map((label) => {
                    const isOn = selected.has(label.name.toLowerCase());
                    return (
                      <CommandItem
                        key={label.id}
                        value={label.name}
                        onSelect={() => toggle(label.name)}
                        disabled={!isOn && atLimit}
                      >
                        <span
                          aria-hidden
                          className="size-2 rounded-full bg-muted-foreground/50"
                          style={
                            label.color
                              ? { backgroundColor: label.color }
                              : undefined
                          }
                        />
                        {label.name}
                        <Check
                          className={cn(
                            "ml-auto size-4",
                            isOn ? "opacity-100" : "opacity-0",
                          )}
                        />
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </CommandList>
              {atLimit ? (
                <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                  {t("labelPicker.limit", { max: MAX_LABELS })}
                </p>
              ) : null}
            </Command>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
