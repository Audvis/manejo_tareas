// A mention is Markdown link text plus a fragment the database recognizes:
// [@Display Name](#mention-<user uuid>). It stays readable as plain Markdown,
// renders as a link-free chip, and private.mentioned_users() parses it.

const UUID =
  "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

export const MENTION_HREF_PREFIX = "#mention-";

const MENTION_RE = new RegExp(
  `\\[@([^\\]\\n]*)\\]\\(#mention-(${UUID})\\)`,
  "g",
);

/** The Markdown for a mention. Brackets and parentheses are dropped from the name. */
export function mentionMarkdown(user: {
  id: string;
  displayName: string;
}): string {
  const name = user.displayName.replace(/[[\]()\n]/g, "").trim() || "?";
  return `[@${name}](${MENTION_HREF_PREFIX}${user.id})`;
}

/** The user id of a mention link href, or null for any other href. */
export function mentionUserId(href: string | undefined): string | null {
  if (!href?.startsWith(MENTION_HREF_PREFIX)) return null;
  const id = href.slice(MENTION_HREF_PREFIX.length);
  return new RegExp(`^${UUID}$`).test(id) ? id : null;
}

/** Ids of the users mentioned in a text, without duplicates. */
export function mentionedUserIds(text: string): string[] {
  return [
    ...new Set([...text.matchAll(MENTION_RE)].map((m) => m[2]!.toLowerCase())),
  ];
}

/**
 * A one-line plain-text excerpt of Markdown: mentions become "@Name", links
 * keep their text, and the usual formatting marks are dropped.
 */
export function plainExcerpt(markdown: string, max = 140): string {
  const text = markdown
    .replace(MENTION_RE, "@$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/[`*_~>#|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/**
 * The "@query" being typed right before the caret, if any: it starts at a line
 * start or after a space and has no spaces beyond the first word pair.
 */
export function mentionQueryAt(
  text: string,
  caret: number,
): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const match =
    /(^|\s)@([\p{L}\p{N}._-]{0,30}(?: [\p{L}\p{N}._-]{0,30})?)$/u.exec(before);
  if (!match) return null;
  return { start: caret - match[2]!.length - 1, query: match[2]! };
}

/** Accent- and case-insensitive match of a member name against a query. */
export function matchesQuery(name: string, query: string): boolean {
  const fold = (s: string) =>
    s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const q = fold(query.trim());
  if (!q) return true;
  return fold(name)
    .split(/\s+/)
    .some((_, i, words) => words.slice(i).join(" ").startsWith(q));
}
