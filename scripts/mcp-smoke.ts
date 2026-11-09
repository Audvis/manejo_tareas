// design §15 step 10 (AC 27–31, SEC-9, MCP-5): end-to-end checks of
// /api/mcp with the official SDK client, plus plain fetch for the 401 and
// 413 cases. Activity attribution is read back with the service-role client.
// Usage (dev server running, token of the Demo org created in Settings →
// API tokens, plus a revoked one):
//   npm run mcp:smoke -- --token <token> --revoked <revoked-token> [--url http://localhost:3000/api/mcp]
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { createClient } from "@supabase/supabase-js";
import { byteaHex, hashApiToken } from "../src/lib/crypto/tokens";
import type { Database } from "../src/lib/supabase/database.types";

const DEMO_ORG_ID = "10000000-0000-4000-8000-000000000001";
const ACME_ORG_ID = "10000000-0000-4000-8000-000000000002";
const OPS_PROJECT_ID = "20000000-0000-4000-8000-000000000001";
const SENTRY_TICKET = "OPS-7";
const MEMBER_EMAIL = "ana@demo.local";

const EXPECTED_TOOLS = [
  "list_projects",
  "list_statuses",
  "list_members",
  "search_tickets",
  "get_ticket",
  "get_error_event",
  "create_ticket",
  "update_ticket",
  "transition_ticket",
  "assign_ticket",
  "add_comment",
];

function loadEnvFile(): void {
  const file = resolve(import.meta.dirname, "..", ".env.local");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (match && process.env[match[1]!] === undefined) {
      process.env[match[1]!] = match[2]!.replace(/^["']|["']$/g, "");
    }
  }
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) {
    console.log(`  PASS  ${name}`);
  } else {
    failures++;
    console.log(
      `  FAIL  ${name}${detail === undefined ? "" : ` -> ${JSON.stringify(detail)}`}`,
    );
  }
}

type ToolError = { code: string; message: string; details?: unknown };

function textOf(result: CallToolResult): string {
  const first = result.content[0];
  return first && first.type === "text" ? first.text : "";
}

function toolError(result: CallToolResult): ToolError | null {
  if (!result.isError) return null;
  try {
    return (JSON.parse(textOf(result)) as { error: ToolError }).error;
  } catch {
    return null;
  }
}

async function main() {
  loadEnvFile();
  const token = arg("token");
  const revoked = arg("revoked");
  const url = arg("url") ?? "http://localhost:3000/api/mcp";
  if (!token || !revoked) {
    throw new Error(
      "Usage: npm run mcp:smoke -- --token <token> --revoked <revoked-token>",
    );
  }
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required (.env.local)",
    );
  }
  const admin = createClient<Database>(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: tokenRow, error: tokenError } = await admin
    .from("api_tokens")
    .select("id, organization_id, revoked_at")
    .eq("token_hash", byteaHex(hashApiToken(token)))
    .maybeSingle();
  if (tokenError || !tokenRow) {
    throw new Error(`--token not found in api_tokens (${tokenError?.message})`);
  }
  const tokenId = tokenRow.id;

  console.log(`MCP smoke against ${url}`);

  // ---------------------------------------------------------------- 401 trio
  console.log("\nAuthentication (AC 28, MCP-2)");
  const initialize = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "mcp-smoke", version: "1.0.0" },
    },
  });
  const post = (authorization?: string, body: BodyInit = initialize) =>
    fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(authorization ? { Authorization: authorization } : {}),
      },
      body,
    });
  const unknownToken = `mt_Zz9Yy8Xx_${"A".repeat(43)}`;
  const denied = await Promise.all([
    post(),
    post(`Bearer ${unknownToken}`),
    post(`Bearer ${revoked}`),
    post("Bearer not-a-token"),
  ]);
  const bodies = await Promise.all(denied.map((r) => r.text()));
  check(
    "missing, wrong, revoked and malformed tokens → 401",
    denied.every((r) => r.status === 401),
    denied.map((r) => r.status),
  );
  check(
    "the four 401 bodies are byte-identical",
    bodies.every((b) => b === bodies[0]),
    bodies,
  );
  check(
    "401 carries WWW-Authenticate: Bearer",
    denied.every((r) =>
      (r.headers.get("www-authenticate") ?? "").startsWith("Bearer "),
    ),
  );

  // ---------------------------------------------------------------- 413
  console.log("\nBody limit (SEC-9)");
  const big = `{"jsonrpc":"2.0","id":1,"method":"ping","params":{"pad":"${"x".repeat(2 * 1024 * 1024)}"}}`;
  const tooLarge = await post(`Bearer ${token}`, big);
  const tooLargeBody = await tooLarge.text();
  check("2 MiB body with Content-Length → 413", tooLarge.status === 413, {
    status: tooLarge.status,
  });
  check(
    "413 body is the JSON-RPC error",
    tooLargeBody.includes("Request body too large"),
    tooLargeBody.slice(0, 200),
  );
  const unauthLarge = await post(undefined, big);
  await unauthLarge.text();
  check(
    "2 MiB body without a token → 413 (limit before auth)",
    unauthLarge.status === 413,
    unauthLarge.status,
  );
  const encoder = new TextEncoder();
  const chunk = encoder.encode("x".repeat(256 * 1024));
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= 8) return controller.close();
      sent++;
      controller.enqueue(chunk);
    },
  });
  const chunked = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: stream,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
  await chunked.text();
  check(
    "2 MiB chunked body (no Content-Length) → 413",
    chunked.status === 413,
    chunked.status,
  );

  // ---------------------------------------------------------------- SDK client
  const client = new Client({ name: "mcp-smoke", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  const call = async (name: string, args: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: args })) as CallToolResult;
  const data = <T>(result: CallToolResult) => result.structuredContent as T;

  console.log("\nTools (AC 27)");
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  check(
    "all §7.3 tools are listed",
    EXPECTED_TOOLS.every((n) => names.includes(n)),
    names,
  );
  check(
    "every tool declares inputSchema and outputSchema",
    tools.every((t) => t.inputSchema && t.outputSchema),
  );

  console.log("\nRead tools");
  const projects = await call("list_projects", {});
  const projectKeys = data<{ projects: { key: string }[] }>(
    projects,
  ).projects.map((p) => p.key);
  check(
    "list_projects returns the Demo projects only",
    projectKeys.includes("OPS") && !projectKeys.includes("CORE"),
    projectKeys,
  );
  const statuses = await call("list_statuses", { projectKey: "ops" });
  const statusKeys = data<{ statuses: { key: string }[] }>(
    statuses,
  ).statuses.map((s) => s.key);
  check(
    "list_statuses OPS (lowercase key accepted)",
    !statuses.isError && statusKeys.includes("in_progress"),
    statusKeys,
  );
  const members = await call("list_members", {});
  const memberEmails = data<{ members: { email: string }[] }>(
    members,
  ).members.map((m) => m.email);
  check(
    "list_members returns Demo members only",
    memberEmails.includes(MEMBER_EMAIL) &&
      !memberEmails.includes("owner@acme.local"),
    memberEmails,
  );
  const search = await call("search_tickets", {
    projectKey: "OPS",
    source: ["sentry"],
    limit: 5,
  });
  const found = data<{ tickets: { key: string }[]; total: number }>(search);
  check(
    "search_tickets source=sentry finds OPS-7",
    found.tickets.some((t) => t.key === SENTRY_TICKET),
    found,
  );

  // ---------------------------------------------------------------- AC 30
  console.log("\nError context (AC 30)");
  const sentry = await call("get_ticket", {
    ticket: SENTRY_TICKET.toLowerCase(),
    includeRaw: true,
  });
  type Group = {
    groupId: string;
    environment: string | null;
    release: string | null;
    occurrenceCount: number;
    sourceUrl: string | null;
    latestEvent: {
      stackFrames: unknown[];
      breadcrumbs: unknown[];
      tags: Record<string, unknown>;
      request: Record<string, unknown> | null;
      user: Record<string, unknown> | null;
      raw?: unknown;
    } | null;
  };
  const group = data<{ errors: Group[] }>(sentry)?.errors?.[0];
  const event = group?.latestEvent;
  check("get_ticket OPS-7 succeeds", !sentry.isError, textOf(sentry));
  check("stack trace", (event?.stackFrames.length ?? 0) > 0);
  check("breadcrumbs", (event?.breadcrumbs.length ?? 0) > 0);
  check("tags", Object.keys(event?.tags ?? {}).length > 0);
  check("request", event?.request != null);
  check("user", event?.user != null);
  check("release", Boolean(group?.release), group?.release);
  check("environment", Boolean(group?.environment), group?.environment);
  check("occurrence count", (group?.occurrenceCount ?? 0) >= 1);
  check("source URL", Boolean(group?.sourceUrl), group?.sourceUrl);
  check("includeRaw returns the raw payload", event?.raw != null);
  const headers = JSON.stringify(event?.request?.headers ?? {});
  check(
    "sensitive request headers are masked",
    !/Bearer|session=/i.test(headers),
    headers,
  );
  const errorEvent = await call("get_error_event", { ticket: SENTRY_TICKET });
  const ee = data<{ group: { groupId: string }; events: unknown[] }>(
    errorEvent,
  );
  check(
    "get_error_event by ticket returns the group and events",
    !errorEvent.isError &&
      ee.group.groupId === group?.groupId &&
      ee.events.length > 0,
    textOf(errorEvent).slice(0, 300),
  );

  // ---------------------------------------------------------------- AC 29
  console.log("\nWrites and attribution (AC 29, MCP-5)");
  const created = await call("create_ticket", {
    projectKey: "OPS",
    type: "bug",
    title: `MCP smoke ${new Date().toISOString()}`,
    description: "Created by `npm run mcp:smoke`.",
    priority: "high",
    labels: ["mcp-smoke"],
  });
  type Summary = {
    id: string;
    key: string;
    source: string;
    status: string;
    labels: string[];
    title: string;
    reporter: { id: string; kind: string } | null;
    assignee: { email: string | null } | null;
  };
  const ticket = data<{ ticket: Summary }>(created)?.ticket;
  check(
    "create_ticket succeeds",
    !created.isError && !!ticket,
    textOf(created),
  );
  if (!ticket) throw new Error("cannot continue without the created ticket");
  check("source = mcp", ticket.source === "mcp", ticket.source);
  check(
    "reporter is the token principal",
    ticket.reporter?.id === tokenId && ticket.reporter?.kind === "api_token",
    ticket.reporter,
  );

  const activity = async (kind: string, field?: string) => {
    let query = admin
      .from("activity")
      .select("actor_id, actor_kind, field")
      .eq("ticket_id", ticket.id)
      .eq("kind", kind as never);
    if (field) query = query.eq("field", field);
    const { data: rows } = await query;
    return rows ?? [];
  };
  const byToken = (rows: { actor_id: string | null; actor_kind: string }[]) =>
    rows.length > 0 &&
    rows.every((r) => r.actor_id === tokenId && r.actor_kind === "api_token");

  check(
    "ticket_created activity actor = token (api_token)",
    byToken(await activity("ticket_created")),
  );

  const bogus = await call("transition_ticket", {
    ticket: ticket.key,
    status: "bogus",
  });
  const bogusError = toolError(bogus);
  check(
    "transition to bogus → isError status_not_in_project",
    bogus.isError === true && bogusError?.code === "status_not_in_project",
    textOf(bogus),
  );
  check(
    "details.validStatuses lists the project statuses",
    Array.isArray(
      (bogusError?.details as { validStatuses?: unknown })?.validStatuses,
    ) &&
      (
        bogusError?.details as { validStatuses: string[] }
      ).validStatuses.includes("done"),
  );

  const moved = await call("transition_ticket", {
    ticket: ticket.key,
    status: "in_progress",
  });
  const move = data<{ ticket: Summary; from: string; to: string }>(moved);
  check(
    "transition_ticket to in_progress",
    !moved.isError &&
      move.ticket.status === "in_progress" &&
      move.from === "todo",
    textOf(moved),
  );
  const { data: column } = await admin
    .from("tickets")
    .select("id, rank, status_id, project_statuses!inner(key)")
    .eq("project_id", OPS_PROJECT_ID)
    .eq("project_statuses.key", "in_progress");
  const mine = column?.find((c) => c.id === ticket.id);
  const others = (column ?? []).filter((c) => c.id !== ticket.id);
  check(
    "the moved ticket sorts last in the target column",
    !!mine && others.every((o) => o.rank < mine.rank),
    {
      mine: mine?.rank,
      max: others
        .map((o) => o.rank)
        .sort()
        .at(-1),
    },
  );
  check(
    "status change activity actor = token",
    byToken(await activity("field_changed", "status")),
  );

  const updated = await call("update_ticket", {
    ticket: ticket.id,
    title: `${ticket.title} (updated)`,
    priority: "highest",
    labels: ["mcp-smoke", "agent"],
  });
  const upd = data<{ ticket: Summary; changed: string[] }>(updated);
  check(
    "update_ticket changes title, priority and labels",
    !updated.isError &&
      ["title", "priority", "labels"].every((f) => upd.changed.includes(f)) &&
      upd.ticket.labels.includes("agent"),
    textOf(updated).slice(0, 300),
  );
  check(
    "update_ticket activity actor = token",
    byToken(await activity("field_changed", "title")) &&
      byToken(await activity("field_changed", "priority")),
  );
  check(
    "label_added activity actor = token (set_ticket_labels as service_role)",
    byToken(await activity("label_added")),
  );

  const assigned = await call("assign_ticket", {
    ticket: ticket.key,
    assignee: MEMBER_EMAIL,
  });
  check(
    "assign_ticket by email",
    !assigned.isError &&
      data<{ ticket: Summary }>(assigned).ticket.assignee?.email ===
        MEMBER_EMAIL,
    textOf(assigned).slice(0, 300),
  );
  check(
    "assign_ticket activity actor = token",
    byToken(await activity("field_changed", "assignee")),
  );
  const notMember = await call("assign_ticket", {
    ticket: ticket.key,
    assignee: "owner@acme.local",
  });
  check(
    "assign_ticket to a non-member → assignee_not_member",
    toolError(notMember)?.code === "assignee_not_member",
    textOf(notMember),
  );

  const comment = await call("add_comment", {
    ticket: ticket.key,
    body: "Comment from the **MCP smoke test**.",
  });
  check("add_comment succeeds", !comment.isError, textOf(comment));
  const commentActivity = await activity("comment_added");
  check(
    "comment_added activity actor_id = token, actor_kind = api_token",
    byToken(commentActivity),
    commentActivity,
  );

  // ---------------------------------------------------------------- AC 28
  console.log("\nTwo-org isolation (AC 28)");
  const { data: acmeTicket } = await admin
    .from("tickets")
    .select("id, key")
    .eq("organization_id", ACME_ORG_ID)
    .limit(1)
    .single();
  if (!acmeTicket) throw new Error("no Acme ticket in the seed");
  const crossReads = await Promise.all([
    call("get_ticket", { ticket: acmeTicket.key }),
    call("get_ticket", { ticket: acmeTicket.id }),
    call("update_ticket", { ticket: acmeTicket.key, title: "hijacked" }),
    call("transition_ticket", { ticket: acmeTicket.key, status: "done" }),
    call("add_comment", { ticket: acmeTicket.key, body: "hijacked" }),
    call("list_statuses", { projectKey: "CORE" }),
  ]);
  check(
    `Acme ticket ${acmeTicket.key} is not_found for read and write tools`,
    crossReads
      .slice(0, 5)
      .every((r) => r.isError && toolError(r)?.code === "not_found"),
    crossReads.map((r) => toolError(r)?.code),
  );
  check(
    "Acme project CORE → project_not_found",
    toolError(crossReads[5]!)?.code === "project_not_found",
  );
  const { data: acmeAfter } = await admin
    .from("tickets")
    .select("title")
    .eq("id", acmeTicket.id)
    .single();
  check("Acme ticket unchanged", acmeAfter?.title !== "hijacked");
  check(
    `token belongs to Demo`,
    tokenRow.organization_id === DEMO_ORG_ID,
    tokenRow.organization_id,
  );

  // ---------------------------------------------------------------- AC 31
  console.log("\nInvalid inputs are tool errors (AC 31, MCP-3)");
  const invalid: [string, Record<string, unknown>, string][] = [
    ["create_ticket", { projectKey: "OPS", title: "" }, "title"],
    ["search_tickets", { limit: 500 }, "limit"],
    ["get_ticket", { ticket: "OPS-7", commentsLimit: 0 }, "commentsLimit"],
    ["update_ticket", { ticket: "OPS-7" }, "title"],
    ["get_error_event", { eventId: "not-a-uuid" }, "eventId"],
    [
      "create_ticket",
      { projectKey: "OPS", title: "x", priority: "urgent" },
      "priority",
    ],
  ];
  for (const [name, args, path] of invalid) {
    let result: CallToolResult | null = null;
    let thrown: unknown = null;
    try {
      result = await call(name, args);
    } catch (error) {
      thrown = error;
    }
    const text = result ? textOf(result) : String(thrown);
    check(
      `${name} ${JSON.stringify(args)} → isError mentioning "${path}"`,
      result?.isError === true &&
        text.includes(path) &&
        !text.includes("validation."),
      text.slice(0, 300),
    );
  }
  const unknownTicket = await call("get_ticket", { ticket: "OPS-999999" });
  check(
    "unknown ticket → not_found with an English message",
    toolError(unknownTicket)?.code === "not_found" &&
      /not found/i.test(toolError(unknownTicket)?.message ?? ""),
    textOf(unknownTicket),
  );

  await client.close();

  console.log(
    `\n${failures === 0 ? "MCP smoke passed" : `MCP smoke FAILED: ${failures} check(s)`}`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
