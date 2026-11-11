import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Markdown } from "@/components/markdown/Markdown";
import type { NormalizedError } from "@/lib/errors/normalized";

vi.mock("server-only", () => ({}));

const { describeTicket } = await import("./describe");

function event(overrides: Partial<NormalizedError>): NormalizedError {
  return {
    source: "webhook",
    fingerprint: "fp",
    title: "Boom",
    message: "Boom",
    level: "error",
    occurredAt: new Date("2026-01-01T00:00:00Z"),
    stackFrames: [],
    breadcrumbs: [],
    tags: {},
    contexts: {},
    extra: {},
    ...overrides,
  };
}

const integration = { name: "Webhook", type: "generic_webhook" } as const;

function render(e: NormalizedError): string {
  const md = describeTicket(e, integration, "en", 1);
  return renderToStaticMarkup(createElement(Markdown, { source: md }));
}

describe("describeTicket table cells (review round 2 #2)", () => {
  it("renders bare URLs, www hosts and emails in payload values as inert text", () => {
    const html = render(
      event({
        environment: "https://evil.example/login",
        release: "www.evil.example",
        service: "ops@evil.example",
      }),
    );
    expect(html).not.toContain("<a");
    expect(html).toContain("<code>https://evil.example/login</code>");
    expect(html).toContain("<code>www.evil.example</code>");
    expect(html).toContain("<code>ops@evil.example</code>");
  });

  it("keeps pipes and backticks inside one cell", () => {
    const md = describeTicket(
      event({ environment: "a|b", release: "x`y", service: "`z`" }),
      integration,
      "en",
      1,
    );
    const html = renderToStaticMarkup(createElement(Markdown, { source: md }));
    expect(html).toContain("<code>a|b</code>");
    expect(html).toContain("<code>x`y</code>");
    expect(html).toContain("<code>`z`</code>");
    for (const line of md.split("\n").filter((l) => l.startsWith("| "))) {
      expect(line.replace(/\\\|/g, "").split("|")).toHaveLength(4);
    }
  });

  it("shows the translated placeholder, not code, for missing values", () => {
    const table = /<table>.*<\/table>/s.exec(render(event({})))?.[0];
    expect(table).toContain("<td>Environment</td><td>—</td>");
    expect(table).not.toContain("<code>");
  });
});
