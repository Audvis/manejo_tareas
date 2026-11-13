"use client";

import { Check, ChevronsUpDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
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
import { searchParentOptions } from "@/server/actions/tickets";
import { TicketTypeIcon } from "./TicketTypeIcon";

export type ParentOption = {
  id: string;
  key: string;
  title: string;
  type: TicketType;
};

/** Where the subtask picker searches: the ticket's project (minus itself). */
export type ParentSearch = {
  orgId: string;
  projectId: string;
  exceptId?: string | null;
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

const SEARCH_DEBOUNCE_MS = 250;

/**
 * Debounced server search of subtask parents (bug/task/story of the project,
 * any age). Returns null while the query is empty or the answer is pending.
 */
function useParentSearch(
  search: ParentSearch | undefined,
  query: string,
): ParentOption[] | null {
  const [results, setResults] = useState<{
    q: string;
    items: ParentOption[];
  } | null>(null);
  const q = query.trim();
  const orgId = search?.orgId;
  const projectId = search?.projectId;
  const exceptId = search?.exceptId ?? null;
  useEffect(() => {
    if (!orgId || !projectId || !q) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await searchParentOptions({
        orgId,
        projectId,
        exceptId,
        q,
      });
      if (!cancelled) setResults({ q, items: result.ok ? result.data : [] });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [orgId, projectId, exceptId, q]);
  if (!search || !q) return null;
  return results?.q === q ? results.items : null;
}

/**
 * Parent picker (TKT-4): epics of the same project for bug/task/story, or a
 * bug/task/story of the same project for a subtask (required, no "none").
 * With `search`, the subtask picker queries the server as the user types, so
 * parents older than the preloaded `options` can be picked.
 */
export function ParentPicker({
  mode,
  options,
  value,
  onChange,
  disabled,
  id,
  search,
}: {
  mode: "epic" | "subtask";
  options: ParentOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
  id?: string;
  search?: ParentSearch;
}) {
  const t = useTranslations("tickets");
  const tCommon = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // An option picked from the search results may not be in `options`.
  const [picked, setPicked] = useState<ParentOption | null>(null);
  const serverSearch = mode === "subtask" ? search : undefined;
  const found = useParentSearch(serverSearch, query);
  const searching = Boolean(serverSearch && query.trim());
  const shown = searching ? (found ?? []) : options;
  const selected =
    options.find((o) => o.id === value) ??
    (picked?.id === value ? picked : null);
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
          empty: searching
            ? found === null
              ? tCommon("loading")
              : tCommon("noResults")
            : t("subtasks.parentPicker.empty"),
        };

  function pick(next: ParentOption | null) {
    setOpen(false);
    setQuery("");
    setPicked(next);
    if ((next?.id ?? null) !== value) onChange(next?.id ?? null);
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
        {/* Server search results are already filtered: cmdk must not refilter. */}
        <Command shouldFilter={!serverSearch}>
          <CommandInput
            placeholder={strings.placeholder}
            value={query}
            onValueChange={setQuery}
            data-testid={mode === "epic" ? undefined : "parent-search"}
          />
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
              {shown.map((option) => (
                <CommandItem
                  key={option.id}
                  value={`${option.key} ${option.title}`}
                  onSelect={() => pick(option)}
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
