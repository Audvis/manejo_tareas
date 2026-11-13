"use client";

import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Check,
  ChevronDown,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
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
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PriorityIcon } from "@/components/tickets/PriorityIcon";
import { ShowSubtasksToggle } from "@/components/tickets/ShowSubtasksToggle";
import { TicketTypeIcon } from "@/components/tickets/TicketTypeIcon";
import { usePathname, useRouter } from "@/i18n/navigation";
import {
  TICKET_PRIORITIES,
  TICKET_SOURCES,
  TICKET_TYPES,
} from "@/lib/domain/enums";
import { cn } from "@/lib/utils";

export type FacetOption = { value: string; label: string; icon?: ReactNode };

const FACETS = [
  "status",
  "assignee",
  "priority",
  "type",
  "label",
  "source",
] as const;
type Facet = (typeof FACETS)[number];
const SORTS = ["updated", "created", "priority", "due"] as const;

function FacetFilter({
  facet,
  title,
  options,
  selected,
  onChange,
}: {
  facet: Facet;
  title: string;
  options: FacetOption[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  const t = useTranslations("filters");
  const chosen = new Set(selected);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("h-8 border-dashed", chosen.size > 0 && "border-solid")}
          data-testid={`filter-${facet}`}
        >
          {title}
          {chosen.size > 0 ? (
            <Badge variant="secondary" className="rounded-sm px-1 font-normal">
              {chosen.size}
            </Badge>
          ) : null}
          <ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-60 p-0" align="start">
        <Command>
          <CommandInput placeholder={title} />
          <CommandList>
            <CommandEmpty>{t("noOptions")}</CommandEmpty>
            <CommandGroup>
              {options.map((option) => {
                const isOn = chosen.has(option.value);
                return (
                  <CommandItem
                    key={option.value}
                    value={`${option.label} ${option.value}`}
                    onSelect={() => {
                      const next = new Set(chosen);
                      if (isOn) next.delete(option.value);
                      else next.add(option.value);
                      onChange([...next]);
                    }}
                    data-testid={`filter-option-${facet}-${option.value}`}
                  >
                    <span
                      className={cn(
                        "flex size-4 items-center justify-center rounded-sm border",
                        isOn &&
                          "border-primary bg-primary text-primary-foreground",
                      )}
                    >
                      {isOn ? <Check className="size-3" /> : null}
                    </span>
                    {option.icon}
                    <span className="truncate">{option.label}</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** design §10 List filters: every control writes the URL (router.replace). */
export function FiltersBar({
  statuses,
  people,
  labels,
}: {
  statuses: FacetOption[];
  people: FacetOption[];
  labels: FacetOption[];
}) {
  const t = useTranslations("filters");
  const tTickets = useTranslations("tickets");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [refreshing, startRefresh] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");
  const lastPushed = useRef(params.get("q") ?? "");

  function replace(mutate: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(params.toString());
    mutate(next);
    next.delete("page");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  function setList(facet: Facet, values: string[]) {
    replace((next) => {
      if (values.length > 0) next.set(facet, values.join(","));
      else next.delete(facet);
    });
  }

  // Debounced search box → `q`.
  useEffect(() => {
    const value = q.trim();
    if (value === lastPushed.current) return;
    const timer = setTimeout(() => {
      lastPushed.current = value;
      replace((next) => {
        if (value) next.set("q", value);
        else next.delete("q");
      });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const current = (facet: Facet) =>
    (params.get(facet) ?? "").split(",").filter(Boolean);

  const options: Record<Facet, FacetOption[]> = {
    status: statuses,
    assignee: [
      { value: "me", label: t("me") },
      { value: "unassigned", label: tTickets("unassigned") },
      ...people,
    ],
    priority: [...TICKET_PRIORITIES].reverse().map((p) => ({
      value: p,
      label: tTickets(`priority.${p}`),
      icon: <PriorityIcon priority={p} />,
    })),
    type: TICKET_TYPES.map((v) => ({
      value: v,
      label: tTickets(`type.${v}`),
      icon: <TicketTypeIcon type={v} />,
    })),
    label: labels,
    source: TICKET_SOURCES.map((v) => ({
      value: v,
      label: tTickets(`source.${v}`),
    })),
  };

  const active =
    FACETS.some((f) => current(f).length > 0) ||
    !!params.get("q") ||
    params.get("subtasks") === "1";
  const sort = params.get("sort") ?? "updated";
  const dir = params.get("dir") === "asc" ? "asc" : "desc";

  return (
    <div
      className="flex flex-wrap items-center gap-2"
      data-testid="filters-bar"
    >
      <div className="relative w-full sm:w-64">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("search")}
          aria-label={t("search")}
          maxLength={200}
          className="h-8 pl-8"
          data-testid="filter-q"
        />
      </div>
      {FACETS.map((facet) => (
        <FacetFilter
          key={facet}
          facet={facet}
          title={t(`facet.${facet}`)}
          options={options[facet]}
          selected={current(facet)}
          onChange={(values) => setList(facet, values)}
        />
      ))}
      <ShowSubtasksToggle />
      {active ? (
        <Button
          variant="ghost"
          size="sm"
          className="h-8"
          onClick={() => {
            setQ("");
            lastPushed.current = "";
            replace((next) => {
              for (const f of FACETS) next.delete(f);
              next.delete("q");
              next.delete("subtasks");
            });
          }}
          data-testid="filter-clear"
        >
          <X className="size-3.5" />
          {t("clear")}
        </Button>
      ) : null}
      <div className="ml-auto flex items-center gap-2">
        <Select
          value={sort}
          onValueChange={(value) =>
            replace((next) => {
              if (value === "updated") next.delete("sort");
              else next.set("sort", value);
            })
          }
        >
          <SelectTrigger
            size="sm"
            aria-label={t("sortLabel")}
            data-testid="filter-sort"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORTS.map((s) => (
              <SelectItem key={s} value={s}>
                {t(`sort.${s}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="icon"
          className="size-8"
          aria-label={dir === "asc" ? t("dirAsc") : t("dirDesc")}
          onClick={() =>
            replace((next) => {
              if (dir === "asc") next.delete("dir");
              else next.set("dir", "asc");
            })
          }
          data-testid="filter-dir"
        >
          {dir === "asc" ? (
            <ArrowUpNarrowWide className="size-4" />
          ) : (
            <ArrowDownWideNarrow className="size-4" />
          )}
        </Button>
        <Button
          variant="outline"
          size="icon"
          className="size-8"
          aria-label={t("refresh")}
          onClick={() => startRefresh(() => router.refresh())}
          data-testid="list-refresh"
        >
          <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
        </Button>
      </div>
    </div>
  );
}
