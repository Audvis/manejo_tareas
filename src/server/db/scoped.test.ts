import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    throw new Error("the admin client must not be created in tests");
  },
}));

const { scopedDb } = await import("./scoped");

const ORG = "10000000-0000-4000-8000-000000000001";

type Call = { table?: string; op: string; args: unknown[] };

function mockClient() {
  const calls: Call[] = [];
  const builder = (table: string) => {
    const chain =
      (op: string) =>
      (...args: unknown[]) => {
        calls.push({ table, op, args });
        return {
          eq: (...eqArgs: unknown[]) => {
            calls.push({ table, op: "eq", args: eqArgs });
            return "query";
          },
        };
      };
    return {
      select: chain("select"),
      update: chain("update"),
      delete: chain("delete"),
      insert: (...args: unknown[]) => {
        calls.push({ table, op: "insert", args });
        return "query";
      },
      upsert: (...args: unknown[]) => {
        calls.push({ table, op: "upsert", args });
        return "query";
      },
    };
  };
  const client = {
    from: (table: string) => builder(table),
    rpc: (...args: unknown[]) => {
      calls.push({ op: "rpc", args });
      return "rpc";
    },
  };
  return { client: client as never, calls };
}

describe("scopedDb", () => {
  it("filters reads, updates and deletes by organization_id", () => {
    const { client, calls } = mockClient();
    const db = scopedDb(ORG, { client }) as unknown as {
      from: (t: string) => Record<string, (...a: unknown[]) => unknown>;
    };
    db.from("comments").select!("id");
    db.from("comments").update!({ body: "x" });
    db.from("comments").delete!();
    const eqs = calls.filter((c) => c.op === "eq");
    expect(eqs).toHaveLength(3);
    for (const eq of eqs) expect(eq.args).toEqual(["organization_id", ORG]);
  });

  it("filters organizations by id", () => {
    const { client, calls } = mockClient();
    const db = scopedDb(ORG, { client }) as unknown as {
      from: (t: string) => Record<string, (...a: unknown[]) => unknown>;
    };
    db.from("organizations").select!("id, name");
    expect(calls.at(-1)).toMatchObject({ op: "eq", args: ["id", ORG] });
  });

  it("forces organization_id on inserts and upserts", () => {
    const { client, calls } = mockClient();
    const db = scopedDb(ORG, { client }) as unknown as {
      from: (t: string) => Record<string, (...a: unknown[]) => unknown>;
    };
    db.from("comments").insert!({ body: "a", organization_id: "other-org" });
    db.from("labels").upsert!([{ name: "a" }, { name: "b" }], {
      onConflict: "x",
    });
    expect(calls[0]!.args[0]).toEqual({ body: "a", organization_id: ORG });
    expect(calls[1]!.args).toEqual([
      [
        { name: "a", organization_id: ORG },
        { name: "b", organization_id: ORG },
      ],
      { onConflict: "x" },
    ]);
  });

  it("refuses writes to organizations", () => {
    const { client } = mockClient();
    const db = scopedDb(ORG, { client }) as unknown as {
      from: (t: string) => Record<string, (...a: unknown[]) => unknown>;
    };
    expect(() => db.from("organizations").insert!({ name: "x" })).toThrow(
      "scoped_write_not_allowed",
    );
  });

  it("rejects tables outside the allow-list", () => {
    const { client } = mockClient();
    const db = scopedDb(ORG, { client }) as unknown as {
      from: (t: string) => unknown;
    };
    for (const table of ["profiles", "integration_secrets", "principals"]) {
      expect(() => db.from(table)).toThrow("scoped_table_not_allowed");
    }
  });

  it("exposes only select on tickets and ticket_cards", () => {
    const { client } = mockClient();
    const db = scopedDb(ORG, { client }) as unknown as {
      from: (t: string) => Record<string, unknown>;
    };
    for (const table of ["tickets", "ticket_cards"]) {
      expect(Object.keys(db.from(table))).toEqual(["select"]);
    }
  });

  it("passes p_org_id to every RPC, overriding the caller's value", () => {
    const { client, calls } = mockClient();
    const db = scopedDb(ORG, { client }) as unknown as {
      rpc: (fn: string, args?: Record<string, unknown>) => unknown;
    };
    db.rpc("move_ticket", { p_ticket_id: "t1", p_org_id: "other-org" });
    db.rpc("touch_something");
    expect(calls[0]!.args.slice(0, 2)).toEqual([
      "move_ticket",
      { p_ticket_id: "t1", p_org_id: ORG },
    ]);
    expect(calls[1]!.args.slice(0, 2)).toEqual([
      "touch_something",
      { p_org_id: ORG },
    ]);
  });
});
