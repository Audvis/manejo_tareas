// Subtasks review fix #1: two-session check of the hierarchy rules under
// concurrency (20261030001400_hierarchy_locks.sql). Each scenario opens two
// psql sessions in the local Supabase DB container. Session 1 runs its write
// and keeps the transaction open; session 2 runs the conflicting write. Pass:
// session 2 waits on a row lock until session 1 commits, then fails with the
// expected rule, and no ticket ends up with an invalid parent.
// Usage: npm run check:hierarchy-race (needs the local Supabase stack).
import {
  type ChildProcessWithoutNullStreams,
  execFileSync,
  spawn,
} from "node:child_process";

const CONTAINER = "supabase_db_manejo_tareas";
const ORG = "10000000-0000-4000-8000-000000000001";
const PROJECT = "20000000-0000-4000-8000-000000000001"; // OPS
const REPORTER = "00000000-0000-4000-8000-000000000001"; // owner
const TAG = "race-check";

const PSQL = [
  "exec",
  "-i",
  CONTAINER,
  "psql",
  "-U",
  "postgres",
  "-X",
  "-q",
  "-tA",
];

function sql(query: string): string {
  return execFileSync("docker", [...PSQL, "-c", query], {
    encoding: "utf8",
  }).trim();
}

function insertTicket(type: string, parentId: string | null): string {
  const parent = parentId ? `'${parentId}'` : "null";
  return sql(
    `insert into public.tickets (organization_id, project_id, type, title, reporter_id, rank, parent_id)
     values ('${ORG}', '${PROJECT}', '${type}', '${TAG} ${type}', '${REPORTER}', 'zz', ${parent})
     returning id`,
  );
}

function cleanup(): void {
  sql(`delete from public.tickets where title like '${TAG} %' and type = 'subtask';
       delete from public.tickets where title like '${TAG} %' and parent_id is not null;
       delete from public.tickets where title like '${TAG} %';`);
}

type Result = { error: boolean; message: string };

/** One psql process = one DB session; each statement reports psql's ERROR flag. */
class Session {
  private proc: ChildProcessWithoutNullStreams;
  private buffer = "";
  private seq = 0;
  private waiters = new Map<number, (r: Result) => void>();

  constructor(readonly name: string) {
    this.proc = spawn("docker", PSQL);
    this.proc.stdout.setEncoding("utf8");
    this.proc.stdout.on("data", (chunk: string) => {
      this.buffer += chunk;
      for (;;) {
        const match = /@@(\d+) (true|false) ?(.*)\r?\n/.exec(this.buffer);
        if (!match) break;
        this.buffer = this.buffer.slice(match.index + match[0].length);
        const done = this.waiters.get(Number(match[1]));
        this.waiters.delete(Number(match[1]));
        done?.({ error: match[2] === "true", message: match[3] ?? "" });
      }
    });
    this.proc.stderr.resume();
  }

  run(statement: string): Promise<Result> {
    const n = ++this.seq;
    const result = new Promise<Result>((resolve) =>
      this.waiters.set(n, resolve),
    );
    this.proc.stdin.write(
      `${statement}\n\\echo @@${n} :ERROR :LAST_ERROR_MESSAGE\n`,
    );
    return result;
  }

  async close(): Promise<void> {
    this.proc.stdin.end("\\q\n");
    await new Promise((resolve) => this.proc.once("exit", resolve));
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Rows whose parent breaks the hierarchy (must stay 0). */
const invalidRows = () =>
  Number(
    sql(`select count(*) from public.tickets c join public.tickets p on p.id = c.parent_id
          where (c.type = 'subtask' and p.type not in ('bug', 'task', 'story'))
             or (c.type <> 'subtask' and p.type <> 'epic')`),
  );

type Scenario = {
  name: string;
  setup: () => Record<string, string>;
  first: (ids: Record<string, string>) => string;
  second: (ids: Record<string, string>) => string;
  expected: string;
};

const update = (id: string, set: string) =>
  `update public.tickets set ${set} where id = '${id}';`;
const insert = (type: string, parentId: string) =>
  `insert into public.tickets (organization_id, project_id, type, title, reporter_id, rank, parent_id)
   values ('${ORG}', '${PROJECT}', '${type}', '${TAG} ${type}', '${REPORTER}', 'zz', '${parentId}');`;

const scenarios: Scenario[] = [
  {
    name: "subtask insert, then parent story -> epic",
    setup: () => ({ p: insertTicket("story", null) }),
    first: (ids) => insert("subtask", ids.p!),
    second: (ids) => update(ids.p!, "type = 'epic'"),
    expected: "has_subtasks",
  },
  {
    name: "parent story -> epic, then subtask insert",
    setup: () => ({ p: insertTicket("story", null) }),
    first: (ids) => update(ids.p!, "type = 'epic'"),
    second: (ids) => insert("subtask", ids.p!),
    expected: "invalid_subtask_parent",
  },
  {
    name: "subtask re-parent, then new parent task -> epic",
    setup: () => {
      const q = insertTicket("story", null);
      return {
        p: insertTicket("task", null),
        q,
        s: insertTicket("subtask", q),
      };
    },
    first: (ids) => update(ids.s!, `parent_id = '${ids.p}'`),
    second: (ids) => update(ids.p!, "type = 'epic'"),
    expected: "has_subtasks",
  },
  {
    name: "parent task -> epic, then subtask re-parent",
    setup: () => {
      const q = insertTicket("story", null);
      return {
        p: insertTicket("task", null),
        q,
        s: insertTicket("subtask", q),
      };
    },
    first: (ids) => update(ids.p!, "type = 'epic'"),
    second: (ids) => update(ids.s!, `parent_id = '${ids.p}'`),
    expected: "invalid_subtask_parent",
  },
  {
    name: "story insert under epic, then epic -> task",
    setup: () => ({ e: insertTicket("epic", null) }),
    first: (ids) => insert("story", ids.e!),
    second: (ids) => update(ids.e!, "type = 'task'"),
    expected: "epic_has_children",
  },
  {
    name: "epic -> task, then story insert under it",
    setup: () => ({ e: insertTicket("epic", null) }),
    first: (ids) => update(ids.e!, "type = 'task'"),
    second: (ids) => insert("story", ids.e!),
    expected: "invalid_parent",
  },
];

async function runScenario(s: Scenario): Promise<boolean> {
  cleanup();
  const ids = s.setup();
  const s1 = new Session("s1");
  const s2 = new Session("s2");
  try {
    await s1.run("set application_name = 'race_s1';");
    await s2.run("set application_name = 'race_s2';");
    await s1.run("begin;");
    const r1 = await s1.run(s.first(ids));
    if (r1.error) throw new Error(`session 1 failed: ${r1.message}`);
    await s2.run("begin;");
    const pending = s2.run(s.second(ids));
    await sleep(1000);
    const wait = sql(
      `select coalesce(wait_event_type, '-') from pg_stat_activity where application_name = 'race_s2'`,
    );
    await s1.run("commit;");
    const r2 = await pending;
    await s2.run(r2.error ? "rollback;" : "commit;");
    const invalid = invalidRows();
    const ok =
      wait === "Lock" && r2.error && r2.message === s.expected && invalid === 0;
    console.log(
      `${ok ? "PASS" : "FAIL"} ${s.name}: session 2 wait=${wait}, ` +
        `result=${r2.error ? r2.message : "committed"} (expected ${s.expected}), invalid rows=${invalid}`,
    );
    return ok;
  } finally {
    await s1.close();
    await s2.close();
    cleanup();
  }
}

async function main() {
  let failed = 0;
  for (const s of scenarios) if (!(await runScenario(s))) failed++;
  if (failed > 0) {
    console.error(`FAIL: ${failed}/${scenarios.length} scenarios`);
    process.exit(1);
  }
  console.log(`PASS: ${scenarios.length}/${scenarios.length} scenarios`);
}

main().catch((err: unknown) => {
  console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
  try {
    cleanup();
  } catch {
    // best effort
  }
  process.exit(1);
});
