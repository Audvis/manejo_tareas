import { z } from "zod";

// design §4.3 projects.key and §12 (projectKey route param).
export const PROJECT_KEY_REGEX = /^[A-Z][A-Z0-9]{1,9}$/;

/** Uppercases and validates a route param; null when invalid (→ notFound). */
export function parseProjectKey(value: string): string | null {
  const key = decodeURIComponent(value).toUpperCase();
  return PROJECT_KEY_REGEX.test(key) ? key : null;
}

/** `ops` is submitted as `OPS`, so it hits the per-org unique key (AC 10). */
export const projectKeySchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(2)
  .max(10)
  .regex(PROJECT_KEY_REGEX);

/** Suggests a key from a project name ("Sitio web" → "SW", "Operaciones" → "OPE"). */
export function suggestProjectKey(name: string): string {
  const words = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) return "";
  const raw =
    words.length > 1
      ? words.map((w) => w[0]).join("")
      : (words[0] ?? "").slice(0, 3);
  const key = raw.replace(/^[0-9]+/, "").slice(0, 10);
  return key.length >= 2 ? key : "";
}
