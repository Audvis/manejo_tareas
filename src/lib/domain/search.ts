// design §10 List: free-text search over tickets.search_vector, which is
// built with to_tsvector('simple', unaccent(key || title || description)).

const MAX_TERMS = 10;

/**
 * Prefix tsquery for `textSearch(..., { config: "simple" })`: strips
 * diacritics and non-alphanumerics, splits words, joins `w:*` with `&`.
 * Returns "" when nothing searchable is left.
 */
export function toPrefixTsQuery(q: string): string {
  const words = q
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .slice(0, MAX_TERMS);
  return words.map((w) => `${w}:*`).join(" & ");
}
