import "server-only";
import { createTranslator } from "next-intl";
import type { NormalizedError } from "@/lib/errors/normalized";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import type { IngestIntegration } from "./adapters/types";

// design §8.12: the Markdown description of machine-created tickets, in the
// org's default_locale. Works outside a request (createTranslator).

const MESSAGES = { es, en } as const;
type Locale = keyof typeof MESSAGES;
const MAX_FRAMES = 10;

// Payload values in table cells are escaped so they cannot form images,
// links, emphasis, HTML or extra columns (review fix #9).
function cell(value: string): string {
  return value.replace(/[\\`*_[\]<>!|~]/g, "\\$&").replace(/\r?\n/g, " ");
}

// Raw payload values (environment, release, service) go in an inline code
// span, so GFM autolink literals (https://…, www.…, a@b.c) stay inert text.
// `|` is still escaped because GFM splits table cells before code spans.
function codeCell(value: string): string {
  const text = value.replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
  const longest = Math.max(
    0,
    ...Array.from(text.matchAll(/`+/g), (m) => m[0].length),
  );
  const ticks = "`".repeat(longest + 1);
  const pad = /^`|`$/.test(text) ? " " : "";
  return `${ticks}${pad}${text}${pad}${ticks}`;
}

function fence(text: string): string {
  const longest = Math.max(
    2,
    ...Array.from(text.matchAll(/`+/g), (m) => m[0].length),
  );
  const ticks = "`".repeat(longest + 1);
  return `${ticks}\n${text}\n${ticks}`;
}

export function describeTicket(
  event: NormalizedError & { firstSeenCandidate?: Date },
  integration: Pick<IngestIntegration, "name" | "type">,
  locale: string,
  count: number,
): string {
  const loc: Locale = locale in MESSAGES ? (locale as Locale) : "es";
  const tAll = createTranslator({ locale: loc, messages: MESSAGES[loc] });
  const t = createTranslator({
    locale: loc,
    messages: MESSAGES[loc],
    namespace: "ingestion",
  });
  const sourceName = tAll(`tickets.source.${event.source}`);
  const none = t("none");
  const firstSeen = event.firstSeenCandidate ?? event.occurredAt;
  const payload = (value: string | undefined) =>
    value ? codeCell(value) : cell(none);
  // Values are already rendered as Markdown cell content.
  const rows: [string, string][] = [
    [t("fields.source"), cell(sourceName)],
    [t("fields.integration"), cell(integration.name)],
    [t("fields.level"), cell(tAll(`errorsPanel.level.${event.level}`))],
    [t("fields.environment"), payload(event.environment)],
    [t("fields.release"), payload(event.release)],
    [t("fields.service"), payload(event.service)],
    [t("fields.firstSeen"), cell(firstSeen.toISOString())],
    [t("fields.occurrences"), cell(String(count))],
  ];
  if (event.errorType)
    rows.splice(1, 0, [t("fields.errorType"), cell(event.errorType)]);

  const parts = [
    t("summary", { source: sourceName, integration: integration.name }),
    "",
    `| ${t("fields.field")} | ${t("fields.value")} |`,
    "|---|---|",
    ...rows.map(([k, v]) => `| ${cell(k)} | ${v} |`),
    "",
    `### ${t("message")}`,
    "",
    fence(event.message || event.title),
  ];

  const frames = event.stackFrames.slice(0, MAX_FRAMES);
  if (frames.length > 0) {
    const lines = frames.map((f) => {
      const where = [f.filename ?? f.abs_path ?? f.module ?? "?", f.lineno]
        .filter((p) => p !== null && p !== undefined)
        .join(":");
      return `${f.in_app ? "▶" : " "} ${f.function ?? "?"} (${where})`;
    });
    parts.push(
      "",
      `### ${t("stack", { count: frames.length })}`,
      "",
      fence(lines.join("\n")),
    );
  } else if (event.stackRaw) {
    parts.push(
      "",
      `### ${t("details")}`,
      "",
      fence(event.stackRaw.slice(0, 4000)),
    );
  }

  if (event.sourceUrl) {
    parts.push("", `[${t("openSource")}](${event.sourceUrl})`);
  }
  parts.push("", `_${t("footer")}_`);
  return parts.join("\n");
}
