// Subtasks review fixes, MCP evidence. Inserts a throwaway active token and a
// revoked one for the Demo org with the service role, runs the full
// `npm run mcp:smoke` with them (tokens redacted from the output), then checks
// that transition_ticket warns only when it closes a ticket (review #2): the
// first move to done warns, done -> done does not, reopening and closing
// again warns. Revokes the active token at the end.
// Usage (repo root, dev server running):
//   npx tsx .agents/tasks/jira-clone/evidence/subtasks-review/mcp-review.ts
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
  const active = await insert("subtasks-review", false);
  const revoked = await insert("subtasks-review-revoked", true);

  try {
    console.log("== npm run mcp:smoke (full) ==");
    const smoke = spawnSync("npm", ["run", "mcp:smoke", "--", "--token", active.token, "--revoked", revoked.token], {
      cwd: ROOT,
      encoding: "utf8",
      shell: true,
    });
    const redact = (s: string) => s.replaceAll(active.token, "<token>").replaceAll(revoked.token, "<revoked-token>");
    console.log(redact(smoke.stdout ?? ""));
    if (smoke.stderr?.trim()) console.log(redact(smoke.stderr));
    check("mcp:smoke exit code 0", smoke.status === 0, `status=${smoke.status}`);

    console.log("== transition_ticket close warning (review #2) ==");
    const client = new Client({ name: "subtasks-review", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("http://localhost:3000/api/mcp"), {
        requestInit: { headers: { Authorization: `Bearer ${active.token}` } },
      }),
    );
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
      return { isError: Boolean(res.isError), body: json(res) };
    };
    try {
      const story = await call("create_ticket", { projectKey: "OPS", type: "story", title: "Review: parent for done->done" });
      const storyKey = String((story.body.ticket as Record<string, unknown>).key);
      const sub = await call("create_ticket", {
        projectKey: "OPS",
        type: "subtask",
        title: "Review: open subtask",
        parent: storyKey,
      });
      check("setup: story with one open subtask", !story.isError && !sub.isError, `${storyKey} <- ${String((sub.body.ticket as Record<string, unknown>).key)}`);

      const describe = (r: { body: Record<string, unknown> }) =>
        `from=${String(r.body.from)} to=${String(r.body.to)} openSubtasks=${String(r.body.openSubtasks)} warning=${String(r.body.warning)}`;
      const first = await call("transition_ticket", { ticket: storyKey, status: "done" });
      check("todo -> done warns once", !first.isError && first.body.openSubtasks === 1 && typeof first.body.warning === "string", describe(first));
      const again = await call("transition_ticket", { ticket: storyKey, status: "done" });
      check("done -> done returns openSubtasks=0 and no warning", !again.isError && again.body.openSubtasks === 0 && again.body.warning === undefined, describe(again));
      const reopen = await call("transition_ticket", { ticket: storyKey, status: "in_progress" });
      check("done -> in_progress does not warn", !reopen.isError && reopen.body.openSubtasks === 0 && reopen.body.warning === undefined, describe(reopen));
      const reclose = await call("transition_ticket", { ticket: storyKey, status: "done" });
      check("in_progress -> done warns again", !reclose.isError && reclose.body.openSubtasks === 1 && typeof reclose.body.warning === "string", describe(reclose));
    } finally {
      await client.close();
    }
  } finally {
    await admin
      .from("api_tokens")
      .update({ revoked_at: new Date().toISOString() } as never)
      .eq("id", active.id);
  }
  console.log(failures === 0 ? "ALL REVIEW MCP CHECKS PASSED" : `${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
