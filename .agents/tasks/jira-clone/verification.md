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

## FEAT-003

Environment: Windows, PowerShell, Node 22.23.4, Docker Desktop running, Supabase local stack on the standard ports (API 54321, DB 54322, Mailpit 54324). Resumed from the WIP commit `0b6cb3a`. The diff covers every file listed in FEAT-003.json steps 1-11. The untracked `scripts/concurrency-check.ts` is step 12 of FEAT-003. It was formatted with Prettier and committed as `18dd9de`.

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0 |
| `npm run format:check` | exit 0 (after `prettier --write scripts/concurrency-check.ts`, the only file it flagged) |
| `npm test` | exit 0, 21 passed |
| `npm run check:i18n` | exit 0, "361 keys per locale, 138 required code/enum keys present in es, en" |
| `npm run build` | exit 0. Routes: `/[locale]`, `/[locale]/[orgSlug]`, `.../projects`, `.../projects/[projectKey]/settings`, `.../browse/[ticketKey]`, `/[locale]/{login,signup,forgot-password,reset-password,onboarding,account,invite/[token]}`, `/[locale]/[...rest]`, `/auth/{confirm,callback}`, plus the proxy |
| `npm run check:concurrency` | exit 0. "created 50 tickets in 282 ms as ana@demo.local", "numbers 51..100, distinct 50, keys unique", "PASS: 50 unique sequential numbers (max - min = 49)" (AC 11). The range starts at 51 because an earlier interrupted run had already created LOAD-1..50 |

Runtime checks: `npm run dev` ran in the background on http://localhost:3000. A stale dev server from the interrupted run (PID 33528) was stopped first. A Playwright script drove headless Edge (`playwright-core`, installed in a temp folder outside the repo; package.json is unchanged). Result: 33/33 checks passed. Screenshots are in `evidence/feat-003/`. The dev server was stopped afterwards.

- AC 23: `/` redirects to `/es/login` with `html lang="es"` and the Spanish title. The switcher goes to `/en/login` in English. After a reload it is still English, and `/` now redirects to `/en/login` because of the `NEXT_LOCALE` cookie (01, 02).
- AC 8: signed out, `/es/demo/browse/OPS-1` redirects to `/es/login?next=%2Fes%2Fdemo%2Fbrowse%2FOPS-1`. After signing in as owner@demo.local the browser lands on `/es/demo/browse/OPS-1`.
- AC 12: OPS-1 shows the key, title, status "Hecho", type, priority, assignee, epic, due date, labels, reporter "Olga Owner", source "Manual", and created/updated dates. The same page renders in English at `/en/demo/browse/OPS-1` (03, 04).
- AC 2: owner@demo.local switches Demo to Acme. The URL becomes `/es/acme/projects` and the list shows CORE but not Operaciones. Switching back returns to `/es/demo/projects` (05, 06).
- AC 10: creating `OPS` and `ops` in Demo both show "Ya existe un proyecto con esa clave en esta organización." on the key field (07). owner@acme.local creates OPS in Acme, which the DB confirms with 1 row. owner@demo.local, who is only a member of Acme, does not see the "Nuevo proyecto" button there.
- AC 13: on epic WEB-1, which has children, only "Épica" is enabled in the type select (08). Changing child WEB-2 to epic shows the translated `epic_cannot_have_parent` error, and the DB still has WEB-1=epic and WEB-2=story. WEB-1 lists its children WEB-2, WEB-3 and WEB-4 (09). The server-side `epic_has_children` and `invalid_parent` paths are covered by pgTAP (FEAT-002). The UI blocks those inputs before they reach the server.
- AC 6: sign-out returns to `/es/login`, after which protected pages redirect to login. Signing up a new user goes to `/es/onboarding`. Creating an org there makes the user its owner (10). The new user then signs in with a password.
- AC 9: the revoked invitation shows "Esta invitación fue revocada." (11). The expired one shows the translated expired message in ES and EN. The new user accepts a valid invitation to Demo with role admin (12), lands on `/es/demo/projects`, and the DB role is `admin`. The accepted token then shows the "accepted" status. The invitation rows were inserted with psql because the invitation UI is a later FEAT.
- AC 7: the magic link tab sends the email to ana@demo.local. The Mailpit API returns a `/auth/confirm?token_hash=…&type=email&next=…` link, and opening it signs in at `/es/demo/projects` (13).
- viewer@demo.local sees OPS-1 read-only: the type select is disabled and there is no edit-title or delete button (14).
- Dev log: no server errors. The only hydration warnings are `caret-color: transparent` style diffs. Playwright injects that style when it takes screenshots, so they do not come from the app.

Local DB side effects of these checks (not reset): 50 more LOAD tickets, an Acme OPS project, QA users `qa<timestamp>@example.test` with their `qa-<timestamp>` orgs, and test invitations. `npm run db:reset` restores the seed.