// AC 24 / design §6.3 "Key parity" and "Key completeness".
// Usage: npm run check:i18n. Exits 1 on any mismatch.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ACTIVITY_KINDS,
  APP_ERROR_CODES,
  AUTH_ERROR_CODES,
  DELIVERY_ERROR_CODES,
  DELIVERY_REASON_CODES,
  ENRICHMENT_ERROR_CODES,
  SYSTEM_COMMENT_KINDS,
  VALIDATION_KEYS,
} from "../src/lib/domain/codes";
import {
  ERROR_LEVELS,
  ORG_ROLES,
  STATUS_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_SOURCES,
  TICKET_TYPES,
} from "../src/lib/domain/enums";

type Messages = { [key: string]: string | Messages };

const LOCALES = ["es", "en"] as const;
/** Status keys seeded for every project (§4.3); custom statuses use `name`. */
const DEFAULT_STATUS_KEYS = ["todo", "in_progress", "in_review", "done"];

function load(locale: string): Messages {
  const file = resolve(import.meta.dirname, "..", "messages", `${locale}.json`);
  return JSON.parse(readFileSync(file, "utf8")) as Messages;
}

function flatten(messages: Messages, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(messages)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

/**
 * ICU argument names of a message, including those nested in plural/select
 * branches. Branch bodies are messages themselves, so they are parsed
 * recursively; quoted text ('{literal}') is skipped.
 */
export function icuArguments(message: string): Set<string> {
  const args = new Set<string>();
  let i = 0;

  function skipQuoted() {
    // ICU: '' is a literal quote; '{...}' quotes special characters.
    if (message[i + 1] === "'") {
      i += 2;
      return;
    }
    if (message[i + 1] === "{" || message[i + 1] === "}") {
      i = message.indexOf("'", i + 1);
      i = i === -1 ? message.length : i + 1;
      return;
    }
    i += 1;
  }

  function parseMessage(untilBrace: boolean) {
    while (i < message.length) {
      const ch = message[i];
      if (ch === "'") skipQuoted();
      else if (ch === "{") parseArgument();
      else if (ch === "}") {
        if (untilBrace) return;
        i += 1;
      } else i += 1;
    }
  }

  function readUntil(stops: string): string {
    const start = i;
    while (i < message.length && !stops.includes(message[i]!)) i += 1;
    return message.slice(start, i).trim();
  }

  function parseArgument() {
    i += 1; // {
    const name = readUntil(",}");
    if (name) args.add(name);
    if (message[i] === "}") {
      i += 1;
      return;
    }
    i += 1; // ,
    const type = readUntil(",}");
    if (message[i] === "}") {
      i += 1;
      return;
    }
    i += 1; // ,
    if (["plural", "select", "selectordinal"].includes(type)) {
      // selector {message} pairs until the closing brace.
      while (i < message.length) {
        readUntil("{}");
        if (message[i] === "}") {
          i += 1;
          return;
        }
        i += 1; // {
        parseMessage(true);
        i += 1; // }
      }
    } else {
      // number/date/time style: skip to the matching brace.
      let depth = 1;
      while (i < message.length && depth > 0) {
        if (message[i] === "{") depth += 1;
        if (message[i] === "}") depth -= 1;
        i += 1;
      }
    }
  }

  parseMessage(false);
  return args;
}

const problems: string[] = [];
const flat = Object.fromEntries(
  LOCALES.map((l) => [l, flatten(load(l))]),
) as Record<(typeof LOCALES)[number], Map<string, string>>;

// 1. Identical key sets.
for (const a of LOCALES) {
  for (const b of LOCALES) {
    if (a === b) continue;
    for (const key of flat[a].keys()) {
      if (!flat[b].has(key))
        problems.push(`${key}: present in ${a}.json, missing in ${b}.json`);
    }
  }
}

// 2. Identical ICU argument names per key.
for (const [key, esValue] of flat.es) {
  const enValue = flat.en.get(key);
  if (enValue === undefined) continue;
  const esArgs = [...icuArguments(esValue)].sort().join(",");
  const enArgs = [...icuArguments(enValue)].sort().join(",");
  if (esArgs !== enArgs) {
    problems.push(
      `${key}: ICU arguments differ (es: {${esArgs}}, en: {${enArgs}})`,
    );
  }
  if (esValue.trim() === "" || enValue.trim() === "") {
    problems.push(`${key}: empty message`);
  }
}

// 3. Every closed code list and enum value has its key.
const required: [string, readonly string[]][] = [
  ["errors", APP_ERROR_CODES],
  ["auth.errors", AUTH_ERROR_CODES],
  ["integrations.reason", DELIVERY_REASON_CODES],
  ["integrations.error", DELIVERY_ERROR_CODES],
  ["errorsPanel.enrichment", ENRICHMENT_ERROR_CODES],
  ["comments.system", SYSTEM_COMMENT_KINDS],
  ["activity", ACTIVITY_KINDS],
  ["tickets.type", TICKET_TYPES],
  ["tickets.priority", TICKET_PRIORITIES],
  ["tickets.source", TICKET_SOURCES],
  [
    "tickets.status",
    [...new Set([...STATUS_CATEGORIES, ...DEFAULT_STATUS_KEYS])],
  ],
  ["members.role", ORG_ROLES],
  ["errorsPanel.level", ERROR_LEVELS],
];
const requiredKeys = [
  ...required.flatMap(([ns, values]) => values.map((v) => `${ns}.${v}`)),
  ...VALIDATION_KEYS,
];
for (const locale of LOCALES) {
  for (const key of requiredKeys) {
    if (!flat[locale].has(key))
      problems.push(`${key}: missing in ${locale}.json`);
  }
}

if (problems.length > 0) {
  console.error(`i18n check failed (${problems.length} problems):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(
  `i18n check passed: ${flat.es.size} keys per locale, ${requiredKeys.length} required code/enum keys present in ${LOCALES.join(", ")}.`,
);
