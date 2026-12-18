import { describe, expect, it } from "vitest";
import {
  matchesQuery,
  mentionedUserIds,
  mentionMarkdown,
  mentionQueryAt,
  mentionUserId,
  plainExcerpt,
} from "./mentions";

const ANA = "00000000-0000-4000-8000-000000000003";

describe("mentions", () => {
  it("writes a mention the database can parse", () => {
    const md = mentionMarkdown({ id: ANA, displayName: "Ana [QA] (ops)" });
    expect(md).toBe(`[@Ana QA ops](#mention-${ANA})`);
    expect(mentionedUserIds(`hola ${md} y ${md}`)).toEqual([ANA]);
  });

  it("recognizes only mention hrefs", () => {
    expect(mentionUserId(`#mention-${ANA}`)).toBe(ANA);
    expect(mentionUserId("#mention-nope")).toBeNull();
    expect(mentionUserId("https://example.com")).toBeNull();
    expect(mentionUserId(undefined)).toBeNull();
  });

  it("makes plain excerpts", () => {
    expect(
      plainExcerpt(
        `**Ojo** [@Ana](#mention-${ANA}): ver [docs](https://x.dev)\n\n\`npm i\``,
      ),
    ).toBe("Ojo @Ana: ver docs npm i");
    expect(plainExcerpt("a".repeat(200), 10)).toBe("aaaaaaaaa…");
  });

  it("finds the @query before the caret", () => {
    expect(mentionQueryAt("hola @an", 8)).toEqual({ start: 5, query: "an" });
    expect(mentionQueryAt("@", 1)).toEqual({ start: 0, query: "" });
    expect(mentionQueryAt("hola @ana gar", 13)).toEqual({
      start: 5,
      query: "ana gar",
    });
    expect(mentionQueryAt("correo a@b", 10)).toBeNull();
    expect(mentionQueryAt("hola @ana", 4)).toBeNull();
  });

  it("matches names without accents or case", () => {
    expect(matchesQuery("Andrés Admin", "andres")).toBe(true);
    expect(matchesQuery("Andrés Admin", "adm")).toBe(true);
    expect(matchesQuery("Andrés Admin", "res")).toBe(false);
    expect(matchesQuery("Ana", "")).toBe(true);
  });
});
