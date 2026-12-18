import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "./Markdown";

const ANA = "00000000-0000-4000-8000-000000000003";

const html = (source: string) =>
  renderToStaticMarkup(createElement(Markdown, { source }));

describe("Markdown mentions", () => {
  it("renders a mention as a chip, not a link", () => {
    const out = html(`hola [@Ana](#mention-${ANA})`);
    expect(out).toContain(`data-mention="${ANA}"`);
    expect(out).toContain("@Ana");
    expect(out).not.toContain("<a");
  });

  it("keeps ordinary links as safe external links", () => {
    const out = html("[docs](https://example.com) [x](javascript:alert(1))");
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain('rel="noopener noreferrer nofollow"');
    expect(out).not.toContain("javascript:");
  });
});
