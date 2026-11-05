import { z } from "zod";

// design §4.2 organizations.slug and §12 (orgSlug route param).
export const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

export const RESERVED_SLUGS = [
  "api",
  "auth",
  "onboarding",
  "invite",
  "account",
  "login",
  "signup",
  "settings",
  "admin",
  "new",
  "_next",
  "static",
  "public",
  "es",
  "en",
] as const;

export function isValidSlug(value: string): boolean {
  return value.length >= 2 && value.length <= 40 && SLUG_REGEX.test(value);
}

export function isReservedSlug(value: string): boolean {
  return (RESERVED_SLUGS as readonly string[]).includes(value.toLowerCase());
}

/** Suggests a slug from an organization name ("Mi Empresa S.A." → "mi-empresa-s-a"). */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(40)
  .regex(SLUG_REGEX)
  .refine((v) => !isReservedSlug(v), {
    params: { i18nKey: "validation.slug_reserved" },
    message: "This slug is reserved",
  });
