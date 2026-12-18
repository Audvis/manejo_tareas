"use client";

import { useTranslations } from "next-intl";
import {
  useId,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
} from "react";
import { useOptionalOrg } from "@/components/shell/OrgProvider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  matchesQuery,
  mentionMarkdown,
  mentionQueryAt,
} from "@/lib/notifications/mentions";
import { cn } from "@/lib/utils";
import { Markdown } from "./Markdown";
import { useOrgMembers, type MentionMember } from "./use-org-members";

const MAX_SUGGESTIONS = 6;

/** Textarea + preview tabs (Q13), with @mention suggestions inside an org. */
export function MarkdownEditor({
  value,
  onChange,
  id,
  rows = 8,
  onKeyDown,
  ...rest
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  rows?: number;
} & Omit<ComponentProps<typeof Textarea>, "value" | "onChange">) {
  const t = useTranslations("common.markdown");
  const org = useOptionalOrg();
  const listId = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<{
    start: number;
    query: string;
  } | null>(null);
  const [active, setActive] = useState(0);
  const [touched, setTouched] = useState(false);
  const members = useOrgMembers(org?.org.id ?? null, touched);

  const suggestions: MentionMember[] = mention
    ? members
        .filter((m) => matchesQuery(m.displayName, mention.query))
        .slice(0, MAX_SUGGESTIONS)
    : [];
  const open = suggestions.length > 0;

  function track(text: string, caret: number) {
    if (!org) return;
    const next = mentionQueryAt(text, caret);
    if (next && !touched) setTouched(true);
    setMention(next);
    setActive(0);
  }

  function insert(member: MentionMember) {
    const el = textarea.current;
    if (!mention || !el) return;
    const caret = el.selectionStart;
    const token = `${mentionMarkdown(member)} `;
    const next = value.slice(0, mention.start) + token + value.slice(caret);
    onChange(next);
    setMention(null);
    const position = mention.start + token.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(position, position);
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive((i) => (i + step + suggestions.length) % suggestions.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        insert(suggestions[active] ?? suggestions[0]!);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setMention(null);
        return;
      }
    }
    onKeyDown?.(event);
  }

  return (
    <Tabs defaultValue="write" className="gap-2">
      <TabsList>
        <TabsTrigger value="write">{t("write")}</TabsTrigger>
        <TabsTrigger value="preview">{t("preview")}</TabsTrigger>
      </TabsList>
      <TabsContent value="write">
        <div className="relative">
          <Textarea
            ref={textarea}
            id={id}
            rows={rows}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              track(e.target.value, e.target.selectionStart);
            }}
            onClick={(e) =>
              track(e.currentTarget.value, e.currentTarget.selectionStart)
            }
            onKeyDown={handleKeyDown}
            onBlur={() => setMention(null)}
            placeholder={t("placeholder")}
            className="font-mono text-sm"
            role={org ? "combobox" : undefined}
            aria-autocomplete={org ? "list" : undefined}
            aria-expanded={org ? open : undefined}
            aria-controls={open ? listId : undefined}
            aria-activedescendant={
              open ? `${listId}-${suggestions[active]?.id}` : undefined
            }
            {...rest}
          />
          {open ? (
            <ul
              id={listId}
              role="listbox"
              aria-label={t("mentionSuggestions")}
              className="absolute left-2 z-50 mt-1 w-64 overflow-hidden rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-md"
              data-testid="mention-suggestions"
            >
              {suggestions.map((member, index) => (
                <li
                  key={member.id}
                  id={`${listId}-${member.id}`}
                  role="option"
                  aria-selected={index === active}
                  className={cn(
                    "cursor-pointer truncate rounded-sm px-2 py-1.5",
                    index === active && "bg-accent text-accent-foreground",
                  )}
                  // mousedown, so the textarea keeps focus and the caret.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    insert(member);
                  }}
                  onMouseEnter={() => setActive(index)}
                >
                  @{member.displayName}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {org ? t("hintMentions") : t("hint")}
        </p>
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
