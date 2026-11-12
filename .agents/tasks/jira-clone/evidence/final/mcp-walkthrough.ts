// Final gate item 6: list tools, create, search, comment, and the error
// context of tickets created by ingestion in this run. Uses a throwaway Demo
// token inserted with the service role, revoked at the end. Usage (repo root,
// dev server running):
//   npx tsx .agents/tasks/jira-clone/evidence/final/mcp-walkthrough.ts OPS-14 OPS-15 OPS-17 WEB-13
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { createClient } from "@supabase/supabase-js";
import { byteaHex, generateApiToken } from "../../../../../src/lib/crypto/tokens";

const ROOT = resolve(import.meta.dirname, "../../../../..");
const DEMO_ORG_ID = "10000000-0000-4000-8000-000000000001";

function env(name: string): string {
  const line = readFileSync(resolve(ROOT, ".env.local"), "utf8")
    .split(/\r?\n/)
    .find((l) => l.startsWith(`${name}=`));
  return (line ?? "").slice(name.length + 1).replace(/^["']|["']$/g, "");
}

function json(result: CallToolResult): Record<string, unknown> {
  const text = result.content.find((c) => c.type === "text");
  return JSON.parse(text && "text" in text ? text.text : "{}");
}

async function main() {
  const keys = process.argv.slice(2);
  const admin = createClient(
    env("NEXT_PUBLIC_SUPABASE_URL"),
    env("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false } },
  );
  const { data: owner } = await admin
    .from("profiles")
    .select("id")
    .eq("email", "owner@demo.local")
    .single();
  const generated = generateApiToken();
  const { data: row, error } = await admin
    .from("api_tokens")
    .insert({
      organization_id: DEMO_ORG_ID,
      name: "final-gate",
      prefix: generated.prefix,
      token_hash: byteaHex(generated.hash),
      created_by: owner!.id,
    } as never)
    .select("id")
    .single();
  if (error) throw error;

  const client = new Client({ name: "final-gate", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://localhost:3000/api/mcp"), {
      requestInit: { headers: { Authorization: `Bearer ${generated.token}` } },
    }),
  );
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
    return { isError: Boolean(res.isError), body: json(res) };
  };
  try {
    const tools = await client.listTools();
    console.log(`tools/list: ${tools.tools.length} tools: ${tools.tools.map((t) => t.name).join(", ")}`);

    const created = await call("create_ticket", {
      projectKey: "OPS",
      title: "Final gate: ticket created over MCP",
      type: "task",
      priority: "medium",
      description: "Created by the final validation gate.",
    });
    const ct = (created.body.ticket ?? created.body) as Record<string, unknown>;
    console.log(`create_ticket: isError=${created.isError} key=${String(ct.key)} source=${String(ct.source)} status=${String(ct.status)}`);

    const search = await call("search_tickets", { text: "Final gate", projectKey: "OPS" });
    const items = (search.body.tickets ?? search.body.items ?? []) as Record<string, unknown>[];
    console.log(`search_tickets "Final gate": isError=${search.isError} results=${items.map((i) => String(i.key)).join(",")}`);

    const comment = await call("add_comment", { ticket: String(ct.key), body: "Comment from the final gate (MCP)." });
    console.log(`add_comment ${String(ct.key)}: isError=${comment.isError} ${JSON.stringify(comment.body).slice(0, 200)}`);

    for (const key of keys) {
      const ticket = await call("get_ticket", { ticket: key });
      const t = (ticket.body.ticket ?? ticket.body) as Record<string, unknown>;
      const errors = (ticket.body.errors ?? t.errors ?? []) as Record<string, unknown>[];
      console.log(`get_ticket ${key}: isError=${ticket.isError} status=${String(t.status)} source=${String(t.source)} errorGroups=${errors.length}`);
      for (const g of errors) {
        console.log(`  group fingerprint=${String(g.fingerprint).slice(0, 50)} occurrences=${String(g.occurrenceCount)} sourceUrl=${String(g.sourceUrl)}`);
      }
      const ev = await call("get_error_event", { ticket: key, includeRaw: true });
      const event = (ev.body.event ?? (ev.body.events as unknown[] | undefined)?.[0]) as
        | Record<string, unknown>
        | undefined;
      const present = (k: string) => {
        const v = event?.[k];
        if (v === null || v === undefined) return `${k}=-`;
        if (Array.isArray(v)) return `${k}[${v.length}]`;
        if (typeof v === "object") return `${k}{${Object.keys(v).length}}`;
        return `${k}=${String(v).slice(0, 40)}`;
      };
      console.log(
        `  get_error_event: isError=${ev.isError} ${["errorType", "level", "environment", "release", "occurredAt", "stackFrames", "breadcrumbs", "tags", "request", "user", "raw"].map(present).join(" ")}`,
      );
    }
  } finally {
    await client.close();
    await admin
      .from("api_tokens")
      .update({ revoked_at: new Date().toISOString() } as never)
      .eq("id", row!.id);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
