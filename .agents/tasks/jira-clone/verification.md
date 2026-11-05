# Verification log

## FEAT-001

Environment: Windows, PowerShell, Node 22.23.4, npm 10.9.9. `.env.local` copied from `.env.example` (placeholders). Docker not running (not needed).

| Command | Result |
|---|---|
| `npm run typecheck` (`tsc --noEmit`) | exit 0, no errors (run before and after `next build`) |
| `npm run lint` (`eslint .`) | exit 0, no problems |
| `npm run format:check` (`prettier --check .`) | exit 0, "All matched files use Prettier code style!" |
| `npm test` (`vitest run --passWithNoTests`) | exit 0, "No test files found, exiting with code 0" (vitest 5.1.0) |
| `npm run build` (`next build`) | exit 0. Next.js 16.4.5 (Turbopack), "Environments: .env.local", compiled in 4.2 s, TypeScript passed, static routes `/` and `/_not-found` |
| `git check-ignore -v .env.local` | ignored by `.gitignore:26:.env*` |
| `git status --short` after commit | no `.env.local`, `.next`, `node_modules`, or `next-env.d.ts` listed |

ESLint rule spot checks (`npx eslint --stdin --stdin-filename <path>`, nothing written to disk):
- `src/server/actions/x.ts` importing `@/lib/supabase/admin`, `../supabase/admin`, `@/server/db/bootstrap`: all rejected by `no-restricted-imports`.
- `src/server/mcp/auth.ts` importing `@/server/db/bootstrap`: allowed.
- `src/lib/domain/x.ts` importing `next/headers`, `@/server/log`, `@supabase/ssr`: all rejected.
- `src/app/x/page.tsx` with `<p>Hola mundo</p>`: rejected by `i18next/no-literal-string`.

Dependency pins in `package.json`: `"@modelcontextprotocol/sdk": "1.26.0"`, `"mcp-handler": "1.1.0"` (exact, no `^`), `"zod": "^4.6.7"`.

## FEAT-002

Environment: Windows, PowerShell, Node 22.23.4, Docker Desktop (client 28.3.2), Supabase CLI 3.0.0, local Postgres 17.11.

Port note: on this machine Windows (Hyper-V/WinNAT) reserves TCP 54287-54486 (`netsh interface ipv4 show excludedportrange protocol=tcp`), so the first `npx supabase start` failed with `bind 0.0.0.0:54322: access forbidden`. For this verification only, the ports in `supabase/config.toml` were shifted by +4000 (API 58321, DB 58322, Studio 58323, Mailpit 58324). The file was restored to the standard 543xx ports before the commit. To run locally on the default ports, free the range from an elevated shell (`net stop winnat`, `net start winnat`) or use the same temporary shift.

| Command | Result |
|---|---|
| `docker info` | first check: server not running; Docker Desktop started, then server reachable |
| `npx supabase start` | all containers up (after the port shift above); migrations and seed applied |
| `npm run db:reset` | exit 0. Applied all ten migrations `20261030000100` … `20261030001000`, "Seeding data from supabase/seed.sql", "Finished supabase db reset" (AC 50) |
| `npm run db:test` | exit 0. `001_rls_enabled` ok (19), `002_two_org_isolation` ok (26), `003_roles` ok (17), `004_ticket_invariants` ok (74). "Files=4, Tests=136, Result: PASS" |
| `select current_setting('server_version_num')::int >= 170000` | `t` (server_version 17.11) |
| `npm run db:types` | wrote `src/lib/supabase/database.types.ts` (50,468 bytes). Regenerating again gives a byte-identical file (SHA-256 equal), so the committed file matches the schema |
| `npm test` | exit 0. `src/lib/domain/rank.test.ts`: 21 passed, including `generateKeyBetween(x, null)` parity with the SQL `rank_after` fixtures |
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0 |
| `npm run format:check` | exit 0 |
| `npm run build` | exit 0 |

Development run, before the fixes: the first `db:test` failed in two places. `002`: the planner evaluated the per-table count helper before the `organization_id` column filter (fixed with a materialized CTE). `004`: the activity test patch cleared a seeded description (fixed by patching an unchanged field instead). Both were test bugs, not schema bugs. The second run passed fully.

RLS isolation through the real API path (PostgREST + GoTrue on the local stack, publishable key):
- `ana@demo.local` signs in with `Demo1234!` and sees 24 tickets, all with Demo's `organization_id`. `tickets?organization_id=eq.<Acme>` returns 0 rows.
- `owner@acme.local` sees only `CORE-1` … `CORE-5`.
- An anonymous `GET /rest/v1/tickets` returns HTTP 401.
- `ticket_cards` for `OPS-7`/`OPS-8` returns `error_count = 1` and three `label_ids` each.

Seed checks: 29 tickets; `OPS-7` (Sentry, delivery + group + event from `fixtures/sentry/event_alert.json`, masked `Authorization`/`Cookie` in `error_events.request`) and `OPS-8` (CloudWatch alarm via SNS) exist with error context; `LOAD` is empty.


Re-run after resume (Docker 28.3.2, standard config.toml ports 54321-54327; the WinNAT exclusion no longer covers 543xx after the Docker restart, so no port shift was needed):
- `npm run db:start`: exit 0, DB at 127.0.0.1:54322.
- `npm run db:reset`: exit 0, all ten migrations and the seed applied.
- `npm run db:test`: "Files=4, Tests=136, Result: PASS".
- `server_version_num >= 170000`: `t` (17.11).
- `npm run db:types`: regenerated file has the same SHA-256 as the working-tree file.
- RLS via PostgREST: `ana@demo.local` sees 24 tickets, only Demo's org id, and only org `demo`; `tickets?organization_id=eq.<Acme>` returns 0 rows. `owner@acme.local` sees 5 tickets and only org `acme`. Anonymous `GET /rest/v1/tickets` returns HTTP 401.
- `npm test` (21 passed), `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run build`: all exit 0.