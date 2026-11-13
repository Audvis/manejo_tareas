// Feature: subtasks, MCP evidence. Inserts a throwaway active token and a
// revoked one for the Demo org with the service role, runs the full
// `npm run mcp:smoke` with them (tokens redacted from the output), then the
// subtask walkthrough and negative cases, and revokes the active token.
// Usage (repo root, dev server running):
//   npx tsx .agents/tasks/jira-clone/evidence/subtasks/mcp-subtasks.ts
import { spawnSync } from "node:child_process";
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

let failures = 0;
function check(name: string, ok: boolean, detail = ""): void {
  if (!ok) failures++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` :: ${detail}` : ""}`);
}

async function main() {
  const admin = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  });
  const { data: owner } = await admin.from("profiles").select("id").eq("email", "owner@demo.local").single();
  const insert = async (name: string, revoked: boolean) => {
    const generated = generateApiToken();
    const { data, error } = await admin
      .from("api_tokens")
      .insert({
        organization_id: DEMO_ORG_ID,
        name,
        prefix: generated.prefix,
        token_hash: byteaHex(generated.hash),
        created_by: owner!.id,
        revoked_at: revoked ? new Date().toISOString() : null,
      } as never)
      .select("id")
      .single();
    if (error) throw error;
    return { id: (data as { id: string }).id, token: generated.token };
  };
  const active = await insert("subtasks-gate", false);
  const revoked = await insert("subtasks-gate-revoked", true);

  try {
    console.log("== npm run mcp:smoke (full) ==");
    const smoke = spawnSync(
      "npm",
      ["run", "mcp:smoke", "--", "--token", active.token, "--revoked", revoked.token],
      { cwd: ROOT, encoding: "utf8", shell: true },
    );
    const redact = (s: string) =>
      s.replaceAll(active.token, "<token>").replaceAll(revoked.token, "<revoked-token>");
    console.log(redact(smoke.stdout ?? ""));
    if (smoke.stderr?.trim()) console.log(redact(smoke.stderr));
    check("mcp:smoke exit code 0", smoke.status === 0, `status=${smoke.status}`);

    console.log("== subtasks walkthrough ==");
    const client = new Client({ name: "subtasks-gate", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("http://localhost:3000/api/mcp"), {
        requestInit: { headers: { Authorization: `Bearer ${active.token}` } },
      }),
    );
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
      return { isError: Boolean(res.isError), body: json(res) };
    };
    const errCode = (r: { body: Record<string, unknown> }) =>
      String((r.body.error as { code?: string } | undefined)?.code);

    try {
      const tools = await client.listTools();
      const desc = (n: string) => JSON.stringify(tools.tools.find((t) => t.name === n) ?? {});
      check("create_ticket schema lists type subtask", desc("create_ticket").includes('"subtask"'));
      check("search_tickets schema lists type subtask", desc("search_tickets").includes('"subtask"'));
      check("get_ticket output has parent and subtasks", desc("get_ticket").includes('"subtasks"') && desc("get_ticket").includes('"parent"'));
      check("transition_ticket output has openSubtasks", desc("transition_ticket").includes('"openSubtasks"'));

      // Epic -> story -> subtask chain for the breadcrumb.
      const epic = await call("create_ticket", { projectKey: "OPS", type: "epic", title: "Subtasks gate: epic" });
      const epicKey = String((epic.body.ticket as Record<string, unknown>).key);
      const story = await call("create_ticket", {
        projectKey: "OPS",
        type: "story",
        title: "Subtasks gate: story with subtasks",
        parent: epicKey,
      });
      const storyT = story.body.ticket as Record<string, unknown>;
      const storyKey = String(storyT.key);
      check("create_ticket story under epic", !story.isError && storyT.parentKey === epicKey, `${storyKey} parentKey=${String(storyT.parentKey)}`);

      const sub = await call("create_ticket", {
        projectKey: "OPS",
        type: "subtask",
        title: "Subtasks gate: subtask via MCP (key)",
        parent: storyKey,
      });
      const subT = sub.body.ticket as Record<string, unknown>;
      check("create_ticket type=subtask with parent key", !sub.isError && subT.type === "subtask" && subT.parentKey === storyKey, `${String(subT.key)} type=${String(subT.type)} parentKey=${String(subT.parentKey)}`);

      const sub2 = await call("create_ticket", {
        projectKey: "OPS",
        type: "subtask",
        title: "Subtasks gate: subtask via MCP (id)",
        parent: String(storyT.id),
      });
      const sub2T = sub2.body.ticket as Record<string, unknown>;
      check("create_ticket type=subtask with parent id", !sub2.isError && sub2T.parentKey === storyKey, `${String(sub2T.key)} parentKey=${String(sub2T.parentKey)}`);

      const got = await call("get_ticket", { ticket: storyKey });
      const subs = (got.body.subtasks ?? []) as Record<string, unknown>[];
      const parent = got.body.parent as Record<string, unknown> | null;
      check(
        "get_ticket parent lists subtasks, progress and its epic parent",
        !got.isError && subs.length === 2 && parent?.key === epicKey,
        `subtasks=${subs.map((s) => s.key).join(",")} progress=${JSON.stringify(got.body.subtaskProgress)} parent=${String(parent?.key)}`,
      );
      const gotSub = await call("get_ticket", { ticket: String(subT.key) });
      check("get_ticket subtask returns its parent", (gotSub.body.parent as Record<string, unknown> | null)?.key === storyKey, `parent=${String((gotSub.body.parent as Record<string, unknown> | null)?.key)}`);

      const search = await call("search_tickets", { projectKey: "OPS", type: ["subtask"], limit: 100 });
      const found = (search.body.tickets ?? []) as Record<string, unknown>[];
      check(
        "search_tickets type=[subtask] returns only subtasks",
        !search.isError && found.length >= 4 && found.every((t) => t.type === "subtask" && t.parentKey),
        found.map((t) => `${String(t.key)}<${String(t.parentKey)}`).join(" "),
      );

      const tr = await call("transition_ticket", { ticket: storyKey, status: "done" });
      check(
        "transition_ticket closes a parent with open subtasks and warns",
        !tr.isError && tr.body.openSubtasks === 2 && typeof tr.body.warning === "string" && (tr.body.ticket as Record<string, unknown>).statusCategory === "done",
        `openSubtasks=${String(tr.body.openSubtasks)} warning=${String(tr.body.warning)}`,
      );
      const tr2 = await call("transition_ticket", { ticket: "OPS-1", status: "done" });
      check("transition_ticket without subtasks has openSubtasks=0, no warning", !tr2.isError && tr2.body.openSubtasks === 0 && tr2.body.warning === undefined);

      console.log("== negative cases ==");
      const neg = async (name: string, args: Record<string, unknown>, code: string, tool = "create_ticket") => {
        const r = await call(tool, args);
        check(name, r.isError && errCode(r) === code, `code=${errCode(r)} message=${String((r.body.error as { message?: string } | undefined)?.message)}`);
      };
      await neg("subtask under an epic -> invalid_subtask_parent", { projectKey: "OPS", type: "subtask", title: "neg", parent: epicKey }, "invalid_subtask_parent");
      await neg("subtask under a subtask -> invalid_subtask_parent", { projectKey: "OPS", type: "subtask", title: "neg", parent: String(subT.key) }, "invalid_subtask_parent");
      await neg("subtask without parent -> subtask_requires_parent", { projectKey: "OPS", type: "subtask", title: "neg" }, "subtask_requires_parent");
      await neg("subtask with parent in another project (WEB-2) -> invalid_subtask_parent", { projectKey: "OPS", type: "subtask", title: "neg", parent: "WEB-2" }, "invalid_subtask_parent");
      await neg("change a subtask's type -> subtask_type_change", { ticket: String(subT.key), type: "task" }, "subtask_type_change", "update_ticket");
      await neg("turn a task into a subtask -> subtask_type_change", { ticket: "OPS-9", type: "subtask" }, "subtask_type_change", "update_ticket");
      await neg("turn OPS-10 (has subtasks, no epic) into an epic -> has_subtasks", { ticket: "OPS-10", type: "epic" }, "has_subtasks", "update_ticket");
      await neg("clear a subtask's parent -> subtask_requires_parent", { ticket: String(subT.key), parent: null }, "subtask_requires_parent", "update_ticket");
      console.log(`walkthrough keys: epic=${epicKey} story=${storyKey} subtasks=${String(subT.key)},${String(sub2T.key)}`);
    } finally {
      await client.close();
    }
  } finally {
    await admin
      .from("api_tokens")
      .update({ revoked_at: new Date().toISOString() } as never)
      .eq("id", active.id);
  }
  console.log(failures === 0 ? "ALL SUBTASK MCP CHECKS PASSED" : `${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
