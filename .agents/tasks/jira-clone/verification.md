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

## FEAT-006: error ingestion, integrations and AWS log forwarder
Static checks (all exit 0, run on 7162c77): `npm run typecheck` (includes `tsc -p aws/log-forwarder --noEmit`), `npm test` (16 files, 154 tests: fingerprint, stack-parse, priority, dedup, HMAC, Sentry verify + normalize, SNS cert-url + verify v1/v2 + normalize-alarm, logs and generic normalizers, Lambda decode/group/chunk; AC 44, 45, 46), `npm run lint`, `npm run format:check`, `npm run check:i18n` ("700 keys per locale, 139 required code/enum keys present in es, en"), `npm run build` (the four webhook routes, `/api/cron/process-pending` and the integrations settings pages are built), `npm run check:sam-yaml` ("template.yaml OK: 8 parameters, 7 resources, 2 outputs").
AC 48 fallback: `cfn-lint 1.60.0 aws/log-forwarder/template.yaml` (installed in a temp venv outside the repo) exits 0 with no findings. `sam validate --lint` and `sam deploy` were NOT EXECUTED because the AWS SAM CLI is not installed.
Runtime checks: Docker and the local Supabase stack were up. `npm run dev` ran in the background on http://localhost:3000 (with `INGEST_FAULT_INJECTION=1` for the fault case and `SNS_SIGNATURE_BYPASS=1` for SNS, without them otherwise) and was stopped afterwards. Signed requests come from `npm run send:test-event -- <source> <fixture> --integration <id>`. Raw output is in `evidence/feat-006/*.txt`; `resume-session.txt` holds the final re-run on the committed code.
- AC 32: a bad signature gives 401 `invalid_signature` and no ticket for Sentry, SNS (SubscriptionConfirmation and notifications), logs and generic. A stale timestamp (`--stale`, beyond 300 s) gives 401 for logs and generic (AC 47).
- AC 33: resending the same event gives 200 `{"status":"duplicate"}` with one raw record, for every source.
- AC 34: generic `minimal` once plus 3 new event ids gives WEB-13 with `occurrence_count` 4 and a single `error_occurrences` comment (the comment window throttles the rest). Priority `high` comes from the default rules. The seed integrations have no default assignee. With Demo Generic's `default_assignee_id` temporarily set to ana, a new fingerprint created WEB-19 (`high`) assigned to ana@demo.local; the setting was then reverted to null.
- AC 35: after WEB-13 and OPS-7 were moved to done, a new generic occurrence reopened WEB-13 to `todo` with an `error_regressed` comment and activity. Sentry `issue_unresolved` reopened OPS-7 with an `external_unresolved` comment.
- AC 36: generic `fault` (tags.fault = inject) was stored raw with status `failed` and `normalize_failed`. After a restart without fault injection, the Retry action (`retryIntegrationDeliveries`) processed it (`attempts` 2) and created WEB-15. "Reintentar todos los reintentables" was also exercised after an archived-project pass: the deliveries ignored with `project_archived` were processed once WEB was unarchived, and the archived-project banner was shown meanwhile.
- AC 37: after a rule `{environments:[staging], priority:lowest}` was prepended through `updateIntegration`, a staging error got `lowest` (WEB-17), where the same event before the change got `high` (WEB-16). An invalid config is rejected by the §8.2 zod schema.
- AC 38: Sentry `event_alert` created OPS-16 with type, level, environment, release, platform, server name, 4 frames, 3 breadcrumbs, 7 tags, the request with `Authorization`/`Cookie` masked, the user, contexts, extra, the raw payload and the source URL. AC 39: `issue_created` with enrichment pointed at an unreachable Sentry API still created OPS-18 (`enrichment_status` failed, `network`). AC 40: `issue_resolved` added an `external_resolved` comment without a status change. AC 41: `installation` gives 200 `ignored` (`resource:installation`).
- SNS: `SubscriptionConfirmation` is stored first, then confirmed with a GET to its `SubscribeURL`. With the fixture's fake token, AWS answers 400, so the delivery stays `failed` with `subscribe_failed:400` and is retryable (the cron retried it). ALARM created OPS-8 and OPS-26 with region and console URL; repeats on OPS-26 incremented the count (2, then 4); OK added an `alarm_ok` comment without a status change. A plain notification created a generic ticket.
- AC 47: signed log batches (node, python, java, json) gave one ticket per fingerprint (OPS-19 to OPS-25). The repeat on OPS-19 incremented it to 4. Console URLs use the double encoding. A batch with NUL bytes stored no NUL characters. `control_message` is dropped by the Lambda grouping, so nothing is sent.
- AC 49: the curl/PowerShell generic example from the README created WEB-18 with a computed `gen:` fingerprint.
- Cron: `/api/cron/process-pending` returns 401 without a Bearer token or with a wrong one. `npm run cron:process-pending` returns 200 with the stranded/processed/enrichments summary.
- MCP: `get_ticket` + `get_error_event` (throwaway token, revoked afterwards) for OPS-16 (Sentry), OPS-19 (logs), OPS-26 (alarm) and WEB-18 (generic) return the fingerprint, service, count, first/last seen, the source URL, and the event's stack, breadcrumbs, tags, request, user, contexts, extra and raw payload (`evidence/feat-006/mcp-error-context.txt`).
- UI (headless Edge through `playwright-core` from a temp folder; screenshots in `evidence/feat-006/screens/`, results in `feat006-ui-results.json`): 8/8 passed. The Integraciones tab lists the 4 Demo integrations with ingestion URLs and setup hints; creating an integration shows the secret once (masked in screenshot 02); the detail page has the 6 default priority rules, secrets and the delivery log with translated status and errors; Retry works; saving the config persists; OPS-16's error panel shows the context; the English page renders; soft delete makes the URL return 404.
Fixes found during live verification (7162c77): priority-rule draft keys came from a module counter, which caused a hydration mismatch on the integration page. Sentry breadcrumb epoch timestamps are now stored and shown as ISO 8601, which fixed the mismatch on the ticket page. `send-test-event` accepts a fixture path. A re-check after the fix shows no hydration errors on either page.
Deviations:
- The live SNS runs used `SNS_SIGNATURE_BYPASS=1` because the fixtures cannot carry a real AWS signature. RSA verification (v1 SHA1, v2 SHA256, tampered message, bad cert host, expired cert) is covered by `sns/verify.test.ts` with `selfsigned` certificates. Envelope, cert host and topic checks still ran live.
- A real SNS subscription confirmation and a live Sentry API enrichment could not succeed locally. Both are recorded as failed and retryable, as designed.
- Local DB side effects (not reset): OPS-7/8/16/18–27 and WEB-13–19 created or reopened by ingestion, the WEB project archived and unarchived, a UI-created integration that was then soft-deleted, and changed priority rules on Demo Generic. `npm run db:reset` restores the seed.
## FEAT-007: README en español
Files: `README.md` (new, Spanish, with a short English summary) and `docs/screenshots/01…10-*.png` (10 screenshots copied from `evidence/feat-003…006`; the ones that show a token or signing secret were not used). `aws/log-forwarder/README.es.md` already covered requirements, Secrets Manager, `sam build` / `sam deploy --guided`, parameters, filter pattern + `aws logs test-metric-filter`, alarms, `set-alarm-state` / `put-log-events` tests in PowerShell and bash, the wire format and teardown, so it was left unchanged and the README links to it.
AC 55 content check: the README covers overview and features, screenshots, architecture (§2.1 request-path table, RLS + `scopedDb`, inline + `after()` + cron, Mermaid diagram), stack, folder structure, local setup (Docker Desktop, Node 22, `npm ci`, `npm run db:start`, `npm run db:reset`, `.env.local` from `.env.example` with the `npx supabase status` key mapping, `npm run dev`, Mailpit http://127.0.0.1:54324), demo credentials (local only, `Demo1234!`), the scripts table, i18n and adding a third locale (message file, `routing.locales`, migration replacing `private.supported_locales()` with the slug-conflict guard), the MCP guide (token creation, JSON for Kiro, Cursor and Claude Desktop via `mcp-remote`, the §7.2 OAuth troubleshooting note, the 11 tools), the Sentry guide (Internal Integration, webhook URL, Client Secret, issue/error resources and alert rules, the §8.7 double-count note, optional API token + org slug enrichment, EU / self-hosted base URL), CloudWatch Alarms (SNS, auto-confirmation, allowed topic ARNs) and Logs (Lambda, Secrets Manager, SAM, filter pattern, test commands in PowerShell and bash), the generic webhook spec (schema table from `GenericBodySchema`, `X-Webhook-Timestamp` / `X-Webhook-Signature: v1=`, responses as returned by `pipeline.ts`, curl, PowerShell + Node and Node fetch examples), Vercel + Supabase Cloud deploy (`supabase db push`, variables, daily cron on Hobby vs `*/10 * * * *` on Pro), security notes (RLS, secrets, token hashes, masking, size limits, rate limiting as future work) and a roadmap with every requirements §6 item.
Script references: every `npm run <script>` in the README exists in `package.json` (checked by extracting the names with a regex and comparing them with `scripts`). Other commands are external CLIs (`npx supabase`, `aws`, `sam`, `curl`, `openssl`, `cloudflared`/`ngrok`, `mcp-remote`).
Static checks (all exit 0): `npm run format:check` ("All matched files use Prettier code style!"), `npm run lint`, `npm run typecheck`, `npm test` (16 files, 154 tests), `npm run build`.
Runtime check (AC 49): Docker and the local Supabase stack were up. `npm run dev` ran in the background and was stopped afterwards. The three generic-webhook examples were extracted verbatim from README.md and run: the curl example (Git Bash) returned `processed` and created WEB-20, a re-run returned `duplicate`, the PowerShell + Node example returned `processed` and added an occurrence to WEB-20 (same fingerprint), and the Node fetch example created WEB-21. Output and the DB check are in `evidence/feat-007/readme-webhook-examples.txt`.
Deviations:
- Claude Desktop is configured through `mcp-remote` (its config file launches stdio servers); Kiro and Cursor use `url` + `headers` directly. These client config formats come from each client's documentation and were not exercised live in this step; the endpoint itself was verified with the SDK client and the MCP Inspector in FEAT-005.
- `sam` commands were not run (SAM CLI not installed), as in FEAT-006.
- Local DB side effects (not reset): WEB-20 and WEB-21 created by the README examples.

## Review fixes round 1

Scope: the 4 MEDIUM and 10 NIT findings in `code-review.md` (verdict CHANGES_REQUESTED). Environment: Windows, PowerShell, Node 22.23.4, Docker 28.3.2, Supabase local stack up (`npx supabase status`). Evidence files are in `evidence/review-round1/`.

Commits: `25b67df` board move failure path, `cf824a4` Sentry URL allow-list and private-target guard, `5e040ea` migration `20261030001100_review_fixes.sql` (org creation flag, rank-only rebalance, last-owner lock, final token revocation, bucket limit) with the app-side sync and README, `0ab2705` attachment stored size, `10a6710` Markdown escaping in ingestion descriptions, `4164878` security headers, `de20b5e` `scoped.test.ts`.

Database: `npx supabase db reset` applies the 11 migrations, including `20261030001100_review_fixes.sql`, and the seed. `npx supabase test db` passes 5 files and 153 tests (`db-reset-pgtap.txt`). The new `005_review_fixes.test.sql` has 17 assertions:
- `create_organization` raises `org_creation_disabled` while `private.app_settings` is empty.
- `anon` and `authenticated` cannot execute `sync_app_settings` (a user's call fails with 42501).
- After the service role syncs `true`, `create_organization` works. Syncing `false` closes it again.
- The bucket limit follows the synced value, and out-of-range values are rejected.
- `set_column_ranks` rewrites every rank in the OPS todo column but leaves `updated_at` and `last_actor_id` unchanged on every row and writes no activity.
- A rank change outside a rebalance still bumps `updated_at`.
- A revoked token cannot be un-revoked.

A first run failed the `updated_at` assertion because `search_vector` is a generated column and is NULL in `NEW` inside a BEFORE trigger. The trigger now leaves it out of the comparison. `npm run db:types` added `sync_app_settings` to `database.types.ts`.

Static checks (all exit 0, at `de20b5e`): `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (18 files, 212 tests), `npm run check:i18n` (702 keys per locale, 140 required code/enum keys), `npm run build`, `npm run check:no-admin-in-client` (60 files, no hits). New unit tests:
- `src/lib/errors/sentry-url.test.ts` (51 tests). The allow-list accepts sentry.io, *.sentry.io and operator hosts with an optional port. It rejects other hosts, look-alike hosts, IP literals, http outside localhost, paths, `?`, `#`, backslashes and userinfo. Localhost is accepted only in development. The form schema rejects the same shapes. `isPublicAddress` blocks loopback, RFC 1918, link-local/metadata, CGNAT, multicast, ULA and IPv4-mapped IPv6.
- `src/server/db/scoped.test.ts` (7 tests). It covers the forced org filter (`organization_id`, or `id` for organizations), forced `organization_id` on insert and upsert, no writes to organizations, the table allow-list, select-only `tickets`/`ticket_cards`, and `p_org_id` overriding the caller's value.

Runtime checks: the dev server (`next dev`) ran in the background on http://localhost:3000 and was stopped at the end. Its startup log shows `app_settings.synced` (`src/instrumentation.ts`).
- Org creation flag (`org-creation-flag-live.txt`): the server was restarted with `ORG_CREATION_ENABLED=false`, and `private.app_settings` changed to `false`. As ana, with the anon key and her JWT, `POST /rest/v1/rpc/create_organization` returned HTTP 400 `{"code":"P0001","message":"org_creation_disabled"}`. `POST /rest/v1/rpc/sync_app_settings` returned HTTP 403 (`permission denied for function sync_app_settings`). No org was created. A normal restart synced the flag back to `true`.
- Sentry SSRF (`sentry-ssrf-live.txt`): the base URL was written directly into `integrations.config` to bypass the form, with a fake API token. Each signed `issue_created` POST returned `processed` and created a ticket. Enrichment results:
  - `https://169.254.169.254`: `url_not_allowed`.
  - `https://evil.example`: `url_not_allowed`.
  - `https://sentry.io`: the fetch reached Sentry and got `http_401`.
  - `http://localhost:9` (development): allowed, failed with `network`.
  - Server restarted with `SENTRY_ALLOWED_HOSTS=localtest.me` (resolves to 127.0.0.1), base URL `https://localtest.me`: the DNS check returned `url_not_allowed`.
- Signed ingestion (`generic-ingest.txt`): `npm run send:test-event -- generic minimal --new-event-id` returned 200 `processed`. WEB-13 `occurrence_count` went to 2 (priority high).
- Board move failure (`board-move-failure/`, headless Edge through `playwright-core`, driver copied as `review-board.mjs`): 4/4 passed. Every Next-Action POST was aborted after 1 s. OPS-5 first showed as a pending (pulsing) card in "En revisión". Then the Spanish toast "No se pudo mover el ticket. Revisa tu conexión y vuelve a intentarlo." appeared, the card returned to "Por hacer" without the pending style, and the DB stayed `todo` (screenshots 01–02). With the route removed, the same card moved normally and the DB updated in 226 ms (03). It was then moved back. Console: the known 404 resource and the aborted request (`net::ERR_FAILED`).
- MCP (`mcp-smoke.txt`; tokens inserted by SQL and redacted in the output). The full `npm run mcp:smoke` passes the 7 auth and body-limit checks, including the chunked 413. After that, the SDK `connect` fails on the client side with `write ECONNRESET`, twice in a row and also with the pre-fix `next.config.ts`. No change in this round touches `/api/mcp`. A temp copy of the script without only the chunked-body check (deleted afterwards) passed 53/53 checks: tools, reads, ticket and error context, writes with token attribution, cross-org `not_found`, and error results. The ECONNRESET is not explained; it is recorded here as an open item.

Deviations and residuals:
- DNS rebinding: the private-IP check resolves the host before `fetch`, and `fetch` resolves it again. Pinning the address would need a custom undici dispatcher. The host allow-list is the main control.
- The 5,000-row cap of `set_column_ranks` and full-column rebalances in large done columns were not changed (finding #3, second part).
- Local DB side effects were cleared by the final `db reset`.

## Review fixes round 2

Scope: the 1 MEDIUM and 2 NIT findings in `code-review.md` "Round 2". Environment: Windows, PowerShell, Node 22.23.4, Next 16.4.5 (`next dev`), Docker 28.3.2, Supabase local stack up (imgproxy, edge_runtime and pooler stopped). Evidence files are in `evidence/review-round2/`.

Commits: `e2f6b55` `Connection: close` on the body-limit 413 of `/api/mcp` and the webhook routes, `2d3e73b` payload values in description cells as inline code with `describe.test.ts`, `892e058` test type fix.

Static checks (all exit 0, at `892e058`): `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (19 files, 215 tests), `npm run build`.

- Finding #1, chunked 413 (`chunked-repro.mjs`, outputs `chunked-repro-*.txt`). The driver sends a warm-up POST, an 8 × 256 KiB chunked POST, then 4 small POSTs on the same `fetch` (undici) pool. Before the fix, 3 of 10 runs failed one follow-up request with `ECONNRESET`, and the 413 carried `connection: keep-alive`. After the fix, the 413 carries `connection: close` (Next 16 passes the header through), and 10 of 10 runs passed against `/api/mcp`. Against `/api/webhooks/generic/<uuid>` (1 MiB limit) 6 of 6 runs passed with the same `connection: close` 413 and four `404` follow-ups. Draining was not needed, so it was not added.
- Finding #1, full smoke (`mcp-smoke.txt`, tokens inserted by SQL and redacted; the active token was revoked afterwards). The unmodified `npm run mcp:smoke` passed 54/54 checks three times in a row, including "2 MiB chunked body (no Content-Length) → 413" followed by the SDK `connect`. `scripts/mcp-smoke.ts` is unchanged.
- Finding #2: `src/server/ingestion/describe.test.ts` renders the description through the app's `Markdown` component. `https://…`, `www.…` and an email in environment/release/service produce `<code>` and no `<a>`. Pipes and backticks stay inside one cell, and a missing value shows the plain `—` placeholder.
- Finding #3, attachments after the `storage.info()` change (`round2-attachments.mjs`, headless Edge through `playwright-core`, screenshots and `results.json` in `attachments/`): 4/4 passed as ana@demo.local on OPS-5.
  - AC 21: an 8×8 PNG uploads and previews inline (naturalWidth 8). `attachments.size_bytes` is 75, equal to the storage object size and the file size (01).
  - AC 21 download: the download button opens a signed `/storage/v1/object/sign/attachments/…` URL, which returns 200 with the identical 75 bytes.
  - AC 22: a 26 MB file shows "El archivo supera el tamaño máximo permitido." / "El máximo es 25 MB.", and the object and row counts are unchanged (02).
  - AC 22, bypassing the UI: a 26 MB direct Storage upload with ana's JWT is rejected (`413 Payload too large`), and no object is stored.
  - Console: only the known 404 resource. The dev log has no errors.

Local DB side effects (not reset): two API tokens named `round2 smoke` / `round2 revoked` (both revoked), the smoke's tickets and comments, and one PNG attachment on OPS-5. `npm run db:reset` restores the seed. The dev server was stopped.

## Feature: subtasks

Scope: subtasks as full tickets of type `subtask` (user decisions 1 A, 2 "hidden until the filter is on", 3 A). Environment: Windows, PowerShell, Node 22, Next 16 (`next dev`), Docker running, Supabase local stack up. Evidence files are in `evidence/subtasks/`.

Commits: `4175a08` type, DB rules, cascade delete, seed and pgTAP; `28914f1` UI, queries and actions (wip, recovered after the interrupted run); `edcdae1` breadcrumb, MCP parent/subtasks and close warning; `c7f535c` UI and MCP evidence; `80362fc` README.

Recovery of the interrupted work: three files were cut mid-write by shell interpolation. `TicketDetail.tsx` had lost two template literals (the progress bar width and the subtask link `href`), and `ticket-detail.ts` had two literal `` `n `` sequences instead of newlines. They were fixed, the missing es/en messages were added, and the tree typechecked before the wip commit.

Decisions:
- The list follows the board: subtasks are hidden by default and shown with "Mostrar subtareas" / "Show subtasks" (`?subtasks=1`) or with the type filter `type=subtask`. Both views count the same tickets. "Limpiar filtros" also clears `subtasks`.
- MCP `create_ticket` and `update_ticket` keep the single `parent` argument. It takes a ticket key or a uuid, so it covers both parentKey and parentId. `search_tickets` returns subtasks unless `type` filters them out, as before (agents see everything).
- MCP `get_ticket` returns `parent`, `children` (tickets of an epic), `subtasks` and `subtaskProgress` ({done, total}). Before this feature, only epics had children, so `children` keeps its meaning.
- `transition_ticket` returns `openSubtasks` (0 unless the ticket landed in a done status) and a `warning` string when it is above 0. The board (drag or card menu) and the detail status field share the `moveTicket` action and show a warning toast without blocking.
- The detail sidebar gained a Status field so the warning can be shown from the detail view.
- Subtask icon: `CornerDownRight` in teal.
- `npm run db:types` produced no diff (the types were updated in `4175a08`).

Static checks (all exit 0): `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (20 files, 225 tests, including `src/lib/domain/subtasks.test.ts`), `npm run build`, `npm run check:i18n` (722 keys per locale).

Database: `npx supabase db reset`, then `npx supabase test db`: 6 files, 183 tests, PASS (`006_subtasks.test.sql` covers the rules, codes and cascade delete).

UI (`subtasks-ui.mjs`, `playwright-core` driving headless Edge from a temp folder outside the repo, owner@demo.local in org `demo`; output in `ui.txt`, screenshots and `results.json` in `evidence/subtasks/`): 11/11 checks passed.
- The board hides OPS-13, OPS-14 and the MCP-created subtasks by default (01). The toggle sets `?subtasks=1`, survives a reload, and OPS-14 shows its parent `OPS-10` (02).
- OPS-10 detail: "1 de 2 hechas"; the inline "Agregar subtarea" created OPS-25 (DB: type subtask, parent OPS-10), and the progress became "1 de 3 hechas" (03).
- The create dialog with type Subtarea hides the epic picker, blocks submit without a parent ("Elige el ticket padre de la subtarea.") (04), and offers 16 options, all bug/task/story (05). It created OPS-26 under OPS-3.
- Breadcrumbs: OPS-25 shows `.../OPS-10/OPS-25`. OPS-23 shows `Proyectos / Operaciones / Épica OPS-21 / Historia OPS-22 / Subtarea OPS-23` (06).
- The detail Status field moved OPS-10 to Hecho with the toast "OPS-10 se cerró con 2 subtareas abiertas." and DB `status_category=done` (07).
- A pointer drag of OPS-3 to the Hecho column showed "OPS-3 se cerró con 1 subtarea abierta." and the move was saved (08).
- List: the default view has 18 rows and no subtasks. `?type=subtask` lists exactly the 8 subtasks returned by SQL (09).
- EN: "Show subtasks" (10). OPS-22 shows "Subtasks" and "0 of 2 done" (12). The delete confirmation reads "Its subtasks, comments, attachments and error links will be deleted." (11). The ES confirmation reads "Se eliminarán sus subtareas, ...".
- Console: one 404 resource and three hydration warnings. The dev log shows that the warnings are the `caret-color: transparent` style that Playwright injects for screenshots, as in earlier features. The dev log also has `Invalid Refresh Token` auth errors around the MCP smoke. They do not come from the subtask changes.

MCP (`mcp-subtasks.ts`; tokens inserted with the service role and redacted, the active one revoked afterwards; output in `mcp.txt`):
- The unmodified full `npm run mcp:smoke` passed 55/55 checks and exited 0.
- Subtask walkthrough, 20/20 checks passed:
  - The tool schemas list type `subtask`, and `get_ticket` / `transition_ticket` expose `parent`, `subtasks` and `openSubtasks`.
  - It created epic OPS-21, story OPS-22 under it, and subtasks OPS-23 (parent by key) and OPS-24 (parent by id).
  - `get_ticket OPS-22` returned subtasks OPS-23 and OPS-24, `subtaskProgress {done:0,total:2}` and parent OPS-21. `get_ticket OPS-23` returned parent OPS-22.
  - `search_tickets type=[subtask]` returned only subtasks, each with its `parentKey`.
  - `transition_ticket OPS-22 done` succeeded with `openSubtasks: 2` and "Closed with 2 open subtasks.". OPS-1 (no subtasks) returned `openSubtasks: 0` and no warning.
- Negative cases, all rejected with the expected code:
  - Subtask under epic OPS-21: `invalid_subtask_parent`.
  - Subtask under subtask OPS-23: `invalid_subtask_parent`.
  - Subtask without a parent: `subtask_requires_parent`.
  - Parent in another project (WEB-2): `invalid_subtask_parent`.
  - Changing a subtask's type: `subtask_type_change`.
  - Turning task OPS-9 into a subtask: `subtask_type_change`.
  - Turning OPS-10 (has subtasks) into an epic: `has_subtasks`.
  - Clearing a subtask's parent: `subtask_requires_parent`.
  - The first run also tried to make OPS-17 an epic. OPS-17 already has an epic parent, so the DB returned `epic_cannot_have_parent` first, which is correct. The case was moved to OPS-10, which has no epic.

Local DB side effects (not reset): two runs of the MCP walkthrough (OPS-15 to OPS-24, including the smoke's tickets), two revoked tokens per run, OPS-25 and OPS-26 from the UI, and OPS-1, OPS-3, OPS-10 and OPS-22 moved to done. `npm run db:reset` restores the seed. The dev server was stopped, and port 3000 is free.

## Feature: subtasks - review fixes

Fixes for `code-review-subtasks.md` (3 MEDIUM, 6 NIT), commits `08aaf71..5f06428` on main. Evidence is in `evidence/subtasks-review/`.

Static checks (all exit 0): `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (21 files, 229 tests; new: `src/lib/board/cards.test.ts` and the done -> done cases in `src/lib/domain/subtasks.test.ts`), `npm run build`, `npm run check:i18n` (723 keys per locale, 1 new: `tickets.delete.descriptionWithSubtasks`).

Database: `npx supabase db reset` applied the new `20261030001400_hierarchy_locks.sql`. Then `npx supabase test db`: 6 files, 185 tests, PASS. `006_subtasks.test.sql` gained the project-delete cascade (a project with subtasks deletes cleanly and leaves no tickets).

Concurrency (`npm run check:hierarchy-race`, `scripts/hierarchy-race-check.ts`): two psql sessions in the DB container per scenario. Session 1 writes and keeps its transaction open, session 2 runs the conflicting write.
- Before the migration (`race-before-fix.txt`): 6/6 FAIL. Session 2 never waited (`wait=Client`), both transactions committed, and each scenario left 1 row with an invalid parent.
- After the migration (`race-after-fix.txt`, and again after the final reset): 6/6 PASS. Session 2 waited on a row lock (`wait=Lock`), then failed with the expected rule, and no invalid rows remained:
  - subtask insert, then parent story -> epic: `has_subtasks`
  - parent story -> epic, then subtask insert: `invalid_subtask_parent`
  - subtask re-parent, then new parent task -> epic: `has_subtasks`
  - parent task -> epic, then subtask re-parent: `invalid_subtask_parent`
  - story insert under an epic, then epic -> task: `epic_has_children`
  - epic -> task, then story insert under it: `invalid_parent`

MCP (`mcp-review.ts`; tokens inserted with the service role and redacted, the active one revoked afterwards; output in `mcp.txt`), dev server in the background:
- The full `npm run mcp:smoke` passed every check (54 PASS lines, 0 FAIL) and exited 0.
- Close warning, 5/5: story OPS-16 with one open subtask. `todo -> done` returned `openSubtasks: 1` and "Closed with 1 open subtask.". `done -> done` returned `openSubtasks: 0` and no `warning`. `done -> in_progress` did not warn. `in_progress -> done` warned again.

UI (`review-ui.mjs`, `playwright-core` driving headless Edge from a temp folder outside the repo, owner@demo.local; output in `ui.txt`, screenshots and `results.json` in `evidence/subtasks-review/`): 8/8 checks passed. A page-level MutationObserver recorded every close-warning toast.
- Board drag of OPS-10 (1 open subtask) from En curso to Hecho: exactly 1 toast, "OPS-10 se cerró con 1 subtarea abierta.", DB `done` (01).
- Reorder within Hecho: OPS-10 moved from 2nd to 1st (rank `a0V` -> `Zz` in the DB, so the move reached the server). No new toast appeared (02).
- Detail Status field on OPS-16: done -> En curso showed no toast. En curso -> Hecho showed exactly 1 toast (03).
- Parent picker: 320 newer tasks were inserted, so 324 bug/task/story tickets are newer than OPS-10. OPS-13's Parent field still showed OPS-10. The preloaded list (301 options) did not contain OPS-3. Typing "OPS-3" listed OPS-3 first, and picking it saved parent OPS-3 in the DB, which still showed after a reload (04). In the create dialog (type Subtarea), the search "Logs duplicados" found old OPS-5, and the subtask was created under it. The bulk tasks were deleted afterwards.
- List `?type=subtask`: "Mostrar subtareas" is checked and disabled. The default list shows it unchecked and enabled (05).
- Delete text: story OPS-16 mentions subtasks in ES and EN. Subtask OPS-13 (ES) and epic WEB-1 (EN) use the text without subtasks.
- Console: one 404 resource and one hydration warning, the same pair as in earlier runs. The dev log has one server error from the first, discarded UI run: its bulk test rows used invalid rank keys (`zzzz0320`), which broke `createTicket`. The script now uses valid keys, and the rerun on a fresh reset had no server errors.

Local DB side effects (not reset): the MCP smoke and review tickets (OPS-15 to OPS-17), two revoked tokens, OPS-338 from the create dialog, OPS-13 re-parented to OPS-3, and OPS-10 and OPS-16 moved to done. `npm run db:reset` restores the seed. The dev server was stopped, and port 3000 is free.

## Fix: projects page overflow

Report: on `/es/demo/projects` the ticket rows ran out of the project cards. Reproduced in headless Edge (`measure.mjs`, `playwright-core` from a temp folder outside the repo, owner@demo.local), comparing each card's `getBoundingClientRect` with every descendant's, plus `scrollWidth`/`scrollHeight` vs `clientWidth`/`clientHeight`. Results are in `evidence/projects-overflow/{before,after}-*.json`.

- Before (light): 1440 px: OPS `scrollWidth` 551/542, WEB 559/542. 1024 px: OPS 551/358, WEB 559/358, rows up to 200 px past the card's right edge, page `scrollWidth` 1200/1024. 768 px: two 232 px cards; OPS, WEB and TES rows past the edge by 104 to 328 px, page 1072/768. 390 px: cards grew to 585 px, page 601/390. No vertical overflow (the list is already capped at 5 tickets).
- Cause: `CardContent` is `display: grid` with an implicit `auto` column, and the `ul` grid item has the default `min-width: auto`. The title span uses `truncate` (`white-space: nowrap`), so the row's min-content width is the whole title on one line, and the grid column grew to it. Below `md` the same thing happened in the page and list grids, which also use `auto` columns, so the whole page widened. At 768 px the sidebar (240 px) leaves two 232 px columns, and the fixed parts of a row (icon, key, priority, status badge) did not fit there even with an empty title.
- Fix (`src/app/[locale]/[orgSlug]/projects/page.tsx`): `grid-cols-1` (`minmax(0, 1fr)`) on the page, list and card-content grids, `min-w-0` on the card, title, list, rows and links, `shrink-0` on the settings button, and the key changed from `w-16` to `min-w-16 shrink-0 whitespace-nowrap` so longer keys (`LOAD-1000`) do not overlap the title. Two columns now start at `lg` instead of `md`. Card height stays bounded by the existing cap of 5 recently updated tickets. A "Ver todos" / "View all" link (`projects.viewAll`) next to the heading opens the project's list.
- After: 1440, 1024, 768 and 390 px, light and dark (`html.dark` confirmed): every card has 0 descendants outside its box, `scrollWidth == clientWidth` and `scrollHeight == clientHeight`, and the page `scrollWidth` equals the viewport.
- Checks: `format:check`, `lint`, `typecheck`, `test` (229 passed) and `check:i18n` (724 keys per locale) pass. `npm run build` was skipped because the user's dev server is running.
