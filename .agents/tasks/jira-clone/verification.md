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
| `npm run db:reset` | exit 0. Applied all ten migrations `20261030000100` â€¦ `20261030001000`, "Seeding data from supabase/seed.sql", "Finished supabase db reset" (AC 50) |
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
- `owner@acme.local` sees only `CORE-1` â€¦ `CORE-5`.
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
- AC 10: creating `OPS` and `ops` in Demo both show "Ya existe un proyecto con esa clave en esta organizaciÃ³n." on the key field (07). owner@acme.local creates OPS in Acme, which the DB confirms with 1 row. owner@demo.local, who is only a member of Acme, does not see the "Nuevo proyecto" button there.
- AC 13: on epic WEB-1, which has children, only "Ã‰pica" is enabled in the type select (08). Changing child WEB-2 to epic shows the translated `epic_cannot_have_parent` error, and the DB still has WEB-1=epic and WEB-2=story. WEB-1 lists its children WEB-2, WEB-3 and WEB-4 (09). The server-side `epic_has_children` and `invalid_parent` paths are covered by pgTAP (FEAT-002). The UI blocks those inputs before they reach the server.
- AC 6: sign-out returns to `/es/login`, after which protected pages redirect to login. Signing up a new user goes to `/es/onboarding`. Creating an org there makes the user its owner (10). The new user then signs in with a password.
- AC 9: the revoked invitation shows "Esta invitaciÃ³n fue revocada." (11). The expired one shows the translated expired message in ES and EN. The new user accepts a valid invitation to Demo with role admin (12), lands on `/es/demo/projects`, and the DB role is `admin`. The accepted token then shows the "accepted" status. The invitation rows were inserted with psql because the invitation UI is a later FEAT.
- AC 7: the magic link tab sends the email to ana@demo.local. The Mailpit API returns a `/auth/confirm?token_hash=â€¦&type=email&next=â€¦` link, and opening it signs in at `/es/demo/projects` (13).
- viewer@demo.local sees OPS-1 read-only: the type select is disabled and there is no edit-title or delete button (14).
- Dev log: no server errors. The only hydration warnings are `caret-color: transparent` style diffs. Playwright injects that style when it takes screenshots, so they do not come from the app.

Local DB side effects of these checks (not reset): 50 more LOAD tickets, an Acme OPS project, QA users `qa<timestamp>@example.test` with their `qa-<timestamp>` orgs, and test invitations. `npm run db:reset` restores the seed.## FEAT-004
Environment: Windows, PowerShell, Node 22.23.4, Docker 28.3.2, Supabase local stack on the standard ports. Resumed from the WIP commit `ddf7a4f`. Every file named in the FEAT-004.json steps exists in that commit, and every page segment under `[orgSlug]` has a `loading.tsx` and an `error.tsx`. The uncommitted changes left by the interrupted run were fixes found during browser checks. In `useBoardRealtime`, the hook now hands the session JWT to Realtime (`realtime.setAuth`) before subscribing, because RLS otherwise treated the subscriber as anonymous and dropped every event. Four relative-time elements (activity feed, comments, error group first/last seen, invitation expiry) got `suppressHydrationWarning`. These were committed as `fa1479e`, and the Prettier fix for the hook as `98e09d7`.
| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0 |
| `npm run format:check` | exit 0 (after `prettier --write src/components/board/useBoardRealtime.tsx`) |
| `npm test` | exit 0, 21 passed |
| `npm run check:i18n` | exit 0, "540 keys per locale, 139 required code/enum keys present in es, en" |
| `npm run build` | exit 0. New routes: `.../projects/[projectKey]/{board,list}`, `.../issues`, `.../settings`, `.../settings/{general,members}` |
| `npm run db:reset` then `npm run seed:bulk` | exit 0, "seed:bulk done: 1000 tickets in LOAD as ana@demo.local in 8006 ms". The DB was reset first so the seed preconditions hold (OPS-3 and OPS-9 in `todo`, LOAD exactly 1,000 tickets) |
Runtime checks: a stale `next start` from the interrupted run (PID 56948) was holding port 3000 and was stopped first. `npm run dev` then ran in the background on http://localhost:3000. A Playwright script (`playwright-core` in a temp folder outside the repo) drove headless Edge with three sessions: owner, ana (member) and viewer. Result: 41/42 checks passed on the dev server. The one failure was PERF-1 on the board, re-measured on a production build below. Screenshots are in `evidence/feat-004/`. Raw results are in `evidence/feat004-results-dev.json` (dev run) and `evidence/feat004-results.json` (production PERF run). The servers were stopped afterwards.
- AC 15: the owner drags OPS-3 from "Por hacer" to "En curso". The DB updates in 194 ms, and after a reload OPS-3 is still in "En curso" (01).
- AC 16: ana's browser shows the move. Ana moves OPS-5 to "En revisiÃ³n" with the keyboard-accessible card status menu, and the owner's board shows it 1,192 ms after the click. A ticket the owner creates (OPS-13) appears on ana's board 716 ms after submit, including the server action (02).
- AC 17: a viewer drags OPS-9. The card reverts to "Por hacer", the toast "No tienes permiso para realizar esta acciÃ³n." appears, and the DB is unchanged (03).
- The board renders translated columns in English ("IN REVIEW").
- VIEW-6: `?selected=OPS-7` on the board opens the detail sheet with the error panel (04). Escape removes `?selected`, and clicking a card sets it. A list row click opens the sheet and keeps the filters (`?type=bug&selected=OPS-8`) (06).
- AC 18: each list URL returns exactly the rows a SQL query on `ticket_cards` returns: `status=todo` (3), `assignee=me` (5), `assignee=unassigned` (3), `assignee=me,unassigned` (8), `priority=high,highest` (5), `type=bug` (5), `label=backend` (2), `source=sentry,cloudwatch_alarm` (OPS-7, OPS-8), `q=typeerror` (OPS-7), `q=OPS-7` (key match), `q=runbook incidentes` (OPS-9), and a combined status+type+assignee filter (2). With `status=todo,NOPE&priority=urgent&page=-3`, the invalid entries are dropped and the view behaves like `status=todo`. Filters set through the UI write `?type=bug&priority=high&q=worker`, and a new tab opened on that URL shows the same rows (05). Search on the cross-project issues page matches SQL (3 rows).
- AC 19: OPS-7 shows level, source, environment, release `web@2.14.0`, a stack trace with the in-app frame `createOrder`, breadcrumbs, tags, the request (`POST https://shop.demo.local/api/orders`), the user `usr_4821`, and contexts including `trace_id`. Authorization and Cookie show `[Filtered]`. The raw payload stays collapsed until clicked (7,615 chars) (07, 08). OPS-8 shows the CloudWatch alarm context: "ALARM: api-5xx-high", "Threshold Crossed", `AWS/ApplicationELB`, `HTTPCode_Target_5XX_Count`, `alarmArn` (09). Labels are translated in English ("CloudWatch alarm", "Occurrences", "Error context").
- AC 20: ana adds, edits (with the "(editado)" marker) and deletes her own comment, and the DB count returns to its starting value (10). A body containing `<script>alert(1)</script>` and `<img onerror>` is stored as written but renders no script or img element, and no dialog fires (10b). The owner can delete ana's comment but cannot edit it. The viewer gets no comment composer and no upload button.
- AC 21: a PNG uploads to `attachments/<org>/<ticket>/<uuid>-captura_<stamp>.png` with the name sanitized, and the inline preview loads with naturalWidth 8 (11).
- AC 22: a 26 MB file shows "El archivo supera el tamaÃ±o mÃ¡ximo permitido." and "El mÃ¡ximo es 25 MB.", and the storage object count is unchanged (12). A `.exe` file is rejected with "Este tipo de archivo no estÃ¡ permitido.".
- AC 14: changing the title, priority, due date and a new label on OPS-5 each adds exactly one activity row. The History tab shows translated sentences such as "Ana MartÃ­nez cambiÃ³ la prioridad de Baja a MÃ¡xima" and "Ana MartÃ­nez cambiÃ³ el estado de Por hacer a En revisiÃ³n" (13). In English: "Ana MartÃ­nez changed the priority from Low to High".
- AC 4: when the last owner tries to demote themself or leave, the toast "La organizaciÃ³n debe conservar al menos un propietario." appears and the role stays `owner` (14). An admin sees the owner row read-only and cannot choose "Propietario" (options: Lector, Miembro, Administrador).
- ORG-5: creating an invitation adds a row. "Copy link" puts `http://localhost:3000/es/invite/<token>` on the clipboard. Revoking sets `revoked_at`, and the link then shows "Esta invitaciÃ³n fue revocada." (15).
- ORG-3: renaming the org saves it, and editing the slug shows the slug warning; both were restored afterwards (16). Deleting a newly created org stays disabled until the slug is typed. After deletion the org row is gone and the browser redirects to `/es`.
- VIEW-8: a search with no results shows the translated empty state "No hay tickets que coincidan.". An unknown project shows the localized "PÃ¡gina no encontrada" (18).
- PERF-1 (after `npm run seed:bulk`), measured with the navigation timing `loadEventEnd` over 3 warm runs. On `next start` (production build): the board shows 800 cards (750 open + the 50 most recent done) at 641/560/527 ms, and the list shows 50 rows at 337/313/323 ms. Both are under 1.5 s (17). On `next dev` the list takes about 1.42 s and the board 2.05 s, which is over the target. That cost comes from dev-mode overhead (unminified React and on-demand compilation), so PERF-1 is judged on the production build.
- Console: the only hydration warnings are `caret-color: transparent` style diffs on inputs. As in FEAT-003, Playwright injects that style for screenshots, and it does not appear anywhere in `src/`. A single 404 resource during the first headless login does not reproduce when the login page is loaded on its own.
Local DB side effects of these checks (not reset): OPS-3, OPS-5 and OPS-13 moved or created, test comments, attachments and labels on OPS-5, QA invitations, and a renamed-then-restored Demo org. `npm run db:reset` followed by `npm run seed:bulk` restores the seed.

## FEAT-005: API tokens and MCP server

Static checks (all exit 0): `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm test` (21 tests), `npm run check:i18n` ("582 keys per locale, 139 required code/enum keys present in es, en"), `npm run build` (new routes `/api/mcp` and `.../settings/tokens`), then `npm run check:no-admin-in-client` ("55 files in .next/static, no service-role key and no 'lib/supabase/admin'") (AC 54).

Runtime checks: Docker and the local Supabase stack were up (`npx supabase status`). `npm run dev` ran in the background on http://localhost:3000 and was stopped afterwards. The dev log has no errors.

UI (Playwright `playwright-core` driving headless Edge from a temp folder outside the repo; screenshots in `evidence/feat-005/`, raw results in `evidence/feat005-ui-results.json`): 8/8 checks passed.
- TOK-1: the "Tokens de API" tab opens `/es/demo/settings/tokens` with the MCP endpoint `http://localhost:3000/api/mcp`. "Nuevo token" shows the full `mt_<8>_<43>` secret once, with the "No se volverÃ¡ a mostrar" warning, and the copy button puts it on the clipboard (01). After closing the dialog and reloading, the secret is not in the page; only `mt_<prefix>_â€¦` is shown.
- AC 26: in the DB the row has `prefix` = the token's 8 visible characters and `token_hash` = 32 bytes equal to `sha256(token)`. The secret part appears in no column. The trigger created the principal `api_token | Agent: <name>`.
- TOK-3: a second token revoked through the UI gets `revoked_at` and the "Revocado" badge (02). TOK-4: renaming updates the principal's display name.
- English page renders "API tokens", "Revoked", "Connect an agent (MCP)" (03). A member (ana) sees only the admin-only message, with no list and no create button (04).
- Console: one 404 resource during the first headless login, the same one noted in FEAT-004.

MCP: `npm run mcp:smoke -- --token <UI token> --revoked <UI-revoked token>` passed all 55 checks (output in `evidence/feat-005/mcp-smoke.txt`, tokens redacted):
- AC 28 / MCP-2: missing, unknown (well-formed), revoked and malformed tokens all get 401 with byte-identical bodies and `WWW-Authenticate: Bearer â€¦`.
- SEC-9: a 2 MiB body gets 413 with the JSON-RPC "Request body too large" body, with a token, without a token (limit before auth), and as a chunked stream with no Content-Length.
- AC 27: the SDK `Client` + `StreamableHTTPClientTransport` lists all 11 Â§7.3 tools, each with inputSchema and outputSchema.
- Reads: list_projects/list_members return Demo data only; list_statuses accepts `ops`; search_tickets `source=sentry` finds OPS-7.
- AC 30: get_ticket `ops-7` returns stack frames, breadcrumbs, tags, request (sensitive headers masked), user, release, environment, occurrence count, source URL, and the raw payload with includeRaw. get_error_event by ticket returns the same group with events.
- AC 29 / MCP-5: create_ticket gives `source = mcp` and reporter = the token principal; `ticket_created` activity has actor = token, `actor_kind = api_token`. transition_ticket to `bogus` is `isError` `status_not_in_project` with `details.validStatuses`. transition to `in_progress` puts the ticket last in the column. update_ticket (title, priority, labels), assign_ticket (by email) and add_comment each write activity attributed to the token, including `label_added` (set_ticket_labels as service_role) and `comment_added` with `actor_kind = api_token`. A non-member assignee returns `assignee_not_member`.
- AC 28: the Acme ticket CORE-1 (by key and by uuid) is `not_found` for get_ticket, update_ticket, transition_ticket and add_comment; list_statuses CORE is `project_not_found`; the Acme row is unchanged.
- AC 31: invalid inputs (empty title, limit 500, commentsLimit 0, update with no fields, non-uuid eventId, unknown priority) return a CallToolResult with `isError: true` whose text names the field and contains no `validation.` key. An unknown ticket returns `not_found` with an English message.
- `npx @modelcontextprotocol/inspector --cli http://localhost:3000/api/mcp --transport http --method tools/list --header "Authorization: Bearer <token>"` lists the same 11 tools.
- MCP-7: after the smoke, the used token has `last_used_at` set; the revoked token does not.

Deviations:
- `ScopedDb` is typed as the shared services' `Db` plus `orgId`, so the services accept it. `Db` was retyped so `tickets` and `ticket_cards` expose only `select`, for both the user client and scopedDb. The table allow-list (`OrgScopedTable`) is enforced at runtime (`scoped_table_not_allowed`), not by the `from()` parameter type, because a narrower parameter type would not be assignable to `Db`.
- `scoped.test.ts` was not written, per the plan's test-scope rule.
- Added helper files beyond the spec list: `src/server/mcp/refs.ts` (TicketRef/MemberRef resolution) and `src/server/queries/tokens.ts`. `services/tickets.ts` got `updateTicketFields` (multi-field update_ticket RPC), and `services/comments.ts` `createComment` now also returns `created_at`.
- Local DB side effects (not reset): two UI tokens in Demo (`mcp-smoke-*` active, `mcp-revoked-*` revoked), and two smoke-created OPS tickets labelled `mcp-smoke` with comments. The secret part of the token in screenshot 01 is blacked out.
