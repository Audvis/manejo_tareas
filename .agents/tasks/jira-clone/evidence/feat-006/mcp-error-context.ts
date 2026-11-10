// FEAT-006 verification helper: create a throwaway Demo API token directly in
// the local DB (service role), call get_ticket and get_error_event for
// tickets created by ingestion, print the error-context fields, then revoke
// the token. Usage (repo root, dev server running):
//   npx tsx .agents/tasks/jira-clone/evidence/feat-006/mcp-error-context.ts OPS-16 OPS-19 OPS-26 WEB-13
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
      name: "feat-006-verify",
      prefix: generated.prefix,
      token_hash: byteaHex(generated.hash),
      created_by: owner!.id,
    } as never)
    .select("id")
    .single();
  if (error) throw error;

  const client = new Client({ name: "feat-006-verify", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://localhost:3000/api/mcp"), {
      requestInit: { headers: { Authorization: `Bearer ${generated.token}` } },
    }),
  );
  try {
    for (const key of keys) {
      const ticket = json(
        (await client.callTool({
          name: "get_ticket",
          arguments: { ticket: key },
        })) as CallToolResult,
      );
      const t = ticket.ticket as Record<string, unknown> | undefined;
      const errors = (ticket.errors ?? t?.errors ?? []) as Record<
        string,
        unknown
      >[];
      console.log(
        `get_ticket ${key}: status=${String(t?.status ?? ticket.status)} source=${String(t?.source ?? ticket.source)} priority=${String(t?.priority ?? ticket.priority)} errorGroups=${errors.length}`,
      );
      for (const g of errors) {
        console.log(
          `  group fingerprint=${String(g.fingerprint)} service=${String(g.service)} occurrences=${String(g.occurrenceCount)} firstSeen=${String(g.firstSeen)} lastSeen=${String(g.lastSeen)} sourceUrl=${String(g.sourceUrl)}`,
        );
      }
      const ev = json(
        (await client.callTool({
          name: "get_error_event",
          arguments: { ticket: key, includeRaw: true },
        })) as CallToolResult,
      );
      const event = (ev.event ?? (ev.events as unknown[] | undefined)?.[0]) as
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
        `  get_error_event: ${[
          "errorType",
          "level",
          "environment",
          "release",
          "occurredAt",
          "stackFrames",
          "breadcrumbs",
          "tags",
          "request",
          "user",
          "contexts",
          "extra",
          "raw",
          "sourceUrl",
        ]
          .map(present)
          .join(" ")}`,
      );
      if (!event) console.log(`  raw: ${JSON.stringify(ev).slice(0, 600)}`);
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
