# Design: Jira clone with MCP server and error-to-ticket ingestion

Status: revision 5. It addresses both findings of the fourth review in `design-review.md` (0 HIGH, 1 MEDIUM, 1 NIT). §22 lists the response to each finding of that review. §21, §20, and §19 keep the responses to the third, second, and first reviews for history. Source of truth for requirements: `requirements.md` in this folder. Requirement ids (MT-1, TKT-2, ING-9, AC 11…) are referenced throughout.

## 0. Overview

The product is a single Next.js App Router application backed by Supabase (Postgres, Auth, Realtime, Storage). Humans use server-rendered pages under `/[locale]/[orgSlug]/…` and mutate data through server actions that run with the user's Supabase session, so Row Level Security (RLS) is the primary authorization layer. Machines use three kinds of route handlers: the MCP endpoint (`/api/mcp`), the ingestion webhooks (`/api/webhooks/<source>/<integrationId>`), and one cron route. These handlers authenticate with an API token or a signature, resolve exactly one organization from that credential, and then use the service-role client through an org-scoped wrapper. All business rules that must hold for every path (ticket numbering, epic rules, last-owner protection, activity logging, status validation, cross-org consistency) live in Postgres as constraints, triggers, and SQL functions, so the UI, MCP, and ingestion cannot diverge. Pure TypeScript modules under `src/lib/` hold the logic that is easiest to test in isolation: fingerprinting, source normalizers, signature verification, priority mapping, and the dedup decision. Those modules are unit-tested with Vitest against committed fixtures. The AWS side is a dependency-free TypeScript Lambda plus a SAM template under `aws/log-forwarder/`.

The repository is empty today apart from `.gitignore` and `.agents/`. Nothing has to be migrated or preserved.

## 1. Technology stack (locked once this design is approved)

| Concern | Choice | Notes |
|---|---|---|
| Runtime | Node.js 22 LTS (local and Vercel) | `"engines": { "node": ">=22" }`, `.nvmrc` = `22` |
| Package manager | **npm** with committed `package-lock.json` | npm ships with Node on Windows/macOS/Linux, so no extra install (PORT-1/3). |
| Framework | Next.js 16.x (latest stable, 16.4.x at review time), App Router, React 19, TypeScript `strict` | Request interception lives in `src/proxy.ts` (Next 16 renamed `middleware.ts` to `proxy.ts`). |
| Styling/UI | Tailwind CSS v4, shadcn/ui (`npx shadcn@latest`), `lucide-react` icons, `next-themes` (light/dark), `sonner` toasts | |
| Forms | `react-hook-form` + `@hookform/resolvers/zod` (shadcn `Form`) | The server re-validates with the same zod schema. |
| Validation | `zod@^4`, imported from `"zod"` | One zod major for the whole app. The MCP SDK declares zod as a regular dependency accepting `^3.25 \|\| ^4.0`, so zod 4 satisfies it and MCP tool schemas and app schemas are shared. |
| Supabase | `@supabase/supabase-js` 2.x, `@supabase/ssr` latest, Supabase CLI via `npx supabase` (devDependency `supabase`), Postgres **17** (`[db] major_version = 17` in `config.toml`) | PG15+ is required for `ON DELETE SET NULL (column)` (§4.3). |
| i18n | `next-intl` 4.x (4.14.x at review time) | |
| MCP | `@modelcontextprotocol/sdk` **`1.26.0` (exact pin)** (`McpServer`) served through **`mcp-handler` `1.1.0` (exact pin)**, Vercel's Next.js adapter for the official SDK, Streamable HTTP | `mcp-handler` 2.x targets `@modelcontextprotocol/server` 2.x and is not compatible with the locked SDK. 1.1.0 peer-depends on exactly `@modelcontextprotocol/sdk@1.26.0`. Both are pinned without `^` in `package.json`, and upgrading either is a deliberate change. See §7.1. |
| Drag and drop | `@dnd-kit/core` + `@dnd-kit/sortable` (keyboard sensor built in) | |
| Ordering | `fractional-indexing` (`generateKeyBetween`) | |
| Markdown | `react-markdown` + `remark-gfm` + `rehype-sanitize`. No `rehype-raw`. | SEC-6 |
| Tests | Vitest (unit), pgTAP via `npx supabase test db` (RLS and DB invariants), `selfsigned` devDependency (SNS test certificates) | |
| Lint/format | ESLint flat config (`eslint-config-next`), `eslint-plugin-i18next` (`no-literal-string`, JSX text only), Prettier + `prettier-plugin-tailwindcss` | |
| Scripts runner | `tsx` for `scripts/*.ts` (cross-platform, no bash) | PORT-1 |
| AWS | SAM (`template.yaml`, `Transform: [AWS::LanguageExtensions, AWS::Serverless-2016-10-31]`), Lambda runtime `nodejs22.x`, built with esbuild through SAM `Metadata.BuildMethod: esbuild` | |

## 2. Architecture and folder structure

### 2.1 Request paths

| Path | Caller | Auth | Supabase client | Authorization |
|---|---|---|---|---|
| Pages (`src/app/[locale]/**`) | Browser | Supabase session cookie (`@supabase/ssr`) | `createServerClient` (anon key + user JWT) | RLS |
| Server actions (`src/server/actions/**`) | Browser via forms/`startTransition` | Same cookie | Same user client | RLS + SQL function checks |
| Client components (board realtime, uploads, signed URLs) | Browser | Session | `createBrowserClient` | RLS / storage policies |
| `/auth/confirm`, `/auth/callback` route handlers | Email links | One-time token | User client | Supabase Auth |
| `/api/mcp` | MCP clients | `Authorization: Bearer <api token>` | Service-role client via `scopedDb(orgId)` | App code: org from token, member-level capabilities |
| `/api/webhooks/{sentry,aws-sns,aws-logs,generic}/[integrationId]` | Sentry, SNS, Lambda, third parties | HMAC / SNS signature | Service-role client via `scopedDb(orgId)` | Org from integration row |
| `/api/cron/process-pending` | Vercel Cron (daily on Hobby, every 10 min on Pro), or a manual call | `Authorization: Bearer ${CRON_SECRET}` | Service role | n/a |

Server components are the default everywhere. A component becomes a client component only for interactivity: board drag and drop, realtime subscription, dialogs/forms, language/theme/org switchers, upload widget, collapsible panels. Mutations from the UI always go through server actions, never through ad-hoc route handlers (QUAL-2). Route handlers exist only for machines and for auth email links.

### 2.2 Where the service-role key is used

`SUPABASE_SERVICE_ROLE_KEY` is read only in `src/lib/supabase/admin.ts`, which starts with `import "server-only"`. It is imported only by:

- `src/server/db/scoped.ts` (`scopedDb(orgId)`, the org-scoped wrapper used by all MCP and ingestion code, §2.3),
- `src/server/db/bootstrap.ts` (`adminBootstrap`, the few pre-org lookups, §2.3),
- `scripts/**` (local dev tooling, not bundled).

MCP tools, the ingestion pipeline, retry, cron, and Sentry enrichment never touch the raw admin client. They call `scopedDb(orgId)` or an `adminBootstrap.*` function.

An ESLint `no-restricted-imports` rule forbids importing the admin module from any other path. It lists both the alias path and glob patterns so relative imports are caught too: `paths: ["@/lib/supabase/admin"]`, `patterns: ["**/supabase/admin", "**/lib/supabase/admin*"]`. The rule is turned off only for `src/server/db/scoped.ts`, `src/server/db/bootstrap.ts`, and `scripts/**`. A second rule restricts imports of `@/server/db/bootstrap` to `src/server/mcp/auth.ts`, `src/server/ingestion/pipeline.ts`, and `src/server/ingestion/cron.ts`. The real guard is still `import "server-only"`, which makes the build fail if a client component reaches the module. The delivery-retry server action (ING-7) does not import it directly. It first checks the caller is an org admin with the user client, then calls `retryDeliveries()` from `src/server/ingestion/retry.ts`. This is the only place a UI-triggered flow reaches the service role, and it counts as a "server-only utility called by the ingestion handlers" under SEC-2. AC 54 is verified with `npm run check:no-admin-in-client` (a script that greps `.next/static` for the service-role key value and for the module path).

### 2.3 Org-scoped data access for service-role code (MT-6)

`src/server/db/scoped.ts` exports `scopedDb(orgId, opts?: { client?: SupabaseClient })`. It creates (and memoizes per process) the admin client itself. `opts.client` exists only so unit tests can inject a mock. It returns an object with:

- `from(table)` returning a builder whose `select/update/delete` always add `.eq("organization_id", orgId)`, and whose `insert/upsert` always set `organization_id = orgId` and override any value passed in.
- `rpc(name, args)`, which always injects `p_org_id = orgId`. Every SQL function that service-role code calls takes `p_org_id` and checks it against the target rows.

**Table allow-list.** `from()` accepts only a compile-time union `OrgScopedTable` of tables that have a non-null `organization_id`: `organizations` (filtered on `id` instead of `organization_id`), `organization_members`, `projects`, `project_statuses`, `tickets`, `ticket_cards`, `labels`, `ticket_labels`, `comments`, `attachments`, `activity`, `api_tokens`, `integrations`, `integration_deliveries`, `error_groups`, `error_events`. A runtime check throws `scoped_table_not_allowed` for any other name, which guards against `as any` casts. `profiles`, `principals`, and `integration_secrets` are not in the list.

User identities (display name, email, avatar) reach service-role code only by **embedding from an org-scoped row**. For example, `list_members` runs `db.from("organization_members").select("user_id, role, profiles(id, display_name, email, avatar_url)")`. Comment authors and reporters are embedded through the FK, as in `comments.select("…, author:principals(id, kind, display_name)")`. The parent row is org-filtered, so the embedded identity always belongs to someone linked to that org. `MemberRef` email lookup filters `organization_members` with an inner embed: `.select("user_id, profiles!inner(email)").eq("profiles.email", email)`.

**Ticket writes.** Service-role code never runs `db.from("tickets").update()` or `.insert()`. Ticket mutations always go through the RPCs `create_ticket`, `update_ticket`, `move_ticket`, and `set_ticket_labels` (§4.8), which set the transaction-local actor. `scopedDb` enforces this with a type: the builders returned for `tickets` and for the `ticket_cards` view expose only `select` (the view is in the allow-list so that list/search services shared by the UI and MCP `search_tickets` can read it; it carries `organization_id`, so the forced filter applies). A unit test (`scoped.test.ts`) covers the allow-list, the forced filter, the forced `organization_id` on insert, and the read-only `tickets` and `ticket_cards` builders (including that `scopedDb(org).from("ticket_cards").select()` adds `organization_id = org`).

**Bootstrap path (before an org is known).** Five operations run before the org is resolved, or across orgs, and take no `p_org_id`. They live in `src/server/db/bootstrap.ts` as `adminBootstrap`, the only other module that holds the raw admin client:

| Function | Used by | Query |
|---|---|---|
| `findApiTokenByHash(hash: Buffer) → { id, organizationId, name, expiresAt, revokedAt } \| null` | `src/server/mcp/auth.ts` | `api_tokens` select by `token_hash` (unique index) |
| `touchApiToken(tokenId)` | `src/server/mcp/auth.ts` | RPC `touch_api_token` |
| `getIntegrationForIngest(integrationId)` | `src/server/ingestion/pipeline.ts` (§8.1 step 3) | RPC `get_integration_for_ingest` |
| `listDueWork(now) → { deliveries: { id, organizationId }[], enrichments: { eventId, organizationId }[] }` | `src/server/ingestion/cron.ts` | selects only ids and `organization_id` of due deliveries (stranded `pending` with `attempts < 3`, transient `failed` with `attempts < 3`) and pending enrichments (§8.1) |
| `failStrandedDeliveries(now) → { id, organizationId, integrationId }[]` | `src/server/ingestion/cron.ts` | one `update … set status = 'failed', last_error = 'internal_error:stranded'` for `pending` rows older than 5 minutes with `attempts >= 3`, run before `listDueWork` (§8.1) |

Each returns plain data, never a client or builder. As soon as the org is known, the caller switches to `scopedDb(orgId)`: the MCP context, `processDelivery(scopedDb(orgId), deliveryId)`, and the cron loop, which calls `processDelivery` with `scopedDb(row.organizationId)` per row.

MCP tools and ingestion code receive only a `scopedDb`, never the raw admin client. Two DB mechanisms back this up. Composite foreign keys (§4.4) make a row referencing another org's parent impossible. The `actor_required` trigger (§4.6) rejects service-role writes without an attributed principal of the same org.

### 2.4 Folder structure

```
/
├─ .env.example
├─ .nvmrc
├─ package.json / package-lock.json
├─ next.config.ts                 # next-intl plugin, serverExternalPackages: []
├─ eslint.config.mjs, .prettierrc, tsconfig.json, vitest.config.ts
├─ vercel.json                    # daily cron for /api/cron/process-pending (Hobby-compatible)
├─ components.json                # shadcn
├─ messages/
│  ├─ es.json
│  └─ en.json
├─ fixtures/                      # DX-7, used by tests and scripts/send-test-event.ts
│  ├─ sentry/{event_alert.json, issue_created.json, issue_resolved.json, issue_unresolved.json, installation.json, event_latest.json}
│  ├─ sns/{subscription_confirmation.json, alarm_notification_alarm.json, alarm_notification_ok.json, plain_notification.json}
│  ├─ cloudwatch-logs/{node_multiline.json, python_traceback.json, java_stack.json, json_structured.json, control_message.json}
│  └─ generic/{minimal.json, full.json, fault.json}
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/                 # schema only (DX-1)
│  ├─ seed.sql
│  ├─ templates/{magic_link.html, recovery.html, confirmation.html}
│  └─ tests/                      # pgTAP
│     ├─ 001_rls_enabled.test.sql
│     ├─ 002_two_org_isolation.test.sql
│     ├─ 003_roles.test.sql
│     ├─ 004_ticket_invariants.test.sql
│     ├─ 005_privileges.test.sql      # column/function grants, service-only RPCs
│     └─ 006_deletes.test.sql         # ticket/epic/org deletion, member leave
├─ scripts/
│  ├─ send-test-event.ts          # signs and POSTs fixtures to local webhooks
│  ├─ concurrency-check.ts        # AC 11
│  ├─ seed-bulk.ts                # 1,000 tickets for PERF-1
│  ├─ mcp-smoke.ts                # AC 27–31 using the SDK client
│  ├─ check-i18n-keys.ts          # also covered by a Vitest test
│  └─ check-no-admin-in-client.ts # AC 54
├─ aws/
│  └─ log-forwarder/
│     ├─ package.json, tsconfig.json, template.yaml, README.es.md
│     └─ src/{handler.ts, decode.ts, group.ts, chunk.ts, sign.ts, send.ts, config.ts, *.test.ts}
└─ src/
   ├─ proxy.ts                    # next-intl + Supabase session refresh + auth gate
   ├─ i18n/{routing.ts, request.ts, navigation.ts}
   ├─ app/
   │  ├─ layout.tsx               # minimal root (html/body set in [locale]/layout)
   │  ├─ auth/confirm/route.ts    # verifyOtp(token_hash, type)
   │  ├─ auth/callback/route.ts   # exchangeCodeForSession (PKCE fallback)
   │  ├─ api/
   │  │  ├─ mcp/route.ts
   │  │  ├─ webhooks/sentry/[integrationId]/route.ts
   │  │  ├─ webhooks/aws-sns/[integrationId]/route.ts
   │  │  ├─ webhooks/aws-logs/[integrationId]/route.ts
   │  │  ├─ webhooks/generic/[integrationId]/route.ts
   │  │  └─ cron/process-pending/route.ts
   │  └─ [locale]/
   │     ├─ layout.tsx            # NextIntlClientProvider, ThemeProvider, Toaster
   │     ├─ page.tsx              # redirect to last org or /onboarding
   │     ├─ (auth)/               # route group, no URL segment
   │     │  ├─ layout.tsx         # PublicHeader: logo, LocaleSwitcher, ThemeToggle (I18N-3)
   │     │  ├─ {login,signup,forgot-password,reset-password}/page.tsx
   │     │  ├─ onboarding/page.tsx   # create first org (requires a session)
   │     │  └─ invite/[token]/page.tsx
   │     ├─ account/page.tsx      # display name, avatar, locale
   │     ├─ not-found.tsx         # localized 404
   │     ├─ [...rest]/page.tsx    # calls notFound() so unknown paths get the localized 404
   │     └─ [orgSlug]/
   │        ├─ layout.tsx         # resolves org + membership, app shell
   │        ├─ page.tsx           # redirect to /projects
   │        ├─ projects/page.tsx
   │        ├─ projects/[projectKey]/{board,list,settings}/page.tsx
   │        ├─ issues/page.tsx    # cross-project list
   │        ├─ browse/[ticketKey]/page.tsx
   │        └─ settings/{general,members,tokens,integrations}/page.tsx
   │           └─ integrations/[integrationId]/page.tsx  # config + delivery log + retry
   ├─ components/
   │  ├─ ui/                      # shadcn generated
   │  ├─ shell/                   # AppShell, PublicHeader, OrgSwitcher, LocaleSwitcher, ThemeToggle, UserMenu, TimeZoneCookie
   │  ├─ tickets/                 # TicketDetail, TicketFields, CreateTicketDialog, TicketCard, icons
   │  ├─ board/                   # Board (client), Column, useBoardRealtime
   │  ├─ list/                    # FiltersBar, TicketTable, Pagination
   │  ├─ errors/                  # ErrorContextPanel, StackTrace, Breadcrumbs, RequestInfo, RawPayload
   │  ├─ activity/                # ActivityFeed, activity-message.ts
   │  ├─ forms/                   # i18nZodResolver, TranslatedFormMessage
   │  ├─ comments/, attachments/, markdown/
   │  └─ settings/
   ├─ server/
   │  ├─ actions/                 # 'use server' files: auth, orgs, members, invitations, projects, tickets, comments, attachments, labels, tokens, integrations, locale
   │  ├─ services/                # tickets.ts, comments.ts, projects.ts, members.ts, rank.ts: take (db, ctx) and are shared by actions and MCP
   │  ├─ queries/                 # read helpers for server components (getOrgBySlug, getBoard, listTickets…)
   │  ├─ db/{scoped.ts, bootstrap.ts, errors.ts} # scopedDb (table allow-list), adminBootstrap (pre-org lookups), Postgres error → AppError mapping
   │  ├─ auth/{session.ts, require.ts, auth-errors.ts}
   │  ├─ mcp/{server.ts, auth.ts, body-limit.ts, errors.ts, tools/*.ts, dto.ts}
   │  ├─ ingestion/{pipeline.ts, adapters/{sentry,sns,logs,generic}.ts, apply.ts, enrich-sentry.ts, retry.ts, cron.ts, describe.ts}
   │  ├─ http/read-body.ts        # readBodyLimited, shared by webhooks and MCP
   │  └─ log.ts                   # structured JSON logger with redaction
   └─ lib/                        # pure, framework-free (QUAL-3)
      ├─ supabase/{server.ts, client.ts, admin.ts, proxy.ts, database.types.ts}
      ├─ domain/{enums.ts, codes.ts, ticket-key.ts, project-key.ts, slug.ts, rank.ts, result.ts, zod-i18n.ts}
      ├─ crypto/{tokens.ts, hmac.ts, timing-safe.ts}
      ├─ errors/
      │  ├─ normalized.ts         # NormalizedError type + zod schema
      │  ├─ fingerprint.ts        # normalizeMessage, normalizeFrame, computeFingerprint
      │  ├─ priority.ts           # mapPriority
      │  ├─ dedup.ts              # decideDedupAction
      │  ├─ mask.ts               # header/PII masking
      │  ├─ sanitize.ts           # stripNul (deep U+0000 removal)
      │  ├─ stack-parse.ts        # Node/Python/Java/JSON log parsers
      │  ├─ sentry/{verify.ts, normalize.ts, schemas.ts, delivery-key.ts}
      │  ├─ sns/{verify.ts, cert-url.ts, normalize-alarm.ts, schemas.ts}  # schemas: discriminated union on Type
      │  ├─ logs/{normalize.ts, schemas.ts, console-url.ts}
      │  └─ generic/{verify.ts, normalize.ts, schemas.ts}
      └─ markdown/sanitize-schema.ts
```

`src/lib/**` must not import from `next/*`, `@/server/**`, or Supabase clients (except `src/lib/supabase/*`, which is explicitly the client factory folder). An ESLint `no-restricted-imports` override enforces this for `src/lib/{domain,crypto,errors,markdown}/**`.

### 2.5 Proxy (`src/proxy.ts`)

Order of operations per request:

1. Skip paths matched by `config.matcher` exclusions: `/api/*`, `/auth/*`, `/_next/*`, static files.
2. **Locale cookie redirect (before next-intl).** next-intl 4 gates both the `NEXT_LOCALE` cookie lookup and `Accept-Language` on `localeDetection`, and this app sets `localeDetection: false` (§6.3). The proxy therefore applies the cookie itself: when the first path segment is not in `routing.locales` and the `NEXT_LOCALE` cookie value is in `routing.locales`, respond `307` to `/${cookie}${pathname}${search}`. Without a valid cookie, fall through.
3. Run the next-intl middleware (`createMiddleware(routing)`) to get the locale response. It redirects an unprefixed path to `/es` (the default) when step 2 did not redirect.
4. Create a Supabase server client bound to the request/response cookies (the official `updateSession` pattern from `@supabase/ssr`) and call `supabase.auth.getUser()` to refresh the session. Use `getUser()` (or `getClaims()` if available in the installed version), never trust `getSession()` on the server.
5. If the path is protected (anything under `/[locale]/` except `/login`, `/signup`, `/forgot-password`, `/reset-password`, and `/invite/*`; route groups do not appear in URLs, so the proxy uses this explicit list, and `/onboarding` stays protected) and there is no user, redirect to `/[locale]/login?next=<original path+query>`. `next` is validated as a same-origin relative path starting with `/` and not `//` (open-redirect guard), and the same check runs again in the login action.
6. Return the next-intl response with the Supabase cookies copied onto it. If the URL has a valid locale prefix and `NEXT_LOCALE` differs, also set `NEXT_LOCALE=<locale>; Path=/; Max-Age=31536000; SameSite=Lax`.

## 3. Domain enums (language-neutral keys, I18N-4)

Declared once in SQL and mirrored in `src/lib/domain/enums.ts` as `as const` arrays (a Vitest test compares them with `database.types.ts` enum unions).

| Enum | Values (order matters where noted) |
|---|---|
| `org_role` | `viewer`, `member`, `admin`, `owner` (ascending, so `role >= 'member'` works) |
| `ticket_type` | `bug`, `task`, `story`, `epic` |
| `ticket_priority` | `lowest`, `low`, `medium`, `high`, `highest` (ascending, used for sorting) |
| `ticket_source` | `manual`, `mcp`, `sentry`, `cloudwatch_alarm`, `cloudwatch_logs`, `webhook` |
| `status_category` | `todo`, `in_progress`, `done` |
| `principal_kind` | `user`, `api_token`, `integration` (absence of a principal = `system`) |
| `integration_type` | `sentry`, `cloudwatch_sns`, `cloudwatch_logs`, `generic_webhook` |
| `delivery_status` | `pending`, `processed`, `failed`, `ignored` |
| `error_level` | `debug`, `info`, `warning`, `error`, `fatal` (ascending) |
| `enrichment_status` | `not_needed`, `pending`, `done`, `failed` |
| `comment_kind` | `user`, `system` |
| `workflow_mode` | `free`, `restricted` |
| `activity_kind` | `ticket_created`, `field_changed`, `label_added`, `label_removed`, `comment_added`, `comment_edited`, `comment_deleted`, `attachment_added`, `attachment_removed`, `ticket_deleted`, `error_linked`, `error_regressed`, `external_signal` |

Statuses are **not** an enum. They are rows (§4.3) identified by a text `key`, so custom statuses can be added later without altering a type.

## 4. Database schema

All tables live in `public` (exposed to PostgREST) unless marked `private`. The `private` schema is not in `[api].schemas` in `config.toml` and holds only helper functions. Extensions: `pgcrypto` (`gen_random_uuid`, `digest`), `citext`, `unaccent`, `pg_trgm` (all in schema `extensions`, the Supabase default).

**Schema qualification.** Every function in this design runs with `set search_path = ''`, so every reference inside a function body is schema-qualified: `extensions.gen_random_bytes(32)`, `extensions.digest(...)`, `extensions.citext`, `extensions.unaccent(...)`, `public.<table>`, `private.<fn>`. `gen_random_uuid()` lives in `pg_catalog` on PG13+ and needs no prefix. DDL outside functions also qualifies extension objects (`extensions.citext` column types, `using gin (title extensions.gin_trgm_ops)`), so migrations do not depend on the session search path.

**Trigger functions.** Every trigger function is `security definer set search_path = ''`, owned by `postgres` (the table owner, so RLS does not apply inside them). Many of them write tables or columns that `authenticated` has no grant for (§5.0), and some must see rows RLS would hide. The full list: `private.handle_new_user`, `private.seed_project_statuses`, `private.sync_token_principal`, `private.sync_integration_principal`, `private.prepare_invitation`, `private.prepare_api_token`, `private.protect_last_owner`, `private.unassign_removed_member`, `private.forbid_project_key_change`, `private.validate_default_assignee`, `private.assign_ticket_number`, `private.set_ticket_actor`, `private.validate_ticket`, `private.guard_archived_project`, `private.touch_updated_at`, `private.log_ticket_activity`, `private.prepare_comment`, `private.log_comment_activity`, `private.prepare_attachment`, `private.log_attachment_activity`, `private.log_ticket_label_activity`. `auth.uid()` and `auth.role()` read the `request.jwt.claims` setting, so they still return the caller's identity inside a definer function.

Conventions for every domain table:

- `id uuid primary key default gen_random_uuid()`
- `organization_id uuid not null`, plus `unique (organization_id, id)` on parent tables so children can use composite FKs.
- `created_at timestamptz not null default now()`, and `updated_at` maintained by a shared `private.touch_updated_at()` BEFORE UPDATE trigger where the table is mutable.
- An index on `organization_id` (often as the leading column of a composite index).

### 4.1 Migrations (file order)

| File | Contents |
|---|---|
| `20261030000100_extensions_enums.sql` | extensions, `private` schema, all enums |
| `20261030000200_identity_tenancy.sql` | `profiles`, `principals`, `organizations`, `organization_members`, `invitations`, helper functions, auth trigger |
| `20261030000300_projects_tickets.sql` | `projects`, `project_statuses`, `project_status_transitions`, `tickets`, `labels`, `ticket_labels`, numbering and validation triggers |
| `20261030000400_collaboration.sql` | `comments` (without the `delivery_id` FK), `attachments`, `activity`, activity triggers |
| `20261030000500_tokens_integrations.sql` | `api_tokens`, `integrations`, `integration_secrets` |
| `20261030000600_ingestion.sql` | `integration_deliveries`, `error_groups`, `error_events`, `alter table comments add constraint … foreign key (delivery_id)`, the `ticket_cards` view (it needs `error_groups`), `apply_error_occurrence`, `apply_error_signal` |
| `20261030000700_functions_rpc.sql` | `create_organization`, `accept_invitation`, `invitation_preview`, `transfer_ownership`, `create_ticket`, `update_ticket`, `set_ticket_labels`, `move_ticket`, `create_integration`, `set_integration_secrets`, `get_integration_for_ingest`, `touch_api_token` |
| `20261030000800_rls.sql` | `enable row level security` + every policy + the privilege model of §5.0 (table, column, and function grants) |
| `20261030000900_storage.sql` | `attachments` bucket row + `storage.objects` policies |
| `20261030001000_realtime.sql` | `alter publication supabase_realtime add table public.tickets;` and `alter table public.tickets replica identity default;` (explicit, see §10 Realtime) |

`supabase/config.toml` sets `[db] major_version = 17`. The column-list form `ON DELETE SET NULL (col)` used by composite FKs below needs PG15 or later.

### 4.2 Identity and tenancy

**`profiles`**: one row per auth user.
- `id uuid pk references auth.users(id) on delete cascade`
- `email extensions.citext not null` (copied from auth on insert/update)
- `display_name text not null check (char_length(display_name) between 1 and 80)`
- `avatar_url text null`
- `locale text not null default 'es' check (locale = any (private.supported_locales()))`. `private.supported_locales() returns text[]` (`immutable`, `language sql`, returns `'{es,en}'`) is the single SQL list of locales, also used by `organizations.default_locale`, `private.is_reserved_slug`, and `handle_new_user`. Adding a locale means one migration that replaces this function (§17.18). That is listed as a known extra step for I18N-6.
- `created_at`, `updated_at`

**`principals`**: a single identity table for everything that can author, report, or act.
- `id uuid pk`. It equals `profiles.id` for users, `api_tokens.id` for tokens, and `integrations.id` for integrations. The same uuid lets `auth.uid()` be used as a principal id directly.
- `kind principal_kind not null`
- `organization_id uuid null references organizations(id) on delete cascade`. Null for users (they are cross-org), required otherwise (`check ((kind = 'user') = (organization_id is null))`).
- `display_name text not null`. For tokens: `"Agent: <token name>"` (TOK-4). For integrations: `"<Integration type label>: <name>"`, stored as the English form `"Sentry: Prod"`. The UI renders the localized type label plus `name` instead of `display_name` when `kind <> 'user'`.
- `created_at`
- Rows are created by triggers: `on auth.users insert` → `private.handle_new_user()` (security definer) inserts `profiles` (display name = `raw_user_meta_data->>'display_name'`, else the email local part; locale = `raw_user_meta_data->>'locale'` if valid, else `'es'`) and the user principal. `api_tokens` and `integrations` AFTER INSERT triggers insert their principal and keep `display_name` in sync on rename. Principals of revoked tokens and deleted integrations are kept for history. When an integration is deleted, its principal row is not cascaded: `integrations` deletion is a soft delete (`deleted_at`) for this reason (see §4.5).

**`organizations`**
- `id`, `name text not null check (char_length(name) between 2 and 80)`
- `slug extensions.citext not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$' and char_length(slug) >= 2)`
- `default_locale text not null default 'es' check (default_locale = any (private.supported_locales()))`. It sets the language of machine-generated ticket descriptions (§8.12) and of MCP ticket URLs. Admins edit it in Settings → General.
- `created_by uuid references profiles(id) on delete set null`, `created_at`, `updated_at`
- Reserved slugs are rejected by the named constraint `constraint organizations_slug_not_reserved check (not private.is_reserved_slug(slug))`. `private.is_reserved_slug(p text) returns boolean` is `immutable`, `language sql`, and returns `lower(p) = any (array['api','auth','onboarding','invite','account','login','signup','settings','admin','new','_next','static','public']) or lower(p) = any (private.supported_locales())`. Locale codes are reserved so an org slug can never be read as a locale prefix in unprefixed URLs. `toAppError` maps a `23514` on that constraint name to `slug_reserved` (§11).

**`organization_members`**
- `organization_id uuid references organizations(id) on delete cascade`, `user_id uuid references profiles(id) on delete cascade`, primary key `(organization_id, user_id)`
- `role org_role not null default 'member'`, `created_at`, `updated_at`
- Index `(user_id)` for the "my orgs" lookup used by every RLS check.
- Trigger `private.protect_last_owner()` BEFORE UPDATE OR DELETE: if `old.role = 'owner'` and the row stops being an owner (update to a lower role, or delete), and no other owner exists for that org, and the organization row still exists (so cascading org deletion is allowed), it raises `P0001 'last_owner'` (MT-4, AC 4). The org-existence check works because during an `on delete cascade` the parent row is already invisible to the trigger. pgTAP test `003_roles` covers both org deletion and blocked demotion.
- Trigger `private.unassign_removed_member()` AFTER DELETE, declared `security definer set search_path = ''`. Definer is required: when a member leaves, RLS is evaluated after their membership row is gone, so an invoker UPDATE would silently match zero rows. Body:
  1. `if not exists (select 1 from public.organizations where id = old.organization_id) then return old; end if;` (org cascade: the tickets are being deleted too).
  2. `update public.tickets set assignee_id = null where organization_id = old.organization_id and assignee_id = old.user_id;`. `set_ticket_actor` records the caller (`auth.uid()`, the leaver or the removing admin) as `last_actor_id`, so activity shows who caused the unassignment. The archived-project guard (§4.3) allows this specific change, so tickets in archived projects are unassigned too.
  3. `update public.projects set default_assignee_id = null where organization_id = old.organization_id and default_assignee_id = old.user_id;` and the same statement for `public.integrations`. A removed member therefore never stays a default assignee, which would make every later default-assigned ticket creation fail.

**`invitations`**
- `id`, `organization_id` (composite unique), `email extensions.citext not null`, `role org_role not null check (role <> 'owner')`
- `token text not null unique` (32 random bytes, base64url, generated in SQL with `encode(extensions.gen_random_bytes(32),'base64')` then translated to base64url). It is stored in plaintext so admins can copy the link again (ORG-5). Acceptance requires the signed-in email to match (below), so a leaked link alone grants nothing.
- `invited_by uuid references profiles(id) on delete set null`, `expires_at timestamptz not null default now() + interval '7 days'`, `accepted_at`, `accepted_by`, `revoked_at`, `created_at`
- Partial unique index `create unique index invitations_live_email_idx on invitations (organization_id, email) where accepted_at is null and revoked_at is null` (one live invitation per email per org).
- BEFORE INSERT trigger forces `invited_by = auth.uid()`, `token` = a fresh generated value, `accepted_at/accepted_by/revoked_at = null`, and `expires_at = now() + interval '7 days'` for authenticated callers. Column grants (§5.0) also limit what the client can send.

Helper functions (schema `private`, `security definer`, `stable`, `set search_path = ''`):

```sql
private.org_role(p_org uuid) returns org_role
  -- select role from public.organization_members where organization_id = p_org and user_id = (select auth.uid())
private.has_org_role(p_org uuid, p_min org_role) returns boolean
  -- coalesce(private.org_role(p_org) >= p_min, false)
private.is_org_member(p_org uuid) returns boolean   -- has_org_role(p_org, 'viewer')
private.shares_org_with(p_user uuid) returns boolean
  -- p_user = auth.uid() or exists(select 1 from public.organization_members a
  --   join public.organization_members b using (organization_id)
  --   where a.user_id = (select auth.uid()) and b.user_id = p_user)
private.project_archived(p_project uuid) returns boolean
  -- coalesce((select archived_at is not null from public.projects where id = p_project), false)
private.ticket_in_org(p_ticket uuid, p_org uuid) returns boolean
  -- exists(select 1 from public.tickets where id = p_ticket and organization_id = p_org)
private.current_actor() returns uuid
  -- coalesce((select auth.uid()), nullif(current_setting('app.actor_id', true), '')::uuid)
private.is_service_role() returns boolean -- coalesce((select auth.role()) = 'service_role', false)
```

Pure helpers (schema `private`, `immutable`, `security invoker`, `language plpgsql` or `sql`):

```sql
private.try_uuid(p text) returns uuid
  -- begin return p::uuid; exception when invalid_text_representation then return null; end
private.supported_locales() returns text[]                 -- '{es,en}', §4.2 profiles
private.is_reserved_slug(p text) returns boolean           -- §4.2 organizations
private.rank_after(p_max text) returns text                -- §4.8 move_ticket
private.blocked_extensions() returns text[]                -- §5 storage policies
private.immutable_unaccent(p text) returns text            -- §4.3 search_vector
```

`authenticated` gets `usage` on schema `private` and `execute` on these functions only, so policies can call them (§5.0). `service_role` gets `usage` on `private` and `execute` on every function in it, because the invoker RPCs it calls (`create_ticket`, `update_ticket`, `move_ticket`) call `private.is_service_role()` and `private.project_archived()` as the caller. Supabase's default grants to `service_role` cover `public` only, not a schema the migration creates. `private` stays unexposed through the API because it is not in `[api].schemas`.

### 4.3 Projects, statuses, and the per-project ticket number

**`projects`**
- `id`, `organization_id references organizations on delete cascade`, `unique (organization_id, id)`
- `key text not null check (key ~ '^[A-Z][A-Z0-9]{1,9}$')`, `unique (organization_id, key)` (PROJ-1, AC 10). The app uppercases input before submission, so `ops` becomes `OPS` and hits the unique constraint. The DB check would reject lowercase anyway.
- `name text not null check (char_length(name) between 2 and 80)`, `description text null check (char_length(description) <= 5000)`
- `default_assignee_id uuid null references profiles(id) on delete set null`
- `workflow_mode workflow_mode not null default 'free'`
- `ticket_seq integer not null default 0` (the counter, see below)
- `archived_at timestamptz null`, `created_by`, `created_at`, `updated_at`
- Trigger `private.forbid_project_key_change()` BEFORE UPDATE: raises `immutable_field` if `key` or `organization_id` changes (PROJ-2).
- Trigger `private.seed_project_statuses()` AFTER INSERT inserts the four default statuses. It is security definer, because `authenticated` has no write grant on `project_statuses`.
- Trigger `private.validate_default_assignee()` BEFORE INSERT OR UPDATE OF `default_assignee_id` (on `projects` and on `integrations`): when `new.default_assignee_id` is not null and `not exists (select 1 from public.organization_members where organization_id = new.organization_id and user_id = new.default_assignee_id)`, it raises `P0001 'assignee_not_member'`. A user from another org can therefore never be stored as a default.
- No DELETE in MVP. Projects are archived, never deleted (PROJ-3 and the §2.2 matrix ask only for archive). `authenticated` has no DELETE grant or policy on `projects` (§5.0, §5.1). Projects disappear only through organization deletion. `integrations.project_id` keeps the default `no action` FK rule: during an org delete, the cascade removes the org's projects and integrations in the same statement, and `no action` is checked at the end of that statement, so org deletion succeeds (covered by `006_deletes`).
- Archived projects are read-only, for **every** role including the service role. Two layers enforce it:
  - RLS: the `tickets`/`comments`/`attachments`/`ticket_labels` write policies include `not private.project_archived(project_id)`. This gives users a clean rejection.
  - Trigger `private.guard_archived_project()` BEFORE INSERT OR UPDATE on `tickets`, `comments`, `attachments`, and `ticket_labels`. It resolves the project (directly for `tickets`, through `ticket_id` for the others) and raises `P0001 'project_archived'` when `private.project_archived(...)` is true. The service role bypasses RLS but not triggers, so MCP and ingestion get the same rule. There is one exception: an UPDATE on `tickets` that only unassigns is allowed, which lets `unassign_removed_member` clean up archived tickets. The check compares an explicit column tuple, because generated columns such as `search_vector` must not be read in a BEFORE trigger (Postgres computes them after BEFORE triggers), so `to_jsonb(new)` is not used:

  ```sql
  if tg_table_name = 'tickets' and tg_op = 'UPDATE'
     and new.assignee_id is null and old.assignee_id is not null
     and (new.type, new.title, new.description, new.status_id, new.priority, new.parent_id, new.due_date, new.rank)
         is not distinct from
         (old.type, old.title, old.description, old.status_id, old.priority, old.parent_id, old.due_date, old.rank)
  then
    return new;
  end if;
  ```

  `last_actor_id` and `updated_at` are set by other triggers and are deliberately not in the tuple. The immutable columns (`organization_id`, `project_id`, `number`, `key`, `reporter_id`, `source`) are already rejected by `validate_ticket`, which fires earlier (`t20`). DELETE is not guarded, so admins can still delete archived tickets and org deletion can cascade.
- Project ticket counter privacy: `ticket_seq` has no UPDATE or INSERT grant for `authenticated` (§5.0). Only the security-definer numbering trigger changes it.

**`project_statuses`** (the workflow model, TKT-5)
- `id`, `organization_id`, `project_id`, FK `(organization_id, project_id) → projects(organization_id, id) on delete cascade`
- `key text not null check (key ~ '^[a-z][a-z0-9_]{1,31}$')`, `unique (project_id, key)`, `unique (project_id, id)`
- `name text null`. Null means "system status, translate `key` in the UI". A custom status later sets `name`.
- `category status_category not null`, `position smallint not null`, `is_initial boolean not null default false`, partial unique index `(project_id) where is_initial`
- Defaults seeded per project: `todo` (category `todo`, position 0, initial), `in_progress` (`in_progress`, 1), `in_review` (`in_progress`, 2), `done` (`done`, 3).

**`project_status_transitions`**
- `organization_id`, `project_id`, `from_status_id`, `to_status_id`, primary key `(project_id, from_status_id, to_status_id)`, FK `(organization_id, project_id) → projects(organization_id, id) on delete cascade`, and FKs `(project_id, from_status_id)` and `(project_id, to_status_id)` → `project_statuses(project_id, id) on delete cascade`. The project FK pins the org, and the status FKs pin both statuses to that project, so the chain cannot cross orgs.
- Empty in MVP. Rule: when `projects.workflow_mode = 'free'`, every transition between the project's statuses is allowed. When `'restricted'`, a row must exist. Future work adds the editor UI and flips the mode. No breaking migration is needed.

**`tickets`**
- `id`, `organization_id`, `project_id`, FK `(organization_id, project_id) → projects(organization_id, id) on delete cascade`, `unique (organization_id, id)`
- `number integer not null`, `unique (project_id, number)`
- `key text not null`, `unique (organization_id, key)` (set by trigger as `project.key || '-' || number`, immutable)
- `type ticket_type not null default 'task'`
- `title text not null check (char_length(btrim(title)) between 1 and 255)`
- `description text null check (char_length(description) <= 100000)` (Markdown)
- `status_id uuid not null`, FK `(project_id, status_id) → project_statuses(project_id, id)`. The composite FK makes it impossible to use another project's status.
- `status_category status_category not null` (denormalized by trigger from `status_id`, indexed, used for "open vs done")
- `priority ticket_priority not null default 'medium'`
- `assignee_id uuid null references profiles(id) on delete set null`
- `reporter_id uuid not null references principals(id)`
- `parent_id uuid null`, `foreign key (organization_id, parent_id) references tickets(organization_id, id) on delete set null (parent_id)`. The column list matters: a plain `set null` on a composite FK would also null `organization_id`, which is `NOT NULL`, and deleting an epic with children would fail.
- `due_date date null`
- `source ticket_source not null default 'manual'`
- `rank text collate "C" not null` (fractional index, ordering within a status column, VIEW-2)
- `last_actor_id uuid null references principals(id)` (who made the latest write, used by the activity trigger)
- `search_vector tsvector generated always as (to_tsvector('simple', private.immutable_unaccent(coalesce(key,'') || ' ' || title || ' ' || coalesce(description,'')))) stored`. `private.immutable_unaccent(text)` is an `immutable` SQL wrapper around `extensions.unaccent('extensions.unaccent', $1)`, the standard approach for generated columns.
- `created_at`, `updated_at`
- Indexes: `(project_id, status_id, rank)`, `(organization_id, updated_at desc)`, `(organization_id, assignee_id)`, `(organization_id, priority)`, `(organization_id, source)`, `(parent_id) where parent_id is not null`, `gin (search_vector)`, `gin (title extensions.gin_trgm_ops)` (used for short fuzzy queries < 3 chars that tsquery handles poorly).

**Ticket number generation (TKT-2, AC 11).** BEFORE INSERT trigger `private.assign_ticket_number()` (security definer):

```sql
update public.projects
   set ticket_seq = ticket_seq + 1
 where id = new.project_id and organization_id = new.organization_id
returning ticket_seq, key into new.number, v_key;
if not found then raise exception using errcode = 'P0001', message = 'project_not_found'; end if;
new.key := v_key || '-' || new.number;
```

The `UPDATE … RETURNING` takes a row lock on the project row, so concurrent inserts into the same project serialize on that lock for the duration of their transaction and each reads the committed value of the previous one. A rolled-back insert also rolls back its increment, so numbers never repeat. Gaps can appear only after deletes, which is allowed. The alternatives were considered and rejected: a Postgres `SEQUENCE` per project needs DDL at project creation and is awkward under RLS and `db reset`, and `max(number)+1` races. Any client-supplied `number`/`key` is overwritten. The cost is that ticket creation in one project is serialized. That is acceptable at this scale because the lock is held only for a single short transaction.

Other ticket triggers (BEFORE INSERT OR UPDATE unless noted, all `security definer`, `search_path = ''`):

1. `private.set_ticket_actor()`. The actor is derived, never trusted from the row:
   - `auth.role() = 'authenticated'`: `new.last_actor_id := auth.uid()`. On INSERT also `new.reporter_id := auth.uid()` and `new.source := 'manual'`. Client-sent values are ignored, so users cannot spoof attribution.
   - `auth.role() = 'service_role'`: `v_actor := nullif(current_setting('app.actor_id', true), '')::uuid`. If `v_actor` is null, or it is not a principal with `organization_id = new.organization_id` (token or integration) and not a user who is a member of `new.organization_id`, raise `P0001 'actor_required'`. Otherwise `new.last_actor_id := v_actor`, and on INSERT `new.reporter_id := v_actor`. A service-role write that forgets to set the actor fails loudly instead of inheriting `old.last_actor_id`.
   - No JWT (seed, migrations, `postgres`): the row's own `last_actor_id`/`reporter_id` are kept, and a null actor is recorded as `system`.
   - `app.actor_id` is set only with `set_config('app.actor_id', …, true)` (transaction-local) inside the RPCs of §4.8.
2. `private.validate_ticket()`:
   - `new.type = 'epic' and new.parent_id is not null` → `epic_cannot_have_parent`
   - `new.parent_id` set → the parent must exist, be in the same project, have `type = 'epic'`, and differ from `new.id`, else `invalid_parent`
   - On UPDATE, `old.type = 'epic' and new.type <> 'epic'` while children exist → `epic_has_children`
   - `new.assignee_id` set → it must be a member of `new.organization_id`, else `assignee_not_member`
   - On UPDATE: `organization_id`, `project_id`, `number`, `key`, `reporter_id`, `source` are immutable → `immutable_field`
   - On every INSERT and UPDATE, set `new.status_category` from `project_statuses` for `new.status_id`, so a client can never write a category that disagrees with the status. `status_category` also has no column grant for `authenticated`.
   - Status change on UPDATE: if the project is `restricted`, require a transition row, else raise `transition_not_allowed`.
3. `private.guard_archived_project()` (above).
4. `private.touch_updated_at()`.
5. AFTER INSERT/UPDATE/DELETE `private.log_ticket_activity()` (§4.6).

Trigger names are prefixed so Postgres fires them in the listed order (`t10_set_actor`, `t20_validate`, `t30_guard_archived`, `t40_number` for the numbering trigger on INSERT, `t90_touch`). Postgres orders same-timing triggers alphabetically by name.

**`labels`**
- `id`, `organization_id`, `unique (organization_id, id)`, `name text not null check (char_length(btrim(name)) between 1 and 50)`, `color text null check (color ~ '^#[0-9a-fA-F]{6}$')`
- `create unique index labels_org_lower_name_idx on labels (organization_id, lower(name))` (TKT-7, case-insensitive)

**`ticket_labels`**
- `organization_id`, `ticket_id`, `label_id`, primary key `(ticket_id, label_id)`
- FKs `(organization_id, ticket_id) → tickets(organization_id, id) on delete cascade` and `(organization_id, label_id) → labels(organization_id, id) on delete cascade`
- Index `(organization_id, label_id)`

**`ticket_cards` view** (created in migration `…0600` because it reads `error_groups`; `with (security_invoker = true)`, so RLS of the underlying tables applies). It provides board/list/realtime refetch rows: ticket columns minus description, status key, assignee display name and avatar, labels as `jsonb_agg({id,name,color})`, `label_ids uuid[]` (for the list filter, §10), and `error_count` (sum of `error_groups.occurrence_count` for the ticket, null if none).

### 4.4 Collaboration and activity

**`comments`**
- `id`, `organization_id`, `ticket_id`, FK `(organization_id, ticket_id) → tickets(organization_id, id) on delete cascade`
- `author_id uuid not null references principals(id)`
- `kind comment_kind not null default 'user'`
- `body text not null check (char_length(body) between 1 and 20000)`. For `system` comments it holds an English rendering (for MCP and as a fallback).
- `system_kind text null` (`error_occurrences`, `error_regressed`, `external_resolved`, `external_unresolved`, `external_assigned`, `external_ignored`, `alarm_ok`) and `metadata jsonb not null default '{}'` (used by the UI to render a translated sentence)
- `delivery_id uuid null`, `foreign key (organization_id, delivery_id) references integration_deliveries(organization_id, id) on delete set null (delivery_id)` (added in migration `…0600`), with a partial unique index `(delivery_id, system_kind) where delivery_id is not null` (idempotent signal comments on retry)
- `edited_at timestamptz null`, `created_at`, `updated_at`
- Index `(ticket_id, created_at)`
- Trigger: for authenticated callers, force `author_id = auth.uid()` and `kind = 'user'` on insert. On update, only `body` may change and `edited_at := now()` is set (`immutable_field` otherwise). Service-role inserts require `author_id` to be a principal of the same org (`actor_required`).
- The archived-project guard (§4.3) applies on INSERT and UPDATE.

**`attachments`**
- `id`, `organization_id`, `ticket_id` (composite FK to tickets, cascade)
- `storage_path text not null unique`, of the form `<organization_id>/<ticket_id>/<uuid>-<sanitized name>` (check: starts with `organization_id::text || '/' || ticket_id::text || '/'`)
- `file_name text not null check (char_length(file_name) between 1 and 255)`, `mime_type text not null`, `size_bytes bigint not null check (size_bytes > 0)`
- `uploaded_by uuid not null references principals(id)`, `created_at`
- Trigger forces `uploaded_by = auth.uid()` for authenticated callers.
- On ticket delete the rows cascade. The server action `deleteTicket` removes the storage prefix `<org>/<ticket>/` first, while still allowed by storage policies, then deletes the ticket.

**`activity`** (append-only audit, COL-4)
- `id bigint generated always as identity primary key`
- `organization_id uuid not null references organizations on delete cascade`
- `ticket_id uuid null`, `foreign key (organization_id, ticket_id) references tickets(organization_id, id) on delete set null (ticket_id)`. Only `ticket_id` is nulled, and `organization_id` stays intact.
- `ticket_key text not null` (snapshot, so the entry survives ticket deletion)
- `actor_id uuid null references principals(id)` (null = system), `actor_kind text not null` (`user|api_token|integration|system`, denormalized for display)
- `kind activity_kind not null`, `field text null` (`title|description|status|priority|assignee|due_date|parent|type`), `old_value jsonb null`, `new_value jsonb null`, `metadata jsonb not null default '{}'`
- `created_at`
- Index `(ticket_id, created_at)`, `(organization_id, created_at desc)`
- No insert/update/delete policies for any API role. Rows are written only by security-definer triggers.

### 4.5 API tokens and integrations

**`api_tokens`**
- `id`, `organization_id` (composite unique), `name text not null check (char_length(name) between 1 and 80)`
- `prefix text not null` (8 chars, the visible part), `token_hash bytea not null unique` (SHA-256 of the full token string)
- `created_by uuid references profiles(id) on delete set null`, `created_at`, `expires_at timestamptz null`, `last_used_at timestamptz null`, `revoked_at timestamptz null`
- Column privileges (§5.0): the table-level SELECT is revoked from `authenticated`, and SELECT is re-granted on every column except `token_hash`. A column revoke alone would do nothing while the table-level grant exists. UI queries list columns explicitly. The create action inserts with `.insert(row).select("id, prefix, name, created_at, expires_at")`, never `select("*")`, because `returning *` would touch the hidden column and fail with `42501`. Admins can never read the hash.
- BEFORE INSERT trigger forces `created_by = auth.uid()`, `last_used_at = null`, and `revoked_at = null` for authenticated callers.
- Token format: `mt_<prefix>_<secret>`, with `prefix` = 8 base62 chars and `secret` = 32 CSPRNG bytes as base64url (43 chars). That is 256 bits of entropy (SEC-5). It is generated in `src/lib/crypto/tokens.ts` with `crypto.randomBytes`. The hash is `sha256(fullToken)`.

**`integrations`**
- `id` (also the URL id and principal id), `organization_id` (composite unique), `type integration_type not null`, `name text not null check (char_length(name) between 1 and 80)`, `enabled boolean not null default true`
- `project_id uuid not null`, composite FK to `projects(organization_id, id)` (target project, Q5: one per integration)
- `default_priority ticket_priority not null default 'medium'`, `default_assignee_id uuid null references profiles(id) on delete set null`. Membership is validated by `private.validate_default_assignee()` (§4.3) and cleared by `unassign_removed_member` (§4.2).
- `config jsonb not null default '{}' check (jsonb_typeof(config) = 'object')`, validated by zod per type in the server action (§8.2)
- `created_by`, `created_at`, `updated_at`, `deleted_at timestamptz null` (soft delete keeps the principal and history. Deleted integrations behave as unknown, 404).

**`integration_secrets`** (secrets, never readable by `anon`/`authenticated`, ING-1, SEC-1)
- `integration_id uuid primary key references integrations(id) on delete cascade`, `organization_id uuid not null`
- `signing_secret text null`. Generated (32 bytes base64url) for `generic_webhook` and `cloudwatch_logs`. Pasted by the admin for `sentry` (the internal integration's client secret). Null for `cloudwatch_sns`.
- `api_token text null` (Sentry auth token for enrichment, optional)
- `updated_at`
- RLS enabled with **no policies**, plus `revoke all on integration_secrets from anon, authenticated`. Writes go through `set_integration_secrets(...)` (security definer, checks `has_org_role(org,'admin')`). Reads go only through `get_integration_for_ingest(p_integration_id)`. That function is security definer, its EXECUTE is revoked from `public`, `anon`, and `authenticated` and granted only to `service_role`, and its first statement is the `private.is_service_role()` guard (§4.8). An org member who knows an integration id therefore gets `42501` instead of the secrets.
- Decision: a restricted table, not encryption. Supabase Vault would add key management with little benefit while the service role can read everything anyway. Vault is listed as future hardening. Secrets are shown once: the generated secret is returned by the creating server action, and the settings UI afterwards shows only "configured / not configured" and a "rotate" button.

### 4.6 Activity recording (COL-4)

`private.log_ticket_activity()`, AFTER trigger on `tickets`:

- INSERT → one `ticket_created` row (`new_value = {type, priority, status}`).
- UPDATE → one `field_changed` row per changed tracked field (`title, description, status, priority, assignee, due_date, parent, type`). Values are JSON. Status is stored as `{id, key}`, assignee and parent as `{id}` plus a display snapshot (`{id, display_name}` / `{id, key}`). Description values are truncated to 10,000 chars with `metadata.truncated = true`. Unchanged fields produce nothing, which gives "one entry each" (AC 14).
- DELETE → first `if not exists (select 1 from public.organizations where id = old.organization_id) then return old; end if;` (org cascade, nothing to record). Otherwise insert `ticket_deleted` with **`ticket_id = null`**, `ticket_key = old.key`, and `old_value = {id, key, title, type}`. The ticket row is already gone in an AFTER DELETE trigger, so referencing it would violate the FK.
- The actor is `new.last_actor_id` for INSERT/UPDATE. For DELETE it is `private.current_actor()`, which is `auth.uid()` for UI deletes. No service-role path deletes tickets in MVP, because MCP has no delete tool.

Other triggers, with the actor rule for each (`actor_kind` is always read from `principals.kind` for the chosen actor, `system` when the actor is null):

| Trigger | Activity | Actor |
|---|---|---|
| `ticket_labels` INSERT / DELETE | `label_added` / `label_removed` | `private.current_actor()` (the RPC sets `app.actor_id` for service-role callers) |
| `comments` INSERT / UPDATE | `comment_added` / `comment_edited` (every comment kind; for system comments `metadata.system_kind` is copied so the feed can render them compactly) | `new.author_id`. The comment row already carries a validated author, so MCP's plain comment insert (no RPC, no `app.actor_id`) is attributed to the token principal. |
| `comments` DELETE | `comment_deleted` | `coalesce(private.current_actor(), old.author_id)` |
| `attachments` INSERT | `attachment_added` | `new.uploaded_by` |
| `attachments` DELETE | `attachment_removed` | `private.current_actor()` |
| `apply_error_occurrence` (not a trigger) | `error_linked`, `error_regressed` | the integration principal |
| `apply_error_signal` system comment | `external_signal` | the integration principal |

**Cascade safety for child triggers.** Deleting a ticket cascades to `comments`, `attachments`, and `ticket_labels`. Deleting an org cascades to everything. During a cascade the parent row is already invisible to the child's AFTER DELETE trigger. Every child DELETE trigger that writes `activity` (`comments`, `attachments`, `ticket_labels`) therefore starts with:

```sql
if not exists (select 1 from public.tickets where id = old.ticket_id) then
  return old;   -- parent ticket (or its whole org) is being deleted; the ticket_deleted row covers it
end if;
```

All activity-writing trigger functions are `security definer set search_path = ''`, so the existence checks are not hidden by RLS.

Service-role code paths that change labels call `set_ticket_labels(..., p_actor_id)`. For service-role callers that function runs `set_config('app.actor_id', p_actor_id::text, true)` (transaction-local) before touching `ticket_labels`, so `private.current_actor()` resolves to the bot or integration. This is why every multi-step service-role write is a single SQL function: the transaction-local actor must live in the same transaction as the write.

### 4.7 Ingestion tables

**`integration_deliveries`** (ING-4: raw inbound, stored before processing)
- `id`, `organization_id`, `unique (organization_id, id)`, `integration_id`, `foreign key (organization_id, integration_id) references integrations(organization_id, id) on delete cascade`
- `delivery_key text not null`, `unique (integration_id, delivery_key)` (ING-5 idempotency, see per-source keys in §8)
- `received_at timestamptz not null default now()`
- `request_headers jsonb not null` (allow-listed headers only: `content-type`, `user-agent`, `sentry-hook-resource`, `sentry-hook-timestamp`, `request-id`, `x-amz-sns-message-type`, `x-amz-sns-message-id`, `x-amz-sns-topic-arn`, `x-webhook-id`, `x-webhook-timestamp`. Never signatures or auth.)
- `raw_body jsonb null`, `raw_text text null`, with `check (raw_body is not null or raw_text is not null)`. `raw_text` is used when the body is not valid JSON, and when Postgres rejects the JSON for `jsonb`. The common case is a `\u0000` escape inside a string, which `jsonb` refuses with SQLSTATE `22P05`. `raw_text` holds `rawBuffer.toString("utf8")` with literal NUL bytes (U+0000) replaced by the 6-character text `\u0000`, because `text` columns reject NUL bytes as well. `processDelivery` parses `raw_body ?? JSON.parse(raw_text)`. See §8.1 step 9.
- `status delivery_status not null default 'pending'`, `status_reason text null`, `last_error text null`, `attempts smallint not null default 0`, `processed_at timestamptz null`.
  - `status_reason` is a **machine code** with an optional argument after a colon, never prose. The UI translates it as `integrations.reason.<code>` with `{arg}`. Codes: `resource:<name>`, `environment:<env>`, `insufficient_data`, `no_error_lines`, `no_linked_ticket`, `subscription_confirmed`, `unsubscribe_confirmation`, `project_archived`, `below_min_level`.
  - `last_error` is a code from a closed set (`invalid_json`, `schema_invalid`, `normalize_failed`, `time_budget_exceeded`, `dedup_conflict`, `subscribe_failed`, `subscribe_url_invalid`, `project_archived`, `internal_error`) followed by `:` and a sanitized technical detail (≤ 2,000 chars total). The UI translates the code (`integrations.error.<code>`) and shows the detail only inside a monospace "Detalle técnico / Technical detail" block.
  - **Retryable** (one definition, used by `retryDeliveries`, the cron, and the UI buttons): `status = 'failed' or (status = 'ignored' and status_reason = 'project_archived') or (status = 'pending' and received_at < now() - interval '5 minutes')`. A `pending` row older than 5 minutes is **stranded**: a previous `processDelivery` died mid-request (timeout, OOM, crash). Fresh `pending` rows are excluded so a UI retry cannot race the inline processing. Deliveries ignored for any other reason are final. Exported as `isRetryable(delivery, now = new Date())` from `src/server/ingestion/retry.ts`, with the matching PostgREST filter built by `retryableFilter(now)`: `.or(\`status.eq.failed,and(status.eq.ignored,status_reason.eq.project_archived),and(status.eq.pending,received_at.lt."${iso(now - 5 min)}")\`)`. The timestamp is double-quoted because `:` and `.` are reserved inside PostgREST `or` filters. `STRANDED_AFTER_MS = 5 * 60_000` is one exported constant shared by `isRetryable`, `retryableFilter`, and the cron.
- Indexes: `(integration_id, received_at desc)`, `(status, received_at) where status in ('pending','failed')`

**`error_groups`** (one per fingerprint per integration: the dedup unit)
- `id`, `organization_id`, `unique (organization_id, id)`, `integration_id` (composite FK `(organization_id, integration_id) → integrations`, cascade), `fingerprint text not null`, `unique (integration_id, fingerprint)`
- `ticket_id uuid null`, `foreign key (organization_id, ticket_id) references tickets(organization_id, id) on delete set null (ticket_id)`. A deleted ticket leaves the group without a ticket, and ING-9 creates a new one.
- `source ticket_source not null`, `title text not null`, `level error_level not null`, `environment text null`, `release text null`, `service text null`
- `first_seen timestamptz not null`, `last_seen timestamptz not null`, `occurrence_count bigint not null default 0`
- `last_event_id uuid null` (latest `error_events.id`)
- `last_comment_at timestamptz null`, `count_at_last_comment bigint not null default 0` (throttle state)
- `source_url text null`, `external_id text null` (Sentry issue id, alarm ARN)
- `version integer not null default 0` (optimistic concurrency, §8.4)
- `created_at`, `updated_at`
- Indexes: `(ticket_id)`, `(organization_id, last_seen desc)`

**`error_events`** (normalized occurrence snapshots, ING-8)
- `id`, `organization_id`, `integration_id` (composite FK `(organization_id, integration_id) → integrations`, cascade), `group_id uuid not null` with `foreign key (organization_id, group_id) references error_groups(organization_id, id) on delete cascade`, `delivery_id uuid null` with `foreign key (organization_id, delivery_id) references integration_deliveries(organization_id, id) on delete set null (delivery_id)`
- `source_event_id text null` (Sentry event id, SNS MessageId, first log event id, generic `event_id`)
- `unique (delivery_id, group_id)`: one snapshot per fingerprint per delivery, which makes reprocessing idempotent
- `occurrences smallint not null default 1` (how many raw occurrences this snapshot represents, >1 for a log batch with repeats)
- Normalized fields: `title text`, `message text`, `error_type text`, `level error_level`, `environment text`, `release text`, `service text`, `platform text`, `server_name text`, `occurred_at timestamptz`, `stack_frames jsonb` (array of `{filename, abs_path, module, function, lineno, colno, in_app, context_line, pre_context[], post_context[]}`), `stack_raw text`, `breadcrumbs jsonb` (array of `{timestamp, category, type, level, message, data}`), `tags jsonb` (object string→string), `contexts jsonb` (browser/os/runtime/device/trace/aws, etc.), `request jsonb` (`{method, url, query, headers (masked), data}`), `user_context jsonb` (`{id, email, username, ip_address}`), `extra jsonb`, `source_url text`
- `raw_fragment jsonb null`: the event-specific raw item when one delivery holds several events (log batches). Null when the delivery's `raw_body` is the event. The UI raw viewer shows `raw_fragment ?? delivery.raw_body`.
- `enrichment_status enrichment_status not null default 'not_needed'`, `enrichment_error text null` (code: `http_<status>`, `timeout`, `invalid_json`, `too_large`, `network`, translated in the UI as `errorsPanel.enrichment.<code>`), `enriched_raw jsonb null` (full Sentry event when fetched)
- Every string written to `error_events` (text columns and jsonb values) passes through `stripNul()` (`src/lib/errors/sanitize.ts`), which deep-removes U+0000. Without it, a payload that was stored as `raw_text` because of a NUL would fail again at normalization and loop forever on retry.
- `created_at`
- Indexes: `(group_id, created_at desc)`, `(organization_id, created_at desc)`, `(integration_id, source_event_id) where source_event_id is not null` (PERF-3, lookups from the delivery log and `get_error_event`)

### 4.8 Write functions (RPC)

All in `public`, `set search_path = ''`. "Invoker" functions run under the caller's RLS and column grants. "Definer" functions do their own role checks. Each raises `P0001` with a stable code string on failure. The "Execute granted to" column is exhaustive: EXECUTE is revoked from `public`, `anon`, and `authenticated` on every function by default (§5.0), and only the listed roles get it back. `service_role` is granted EXECUTE on every function in the table.

**Service-only guard.** Every function whose callers are "service_role only" starts with:

```sql
if not private.is_service_role() then
  raise exception using errcode = '42501', message = 'forbidden';
end if;
```

This holds even if a future migration forgets the revoke.

**Actor for service-role writes.** Every ticket write function that service-role code calls (`create_ticket`, `update_ticket`, `move_ticket`, `set_ticket_labels`) takes `p_actor_id uuid default null`. When `private.is_service_role()` is true, it first runs `perform set_config('app.actor_id', p_actor_id::text, true)`. A null `p_actor_id` makes the ticket trigger raise `actor_required`. For authenticated callers `p_actor_id` is ignored, and the triggers use `auth.uid()`.

| Function | Security | Execute granted to | Purpose |
|---|---|---|---|
| `create_organization(p_name text, p_slug text) → organizations` | definer | authenticated | Raises `org_creation_disabled` when the GUC `app.org_creation_enabled` is `'false'`. The server action also checks the env flag, so the GUC is optional hardening set by `alter database … set` in cloud. Inserts the org and the owner membership atomically (MT-3). |
| `transfer_ownership(p_org uuid, p_user uuid) → void` | definer | authenticated | Requires `O(p_org)`. `p_user` must be a member of `p_org` (`not_a_member`) and differ from `auth.uid()` (`invalid_target`). In one transaction: set the target's role to `owner`, then set the caller's role to `admin`. The last-owner trigger passes because the target is already an owner when the caller is demoted. |
| `invitation_preview(p_token text) → table(org_name text, role org_role, email_masked text, status text)` | definer, `stable` | anon, authenticated | Returns one row. `status ∈ valid \| expired \| revoked \| accepted \| invalid`. For `invalid` (unknown token) all other columns are null. `email_masked` = first character + `***@` + domain (`a***@demo.local`). The token is matched on the unique index. Nothing else about the org is returned. |
| `accept_invitation(p_token text) → uuid` (organization id) | definer | authenticated | Validate token (exists → else `invitation_invalid`; not revoked/accepted → else `invitation_invalid`; not expired → else `invitation_expired`), `lower(auth.email()) = lower(email)` else `invitation_email_mismatch`, and `exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null)` else `email_not_confirmed`. Without the last check, anyone holding the link could sign up with the invitee's address on a project with confirmations disabled. Locally, sign-ups with `enable_confirmations = false` are auto-confirmed, so AC 9 still passes. Insert membership (`on conflict do update set role = greatest(role, invited role)`), mark accepted. |
| `create_ticket(p_org_id, p_project_id, p_type, p_title, p_description, p_priority, p_assignee_id, p_parent_id, p_due_date, p_labels text[], p_rank, p_source, p_actor_id, p_status_key default null) → tickets` | invoker | authenticated (UI), service_role (MCP, ingestion) | Sets the actor (above). Raises `project_not_found` unless the project is in `p_org_id`, and `project_archived` when archived. Inserts the ticket (initial status unless `p_status_key`), then labels via `set_ticket_labels`. `p_source` is ignored for authenticated callers (the trigger forces `manual`). `p_assignee_id` null and the project has a `default_assignee_id` → use it only if `exists (select 1 from public.organization_members where organization_id = p_org_id and user_id = <default>)`, else leave the ticket unassigned. An explicit `p_assignee_id` that is not a member still raises `assignee_not_member`. `p_rank` is required (null → `invalid_rank`): callers compute it with `nextRank()` (below). |
| `update_ticket(p_org_id uuid, p_ticket_id uuid, p_patch jsonb, p_actor_id uuid default null) → tickets` | invoker | authenticated (UI inline edits), service_role (MCP `update_ticket`, `assign_ticket`) | Sets the actor. Raises `not_found` unless the ticket is in `p_org_id` (and visible under RLS for users), and `project_archived` when archived. `p_patch` keys allowed: `title`, `description`, `priority`, `type`, `assignee_id`, `parent_id`, `due_date`. Any other key → `invalid_patch`. A key present with JSON `null` clears the field (`title`, `priority`, and `type` reject null with `invalid_patch`). Performs one `UPDATE … RETURNING *`. Zero rows for an authenticated caller → `forbidden`. Labels go through `set_ticket_labels`, status through `move_ticket`. |
| `set_ticket_labels(p_org_id, p_ticket_id, p_label_names text[], p_actor_id default null)` | **definer** | authenticated, service_role | Definer because it bumps `tickets.updated_at`, which has no column grant for `authenticated`. Because RLS no longer applies inside it, it checks explicitly, in this order: for authenticated callers `private.has_org_role(p_org_id, 'member')` else `forbidden`; `private.ticket_in_org(p_ticket_id, p_org_id)` else `not_found`; the ticket's project not archived else `project_archived`. Then it sets the actor (service role only), upserts labels by `lower(name)`, diffs `ticket_labels`, and bumps `tickets.updated_at` (so realtime fires and `set_ticket_actor` records `auth.uid()` or `app.actor_id`). |
| `move_ticket(p_org_id, p_ticket_id, p_status_key, p_rank, p_actor_id default null) → tickets` | invoker | authenticated (board), service_role (MCP `transition_ticket`, ingestion reopen) | Sets the actor. Resolves the status key in the ticket's project (`status_not_in_project`) and updates `status_id` and `rank`. Rank rule: a non-null `p_rank` is used as given. A null `p_rank` with a status change puts the ticket at the **bottom of the target column**: `rank = private.rank_after((select max(rank) from public.tickets where project_id = <project> and status_id = <target>))`. A null `p_rank` with the same status keeps the current rank. `private.rank_after(p_max text) returns text` (`immutable`) returns exactly what `generateKeyBetween(p_max, null)` returns: `'a0'` for null, otherwise the library's `incrementInteger` applied to the integer part of `p_max`, with the fractional part dropped (body below the table). The result is a valid fractional-indexing key that sorts strictly after `p_max` under `collate "C"`, so SQL and `fractional-indexing` keys mix safely, and repeated null-rank moves do not make keys longer (only the integer-space overflow at head `'z'`, which needs more than 10^40 moves, falls back to `p_max || 'V'`). |
| `set_column_ranks(p_org_id uuid, p_status_id uuid, p_ticket_ids uuid[], p_ranks text[]) → integer` | invoker | authenticated (board) | Rebalance helper for one status column. `cardinality(p_ticket_ids) = cardinality(p_ranks)` and both ≤ 5,000, else `invalid_rank`. One `update public.tickets t set rank = r.rank from unnest(p_ticket_ids, p_ranks) as r(id, rank) where t.id = r.id and t.organization_id = p_org_id and t.status_id = p_status_id and t.rank is distinct from r.rank`. Returns the number of updated rows. Rows that moved to another column meanwhile are skipped by the `status_id` filter. RLS, the `rank` column grant, and `guard_archived_project` apply. `rank` is not a tracked activity field (§4.6), so a rebalance writes no activity. |
| `create_integration(p_org_id, p_type, p_name, p_project_id, p_config, p_default_priority, p_default_assignee_id) → table(integration_id uuid, signing_secret text)` | definer | authenticated | `A(p_org_id)` else `forbidden`. Inserts both rows, generates the secret where applicable, and returns it once. |
| `set_integration_secrets(p_integration_id, p_signing_secret, p_api_token, p_rotate boolean) → text` | definer | authenticated | `A(org of integration)` else `forbidden`. Write-only update. Returns the new generated secret when `p_rotate`, else null. |
| `get_integration_for_ingest(p_integration_id uuid) → table(id, organization_id, type, name, enabled, project_id, project_key, project_archived boolean, default_priority, default_assignee_id, config, signing_secret, api_token)` | definer | service_role only (guarded) | Returns nothing if missing or soft-deleted. |
| `apply_error_occurrence(...)` / `apply_error_signal(...)` | definer | service_role only (guarded) | §8.4 |
| `touch_api_token(p_token_id uuid) → void` | definer | service_role only (guarded) | `update api_tokens set last_used_at = now() where id = p_token_id and (last_used_at is null or last_used_at < now() - interval '1 minute')` (MCP-7, throttled) |

Every invoker function used by service-role code also checks that the target rows' `organization_id = p_org_id` (defense in depth on top of `scopedDb`).

`private.rank_after` body (migration `…_tickets.sql`), a port of `incrementInteger` from `fractional-indexing@4.0.0`. The integer-part length comes from the head character (`a`–`z` → `head - 'a' + 2`, `A`–`Z` → `'Z' - head + 2`), the same as the library's `getIntegerLength`:

```sql
create or replace function private.rank_after(p_max text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  digits constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  head text; h int; n int; digs text[]; i int; d int;
begin
  if p_max is null then return 'a0'; end if;
  head := substr(p_max, 1, 1);
  h := ascii(head);
  n := case when h >= ascii('a') then h - ascii('a') + 2 else ascii('Z') - h + 2 end; -- integer-part length
  digs := regexp_split_to_array(substr(p_max, 2, n - 1), '');
  for i in reverse coalesce(array_length(digs, 1), 0)..1 loop
    d := strpos(digits, digs[i]);                -- 1-based position
    if d < 62 then
      digs[i] := substr(digits, d + 1, 1);
      return head || array_to_string(digs, '');  -- no carry
    end if;
    digs[i] := '0';
  end loop;
  -- carry out of every digit
  if head = 'Z' then return 'a0'; end if;
  if head = 'z' then return p_max || 'V'; end if; -- integer space exhausted (unreachable in practice)
  if h + 1 > ascii('a') then digs := digs || '0'::text; else digs := digs[1:array_length(digs, 1) - 1]; end if;
  return chr(h + 1) || array_to_string(digs, '');
end $$;
```

Every key stored in `tickets.rank` comes from `fractional-indexing` or from this function, so the head is always a letter and the integer part always has at least one digit. Ties from two concurrent null-rank moves into the same column are still possible and are repaired by `resolveDropRank` like any other tie.

App-level helper (TypeScript, not SQL): `nextRank(db, projectId, statusId)` in `src/server/services/rank.ts` reads `max(rank)` in that status column (`order by rank desc limit 1`) and returns `generateKeyBetween(maxRank ?? null, null)`, so new tickets go to the bottom of the column. The UI create dialog, MCP `create_ticket`, and ingestion (`p_ticket.rank`, computed for the project's initial status before calling `apply_error_occurrence`) all use it. Two concurrent creations can get the same rank, and so can two concurrent `move_ticket` calls with a null `p_rank`. Ties are displayed in `(rank, created_at, id)` order, and they are repaired on the server the first time someone drops a card next to them (below). The client never calls `generateKeyBetween`, because `fractional-indexing@4.0.0` throws `"<a> >= <b>"` when the neighbors are equal or inverted. MCP `transition_ticket` and the ingestion reopen call `move_ticket` with a null `p_rank`, so the ticket lands at the bottom of the target column.

App-level helper (TypeScript, not SQL): `resolveDropRank(db, { ticketId, projectId, statusId, afterId, beforeId })` in `src/server/services/rank.ts`, used by the `moveTicket` server action (§10). `afterId` is the card the dropped card should follow, `beforeId` the card it should precede, each `uuid | null`.
1. Load the ranks of `afterId` and `beforeId` with the caller's client, filtered to the same `project_id` and the target `status_id`. A neighbor that is missing, equals `ticketId`, or is no longer in that column (a concurrent move) is treated as `null`.
2. Call the pure `planDropRank(after, before)` from `src/lib/domain/rank.ts`. It returns `{ rank: generateKeyBetween(after, before) }` when `after === null || before === null || after < before`, else `{ rebalance: true }`.
3. On `{ rebalance: true }`: read the column `select id, rank from tickets where project_id = … and status_id = … and id <> ticketId order by rank, created_at, id`, compute `generateNKeysBetween(null, null, n)` (`rebalanceKeys(n)` in `src/lib/domain/rank.ts`), call `set_column_ranks` once, log at `info` (`{ projectId, statusId, n }`), re-read the two neighbors, and call `planDropRank` again.
4. If the second plan still returns `rebalance` (the client's view of the order is stale, for example `beforeId` now precedes `afterId`), drop `beforeId` and use `generateKeyBetween(after.rank, successorOf(after))`, where `successorOf` is the next rank in the column after `after.rank` (or `null`). This never throws, because after a rebalance all ranks in the column are distinct.
5. Return the rank. Both neighbors `null` → bottom of the column (`nextRank`).

The same `set_column_ranks` path runs the 64-char lazy rebalance: when the computed rank is longer than 64 characters, `resolveDropRank` rebalances the column and recomputes once.

App-level helper (TypeScript, not SQL): `retryDeliveries({ orgId, integrationId, deliveryIds })` in `src/server/ingestion/retry.ts`. `deliveryIds` is `uuid[]` (1–100) or the literal `"all_retryable"`. It selects through `scopedDb(orgId)` only deliveries of that integration that are **retryable** as defined in §4.7 (`failed`, `ignored` with `project_archived`, or stranded `pending` older than 5 minutes), at most 100, oldest first. Explicit ids that are not retryable are returned as `{ id, status: "skipped" }`. It runs `processDelivery` sequentially with a 50 s total budget and returns `{ id, status, error? }[]`. Deliveries not reached within the budget are returned with `status: "skipped"`. The caller (the `retryDeliveries` server action) has already verified `A(orgId)` with the user client.

## 5. Row Level Security

`20261030000800_rls.sql` runs `alter table … enable row level security` on **every** table in `public` (AC 5 is checked by `supabase/tests/001_rls_enabled.test.sql`: `select count(*) from pg_tables where schemaname='public' and not rowsecurity` = 0). All policies target role `authenticated` and wrap function calls as `(select private.fn(...))` so Postgres evaluates them once per statement (Supabase performance guidance).

### 5.0 Privilege model (tables, columns, functions)

Supabase's default privileges grant ALL on new `public` tables and EXECUTE on new functions to `anon`, `authenticated`, and `service_role`, and Postgres grants EXECUTE on functions to `PUBLIC`. In Postgres a column-level revoke has no effect while the table-level privilege is still granted. RLS filters rows but not columns. The migration therefore starts from zero and grants back exactly what each role needs. It runs last among the schema migrations, so it covers every table and function created before it:

```sql
-- 1. Start from zero for API roles. service_role keeps Supabase's defaults in schema public only;
--    schema private gets explicit grants in step 7.
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public  from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema private revoke execute on functions from public, anon, authenticated;

-- 2. Reads: table-wide SELECT (RLS still filters rows), except secret columns/tables.
grant select on all tables in schema public to authenticated;       -- includes the ticket_cards view
revoke select on public.api_tokens, public.integration_secrets from authenticated;
grant select (id, organization_id, name, prefix, created_by, created_at, expires_at, last_used_at, revoked_at)
  on public.api_tokens to authenticated;

-- 3. Inserts: column lists only. Server-owned columns (ids, counters, keys, timestamps, actors) are absent
--    or overwritten by triggers.
grant insert (organization_id, email, role) on public.invitations to authenticated;
grant insert (organization_id, key, name, description, default_assignee_id) on public.projects to authenticated;
grant insert (organization_id, project_id, type, title, description, status_id, priority, assignee_id,
              parent_id, due_date, rank, source, reporter_id, last_actor_id) on public.tickets to authenticated;
              -- source/reporter_id/last_actor_id are overwritten by set_ticket_actor for users
grant insert (organization_id, name, color) on public.labels to authenticated;
grant insert (organization_id, ticket_id, label_id) on public.ticket_labels to authenticated;
grant insert (organization_id, ticket_id, body) on public.comments to authenticated;
grant insert (organization_id, ticket_id, storage_path, file_name, mime_type, size_bytes) on public.attachments to authenticated;
grant insert (organization_id, name, prefix, token_hash, expires_at) on public.api_tokens to authenticated;

-- 4. Updates: column lists only.
grant update (display_name, avatar_url, locale) on public.profiles to authenticated;
grant update (name, slug, default_locale) on public.organizations to authenticated;
grant update (role) on public.organization_members to authenticated;
grant update (revoked_at) on public.invitations to authenticated;
grant update (name, description, default_assignee_id, archived_at) on public.projects to authenticated;
grant update (type, title, description, status_id, priority, assignee_id, parent_id, due_date, rank)
  on public.tickets to authenticated;
grant update (name, color) on public.labels to authenticated;
grant update (body) on public.comments to authenticated;
grant update (name, revoked_at) on public.api_tokens to authenticated;
grant update (name, enabled, project_id, default_priority, default_assignee_id, config, deleted_at)
  on public.integrations to authenticated;

-- 5. Deletes (RLS decides which rows).
--    projects are archive-only in MVP and get no DELETE grant (§4.3).
grant delete on public.organizations, public.organization_members, public.invitations,
  public.tickets, public.labels, public.ticket_labels, public.comments, public.attachments to authenticated;

-- 6. Functions: exactly the §4.8 "Execute granted to" column, plus the private policy helpers.
grant usage on schema private to authenticated;
grant execute on function private.org_role(uuid), private.has_org_role(uuid, public.org_role),
  private.is_org_member(uuid), private.shares_org_with(uuid), private.project_archived(uuid),
  private.ticket_in_org(uuid, uuid), private.try_uuid(text), private.blocked_extensions(),
  private.current_actor(), private.is_service_role(), private.immutable_unaccent(text),
  private.is_reserved_slug(text), private.supported_locales(), private.rank_after(text) to authenticated;
grant execute on function public.create_organization(text, text), public.accept_invitation(text),
  public.transfer_ownership(uuid, uuid), public.create_ticket(/* full signature */),
  public.update_ticket(uuid, uuid, jsonb, uuid), public.set_ticket_labels(uuid, uuid, text[], uuid),
  public.move_ticket(uuid, uuid, text, text, uuid), public.set_column_ranks(uuid, uuid, uuid[], text[]),
  public.create_integration(/* full signature */),
  public.set_integration_secrets(uuid, text, text, boolean) to authenticated;
grant execute on function public.invitation_preview(text) to anon, authenticated;
grant execute on all functions in schema public to service_role;

-- 7. service_role and schema private. The invoker RPCs that MCP calls as service_role
--    (create_ticket, update_ticket, move_ticket) call private.is_service_role() and
--    private.project_archived(); without these grants they fail with 42501.
grant usage on schema private to service_role;
grant execute on all functions in schema private to service_role;
alter default privileges in schema private grant execute on functions to service_role;
```

Consequences the implementation must respect:
- `anon` has no table privileges at all. The auth pages need none. The invitation page uses `invitation_preview`.
- `integration_secrets` has no grants for API roles and no policies.
- Trigger functions do not need EXECUTE grants at fire time (Postgres checks EXECUTE only when the trigger is created). They are all `security definer` (§4 "Trigger functions"), so the writes they make to `project_statuses`, `principals`, `activity`, `tickets.updated_at`, and so on are not limited by the column grants below.
- The `auth.users` trigger `handle_new_user` fires as `supabase_auth_admin`. Postgres resolves trigger functions by OID and checks schema USAGE only at `CREATE TRIGGER` time, so no grant on `private` is needed for that role. Verification step 4 confirms it with a real sign-up.
- `projects.ticket_seq`, `tickets.status_category/number/key`, `organization_members.user_id/organization_id`, `profiles.email`, `integrations.type`, and `api_tokens.token_hash` (update) have no write grant for `authenticated`. A user therefore cannot reset the ticket counter, add an arbitrary member, or spoof an email used by MCP `MemberRef` lookups.
- Any new table or function added by a later migration starts with no API privileges and must be granted explicitly. The pgTAP test `005_privileges` fails if a public table has no SELECT grant for `authenticated`, which catches a missing grant.

`005_privileges.test.sql` asserts, among others: `has_column_privilege('authenticated','public.api_tokens','token_hash','SELECT') = false`, `has_column_privilege('authenticated','public.projects','ticket_seq','UPDATE') = false`, `has_column_privilege('authenticated','public.profiles','email','UPDATE') = false`, `has_column_privilege('authenticated','public.tickets','status_category','UPDATE') = false`, `has_column_privilege('authenticated','public.organization_members','user_id','UPDATE') = false`, `has_table_privilege('anon','public.tickets','SELECT') = false`, and `has_function_privilege('authenticated','public.get_integration_for_ingest(uuid)','EXECUTE') = false` (likewise for `apply_error_occurrence`, `apply_error_signal`, and `touch_api_token`). As `authenticated` and as `anon`, a call to `get_integration_for_ingest` and to `apply_error_occurrence` raises `42501`. It also enumerates every `public` function via `pg_proc` and fails if any function not in the §4.8 allow-list is executable by `anon` or `authenticated`. Revision 3 adds:
- `has_schema_privilege('service_role','private','USAGE') = true`, and `has_function_privilege('service_role', p.oid, 'EXECUTE')` for every function in `private`.
- `has_table_privilege('authenticated','public.projects','DELETE') = false`.
- As `service_role` (`set local role service_role` with `request.jwt.claims = '{"role":"service_role"}'`): `public.create_ticket(...)` with a Demo token as `p_actor_id` succeeds and the row's `reporter_id` is the token; `public.update_ticket(...)`, `public.move_ticket(...)`, and `public.set_ticket_labels(...)` with the same actor succeed.
- As an `authenticated` Demo admin: creating a project inserts it and its 4 statuses; creating an API token creates its `principals` row; creating an integration through `create_integration` creates its principal. As a member: `set_ticket_labels` adds and removes labels, bumps `updated_at`, and writes `label_added`/`label_removed` with the member as actor. As a viewer: `set_ticket_labels` raises `forbidden`. As a Demo member on an Acme ticket: `not_found`.

### 5.1 Policies

Shorthand: `M(org)` = `private.is_org_member(org)`, `W(org)` = `has_org_role(org,'member')`, `A(org)` = `has_org_role(org,'admin')`, `O(org)` = `has_org_role(org,'owner')`, `NA(project)` = project not archived.

| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `profiles` | `private.shares_org_with(id)` (includes self) | none (auth trigger) | `id = auth.uid()` (columns `display_name, avatar_url, locale` only, §5.0) | none |
| `principals` | `(kind='user' and (id = auth.uid() or shares_org_with(id))) or (kind<>'user' and M(organization_id))` | none (triggers) | none | none |
| `organizations` | `M(id)` | none (`create_organization`) | `A(id)` (columns `name, slug, default_locale`) | `O(id)` |
| `organization_members` | `M(organization_id)` | none (RPCs only, no insert grant) | USING and WITH CHECK: `A(organization_id) and (role <> 'owner' or O(organization_id))`. Admins cannot touch owners or create owners. Only `role` is updatable (§5.0). The last-owner trigger applies to everyone. | `user_id = auth.uid()` (leave) or `A(org) and (role <> 'owner' or O(org))` |
| `invitations` | `A(organization_id)` | `A(org) and role <> 'owner'` | `A(org)` (only `revoked_at` is updatable) | `A(org)` |
| `projects` | `M(organization_id)` | `A(org)` | `A(org)` (`ticket_seq`, `key`, `workflow_mode` not updatable) | none (archive only in MVP; removed with the org) |
| `project_statuses` | `M(org)` | none (trigger) | none (MVP) | none |
| `project_status_transitions` | `M(org)` | none | none | none |
| `tickets` | `M(org)` | `W(org) and NA(project_id)` | `W(org) and NA(project_id)` | `A(org)` (TKT-10) |
| `labels` | `M(org)` | `W(org)` | `W(org)` | `A(org)` |
| `ticket_labels` | `M(org)` | `W(org) and NA(ticket's project)` | none | `W(org) and NA(...)` |
| `comments` | `M(org)` | `W(org) and NA(...)` (author forced by trigger) | `W(org) and author_id = auth.uid() and kind='user'` | `((W(org) and author_id = auth.uid()) or A(org)) and NA(ticket's project)` |
| `attachments` | `M(org)` | `W(org) and NA(...)` | none | `((W(org) and uploaded_by = auth.uid()) or A(org)) and NA(ticket's project)` |
| `activity` | `M(org)` | none | none | none |
| `api_tokens` | `A(org)` (all columns except `token_hash`) | `A(org)` | `A(org)` (column grant: `name, revoked_at`) | none (revocation is an update) |
| `integrations` | `M(org)` (members see the integration name/type in the error panel) | none (`create_integration`) | `A(org)` (columns `name, enabled, project_id, default_priority, default_assignee_id, config, deleted_at`) | none (soft delete) |
| `integration_secrets` | none | none | none | none |
| `integration_deliveries` | `M(org)` (raw payloads visible to all members, assumption 13) | none | none | none |
| `error_groups` | `M(org)` | none | none | none |
| `error_events` | `M(org)` | none | none | none |

The `NA(...)` on the `comments` and `attachments` DELETE policies makes archived projects read-only for comment and attachment deletion too (PROJ-3). It does not block an admin's ticket delete: the cascade to `comments` and `attachments` runs as the table owner and does not evaluate these policies, and `guard_archived_project` guards INSERT/UPDATE only. `006_deletes` (pgTAP) asserts that a member deleting their own comment or attachment in an archived project affects 0 rows, and that an admin deleting an archived ticket still succeeds.

Viewer behavior (AC 3): viewers satisfy `M` but not `W`, so every write policy rejects them. Postgres returns an RLS violation (`42501`) on insert, or zero affected rows on update/delete. The services treat "0 rows updated" on an existing visible row as `forbidden`.

Storage (`storage.objects`, bucket `attachments`, `public = false`, `file_size_limit = 50MiB` as a hard cap; the app limit comes from env):
- SELECT: `bucket_id = 'attachments' and M(private.try_uuid((storage.foldername(name))[1]))`
- INSERT: `bucket_id = 'attachments' and W(private.try_uuid(foldername[1])) and private.ticket_in_org(try_uuid(foldername[2]), try_uuid(foldername[1])) and not private.project_archived((select project_id from public.tickets where id = private.try_uuid((storage.foldername(name))[2]))) and lower(storage.extension(name)) <> all (private.blocked_extensions())`. The archived check stops uploads into an archived project's ticket before an orphan object exists.
- DELETE: `bucket_id = 'attachments' and ((owner_id = auth.uid()::text and W(org)) or A(org))`, with `org` = the first folder segment
- UPDATE: none (files are immutable)
- `private.try_uuid(text)` returns null on invalid input, which makes the policy false.
- `private.blocked_extensions()` returns `{exe, msi, bat, cmd, com, scr, ps1, vbs, js, jar, sh, app, dmg, apk, dll, so, cpl, hta, lnk, reg}`.

Realtime: `postgres_changes` on `public.tickets` checks the subscriber's SELECT policy per INSERT/UPDATE event. Supabase documents that DELETE events cannot be filtered (neither by RLS nor by a `filter`), and with `replica identity default` they carry only the primary key. A subscriber in another org can therefore receive an opaque ticket uuid but no data. This is accepted for MVP and documented. The board's handling is in §10. Broadcast-from-database with private channels is the future upgrade.

### 5.2 Two-org isolation guarantee (MT-5, AC 1, AC 28)

Isolation holds through four independent layers. Each one alone prevents a cross-org read or write:

1. **Every table carries `organization_id`**, and every SELECT policy requires membership in that exact org. A user in org A gets zero rows from org B because the policy predicate is false for every B row, not because of a filter the client could omit.
2. **Composite foreign keys `(organization_id, parent_id)`** on every reference between org-scoped tables: tickets→projects, tickets→tickets (parent), project_statuses→projects, project_status_transitions→projects (statuses pinned to that project), ticket_labels→tickets/labels, comments/attachments→tickets, comments→integration_deliveries, activity→tickets, integrations→projects, integration_deliveries→integrations, error_groups→integrations/tickets, error_events→integrations/error_groups/integration_deliveries. A row in org A cannot reference an org-B parent even through the service role. References to cross-org identities (`profiles`, `principals`: assignees, reporters, authors, uploaders, actors, default assignees) cannot be composite, because user identities have no org. Their org consistency is enforced by triggers instead: `validate_ticket` (`assignee_not_member`), `set_ticket_actor` and the comment/attachment triggers (`actor_required`), and `validate_default_assignee`.
3. **Machine paths derive the org from the credential only.** `/api/mcp` resolves org from `api_tokens.token_hash`. Webhooks resolve it from `integrations.id` in the URL plus a signature over the body made with that integration's secret. No handler reads an org id from the body or query. `scopedDb` forces the filter on every query, and RPCs re-check `p_org_id`.
4. **Storage paths start with `organization_id`** and the storage policies check membership on that segment.

Verification: `supabase/tests/002_two_org_isolation.test.sql` (pgTAP) authenticates as the seed user `ana@demo.local` (member of Demo only) by setting `request.jwt.claims` + `role authenticated`. It loops over every public table that has `organization_id` and asserts zero rows with `organization_id = <Acme id>`, tries inserts into Acme projects and tickets and expects errors, and tries `storage.objects` reads. Tables without an `organization_id` and the RPC surface get explicit assertions:
- `profiles`: the row of `owner@acme.local` is not visible. `principals`: the Acme owner's user principal and Acme's token/integration principals are not visible.
- `create_integration`, `set_integration_secrets`, and `transfer_ownership` with Acme ids raise `forbidden`. `create_ticket` into an Acme project raises an error. `move_ticket`, `update_ticket`, and `set_ticket_labels` on an Acme ticket raise `not_found` or affect 0 rows.
- `get_integration_for_ingest(<Acme integration id>)` raises `42501`.
- `invitation_preview` with a random token returns `status = 'invalid'` and no org name.

`scripts/mcp-smoke.ts` asserts that a Demo token gets `not_found` for `get_ticket` on an Acme key/id and that `update_ticket` cannot touch it (AC 28).

## 6. Auth, organizations, and i18n

### 6.1 Authentication (AUTH-1…7)

Clients, in `src/lib/supabase/`:
- `server.ts`: `createClient()` for server components, actions, and route handlers. It uses `createServerClient(url, anonKey, { cookies: { getAll, setAll } })` with `cookies()` from `next/headers`. `setAll` is wrapped in try/catch because server components cannot set cookies; the proxy refreshes them instead.
- `client.ts`: `createBrowserClient` singleton.
- `proxy.ts`: `updateSession(request, response)` used by `src/proxy.ts`.
- `admin.ts`: `createAdminClient()` with the service-role key and `auth: { persistSession: false, autoRefreshToken: false }`, `server-only`.

Flows (server actions in `src/server/actions/auth.ts`, each validated by zod, each returning `ActionResult`):
- **Sign up**: `signUp({ email, password, options: { data: { display_name, locale }, emailRedirectTo: ${APP_URL}/auth/confirm?next=… } })`. Locally `enable_confirmations = false` in `config.toml` gives an immediate session (AC 6). In cloud, confirmations are on and the email goes through `/auth/confirm`. Password: 8–72 chars. Supabase's `minimum_password_length = 8` is set in config too.
- **Sign in (password)**: `signInWithPassword`. Errors map to `auth.errors.invalid_credentials`. The message is generic, so the response does not reveal whether the account exists.
- **Auth error translation (all flows)**: `src/server/auth/auth-errors.ts` `authErrorKey(err: AuthError): string` maps `err.code` to `auth.errors.<code>` when the code is in a known list, else `auth.errors.unknown`. The Supabase English `message` is never shown. It is logged at `info` with the code. Known codes, each present in both message files: `invalid_credentials`, `email_not_confirmed`, `user_already_exists`, `email_exists`, `weak_password`, `same_password`, `email_address_invalid`, `over_email_send_rate_limit`, `over_request_rate_limit`, `otp_expired`, `signup_disabled`, `session_expired`. Sign-up returns `user_already_exists` as-is because Supabase local already reveals it. The cloud setting "confirm email" hides it, and that behavior is accepted.
- **Magic link**: `signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo } })`. The email template (`supabase/templates/magic_link.html`, bilingual Spanish/English text because Supabase templates are not per-locale) links to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}`. `/auth/confirm/route.ts` calls `supabase.auth.verifyOtp({ type, token_hash })`, then redirects to a validated `next` or `/[locale]`. Decision: `token_hash` + `verifyOtp` instead of the PKCE `?code=` flow, so the link works when opened in a different browser than the one that requested it. `/auth/callback` (PKCE `exchangeCodeForSession`) is kept only as a fallback for the default templates.
- **Password reset**: `resetPasswordForEmail(email, { redirectTo: /auth/confirm?type=recovery&next=/[locale]/reset-password })`, then `updateUser({ password })` on the reset page.
- **Sign out**: `signOut()` then redirect to `/[locale]/login`.
- Local mail: Mailpit/Inbucket from the Supabase CLI at `http://127.0.0.1:54324`. The README documents the URL (AC 7).
- **Signup gate (Q2)**: `ORG_CREATION_ENABLED` (default `true`). When `false`, the onboarding page explains the user needs an invitation, and `createOrganization` returns `org_creation_disabled`. Sign-up itself stays open so invited users can register.

Protected-route redirect (AUTH-6, AC 8): see §2.5. After login, the action redirects to `next` if it is a safe relative path.

Invitations (AUTH-7, ORG-5): admins create invitations in settings (`invitations` insert via user client). The UI shows a copyable link `${APP_URL}/${locale}/invite/${token}` (copy-link approach, no custom email). `/[locale]/invite/[token]` is public:
- Signed out: shows the org name (fetched through a definer function `invitation_preview(p_token)` returning only `org name, role, email masked, status`) with login/sign-up buttons carrying `next=/invite/<token>`.
- Signed in: a button calls `acceptInvitation(token)` → `accept_invitation` RPC → redirect to `/[locale]/[slug]`. The errors `invitation_invalid` (unknown/revoked/accepted), `invitation_expired`, and `invitation_email_mismatch` render translated messages (AC 9).

### 6.2 Organizations, members, and org switching (ORG, MT-2)

- The active org is the `[orgSlug]` URL segment. `[orgSlug]/layout.tsx` loads `organizations` by slug through the user client. RLS returns nothing for non-members, which leads to `notFound()`. The layout also loads the caller's role and passes `{ org, role }` through a React context provider for client components. Server components re-read through the cached `getOrgContext(slug)` (`React.cache`).
- Org switcher: lists the memberships (`organization_members` join `organizations` for the current user). Selecting one navigates to `/${locale}/${slug}/projects` and sets the cookie `last_org=<slug>` (1 year, `SameSite=Lax`). `/[locale]/page.tsx` redirects to `last_org` if the user is still a member, else to the first membership, else to `/onboarding`.
- General page (admins): name, slug, and `default_locale` (select es/en, labeled "Idioma para tickets generados automáticamente"). The slug change warns that old URLs stop working.
- Members page: role select and remove button, enabled per the §2.2 matrix computed client-side from the caller's role for UX. The DB is still authoritative: `last_owner` and RLS errors surface as toasts. Owner-only actions are "promote to owner", "transfer ownership" (promote target to owner, then demote self, in one RPC `transfer_ownership(p_org, p_user)` definer), and "delete org" (typed-slug confirmation, then the server action removes the storage prefix `<org_id>/` and deletes the org).

### 6.3 Internationalization (I18N)

- `src/i18n/routing.ts`: `defineRouting({ locales: ['es','en'], defaultLocale: 'es', localePrefix: 'always', localeDetection: false })`. `localeDetection: false` guarantees a first visit renders Spanish (AC 23) regardless of `Accept-Language`. In next-intl 4 this flag also disables the middleware's `NEXT_LOCALE` cookie lookup, so persistence is implemented in three places:
  1. The proxy's cookie redirect (§2.5 step 2) sends an unprefixed URL (`/`, `/demo/projects`) to the cookie's locale.
  2. The proxy writes the cookie itself (§2.5 step 6) whenever a prefixed URL is served and the cookie differs, so the last locale used becomes the cookie. The design does not rely on next-intl's own cookie sync, which may also be gated on `localeDetection`.
  3. `/[locale]/page.tsx` and the login action redirect a signed-in user to `profiles.locale` when it differs from the URL locale. That makes the choice follow the user across browsers.
  A first visit with no cookie and no session stays Spanish.
- `src/i18n/request.ts`: `getRequestConfig` loads `messages/${locale}.json` and returns `timeZone` (below).
- **Time zone (I18N-5)**: the client component `TimeZoneCookie` (mounted in `[locale]/layout.tsx`) reads `Intl.DateTimeFormat().resolvedOptions().timeZone` and, if it differs from the `tz` cookie, writes `tz=<zone>; Path=/; Max-Age=31536000; SameSite=Lax`. It then calls `router.refresh()` once, so the first visit re-renders with the right zone. `getRequestConfig` reads `cookies().get('tz')`. The value is used only if it is in `Intl.supportedValuesOf('timeZone')` (computed once into a `Set`), else it falls back to `env.DEFAULT_TIME_ZONE` (validated the same way at startup, default `UTC`). The resolved zone is passed to `NextIntlClientProvider` as `timeZone`, so server and client components format with the same zone and hydration matches. `now` is not fixed globally. Relative times in client components use `useNow({ updateInterval: 60_000 })`.
- `src/i18n/navigation.ts`: `createNavigation(routing)` exports `Link`, `redirect`, `usePathname`, and `useRouter`, which are used everywhere instead of `next/link`.
- Message layout: one JSON file per locale, namespaced by feature: `common`, `auth`, `shell`, `org`, `members`, `invitations`, `projects`, `tickets` (incl. `type.*`, `priority.*`, `status.*`, `source.*`), `board`, `list`, `filters`, `comments`, `attachments`, `activity` (ICU sentences such as `"field_changed.status": "{actor} cambió el estado de {from} a {to}"`), `errorsPanel` (incl. `level.*`), `integrations`, `tokens`, `errors` (one key per DB/app error code), `validation`, `ingestion` (templates for machine-generated descriptions/comments), `emails`.
- Enum labels: `t(\`tickets.status.${key}\`)` when `project_statuses.name` is null, else `name`.
- Zod messages: schemas are shared between the client, server actions, and MCP, so they carry **no custom message text or keys**. The UI translates each issue by its structure. `src/lib/domain/zod-i18n.ts` `issueToMessage(issue): { key, values }` maps `issue.code` (and `origin` for size issues) to keys such as `validation.too_small.string` with `{minimum}`, `validation.too_big.string` with `{maximum}`, `validation.invalid_format.email`, `validation.invalid_value`, and `validation.required` (for `invalid_type` with `input === undefined`). zod 4 includes `issue.input` only when parsing with `reportInput: true`, so every parse whose issues reach the UI goes through one helper, `parseForUi(schema, data)` in `zod-i18n.ts`. It calls `schema.safeParse(data, { reportInput: true })`, maps each issue to `{ path, key, values }` with `issueToMessage`, and drops `input` so submitted values are never echoed back or logged. Server actions use it through `withAction()` and return `fieldErrors: Record<string, FieldError[]>` keyed by the issue path joined with `.`, where `FieldError = { key, values? }` (the single type in §11). Client forms use `i18nZodResolver(schema)` (`src/components/forms/resolver.ts`), a small react-hook-form resolver built on the same helper. It stores each field error's `message` as `JSON.stringify({key, values})`, and `TranslatedFormMessage` (a wrapper around shadcn's `FormMessage`) parses it and renders `t(key, values)`. MCP does not use the helper: the SDK reports zod's default English messages (§7.3). Domain refinements (for example "parent must be an epic") use `params: { i18nKey: "validation.parent_not_epic" }` on a `custom` issue with an English `message`. The UI reads `params.i18nKey` and MCP shows the English `message`.
- Formatting: `useFormatter()` / `getFormatter()` for dates (`dateTime`), relative times (`relativeTime`), and numbers, always with the request time zone above.
- Localized 404: `app/[locale]/not-found.tsx` renders translated copy, and `app/[locale]/[...rest]/page.tsx` calls `notFound()` so unknown paths under a locale reach it (the next-intl pattern). Pages call `notFound()` for invalid params and non-member orgs (§12).
- Machine-facing translations: MCP (§7.3) and ingestion descriptions (§8.12) use `createTranslator({ locale, messages })` outside a request. MCP always uses `en`.
- Language switcher (`LocaleSwitcher`): rendered in the org app shell top bar and in `PublicHeader`, which `[locale]/(auth)/layout.tsx` renders for login, sign-up, password reset, onboarding, and invitation pages (I18N-3). `/account` uses the app shell of the last org, or `PublicHeader` when the user has none. `router.replace(pathname, { locale })` keeps the path and query. For a signed-in user it also calls the server action `setLocale(locale)` to update `profiles.locale`. Signed out, only the URL and the `NEXT_LOCALE` cookie change. After login, the action redirects to the profile's locale if the URL locale differs.
- Adding a third language (I18N-6): add `messages/xx.json`, add `xx` to `routing.locales`, and extend the `profiles.locale` check in a migration. The README documents this, and §17 lists the migration step as an assumption.
- Key parity (AC 24): Vitest test `messages.test.ts` flattens both files and asserts identical key sets and identical ICU argument names per key.
- Key completeness: every closed code list is exported as an `as const` array from `src/lib/domain/codes.ts` (`APP_ERROR_CODES`, `AUTH_ERROR_CODES`, `DELIVERY_REASON_CODES`, `DELIVERY_ERROR_CODES`, `ENRICHMENT_ERROR_CODES`, `SYSTEM_COMMENT_KINDS`, `ACTIVITY_KINDS`, `VALIDATION_KEYS`) and from `enums.ts` (every enum of §3). The same arrays type `AppErrorCode`, `toAppError`, and the ingestion code writers, so a new code must be added there. `messages.test.ts` asserts that each value has its key (`errors.<code>`, `auth.errors.<code>`, `integrations.reason.<code>`, `integrations.error.<code>`, `errorsPanel.enrichment.<code>`, `comments.system.<kind>`, `activity.<kind>`, `tickets.type.<v>`, and so on) in both message files. `eslint-plugin-i18next/no-literal-string` (mode `jsx-text-only`) runs on `src/components/**` and `src/app/**`.

## 7. MCP server

### 7.1 Transport and hosting

`src/app/api/mcp/route.ts`:

```ts
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const handler = createMcpHandler(registerTools, { serverInfo: { name: APP_NAME_SLUG, version } }, { basePath: "/api", disableSse: true, maxDuration: 60, verboseLogs: false });
const authed = withMcpAuth(handler, verifyApiToken, { required: true });
const limited = withBodyLimit(authed, env.MCP_MAX_BODY_BYTES); // default 1_048_576
export { limited as GET, limited as POST, limited as DELETE };
```

These signatures were checked against `mcp-handler@1.1.0`'s `index.d.ts` (`createMcpHandler(initializeServer, serverOptions, config)` and `withMcpAuth(handler, verify, { required })`).

**Body limit (SEC-9).** `src/server/mcp/body-limit.ts` `withBodyLimit(handler, maxBytes)`:
- `GET` and `DELETE` pass through.
- `POST` with `Content-Length` > `maxBytes` → `413` with JSON-RPC body `{"jsonrpc":"2.0","error":{"code":-32600,"message":"Request body too large"},"id":null}`. Nothing is read.
- Otherwise the body is read with the shared `readBodyLimited(req, maxBytes)` (§8.1), which aborts with the same `413` once the limit is crossed (chunked bodies without `Content-Length`). The handler then gets a new `Request(req.url, { method, headers, body: buffer })`.
- The limit is applied before auth, so an unauthenticated caller cannot make the server buffer more than 1 MiB. The 401 path reads no body.
- Logged at `warn` with `{requestId, bytes}`.

Decision: use `mcp-handler`. It wraps the official SDK's `McpServer` and Streamable HTTP transport for Web `Request`/`Response`, which App Router needs, in stateless mode with no Redis (`disableSse: true`). The tools are still registered with the official SDK API (`server.registerTool`). The alternative is bridging the SDK's Node `StreamableHTTPServerTransport` to Web Requests by hand. It was rejected because it is more code and has more edge cases (streaming, abort) for no functional gain. With `basePath: "/api"`, the endpoint is `/api/mcp`. Stateless mode creates a fresh server per request, which suits Vercel serverless (MCP-1).

### 7.2 Authentication (MCP-2, TOK)

`src/server/mcp/auth.ts` `verifyApiToken(req, bearer)`:
1. If `bearer` is missing or does not match `/^mt_[A-Za-z0-9]{8}_[A-Za-z0-9_-]{43}$/`, return `undefined`. `withMcpAuth` (`mcp-handler@1.1.0`) then responds `401` with the OAuth error body `{"error":"invalid_token","error_description":"No authorization provided"}` and the header `WWW-Authenticate: Bearer error="invalid_token", error_description="…", resource_metadata="<origin>/.well-known/oauth-protected-resource"`. The body is the same for missing, malformed, unknown, revoked, and expired tokens, because `verifyApiToken` returns `undefined` in every case (MCP-2). The app does not serve `/.well-known/oauth-protected-resource` (it returns 404), because MVP auth is a static bearer token, not OAuth. Some MCP clients react to `resource_metadata` by starting OAuth discovery. The README's troubleshooting section says: "If your client opens an OAuth login, the `Authorization: Bearer mt_…` header is not configured." `mcp-smoke` asserts only the `401` status and that the bodies for missing, wrong, and revoked tokens are byte-identical, not the exact description text.
2. `hash = sha256(bearer)`. `adminBootstrap.findApiTokenByHash(hash)` (§2.3) selects `id, organization_id, name, expires_at, revoked_at` from `api_tokens` where `token_hash = hash`. Not found, revoked, or expired → `undefined` (401, same body for every case, so nothing leaks).
3. Return `AuthInfo { token: "<redacted>", clientId: tokenId, scopes: ["org:member"], extra: { orgId, tokenId, tokenName } }`.
4. Fire-and-forget `adminBootstrap.touchApiToken(tokenId)` via `after()` (MCP-7). A failure is logged at `warn` and ignored.

The lookup uses the unique hash index. Timing differences between "not found" and "found but revoked" reveal nothing useful, because the attacker would have to already hold a valid token string. Tool handlers read `extra.authInfo.extra.orgId` and build `ctx = { db: scopedDb(orgId), orgId, actorId: tokenId, actorKind: 'api_token' }`. Revocation takes effect on the next request because nothing is cached (TOK-3).

### 7.3 Tools (MCP-4)

Shared rules:
- All tool names, descriptions, and messages are in English (I18N-7).
- Every tool declares `inputSchema` (zod shape) and `outputSchema`. It returns `structuredContent` plus a `content: [{ type: "text", text: JSON.stringify(structuredContent) }]` mirror for clients without structured support (MCP-6).
- Schema-level validation failures are **tool results, not protocol errors**. In `@modelcontextprotocol/sdk@1.26.0`, `validateToolInput` throws `McpError(InvalidParams)`, and the `tools/call` handler catches it and returns `{ content: [{ type: "text", text: "MCP error -32602: Input validation error: Invalid arguments for tool <name>: …" }], isError: true }`, with the zod issues and their paths in the text (MCP-3). `mcp-smoke` (AC 31) asserts `result.isError === true` and that the text contains the invalid field's path. Shared schemas carry **no** custom messages (§6.3), so the SDK reports zod's default English issue messages (for example "Too small: expected string to have >=1 characters"), plus the issue `path`. Agents never see i18n keys. A unit test parses each tool schema with bad input and asserts that no message contains `validation.`. Semantic tool errors build `message` with `createTranslator({ locale: "en", messages: en, namespace: "errors" })` from the same error code used by the UI. Semantic failures (not found, forbidden transition, unknown project, assignee not member) return `{ isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code, message, details? } }) }] }`. Unexpected exceptions are caught in a `withToolErrors` wrapper and returned as `isError` with `code: "internal_error"` and a request id. They are logged at `error` level, so no unhandled exception escapes (AC 31).
- `TicketRef = z.string().min(1).max(64)`: accepts a key (`/^[A-Z][A-Z0-9]{1,9}-\d{1,9}$/i`, uppercased) or a uuid.
- `MemberRef = z.string()`: a uuid or an email. It resolves to a member of the token's org, else `assignee_not_member`.
- Ticket DTO (`TicketSummary`): `{ id, key, projectKey, type, title, status, statusCategory, priority, assignee: {id, displayName, email}|null, reporter: {id, kind, displayName}, labels: string[], parentKey: string|null, dueDate: string|null, source, errorCount: number|null, createdAt, updatedAt, url }`, where `url` = `${APP_URL}/${org.default_locale}/${slug}/browse/${key}`.

| Tool | Input (zod) | Output |
|---|---|---|
| `list_projects` | `{ includeArchived?: boolean = false }` | `{ projects: { id, key, name, description, archived }[] }` |
| `list_statuses` | `{ projectKey: ProjectKey }` | `{ statuses: { key, name, category, position }[], workflowMode }`. Added so agents can discover valid `transition_ticket` targets. |
| `list_members` | `{}` | `{ members: { id, displayName, email, role }[] }` |
| `search_tickets` | `{ projectKey?: ProjectKey, status?: string[] (≤10), assignee?: MemberRef \| "unassigned", priority?: Priority[], type?: TicketType[], label?: string[] (≤10, label names), source?: Source[], updatedSince?: ISO datetime, text?: string (≤200), limit?: int 1–100 = 20, offset?: int 0–10000 = 0, sort?: "updated" \| "created" \| "priority" \| "due" = "updated" }` | `{ tickets: TicketSummary[], total, limit, offset, nextOffset: number\|null }` |
| `get_ticket` | `{ ticket: TicketRef, includeRaw?: boolean = false, commentsLimit?: int 1–200 = 50 }` | `{ ticket: TicketSummary & { description }, children: TicketSummary[], comments: { id, author: {id, kind, displayName}, kind, body, createdAt, editedAt }[], attachments: { id, fileName, mimeType, sizeBytes, uploadedBy, createdAt }[], errors: ErrorGroupDTO[] }`. Each `ErrorGroupDTO` = `{ groupId, source, fingerprint, title, level, environment, release, service, firstSeen, lastSeen, occurrenceCount, sourceUrl, latestEvent: ErrorEventDTO }` with `ErrorEventDTO` = `{ id, occurredAt, message, errorType, stackFrames, stackRaw, breadcrumbs, tags, contexts, request, user, extra, raw?: unknown }`. `raw` is included only when `includeRaw`, and is capped at 256 KB serialized (`rawTruncated: true` beyond that). Attachments return metadata only, no URLs. |
| `get_error_event` | `{ eventId?: uuid, groupId?: uuid, ticket?: TicketRef }` (exactly one, via `.refine`), `{ includeRaw?: boolean = true, eventsLimit?: int 1–50 = 10 }` | `{ group: ErrorGroupDTO, events: ErrorEventDTO[] (most recent first), delivery: { id, receivedAt, status, lastError } }`. This is the error-context tool: full normalized context plus the raw payload and the enriched Sentry event when present. |
| `create_ticket` | `{ projectKey, type: TicketType = "task", title: string 1–255 (trimmed), description?: string ≤100000, priority?: Priority = "medium", assignee?: MemberRef, labels?: string[] (≤20, each 1–50), parent?: TicketRef, dueDate?: "YYYY-MM-DD", status?: string }` | `{ ticket: TicketSummary }` |
| `update_ticket` | `{ ticket: TicketRef, title?, description? (null clears), priority?, type?, labels? (replaces the set), parent? (null clears), dueDate? (null clears) }` with a refine requiring at least one field | `{ ticket: TicketSummary, changed: string[] }` |
| `transition_ticket` | `{ ticket: TicketRef, status: string (status key) }` | `{ ticket: TicketSummary, from, to }`. An unknown key returns `status_not_in_project` with `details.validStatuses`. A restricted workflow returns `transition_not_allowed` (AC 29). |
| `assign_ticket` | `{ ticket: TicketRef, assignee: MemberRef \| null }` | `{ ticket: TicketSummary }` |
| `add_comment` | `{ ticket: TicketRef, body: string 1–20000 }` | `{ comment: { id, createdAt } }` |

Implementation: each tool lives in `src/server/mcp/tools/<name>.ts` and calls `src/server/services/*`. The UI server actions use the same services. Every mutation goes through an RPC (`create_ticket`, `update_ticket`, `move_ticket`, `set_ticket_labels`) or a comment insert with `author_id = tokenId`. The comment's `comment_added` activity takes its actor from `new.author_id` (§4.6), so it is attributed to the token without `app.actor_id`. `create_ticket` gets `p_rank = nextRank(...)` for the initial (or requested) status. `transition_ticket` calls `move_ticket` with `p_rank = null`, so the ticket goes to the bottom of the target column (§4.8). Each RPC receives `p_actor_id = tokenId`, and `create_ticket` also receives `p_source = 'mcp'` (MCP-5). `update_ticket` and `assign_ticket` both call `update_ticket` RPC. When a tool changes both fields and labels, it calls `update_ticket`, then `set_ticket_labels`, and returns the combined `changed` list. The DB triggers write activity attributed to the token principal. Mutations on tickets of archived projects return `project_archived`, which the DB raises (§4.3). MCP DTO mapping lives in `src/server/mcp/dto.ts`.

## 8. Error ingestion

### 8.1 Pipeline (shared by all four sources)

`src/server/ingestion/pipeline.ts` `handleWebhook(req, integrationId, adapter)`:

1. **Route params**: `integrationId` must be a uuid, else `404 {"error":"not_found"}`.
2. **Body**: `readBodyLimited(req, adapter.maxBodyBytes)` (`src/server/http/read-body.ts`, shared with MCP) reads `req.body` as a stream into a `Buffer` and aborts with `413` once the limit is exceeded. It checks `Content-Length` first when present. Limits: Sentry 2 MiB, SNS 512 KiB (`Message` can be 256 KB before JSON escaping, plus the envelope), logs 1 MiB, generic 1 MiB. All are overridable with `WEBHOOK_MAX_BODY_BYTES_<SOURCE>`.
3. **Integration**: `adminBootstrap.getIntegrationForIngest(id)` (RPC `get_integration_for_ingest`, §2.3). Missing, soft-deleted, or a type mismatch with the route → `404`. From here on, every DB call uses `scopedDb(integration.organization_id)`.
4. **Verify** (`adapter.verify(rawBuffer, headers, secrets, config)`), before any parsing beyond what verification needs. On failure → `401 {"error":"invalid_signature"}`, log `warn` with `{requestId, integrationId, reason}` (no body), nothing stored (ING-3, AC 32).
5. **Enabled**: `enabled = false` → `403 {"error":"integration_disabled"}`, not stored (ING-13). Verifying first means unauthenticated callers cannot probe the enabled state.
6. **No pre-processing.** SNS `SubscriptionConfirmation` and `UnsubscribeConfirmation` messages are stored first (step 9) like every other delivery and handled inside `processDelivery` (§8.3, §8.8). A resend with the same `MessageId` is therefore a `duplicate` and triggers no second `SubscribeURL` request (ING-4, ING-5).
7. **Parse**: `JSON.parse` in try/catch. Parse failure sets `parseError = "invalid_json"`.
8. **Delivery key**: one rule for every adapter. If parsing succeeded, call `adapter.deliveryKey(parsed, headers, rawBuffer)`. For Sentry and SNS it reads only the id fields (`event_id`/`sentry-hook-resource` ids, `MessageId`), because those envelopes are `passthrough` and the provider controls the shape. For `generic_webhook` and `cloudwatch_logs` it validates the **full** body schema (`GenericBodySchema`, `LogsBatchSchema`) and returns `undefined` when validation fails, so a schema-invalid body is stored under the fallback key and the sender's corrected resend with the same `eventId` is not treated as a duplicate. If parsing failed, or `deliveryKey` throws or returns `undefined`/an empty string, use the **fallback key** `"body:" + sha256hex(rawBuffer)` and record `parseError = "invalid_json"` or `"schema_invalid:<first 3 zod issues as path: message>"`. A byte-identical resend of a bad payload is therefore still deduplicated.
9. **Store raw** (ING-4): `insert into integration_deliveries … on conflict (integration_id, delivery_key) do nothing returning id`.
   - The row stores `raw_body = parsed` when JSON parsing succeeded, else `raw_text` (NUL-escaped as below).
   - With `parseError`, the row is inserted directly with `status = failed` and `last_error = parseError`, and steps 10–12 are skipped. The response is `200 {"status":"failed","deliveryId","error":"<code>"}`.
   - No row returned → duplicate → `200 {"status":"duplicate"}` with no processing (ING-5, AC 33).
   - Insert fails with SQLSTATE `22P05` (unsupported Unicode escape, typically `\u0000`) or `22P02`/`22021` (invalid text representation / bad byte sequence) → retry the insert once with `raw_body = null` and `raw_text = rawBuffer.toString("utf8").replaceAll("\u0000", "\\u0000")`. Processing then continues normally (`processDelivery` parses `raw_text`, and normalizers strip NUL, §4.7).
   - Insert fails with a connection or timeout error (`fetch` failure, PostgREST `503`/`504`, SQLSTATE class `08`, `57P01`, `57014`) → `503 {"error":"unavailable"}` so the provider retries (SNS and the Lambda retry; Sentry does not), logged at `error`.
   - Any other insert error → `500 {"error":"internal_error"}`, logged at `error` with the SQLSTATE. It is not `503`, so providers do not retry forever a payload that can never be stored.
10. **Archived target**: skipped for control messages (`adapter.isControlMessage(parsed)`, true only for SNS `SubscriptionConfirmation`/`UnsubscribeConfirmation`), because confirming a subscription creates no ticket. Otherwise, if `project_archived` from step 3 is true, set the delivery to `ignored` with `status_reason = project_archived` and respond `200 {"status":"ignored"}`. The raw payload is kept. The integration settings page shows a warning banner ("El proyecto destino está archivado; los eventos se ignoran") while this is the case. Signals are ignored the same way.
11. **Process inline** with a 5 s budget: `processDelivery(scopedDb(orgId), deliveryId)` (§8.3). Exceptions are caught and the delivery is set to `failed` with a sanitized `last_error`. The response is still `200 {"status":"failed","deliveryId"}`. The raw payload is safe, and retrying from the UI is the recovery path (ING-7, AC 36). Answering 2xx avoids provider retry storms that would only fail the same way.
12. **Deferred work**: Sentry enrichment runs in `after()` (§8.7) so it never delays the response (ING-6).
13. **Response**: `200 {"status":"processed"|"ignored"|"failed"|"duplicate","deliveryId"}`. Every response carries `x-request-id`.

Decision on the processing model (Q10, ING-6): inline processing plus `after()` for the slow part, instead of a queue table drained by cron. Normalization and the single `apply_error_occurrence` call take tens of milliseconds, so inline keeps the "webhook → ticket" path synchronous, which makes AC 34/38/43/47/49 directly observable. The only slow operation, the Sentry API fetch, is deferred. A safety net covers crashes mid-request: `/api/cron/process-pending` (`Authorization: Bearer ${CRON_SECRET}`, compared in constant time) re-runs `processDelivery` (max 50 per run, oldest first, 50 s budget) for:
- deliveries still `pending` 5 minutes after `received_at` **and** `attempts < 3`;
- deliveries `failed` with `last_error` starting with `time_budget_exceeded`, `dedup_conflict`, or `subscribe_failed` and `attempts < 3` (all transient by construction).

Before selecting due work, the cron runs one statement through `adminBootstrap.failStrandedDeliveries(now)` (§2.3): `update integration_deliveries set status = 'failed', last_error = 'internal_error:stranded', processed_at = now() where status = 'pending' and received_at < now() - interval '5 minutes' and attempts >= 3 returning id, organization_id, integration_id`. Each returned row is logged at `error` with `{deliveryId, integrationId}`. These rows are not processed again automatically, because a payload that killed three runs would most likely kill the next one too and, as the oldest row, would come first on every run. They stay retryable from the UI (`failed`). Because `processDelivery` commits `attempts + 1` before it does anything else (§8.3 step 1), a run that dies still counts as an attempt, so a poison row reaches the cap after the inline attempt plus two cron runs.

Route config: `src/app/api/cron/process-pending/route.ts` exports `GET` (Vercel Cron sends `GET` with `Authorization: Bearer $CRON_SECRET`) and `POST` (used by `npm run cron:process-pending`), both calling the same handler, and `export const maxDuration = 60` so the 50 s budget does not depend on plan defaults. Each webhook route (`src/app/api/webhooks/<source>/[integrationId]/route.ts`) exports `maxDuration = 30` (5 s inline budget plus the 8 s Sentry fetch in `after()`). The page `settings/integrations/[integrationId]/page.tsx` exports `maxDuration = 60`, which its server actions (`retryDeliveries`, 50 s budget) inherit.

`src/server/ingestion/cron.ts` gets the due rows from `adminBootstrap.listDueWork(now)` (ids and `organization_id` only, §2.3) and processes each with `scopedDb(row.organizationId)`. Deliveries ignored with `project_archived` are not auto-retried: they need an unarchive first, so only the UI retry picks them up.

It also re-runs enrichment for events still `enrichment_status = 'pending'` after 5 minutes.

Schedule decision: the committed `vercel.json` uses `"schedule": "0 3 * * *"` (daily), because the Vercel Hobby plan rejects more frequent crons at deploy time and a portfolio deploy will likely be on Hobby. The README documents switching to `"*/10 * * * *"` on Pro. The cron is only a safety net. The normal path is inline, and admins can always retry from the UI. A Supabase `pg_cron` + `pg_net` alternative was rejected for MVP: it needs the app URL and the cron secret stored in the database, and a second scheduling system to document. Locally the route is called by hand (`npm run cron:process-pending`).

### 8.2 Integration config (zod, validated in the create/update server actions)

Common fields (all types), stored in `integrations.config`:
- `priorityRules: { levels?: ErrorLevel[], environments?: string[] (≤20, each ≤64), priority: Priority }[]` (≤20 rules, ordered, first match wins). Defaults are listed in §8.5.
- `occurrenceCommentWindowMinutes: int 5–10080`, default 60 (ING-9, Q8)
- `ignoreEnvironments: string[]` (≤20), default `[]` (Q9). A matching event is stored, marked `ignored` with reason `environment:<env>`, and not ticketed.
- `ticketLabels: string[]` (≤10), default `["error"]` plus the source key (`sentry`, `cloudwatch`, `webhook`). These labels are added to created tickets.

Type-specific fields:
- `sentry`: `sentryBaseUrl: url (https, or http only when hostname is localhost)` default `https://sentry.io`, `sentryOrgSlug?: string ^[a-z0-9-_]{1,64}$`. Enrichment is enabled when the org slug and `integration_secrets.api_token` are present.
- `cloudwatch_sns`: `allowedTopicArns: string[]` (each `^arn:aws(-cn|-us-gov)?:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]{1,256}$`, ≤10). An empty list accepts any topic whose message verifies (documented as less strict). `ticketInsufficientData: boolean` default `false`.
- `cloudwatch_logs`: `minLevel: ErrorLevel` default `error`.
- `generic_webhook`: no extra fields.

### 8.3 `processDelivery(db: ScopedDb, deliveryId)` (`src/server/ingestion/pipeline.ts`)

1. First, in its own statement that commits immediately (a separate PostgREST request, not part of any later transaction): `update integration_deliveries set attempts = attempts + 1 where id = deliveryId returning *` through `db`. A run that later dies (timeout, OOM, crash) has therefore already counted its attempt, which is what caps stranded rows (§8.1 cron). No row → `not_found` (logged at `warn`, nothing else happens). Then load the integration with `db` (the org comes from the delivery row, which came from the integration). Parse `raw_body ?? JSON.parse(raw_text)`. Unless `adapter.isControlMessage(parsed)`, if the integration's target project is archived, set `ignored` / `project_archived` and stop (this covers retries and cron runs too).
2. `result = adapter.normalize(parsed, { integration, headers, now })`, which returns one of:
   - `{ kind: "occurrences", events: NormalizedError[] }`
   - `{ kind: "signal", signal: "resolved" | "unresolved" | "assigned" | "ignored" | "alarm_ok", fingerprint, details }`
   - `{ kind: "subscription", subscribeUrl: string, topicArn: string }` (SNS `SubscriptionConfirmation` only)
   - `{ kind: "ignored", reason }`
3. `ignored` → set the delivery to `ignored` with `status_reason`.
   `subscription` → `confirmSnsSubscription(result, deps)` (`src/server/ingestion/adapters/sns.ts`): validate `subscribeUrl` with `validateSnsUrl` (§8.8). Invalid → `failed` / `subscribe_url_invalid` (not retried by cron). Valid → `GET` with `AbortSignal.timeout(3000)` and `redirect: "error"`. A 2xx → `processed` / `subscription_confirmed`. Non-2xx or a network error → `failed` / `subscribe_failed:<status|network|timeout>`, retried by cron (attempts < 3) or from the UI through this same step.
4. `occurrences` → drop events whose environment is in `ignoreEnvironments` and events below `minLevel` (logs). Group the rest by fingerprint (in the same batch: `count = n`, keep the latest event as the snapshot and the earliest timestamp as `firstSeenCandidate`). For each group, call `applyOccurrence()` (§8.4). Stop starting new groups once 5 s have elapsed; remaining groups leave the delivery `failed` with `last_error = time_budget_exceeded` (retry is safe because applied groups are idempotent per `(delivery_id, group_id)`).
5. `signal` → `apply_error_signal(p_org_id, p_integration_id, p_delivery_id, p_fingerprint, p_signal, p_details)`. With no group or no linked ticket, the delivery is `ignored` with reason `no_linked_ticket`. Otherwise, in one transaction and in this order: (a) insert the system comment with `on conflict (delivery_id, system_kind) do nothing returning id`; (b) if no row is returned, this delivery was already applied, so return `{ outcome: "duplicate" }` with no other effect (the delivery becomes `processed`); (c) only after a successful insert, and only for `unresolved`, lock the ticket (`select status_category … for update`), re-check `status_category = 'done'`, and if so call `move_ticket` to the initial status with `p_rank = null` (bottom of the column, §4.8) and the integration as actor (same rule as regression). A retried `unresolved` signal therefore never reopens a ticket a second time after a user closed it again. A pgTAP case in `004_ticket_invariants` applies the same `unresolved` delivery twice, closing the ticket in between, and asserts the second call returns `duplicate` and the ticket stays `done`.
6. All applied → `processed`. A `project_archived` error raised by the DB mid-processing (the project was archived concurrently) → `ignored` / `project_archived`. Any other exception → `failed` with `last_error = "<code>:" + sanitize(err.message)`, where `code` is `normalize_failed` for errors thrown by the adapter, `dedup_conflict`, or `internal_error`: strip anything that looks like a token (`/mt_[A-Za-z0-9_-]+/`, `Bearer \S+`), truncate to 2,000 chars, log at `error` with `{requestId, integrationId, deliveryId}`.

Adapter output passes through `stripNul()` (deep, §4.7) before the zod check, so no U+0000 reaches `error_events`, `error_groups`, ticket text, or comment metadata.

`NormalizedError` (`src/lib/errors/normalized.ts`, zod schema, also used to validate adapter output): `{ source: TicketSource, fingerprint: string, externalId?: string, sourceEventId?: string, title: string (≤255, derived), message: string (≤10000), errorType?: string, level: ErrorLevel, environment?: string (≤64), release?: string (≤200), service?: string (≤200), platform?: string, serverName?: string, occurredAt: Date, stackFrames: Frame[] (≤200), stackRaw?: string (≤50000), breadcrumbs: Breadcrumb[] (≤100, most recent kept), tags: Record<string,string> (≤100), contexts: Record<string, unknown>, request?: RequestInfo, user?: UserContext, extra: Record<string, unknown>, sourceUrl?: string (https only), rawFragment?: unknown }`. The title derivation is `errorType ? \`${errorType}: ${firstLine(message)}\` : firstLine(message)`, truncated to 255 with `…`.

### 8.4 Dedup decision and atomic apply (ING-9, QUAL-4)

The decision logic is a pure TypeScript function, and Postgres guarantees atomicity through optimistic concurrency.

`src/lib/errors/dedup.ts`:

```ts
type GroupState = null | {
  version: number;
  ticket: null | { id: string; statusCategory: "todo" | "in_progress" | "done" };
  lastCommentAt: Date | null;
  countAtLastComment: number;
  occurrenceCount: number;
};
type DedupAction =
  | { kind: "create_group_and_ticket" }
  | { kind: "create_ticket_for_existing_group" }      // ticket deleted
  | { kind: "increment"; comment: boolean }
  | { kind: "reopen" };                                 // ticket done → todo + regression comment
function decideDedupAction(state: GroupState, now: Date, windowMinutes: number, addCount: number): DedupAction
```

Rules: `state === null` → create. `state.ticket === null` → `create_ticket_for_existing_group`. `statusCategory === 'done'` → `reopen`. Otherwise `increment`, with `comment = lastCommentAt === null ? (occurrenceCount + addCount > 1) : now - lastCommentAt >= window`. The first occurrence gets no comment, because the ticket itself describes it. The second occurrence onward comments at most once per window. This satisfies AC 34: four occurrences within the window give count 4 and exactly one occurrence comment.

`src/server/ingestion/apply.ts` `applyOccurrence(ctx, group)`:
1. Read `error_groups` (+ ticket status category) by `(integration_id, fingerprint)`.
2. `action = decideDedupAction(...)`.
3. Call `apply_error_occurrence(p_org_id, p_integration_id, p_delivery_id, p_fingerprint, p_group_id /* null when creating */, p_expected_version /* null when creating */, p_expected_ticket_id /* state.ticket?.id, null when creating or recreating */, p_action, p_comment boolean, p_count, p_event jsonb /* normalized event + firstSeenCandidate */, p_ticket jsonb /* title, description, priority, assignee (integration default), labels, rank, source */)`. `p_ticket.rank` is `nextRank(db, projectId, initialStatusId)` (§4.8), computed only for the two create actions.
4. If the RPC returns `{ outcome: "conflict" }`, re-read and retry (max 3 attempts, then throw `dedup_conflict`, which marks the delivery failed and retryable).

`p_ticket.assignee` is the integration's `default_assignee_id`. Inside the function it is used only if that user is still a member of `p_org_id` (`exists` on `organization_members`), else the ticket is created unassigned. This mirrors the project-default rule in `create_ticket`, so a stale default never fails ingestion.

`apply_error_occurrence` (plpgsql, security definer, service_role only, one transaction):
- Sets `app.actor_id = p_integration_id`.
- Starts with the service-only guard, then checks that `p_integration_id` belongs to `p_org_id` (`not_found` otherwise).
- **Claim the group first.** Every action begins with exactly one statement that either creates or version-locks the group row, and returns `{ outcome: "conflict" }` when it affects no row:
  - `create_group_and_ticket`: `insert into error_groups (organization_id, integration_id, fingerprint, source, title, level, environment, release, service, first_seen, last_seen, occurrence_count, count_at_last_comment, last_comment_at, source_url, external_id, version) values (…, p_event.firstSeenCandidate, p_event.occurredAt, p_count, p_count, null, …, 0) on conflict (integration_id, fingerprint) do nothing returning id`. `count_at_last_comment = p_count` means the first comment later reports only occurrences after creation.
  - `create_ticket_for_existing_group`: `update error_groups set version = version + 1 where id = p_group_id and version = p_expected_version and ticket_id is null returning id`. Two concurrent deliveries for a group whose ticket was deleted both read `ticket: null`. Only one passes this CAS, and the other gets `conflict`, re-reads, sees the new ticket, and increments.
  - `increment` / `reopen`: lock the ticket and confirm its state still matches the decision, then lock the group with the version check and confirm it still points at that ticket. Ticket deletes (which null `error_groups.ticket_id` through the FK) and status changes do not bump `version`, so the version alone is not enough:

    ```sql
    select t.status_category into v_cat
      from public.tickets t
     where t.id = p_expected_ticket_id and t.organization_id = p_org_id
       for update;
    if not found or ((v_cat = 'done') <> (p_action = 'reopen')) then
      return jsonb_build_object('outcome', 'conflict');      -- ticket deleted, closed, or reopened meanwhile
    end if;
    select g.ticket_id into v_ticket
      from public.error_groups g
     where g.id = p_group_id and g.version = p_expected_version
       for update;
    if not found or v_ticket is distinct from p_expected_ticket_id then
      return jsonb_build_object('outcome', 'conflict');      -- group changed or relinked
    end if;
    update public.error_groups set version = version + 1 where id = p_group_id;
    ```

    Lock order is ticket, then group. A user's ticket delete takes the same order (the ticket row, then the group row through the `set null` FK action), and a user move locks only the ticket, so the two paths do not deadlock in the normal case. The ticket lock blocks a concurrent move or delete until this transaction ends, so the reopen or increment acts on the state it checked. `apply.ts` also treats SQLSTATE `40P01` (deadlock) and `40001` (serialization failure) from the RPC as `conflict`, so an unexpected lock cycle costs one retry instead of failing the delivery. On `conflict`, the caller re-reads and re-decides: a deleted ticket becomes `create_ticket_for_existing_group`, a ticket closed meanwhile becomes `reopen`, and a ticket already reopened by a user becomes `increment`.
- Then inserts the `error_events` row with `on conflict (delivery_id, group_id) do nothing`. If the group already received this delivery, the function raises a private exception that rolls back the claim and returns `{ outcome: "duplicate" }` with no effects (idempotent retry). This is done with a `begin … exception when sqlstate 'MT001' then … end` sub-block.
- `create_group_and_ticket` / `create_ticket_for_existing_group`: `create_ticket(...)` with `type='bug'`, `source`, `p_actor_id = integration id` (the trigger sets the reporter to the integration principal). Set `error_groups.ticket_id` and emit activity `error_linked`. For `create_ticket_for_existing_group`, also `occurrence_count += p_count`, `last_seen`, and `last_event_id`, and reset `count_at_last_comment = occurrence_count`.
- `increment`: after the claim above, `update error_groups set occurrence_count = occurrence_count + p_count, last_seen = greatest(last_seen, occurredAt), release/environment = latest non-null, last_event_id where id = p_group_id` (the row is already locked and its version bumped). When `comment`, it inserts a system comment `error_occurrences` on the locked `v_ticket` with `metadata = { countSinceLast: occurrence_count - count_at_last_comment, total, lastSeen, environment, release }` and update `last_comment_at`/`count_at_last_comment`.
- `reopen`: the same claim and counter update as `increment`. Then `move_ticket` on `v_ticket` to the project's `is_initial` status (`todo`, Q7) with the integration as actor and `p_rank = null` (bottom of the initial column, §4.8), a system comment `error_regressed` (`metadata = { total, release, environment, previousStatus }`), and activity `error_regressed`. The comment throttle is reset with `last_comment_at = now()` and `count_at_last_comment = occurrence_count` (the value after this increment), so the next occurrence comment counts only occurrences after the regression.
- Returns `{ outcome: "applied", action, ticketId, groupId, eventId }`.

Concurrency check: two concurrent first occurrences race on the unique `(integration_id, fingerprint)` insert. One creates the ticket, and the other gets `conflict`, re-reads, and increments. Two concurrent recreations of a deleted ticket race on the `ticket_id is null` CAS. Two concurrent increments race on `version`, and the loser retries. Every action changes `version`, and `increment`/`reopen` also re-check the ticket id and its done/not-done state under a row lock, so a ticket delete or a status change between the read and the apply produces `conflict` instead of a wrong action. No duplicate tickets, no lost counts, no comment on a deleted ticket, and no false reopen. `004_ticket_invariants` adds pgTAP cases that:
- call `create_ticket_for_existing_group` twice with the same expected version and assert the second returns `conflict`;
- read a group (version v, ticket T open), delete T, then call `increment` with `(v, T)` and assert `conflict`;
- read a group (version v, ticket T open), move T to `done`, then call `increment` with `(v, T)` and assert `conflict`;
- read a group (version v, ticket T done), move T to `in_progress`, then call `reopen` with `(v, T)` and assert `conflict`.

Archived target: when `create_ticket` or `move_ticket` raises `project_archived` inside the function, the whole transaction rolls back and `processDelivery` marks the delivery `ignored` / `project_archived` (§8.3 step 6).

### 8.5 Priority mapping (ING-10)

`src/lib/errors/priority.ts` `mapPriority(level, environment, rules, defaultPriority): Priority`: the first rule where `(!rule.levels || rule.levels.includes(level)) && (!rule.environments || rule.environments.includes(environment ?? ""))` wins, else `defaultPriority`. Default rules created with every integration (editable in UI): `fatal → highest`, `error → high`, `warning → medium`, `info → low`, `debug → low`. CloudWatch `ALARM` normalizes to level `error` (→ `high`, CWA-5). Changing rules affects only later tickets (AC 37), because priority is computed at ticket creation and never recomputed.

### 8.6 Fingerprinting (CWL-5, GEN-3, SEN-5)

`src/lib/errors/fingerprint.ts`:

`normalizeMessage(msg)` applies, in this order, on the first 2,000 chars:
1. UUIDs `/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi` → `<uuid>`
2. ISO-8601 / RFC-3339 timestamps and `YYYY-MM-DD[ T]HH:MM:SS(.fff)?(Z|±hh:mm)?`, plus common log dates (`Mon DD HH:MM:SS`, `DD/Mon/YYYY:HH:MM:SS ±zzzz`) → `<ts>`
3. Email addresses → `<email>`
4. URLs: keep `scheme://host/path` with numeric/uuid/hex path segments replaced (by the later rules), and drop the query string and fragment.
5. IPv4 (`/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/`) and IPv6 → `<ip>`
6. AWS request ids / trace ids (`/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/` already covered, plus `Root=1-[0-9a-f]{8}-[0-9a-f]{24}`) → `<trace>`
7. Memory addresses `0x[0-9a-f]+` → `<addr>`
8. Hex ids: runs of ≥ 8 hex chars containing at least one digit and one letter → `<hex>`
9. Quoted values `'…'`, `"…"`, and `` `…` `` (≤ 200 chars, non-greedy) → `<str>`
10. Numbers `/\b\d+(?:[.,]\d+)?\b/` → `<n>`
11. Collapse whitespace, trim, truncate to 500 chars.

`normalizeFrame(frame)` → `${module ?? basename(stripBuildHash(filename))}:${function ?? "?"}`. Line and column numbers are excluded because they change on every deploy. `stripBuildHash` removes `-[0-9a-f]{8,}` and `.[0-9a-f]{8,}` chunks and query strings from bundle file names, and normalizes Windows separators.

`computeFingerprint({ source, scope, errorType, message, frames })`:
- frames: the top 5 frames with `in_app = true`, or the top 5 frames when none are marked. "Top" means closest to the throw site: the last frames in Sentry's oldest-first order, the first frame lines in Node/Java text order, and the last frame lines in Python text order (Python prints "most recent call last"). Parsers normalize every format to "innermost first", so `frames[0]` is always the raising function.
- `sha256([source, scope, errorType ?? "", normalizeMessage(message), ...frames.map(normalizeFrame)].join("\n"))`, hex, prefixed by source: `logs:<hex>`.
- `scope`: logs → log group name, generic → `service ?? ""`.

Source-specific fingerprints:
- Sentry → `sentry:<issue id>` (SEN-5).
- SNS alarm → `alarm:<AlarmArn>`. If the ARN is absent: `alarm:<account>:<region>:<AlarmName>` (CWA-5).
- SNS non-alarm → `sns:` + `computeFingerprint` over `Subject + Message`, with scope = TopicArn.
- Generic with a client `fingerprint` (1–200 chars) → `gen:` + `sha256(fingerprint)`. Without one → `computeFingerprint` (GEN-3).

All fingerprints are scoped by `integration_id` through the unique constraint, so different integrations never merge.

### 8.7 Sentry (SEN)

Route: `POST /api/webhooks/sentry/[integrationId]`. Adapter `src/server/ingestion/adapters/sentry.ts` + pure `src/lib/errors/sentry/*`.

- **Verify** (SEN-2): `expected = hex(HMAC_SHA256(signing_secret, rawBody))`. Compare with header `sentry-hook-signature` using `timingSafeEqual` on equal-length buffers; a length mismatch is a failure. A missing secret or header is a failure. `sentry-hook-timestamp` is not signed by Sentry, so it is not a replay guard and is not checked. It is stored in `request_headers` and logged. Replays are absorbed by the delivery keys below.
- **Routing** by header `sentry-hook-resource` (SEN-3):
  - `event_alert`, `error` → occurrence from `data.event` / `data.error`.
  - `issue` with `action`: `created` → occurrence from `data.issue`, partial, with enrichment when configured. `resolved` → signal `resolved`. `unresolved` → signal `unresolved` (reopens if done, SEN-7). `assigned` → signal `assigned` (comment "Assigned in Sentry to X"). `ignored`/`archived` → signal `ignored`.
  - `installation`, `metric_alert`, `comment`, anything else → `ignored` with reason `resource:<name>` (AC 41).
- **Delivery key**: event/error → `event:<event_id>`. `issue.created` → `event:<id>` when the payload carries an event id (`data.issue.lastEvent?.id`, `data.event?.event_id`), so an `event_alert` for the same first event is deduplicated against it. Otherwise `issue:created:<issue.id>`. Other issue actions → `issue:<action>:<issue.id>:<sha256(rawBody) first 16 hex>`. Others → `body:<sha256(rawBody)>`. When `issue.created` carries no event id and an alert rule also posts `event_alert` for the same event, the first event is counted twice. The README documents this and recommends using issue webhooks for creation and lifecycle signals, and alert rules for occurrence counting. Sentry's `request-id` header is not used as the key because the same event can arrive through several alert rules with different request ids. Keying on `event_id` collapses them.
- **Normalize** (SEN-4), all optional-chained, unknown shapes tolerated:
  - `exception.values[last]` → `errorType = type`, `message = value`. When exceptions are absent, `message = logentry.formatted ?? message ?? title`.
  - Frames: `exception.values[last].stacktrace.frames` (reversed to innermost first), each `{filename, abs_path, module, function, lineno, colno, in_app, context_line, pre_context, post_context}`.
  - `stackRaw`: frames formatted as text.
  - `breadcrumbs.values` (last 100). `tags`: the array of `[k, v]` or `{key, value}` → object. `contexts`: browser/os/runtime/device/trace/etc. as-is. `request`: `{method, url, query_string, headers, data}` with header masking (§8.11). `user`: `{id, email, username, ip_address}`. `release`, `environment`, `platform`, `server_name`, `level` (mapped: `fatal|error|warning|info|debug`, unknown → `error`).
  - `occurredAt = datetime ?? timestamp`. `externalId = issue_id`. `sourceEventId = event_id`.
  - `sourceUrl = event.web_url ?? issue.web_url ?? issue.permalink ?? \`${sentryBaseUrl}/organizations/${orgSlug}/issues/${issueId}/\``.
  - For issue resources: `title = issue.title`, `errorType = issue.metadata.type`, `message = issue.metadata.value ?? issue.title`, `level = issue.level`, `occurredAt = issue.lastSeen`, `externalId = issue.id`, `sourceUrl = issue.web_url ?? issue.permalink`.
- **Enrichment** (SEN-6): when the issue was `created`, the payload has no `event` details, and `sentryOrgSlug` + `api_token` are configured, the `error_events` row is created with `enrichment_status = 'pending'`. In `after()`, `enrichSentryEvent(eventId)` calls `GET ${sentryBaseUrl}/api/0/organizations/${orgSlug}/issues/${issueId}/events/latest/` with `Authorization: Bearer <api_token>`, `AbortSignal.timeout(SENTRY_FETCH_TIMEOUT_MS = 8000)`, `redirect: "error"`, and a 2 MB response cap. On success it normalizes the event with the same `normalizeSentryEvent` and updates the `error_events` row (frames, breadcrumbs, request, user, tags, contexts, release, environment), stores `enriched_raw`, and sets `enrichment_status = 'done'`. The ticket keeps its original title/description, and the panel shows the enriched context. On failure it sets `enrichment_status = 'failed'` and `enrichment_error` to a code (`http_<status>`, `timeout`, `invalid_json`, `too_large`, `network`), and logs at `warn`. The UI shows it translated. The failure is non-fatal and the ticket already exists (AC 39). The base URL comes only from admin config (SEC-7).
- **Signals**: `resolved` → system comment `external_resolved` ("Resolved in Sentry by <actor.name> at <time>"), no status change (SEN-7, AC 40).

### 8.8 AWS SNS / CloudWatch Alarms (CWA)

Route: `POST /api/webhooks/aws-sns/[integrationId]`. SNS posts `Content-Type: text/plain` with a JSON body, so the route reads raw text.

- **Parse for verification**: the SNS envelope must be parsed to verify it. Signature verification reconstructs the canonical string from parsed fields, as AWS specifies, so this is the one adapter that parses before verifying. Parsing has no side effects. The envelope schema (`src/lib/errors/sns/schemas.ts`) is `z.discriminatedUnion("Type", [...])`, with all fields `z.string().min(1)` unless noted:
  - `Notification`: `Type`, `MessageId`, `TopicArn`, `Message` (may be empty: `z.string()`), `Timestamp`, `SignatureVersion`, `Signature`, `SigningCertURL` required. `Subject` and `UnsubscribeURL` optional.
  - `SubscriptionConfirmation` and `UnsubscribeConfirmation`: the same common fields plus `SubscribeURL` and `Token` required.
  - Any other `Type`, a missing required field, or a non-JSON body → `401` with nothing stored. The canonical string can therefore never contain `"undefined"`.
- **Cert URL validation** (`src/lib/errors/sns/cert-url.ts`), before any fetch: `new URL(SigningCertURL)`. The protocol must be `https:`. The hostname must match `/^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/`. There must be no port, username, or password. The path must end with `.pem`. The region in the host must equal the region in `TopicArn`. Any failure → reject with no outbound request (AC 42).
- **Cert fetch**: `fetch(url, { redirect: "error", signal: AbortSignal.timeout(3000) })`, body ≤ 16 KB. Parse with `new crypto.X509Certificate(pem)`. Check `validFrom ≤ now ≤ validTo`. There is no CN/SAN check: AWS documents the `SigningCertURL` host validation over HTTPS as the trust anchor, AWS's own `sns-validator` checks only the URL host, and certificate names for regional or China-partition endpoints are not documented. An unparsable PEM or an expired certificate → 401. Cache by URL in a module-level `Map` with a 1 h TTL and at most 20 entries. The fetcher is injected (`deps.fetchCert`) so tests never hit the network.
- **Signature**: build the canonical string per AWS:
  - `Notification`: keys `Message, MessageId, Subject (only if present), Timestamp, TopicArn, Type`.
  - `SubscriptionConfirmation`/`UnsubscribeConfirmation`: keys `Message, MessageId, SubscribeURL, Timestamp, Token, TopicArn, Type`.
  - Each key is emitted as `key + "\n" + value + "\n"`. `SignatureVersion "1"` → `RSA-SHA1`, `"2"` → `RSA-SHA256`, anything else → reject. `crypto.verify(alg, Buffer.from(canonical, "utf8"), cert.publicKey, Buffer.from(Signature, "base64"))`.
- **Topic allow-list**: if `allowedTopicArns` is non-empty and does not contain `TopicArn` → 401.
- **SubscriptionConfirmation** (CWA-3): handled through the normal pipeline, store first. After verification, step 9 of §8.1 stores the delivery with `delivery_key = sns:<MessageId>` (a resend is a `duplicate` and causes no second GET). `processDelivery` then calls the adapter's `normalize`, which returns `{ kind: "subscription", subscribeUrl: SubscribeURL, topicArn: TopicArn }`, and §8.3 step 3 confirms it. `validateSnsUrl(url, topicArn)` (`src/lib/errors/sns/cert-url.ts`, shared with the cert URL check) requires `https:`, host `/^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/`, no port or userinfo, and the same region as the TopicArn (SEC-7). The GET uses a 3 s timeout (inside the 5 s inline budget) and `redirect: "error"`. Outcomes: `processed` / `subscription_confirmed`, or `failed` / `subscribe_failed:<status>` (cron and UI retry run the same step), or `failed` / `subscribe_url_invalid`. The response is always `200`. `isControlMessage` is true for this type, so an archived target project does not block the confirmation.
- **UnsubscribeConfirmation**: stored, then `normalize` returns `{ kind: "ignored", reason: "unsubscribe_confirmation" }`.
- **Notification**: `delivery_key = sns:<MessageId>` (CWA-7). Try `JSON.parse(Message)` and check it against the alarm schema (`AlarmName` + `NewStateValue` present):
  - Alarm, `ALARM` → occurrence: `title = "CloudWatch alarm: <AlarmName>"`, `message = NewStateReason`, `errorType = "CloudWatchAlarm"`, `level = "error"`, `environment = undefined` (alarms carry none), `service = Trigger.Namespace`, `occurredAt = StateChangeTime`, `externalId = AlarmArn`. `contexts.aws = { accountId: AWSAccountId, region (from AlarmArn, since `Region` is the human-readable name), regionName: Region, alarmArn, oldState, newState }`. `contexts.metric = { metricName, namespace, statistic, dimensions: [{name,value}], threshold, comparisonOperator, evaluationPeriods, period, unit, treatMissingData }`. For metric-math alarms, `Trigger.Metrics[]` is copied as-is. `tags = { alarm: AlarmName, namespace, metric }`. `sourceUrl = https://<region>.console.aws.amazon.com/cloudwatch/home?region=<region>#alarmsV2:alarm/<encodeURIComponent(AlarmName)>` (AC 43). `stackFrames = []`, and `stackRaw` holds a formatted metric summary.
  - Alarm, `OK` → signal `alarm_ok` (comment "Alarm returned to OK: <reason>", no status change, CWA-5).
  - Alarm, `INSUFFICIENT_DATA` → `ignored` (reason `insufficient_data`) unless `ticketInsufficientData`.
  - Not an alarm (plain text or other JSON) → generic occurrence: `title = Subject ?? firstLine(Message)`, `message = Message`, `level = "error"`, `source = cloudwatch_alarm`, fingerprint per §8.6 (CWA-6).

### 8.9 CloudWatch Logs via forwarder (CWL)

Route: `POST /api/webhooks/aws-logs/[integrationId]`.

Wire format (Lambda → app), `Content-Type: application/json`:
- Headers: `X-Webhook-Timestamp: <unix seconds>`, `X-Webhook-Signature: v1=<hex HMAC_SHA256(secret, timestamp + "." + rawBody)>`, `X-Webhook-Id: <batch id>`.
- Body: `{ "version": 1, "batchId": string, "owner": "<account>", "region": "<region>", "logGroup": string, "logStream": string, "subscriptionFilters": string[], "events": [{ "id": string, "timestamp": number(ms), "message": string, "groupedIds": string[] }] }`. `events` has 1–500 items, and each `message` is at most 65,536 **UTF-8 bytes**. The app checks `Buffer.byteLength(message, "utf8")` in a zod `refine`, so the limit means the same on both sides. `groupedIds` lists the raw CloudWatch event ids merged into this logical event (≤ 1,000). A body that violates these limits is stored with the fallback key and `schema_invalid` (§8.1 step 8).
- **Verify**: the shared HMAC verifier (`src/lib/crypto/hmac.ts` `verifySignedRequest({ secret, timestamp, signature, rawBody, now, toleranceSec: 300 })`). It rejects a missing header, a non-numeric timestamp, `|now - ts| > 300` (AC 47), a malformed `v1=` value, or a mismatch (`timingSafeEqual`). The same function serves the generic webhook.
- **Delivery key**: `logs:<batchId>`. The batch id is computed by the Lambda as `sha256(logGroup + logStream + firstRawId + lastRawId + chunkIndex)`, so Lambda retries of the same chunk are deduplicated (CWL-8).
- **Normalize** (`src/lib/errors/logs/normalize.ts`) per event:
  1. JSON-structured: if `message` parses as an object with any of `level|severity|lvl` and `message|msg` → level from that field (pino numeric levels: 60 fatal, 50 error, 40 warning, 30 info, ≤20 debug), message from `msg/message`, stack from `stack|err.stack|error.stack|exception`, `errorType` from `err.type|error.name|name`. Remaining fields go to `extra`, and `requestId|traceId|userId` go to `tags`.
  2. Otherwise run the text parsers (`src/lib/errors/stack-parse.ts`):
     - **Node.js**: header `^(?:\S+\s+)*?(\w*(?:Error|Exception))(?: \[\w+\])?: (.*)$` followed by frames `^\s+at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$`. `in_app = !/node_modules|node:internal|^internal\//.test(file)`.
     - **Python**: `Traceback (most recent call last):` then `File "(.+)", line (\d+), in (.+)` frames (outermost first, reversed), final line `^([\w.]+(?:Error|Exception|Exit|Interrupt|Warning)?): (.*)$`. `in_app = !/site-packages|dist-packages|\/lib\/python/.test(file)`.
     - **Java/JVM**: header `^([\w$.]+(?:Exception|Error|Throwable))(?:: (.*))?$` (optionally prefixed by `Exception in thread "…" `), frames `^\s+at ([\w$.<>]+)\.([\w$<>]+)\(([^:)]+)(?::(\d+))?\)$`, `Caused by:` chains kept in `stackRaw`, and the root cause is used as `errorType` when present. `in_app` = the package does not start with `java.`, `javax.`, `jdk.`, `sun.`, `org.springframework.`, `kotlin.`.
     - **Level** from a prefix/keyword scan (`FATAL|CRITICAL` → fatal, `ERROR|Error|Exception|Traceback` → error, `WARN(ING)?` → warning, `INFO` → info, `DEBUG|TRACE` → debug). A recognized stack trace forces at least `error`. No signal → `info`.
     - **AWS Lambda line prefix** `^\d{4}-\d\d-\d\dT[\d:.]+Z\t[0-9a-f-]{36}\t(ERROR|WARN|INFO)\t` is stripped first, and the request id goes to `tags.awsRequestId`.
  3. Events below `minLevel` are dropped (CWL-6). If no event remains, the delivery becomes `ignored` with reason `no_error_lines`.
  4. Per event: `source = cloudwatch_logs`, `service = logGroup`, `environment = undefined` (overridable by a `tags.environment` found in JSON logs), `sourceEventId = event.id`, `occurredAt = timestamp`, `contexts.aws = { accountId: owner, region, logGroup, logStream, subscriptionFilters }`, `rawFragment = event`.
  5. `sourceUrl` = `https://<region>.console.aws.amazon.com/cloudwatch/home?region=<region>#logsV2:log-groups/log-group/<enc(logGroup)>/log-events/<enc(logStream)>$3Fstart$3D<ts-60000>$26end$3D<ts+60000>`, where `enc(s) = encodeURIComponent(s).replace(/%/g, "$25")`, the console's double-encoding (CWL-7).
  6. Fingerprint per §8.6 with `scope = logGroup`.

### 8.10 Generic signed webhook (GEN)

Route: `POST /api/webhooks/generic/[integrationId]`. Same headers and HMAC scheme as §8.9 (GEN-2). Body schema (`src/lib/errors/generic/schemas.ts`, zod, `strict` at top level with `extra` for arbitrary data):

```ts
{
  eventId: string (1–200),                 // required, idempotency key → delivery_key "gen:<eventId>"
  title?: string (1–255),
  message: string (1–10000),               // required
  level?: "fatal"|"error"|"warning"|"info"|"debug" = "error",
  environment?: string (≤64), release?: string (≤200), service?: string (≤200),
  timestamp?: ISO datetime | epoch ms,     // default receive time
  errorType?: string (≤200),
  stacktrace?: string (≤50000),            // parsed with the same text parsers when frames absent
  frames?: Frame[] (≤200),
  tags?: Record<string, string> (≤100 keys),
  request?: { method?, url?, headers?: Record<string,string>, query?, data? },
  user?: { id?, email?, username?, ipAddress? },
  fingerprint?: string (1–200),
  url?: https URL,                          // link back
  extra?: Record<string, unknown>
}
```

The delivery key needs `eventId`, which means parsing. An HMAC-verified body that fails zod is stored with `delivery_key = "body:<sha256>"`, `status = failed`, and `last_error` set to the zod issue summary (`422` is not used, because the raw is kept and retry is possible after a fix). The response is `200 {"status":"failed","errors":[…]}` so senders see the problem. The README documents a PowerShell + Node example and a `curl` example (AC 49).

### 8.11 Sensitive data masking (ING-11)

`src/lib/errors/mask.ts` `maskHeaders(headers)` replaces the values of `authorization, proxy-authorization, cookie, set-cookie, x-api-key, x-auth-token, x-csrf-token, x-amz-security-token` (case-insensitive) and any header whose name matches `/token|secret|password|session/i` with `"[masked]"`. `maskQuery` masks the same names in query strings. Masking is applied in the normalizers, so `error_events.request` never holds the values. The raw payload is stored untouched (visible only to org members by RLS). The UI raw viewer shows a notice that raw data may contain PII.

### 8.12 Machine-generated ticket text

`src/server/ingestion/describe.ts` uses next-intl's `createTranslator({ locale: org.default_locale, messages, namespace: "ingestion" })` (works outside a request) to build the ticket description in Markdown: summary line, a fields table (source, level, environment, release, service, first seen), the message in a fenced block, the top 10 frames, and the source link. Occurrence and regression comments store an English `body` and `metadata`, and the UI renders them from `comments.system.<system_kind>` messages.

## 9. AWS side (`aws/log-forwarder/`, CWL-1…3, CWL-9/10)

IaC decision: **SAM**. It builds TypeScript with esbuild natively (`sam build`), validates with `sam validate --lint`, and is plain CloudFormation underneath, so `aws cloudformation validate-template` also works (AC 48). `AWS::LanguageExtensions` provides `Fn::ForEach` to create one subscription filter per log group from a list parameter.

`template.yaml`:
- Parameters:
  - `IngestUrl` (String): the logs ingestion URL from the app's settings
  - `SigningSecretArn` (String): Secrets Manager ARN holding the integration's signing secret
  - `LogGroupNames` (CommaDelimitedList)
  - `FilterPattern` (String). Default: `?ERROR ?Error ?Exception ?FATAL ?Traceback ?"Caused by" ?"    at "`. The quoted indented `at` keeps JS/Java continuation lines so the grouping step can rebuild multi-line traces. The README explains the trade-off and the `""` (all events) option, and tells users to check the pattern against sample lines with `aws logs test-metric-filter` and to fall back to `""` if continuation lines are not matched (the leading-space match is unverified).
  - `AlarmsEndpointUrl` (String, optional): the SNS ingestion URL
  - `CreateAlarmTopic` (`true|false`, default `true`)
  - `LogRetentionDays` (Number, 14)
  - `ReservedConcurrency` (Number, default `0` = unset, `MinValue: 0`). New AWS accounts often have a concurrency quota of 10, and Lambda must keep 10 unreserved, so any reservation fails there. The README recommends `5` for production accounts with a normal quota.
- Conditions: `HasReservedConcurrency: !Not [!Equals [!Ref ReservedConcurrency, 0]]`, `CreateTopic: !Equals [!Ref CreateAlarmTopic, "true"]`, `HasAlarmsEndpoint: !And [!Condition CreateTopic, !Not [!Equals [!Ref AlarmsEndpointUrl, ""]]]`.
- Resources:
  - `ForwarderFunction` (`AWS::Serverless::Function`, `nodejs22.x`, `arm64`, 256 MB, timeout 60 s, `ReservedConcurrentExecutions: !If [HasReservedConcurrency, !Ref ReservedConcurrency, !Ref AWS::NoValue]`, env `INGEST_URL`, `SIGNING_SECRET_ARN`, `MAX_BODY_BYTES=900000`, `MAX_EVENTS=500`). Policy: `secretsmanager:GetSecretValue` on `!Ref SigningSecretArn` only. Basic execution role for its own logs. `Metadata: BuildMethod: esbuild, Minify: true, Target: es2022, EntryPoints: [src/handler.ts]`.
  - `ForwarderLogGroup` with retention.
  - `ForwarderInvokePermission` (`AWS::Lambda::Permission`, `Action: lambda:InvokeFunction`, `Principal: logs.amazonaws.com`, `SourceArn: !Sub "arn:aws:logs:${AWS::Region}:${AWS::AccountId}:log-group:*:*"`, `SourceAccount: !Ref AWS::AccountId`). It cannot be narrower, because the log groups come from a list parameter and one permission covers all of them. It is still limited to this account and region.
  - One subscription filter per log group. The logical ID uses the `&{}` form, which strips non-alphanumeric characters, because log group names such as `/aws/lambda/x-y` are not valid logical IDs:

    ```yaml
    Fn::ForEach::SubscriptionFilters:
      - LogGroupName
      - !Ref LogGroupNames
      - 'Filter&{LogGroupName}':
          Type: AWS::Logs::SubscriptionFilter
          DependsOn: ForwarderInvokePermission
          Properties:
            LogGroupName: !Ref LogGroupName
            DestinationArn: !GetAtt ForwarderFunction.Arn
            FilterPattern: !Ref FilterPattern
    ```

    Two names that differ only in punctuation (`/a/b-c` and `/a/bc`) would collide. The README states this limitation.
  - `AlarmTopic` (`AWS::SNS::Topic`, condition `CreateTopic`), `AlarmTopicPolicy` (allows `cloudwatch.amazonaws.com` `sns:Publish` with an `aws:SourceAccount` condition), `AlarmSubscription` (`AWS::SNS::Subscription`, `Protocol: https`, `Endpoint: !Ref AlarmsEndpointUrl`, condition `HasAlarmsEndpoint`). The app auto-confirms it.
- Outputs: function ARN, topic ARN (to put in alarm actions and in `allowedTopicArns`).

Lambda modules (no runtime dependencies; only `node:zlib`, `node:crypto`, global `fetch`, and the AWS SDK v3 `@aws-sdk/client-secrets-manager` that ships in the Node 22 Lambda runtime, marked `external` in esbuild):
- `decode.ts` `decodeLogsEvent(event: CloudWatchLogsEvent): CloudWatchLogsDecodedData` → `JSON.parse(gunzipSync(Buffer.from(event.awslogs.data, "base64")))`. `messageType === "CONTROL_MESSAGE"` → return null (dropped).
- `group.ts` `groupLogEvents(events)`: sort by `(timestamp, id)`. An event is a **continuation** of the current group when its message matches any of `/^\s+at\s/`, `/^\s+File ".*", line \d+/`, `/^\s{2,}\S/`, `/^Caused by:/`, `/^\s*\.\.\. \d+ (more|common frames omitted)/`, `/^During handling of the above exception/`, or when the current group started with `Traceback (most recent call last):` and has not yet seen its terminal `Name: message` line. The timestamp gap from the previous event must also be ≤ 1,000 ms. Each group becomes `{ id: first.id, timestamp: first.timestamp, message: lines.join("\n"), groupedIds }`.
- `chunk.ts` `chunkEvents(base, groups, { maxBytes: 900_000, maxEvents: 500 })`: greedy packing that closes the current chunk when adding the next event would exceed **either** `maxEvents` (the app's schema cap) **or** `maxBytes` of `Buffer.byteLength(JSON.stringify(body))` (under the app's 1 MiB limit). One CloudWatch batch can hold up to 10,000 events, so a batch of many short lines becomes several chunks. Before packing, a message whose UTF-8 size exceeds 65,536 bytes is truncated on a code-point boundary to 65,536 bytes including the `…[truncated]` suffix. `groupedIds` lists are capped at 1,000 ids. Each chunk carries its `chunkIndex`, which feeds the batch id (§8.9 delivery key).
- `sign.ts` `signBody(secret, body, nowSec)` returns the headers (same scheme as §8.9).
- `send.ts`: POST each chunk with a 10 s timeout. Retry on network errors, `429`, and `5xx` with exponential backoff (500 ms, 1 s, 2 s, 4 s; max 4 retries, with jitter). `4xx` other than 429 → no retry, and log `ERROR` with the status and response `error` code (never the secret). If all retries fail, the handler throws so Lambda's async retry (2 attempts) applies. Dedup on the app side makes retries safe.
- `config.ts`: reads the secret from Secrets Manager once per container (cached), validates `INGEST_URL` is https (or http://localhost for tests).
- `handler.ts`: decode → drop control → group → chunk → sign → send. Logs a JSON summary `{logGroup, events, groups, chunks, status}`.

Docs: `aws/log-forwarder/README.es.md` plus the main README sections (CWL-10). They cover creating the integrations in the app, creating the secret (`aws secretsmanager create-secret`), `sam build && sam deploy --guided`, adding the topic ARN to an alarm, testing with `aws cloudwatch set-alarm-state --alarm-name X --state-value ALARM --state-reason "test"`, and writing a test log line with `aws logs put-log-events`. Commands are shown for both PowerShell and bash.

## 10. UI features (key decisions only)

- **App shell** (`[orgSlug]/layout.tsx`): sidebar with projects list, "Issues", and settings (admins). Top bar with OrgSwitcher, global ticket-key jump (`OPS-123` → browse), LocaleSwitcher, ThemeToggle, UserMenu. Branding comes from `NEXT_PUBLIC_APP_NAME` and `NEXT_PUBLIC_APP_LOGO_URL` (default: text logo) (PORT-4).
- **Board** (`projects/[projectKey]/board`): the server component loads statuses and all `ticket_cards` of the project (for 1,000 tickets, about 150 KB, within PERF-1). The `done` column shows the 50 most recently updated, with "show more". The client `Board` keeps a `Map<id, card>`.
  - Drag and drop uses `@dnd-kit` with pointer and keyboard sensors (QUAL-5). Each card also has a status `Select` in its context menu as a keyboard alternative.
  - On drop: reorder the local `Map` optimistically (no rank computed on the client), then call the server action `moveTicket({ ticketId, statusKey, afterId, beforeId })`, where `afterId`/`beforeId` are the ids of the cards directly above and below the drop position in the target column (`null` at either end). Input schema: `ticketId` uuid (required), `statusKey` string 1–50 (required), `afterId` and `beforeId` `uuid | null` (required keys, must differ from `ticketId`, else `validation_failed`). The action loads the ticket and the target status with the user client, computes the rank with `resolveDropRank` (§4.8, rebalancing the column when the neighbors tie), calls `move_ticket` with that rank, and returns `{ ok: true, data: { rank } }`. The client stores the returned rank on the card. `{ ok: false }` → revert to the snapshot and `toast.error(t(error.messageKey))` (AC 17). A failed `set_column_ranks` during a rebalance is returned like any other RPC error (mapped code, `info` log), and nothing is moved.
  - Cards are sorted by `(rank, created_at, id)`, so ties from concurrent creations or bottom-of-column moves render in a stable order until the next drop next to them rebalances the column. When a computed rank exceeds 64 chars, the same rebalance runs (an `info` log, done in the server action).
- **Realtime** (VIEW-3, PERF-4): `useBoardRealtime(projectId)` subscribes to `supabase.channel('board:'+projectId).on('postgres_changes', { event: '*', schema: 'public', table: 'tickets', filter: 'project_id=eq.'+projectId })`. That filtered listener is registered for `INSERT` and `UPDATE` only. INSERT/UPDATE → refetch that card from `ticket_cards` by id (debounced 150 ms per id) and upsert. An UPDATE whose refetch returns no row, or a row with a different `project_id`, removes the card (moved or no longer visible). Postgres Changes cannot filter DELETE events, so a second listener on the same channel subscribes to `{ event: 'DELETE', schema: 'public', table: 'tickets' }` **without** a filter. It removes `payload.old.id` only when that id is in the board's `Map`, and ignores every other id. `tickets` uses `replica identity default`, so `old` carries only `id`. Events for a ticket with a pending optimistic move are ignored until the action resolves. On `CHANNEL_ERROR`/reconnect → full refetch. The list view does not subscribe (out of scope: it shows a "refresh" button).
- **List** (`list`, `issues`): server-rendered from search params parsed by a zod schema (`status`, `assignee` (uuid | `me` | `unassigned`), `priority`, `type`, `label`, `source` as comma lists, `q` ≤ 200, `sort` ∈ `created|updated|priority|due`, `dir` ∈ `asc|desc`, `page` ≥ 1). Invalid params are dropped silently and the default is used (VIEW-5, SEC-3). The query uses the user client on `ticket_cards`. Decision for the label filter: the view exposes `label_ids uuid[]` (`array_agg(label_id)` from `ticket_labels`) next to the `labels` jsonb, and the filter is `.overlaps('label_ids', ids)` for "any of" (label names in the URL are resolved to ids first with one query on `labels`). This avoids relying on PostgREST inferring a relationship from a view, which the review flagged as unverified. Text search uses `textSearch('search_vector', toPrefixTsQuery(q), { config: 'simple' })`, where `toPrefixTsQuery` strips diacritics and non-alphanumerics, splits words, and joins `w:*` with `&`. A `q` that matches a ticket key adds `.or(key.eq.X)`. Page size 50 with `count: 'exact'`. Filter controls update the URL with `router.replace` (shallow).
- **Ticket detail**: `TicketDetail` is a server component used both by `browse/[ticketKey]/page.tsx` and inside a `Sheet` when board/list have `?selected=OPS-12` (deep-linkable, VIEW-6; no intercepting routes). It shows inline-editable fields (each a small client component calling the `updateTicket` server action with a single-field patch, which calls the `update_ticket` RPC), the Markdown description (textarea + preview tabs, Q13), children for epics, comments, attachments, the activity feed, and the `ErrorContextPanel` when `error_groups` exist for the ticket.
- **ErrorContextPanel** (VIEW-7): group header (source icon + link, level badge, env, release, service, first/last seen relative, count). Then the latest event: message, `StackTrace` (collapsible frames, in-app highlighted, context lines in a code block), `Breadcrumbs` (vertical timeline), tags (chips), request (method + URL + masked header table), user, contexts (key/value), and `RawPayload` (collapsed, lazy-loaded by a server action that returns `raw_fragment ?? delivery.raw_body`, pretty-printed, with a copy button and 1 MB display cap). Selectors switch to other events of the group and other groups linked to the ticket.
- **Markdown** (SEC-6): `react-markdown` with `remark-gfm`, `rehype-sanitize` (default GitHub schema), links rendered with `target="_blank" rel="noopener noreferrer nofollow"`, and `urlTransform` that allows only `http`, `https`, `mailto`.
- **Integration delivery log** (`settings/integrations/[integrationId]`): the 50 most recent deliveries with received time, translated status, translated `status_reason` (`integrations.reason.<code>`), and translated `last_error` code with the technical detail in a collapsible monospace block (§4.7). There is a "Reintentar" button on every **retryable** delivery (`isRetryable`, §4.7: failed, ignored with `project_archived`, or stranded `pending` older than 5 minutes) and a "Reintentar todos los reintentables" button (literal `"all_retryable"`), both calling the `retryDeliveries` server action (§4.8 helper). A warning banner appears when the target project is archived.
- **Attachments**: the client checks size (`NEXT_PUBLIC_ATTACHMENT_MAX_MB`, default 25, validated ≤ 50 by `env.ts`) and the extension blocklist. It uploads with the browser client `storage.from('attachments').upload(path, file, { contentType, upsert: false })`, then calls `registerAttachment({ ticketId, path, fileName, size, mimeType })`. The action re-validates size, MIME, and extension. On any rejection (its own validation, or the `attachments` insert failing for RLS, `project_archived`, or any other DB error) it removes the object with the user client and returns the error (AC 22). A failure of that removal is logged at `warn` with the path and does not change the returned error. Downloads and image previews use `createSignedUrl(path, 60)` from a server action with the user client.
- **States** (VIEW-8): every route segment has `loading.tsx` (skeletons) and `error.tsx` (translated message + retry). Empty states are components with translated copy. `[locale]/not-found.tsx` is localized, and the `[locale]/[...rest]` catch-all routes unknown paths to it (§6.3).
- **Theme**: `next-themes` with `class` strategy. shadcn tokens cover both modes.

## 11. Server action contract and error handling

```ts
// src/lib/domain/result.ts — the only definition; §6.3 parseForUi and TranslatedFormMessage use it.
type FieldError = { key: string; values?: Record<string, string | number> };
type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: AppErrorCode; messageKey: string; fieldErrors?: Record<string, FieldError[]> } };
```

`values` carries the ICU arguments (for example `{ minimum: 3 }` for `validation.too_small.string`), so the client renders `t(fe.key, fe.values)` without unfilled placeholders. Actions never throw to the client for expected failures. Unexpected exceptions are caught by `withAction()`, logged at `error` with a request id, and returned as `{ code: "internal_error" }`.

`src/server/db/errors.ts` `toAppError(pgError)`:
- `P0001` with a known message (`last_owner`, `invalid_parent`, `epic_cannot_have_parent`, `epic_has_children`, `immutable_field`, `assignee_not_member`, `status_not_in_project`, `transition_not_allowed`, `invitation_invalid`, `invitation_expired`, `invitation_email_mismatch`, `email_not_confirmed`, `invalid_rank`, `actor_required`, `project_not_found`, `project_archived`, `org_creation_disabled`, `not_found`, `not_a_member`, `invalid_target`, `invalid_patch`, `forbidden`) → the same code, `messageKey = errors.<code>`.
- `23505` by constraint name: `projects_organization_id_key_key` → `project_key_taken`, `organizations_slug_key` → `slug_taken`, `labels_org_lower_name_idx` → `label_exists`, `invitations_live_email_idx` → `invitation_exists`. Other unique violations → `conflict`.
- `23514` by constraint name: `organizations_slug_not_reserved` → `slug_reserved`. Other check violations → `validation_failed`.
- `42501` or zero rows affected on a visible row → `forbidden`.
- `23503` → `invalid_reference`. `PGRST116` (no row) → `not_found`.
- `AuthError` (Supabase Auth) is not handled here. It goes through `authErrorKey` (§6.1).
- Anything else → `internal_error` (logged at `error`).

Per-operation failure handling:

| Operation | Failure | Recoverable? | Caller receives | Log |
|---|---|---|---|---|
| Server action input | zod failure | yes | `validation_failed` + `fieldErrors` (`{key, values}` per field) | none |
| Any user mutation | RLS/trigger rejection | yes | mapped code, translated toast | `info` |
| Board move | rejected / network | yes | revert + toast | `info` |
| Attachment register | too large / blocked type | yes | `file_too_large` / `file_type_blocked`, object removed | `info` |
| Attachment storage upload | storage error (policy, size cap) | yes | `upload_failed` toast | client console only |
| Auth sign-in / sign-up / reset / magic link | any `AuthError` | yes | `auth.errors.<code>` or `auth.errors.unknown` | `info` (code only) |
| Magic link / confirm | expired/used token | yes | redirect to login with `?error=link_invalid` | `info` |
| Invitation accept | invalid/expired/mismatch | yes | translated page error | `info` |
| MCP auth | missing/invalid/revoked/expired | n/a | HTTP 401, identical OAuth `invalid_token` body (§7.2) | `info` (token prefix only) |
| MCP request | body > `MCP_MAX_BODY_BYTES` | no | HTTP 413, JSON-RPC error | `warn` |
| MCP tool | schema invalid | yes | `CallToolResult` with `isError: true` and text `MCP error -32602: Input validation error: …` (zod issues in English, with field paths); not a JSON-RPC error | none |
| MCP tool | archived project / actor missing | yes / no | `isError` + `project_archived` / `internal_error` (`actor_required` is a bug) | `info` / `error` |
| MCP tool | not found / forbidden / semantic | yes | `isError` + `{code,message,details}` | `info` |
| MCP tool | unexpected | no | `isError` + `internal_error` + requestId | `error` |
| Webhook | unknown integration | no | 404 | `info` |
| Webhook | body too large | no | 413 | `warn` |
| Webhook | bad signature / stale timestamp (logs, generic) / bad cert host / invalid SNS envelope | no | 401, nothing stored | `warn` (no body) |
| Webhook | disabled integration | no | 403, nothing stored | `info` |
| Webhook | DB unavailable / timeout when storing raw | yes (provider retry) | 503 | `error` |
| Webhook | `jsonb` rejects body (`22P05`/`22P02`/`22021`) | yes (automatic) | stored as `raw_text`, processing continues | `warn` |
| Webhook | other raw insert error | no | 500 | `error` |
| Webhook | target project archived | yes (unarchive, then retry) | 200 `ignored` (`project_archived`) | `info` |
| Webhook | duplicate delivery key | n/a | 200 `duplicate` | `debug` |
| Webhook | invalid JSON / schema invalid (no delivery key) | yes (UI retry after a fix) | 200 `failed`, raw kept under `body:<sha256>` | `warn` |
| Webhook | normalization throws | yes (UI retry) | 200 `failed`, raw kept | `error` |
| Webhook | dedup conflict ×3 / time budget exceeded | yes (cron auto-retry, max 3 attempts, or UI) | 200 `failed` (`dedup_conflict` / `time_budget_exceeded`) | `warn` |
| SNS subscribe confirm | SubscribeURL fetch fails | yes (cron auto-retry while attempts < 3, UI retry, or manual confirm in the AWS console) | 200, delivery `failed` (`subscribe_failed:<status>`) | `warn` |
| SNS subscribe confirm | SubscribeURL host/region invalid | no | 200, delivery `failed` (`subscribe_url_invalid`) | `warn` |
| SNS subscribe confirm | duplicate `MessageId` | n/a | 200 `duplicate`, no second GET | `debug` |
| SNS cert fetch | network/timeout/invalid cert | yes (SNS retries) | 401 | `warn` |
| Sentry enrichment | non-2xx/timeout/bad JSON | non-fatal | event `enrichment_status=failed` (shown in UI) | `warn` |
| Retry deliveries (UI) | caller not admin | yes | `forbidden` | `info` |
| Retry deliveries (UI) | processing fails again | yes | per-delivery result list, toast with counts | `error` per delivery |
| Cron | wrong secret | no | 401 | `warn` |
| Cron | `pending` delivery older than 5 min with `attempts >= 3` | no (UI retry only) | delivery `failed` (`internal_error:stranded`), not processed | `error` |
| Board move | neighbors tie or inverted | yes (automatic) | column rebalanced with `set_column_ranks`, move succeeds | `info` |
| Lambda send | 4xx (not 429) | no | throws after logging | Lambda `ERROR` |
| Lambda send | 5xx/429/network | yes | backoff, then throw → Lambda async retry | Lambda `WARN` then `ERROR` |

Logging (`src/server/log.ts`): one JSON line per event with `{ level, msg, requestId, orgId?, integrationId?, deliveryId?, tokenPrefix?, outcome, durationMs }`. A redaction pass removes any key matching `/secret|token|password|authorization|cookie|signature/i` (except `tokenPrefix`). Raw bodies are never logged (SEC-10). The level comes from `LOG_LEVEL` (default `info`).

## 12. Input validation (trust boundaries, SEC-3)

| Input | Rules | On failure |
|---|---|---|
| Route params `locale` | ∈ `routing.locales` | `notFound()` |
| `orgSlug` | slug regex, 2–40 | `notFound()` (also when not a member) |
| `projectKey` | `^[A-Z][A-Z0-9]{1,9}$` after uppercasing | `notFound()` |
| `ticketKey` | `^[A-Z][A-Z0-9]{1,9}-\d{1,9}$` | `notFound()` |
| `integrationId` (webhooks) | uuid | 404 |
| List search params | §10 zod schema | invalid entries dropped |
| `next` redirect param | starts with `/`, not `//` or `/\`, no scheme, ≤ 512 | ignored (go to `/[locale]`) |
| Create org | name 2–80 trimmed; slug regex, not reserved | fieldErrors |
| Create project | name 2–80; key regex; description ≤ 5,000 | fieldErrors |
| Ticket create/update (UI and MCP) | title 1–255 trimmed; description ≤ 100,000; type/priority enums; assignee uuid; labels ≤ 20 × 1–50; due date `YYYY-MM-DD` valid calendar date; parent ticket ref | fieldErrors / tool error |
| Board move (`moveTicket`) | `ticketId` uuid; `statusKey` 1–50; `afterId`, `beforeId` each `uuid \| null`, both keys required, neither equal to `ticketId`. Neighbors outside the target column are treated as null (§4.8), not rejected | `validation_failed` toast, card reverted |
| Comment | body 1–20,000 | fieldErrors |
| Label | name 1–50 trimmed; color `#RRGGBB` optional | fieldErrors |
| Invitation | email (zod email, ≤ 254, lowercased); role ∈ viewer/member/admin | fieldErrors |
| Member role change | role enum; target uuid | fieldErrors |
| API token create | name 1–80; `expiresAt` optional, future, ≤ 2 years | fieldErrors |
| Integration create/update | name 1–80; type enum; project uuid in org; config per §8.2; Sentry client secret 32–128 chars; Sentry api token 20–256 chars | fieldErrors |
| Attachment | file name 1–255 (sanitized for path: `[^\w.\-]` → `_`, max 120); size 1 B–`NEXT_PUBLIC_ATTACHMENT_MAX_MB`; extension not blocked; MIME not in blocklist (`application/x-msdownload`, `application/x-sh`, `application/x-executable`, `application/vnd.microsoft.portable-executable`, `application/java-archive`, `application/x-msi`) | `file_too_large` / `file_type_blocked` |
| Webhook bodies | size limit → signature → zod per source. Sentry, SNS, and logs envelopes are lenient (`passthrough`, nested fields optional, normalizers defensive) because the provider controls the shape. The generic body is `strict` at the top level (§8.10), with `extra` for arbitrary data, because it is our documented contract and an unknown key usually means a sender typo. | §8.1 |
| MCP request body | ≤ `MCP_MAX_BODY_BYTES` (1 MiB) | 413 (§7.1) |
| MCP inputs | §7.3 zod | §7.3 |
| `tz` cookie | in `Intl.supportedValuesOf('timeZone')` | ignored, `DEFAULT_TIME_ZONE` used |
| `NEXT_LOCALE` cookie (proxy redirect) | in `routing.locales` | ignored, next-intl default (`es`) |
| `update_ticket` `p_patch` | allowed keys only, null only for clearable fields | `invalid_patch` |
| Env vars | `src/server/env.ts` validates with zod at first import (URL formats, key presence, numeric limits such as `NEXT_PUBLIC_ATTACHMENT_MAX_MB` 1–50 and `MCP_MAX_BODY_BYTES` 1 KiB–10 MiB, `DEFAULT_TIME_ZONE` a valid IANA zone) | throws at startup with the missing or invalid variable name (fatal) |

## 13. Invariant ownership

| Invariant | Owner | Why there |
|---|---|---|
| Cross-org isolation of reads | RLS (DB) | Must hold for every client, including direct PostgREST calls with the anon key |
| Which columns users may read/write, which RPCs they may call | Explicit table/column/function grants after revoking Supabase defaults (DB, §5.0) | RLS filters rows only. Column revokes do nothing under table-level grants. |
| Service-only RPCs are not callable by users | EXECUTE grants + `is_service_role()` guard (DB) | Two layers, so a missed revoke in a future migration does not leak secrets |
| Archived projects are read-only | RLS + `guard_archived_project` trigger (DB) | The service role bypasses RLS but not triggers |
| Service-role writes carry an explicit actor | `set_ticket_actor` reading `app.actor_id` (DB) + RPC-only ticket writes (`scopedDb` type) | Prevents inheriting a stale `last_actor_id` |
| Deletes never violate activity FKs | `on delete set null (col)` + cascade-aware triggers (DB) | Ticket, epic, and org deletion must work from every path |
| Child rows belong to the parent's org | Composite FKs (DB) | Holds even for the service role |
| Machine requests touch only their org | `scopedDb` + `p_org_id` checks in RPCs (app + DB) | The service role bypasses RLS, so both layers are needed |
| Role permissions (§2.2) | RLS + definer RPC checks (DB) | AC 3 requires direct-DB rejection. The UI mirrors them only for UX. |
| At least one owner | `protect_last_owner` trigger (DB) | Every path (remove, demote, leave) goes through the same rows |
| Unique, never-repeating ticket numbers | Counter row lock in trigger (DB) | Concurrency from UI/MCP/webhooks |
| Project key immutable, ticket key immutable | Triggers (DB) | URLs depend on them |
| Epic/parent rules | `validate_ticket` trigger (DB) | Same rule for UI and MCP |
| Valid status for the project, allowed transitions | Composite FK + trigger (DB) | Future workflows plug in here |
| Activity recorded for every change | AFTER triggers (DB) | COL-4 explicitly requires DB-level capture |
| Actor attribution cannot be spoofed by users | `set_ticket_actor`/comment triggers (DB) | The client could otherwise send any `last_actor_id` |
| Dedup: one ticket per fingerprint, no lost counts, no action on a stale ticket state | Unique constraint + version CAS + locked ticket-id/status re-check in `apply_error_occurrence` (DB), decision in pure TS | Concurrency safety in DB, testable logic in TS |
| Default assignees are org members | `validate_default_assignee` trigger + cleanup in `unassign_removed_member` + membership check when applying the default (DB) | Members leave through several paths, and a stale default would block ticket creation |
| Projects are never deleted in MVP | No DELETE grant or policy (DB) | Archive is the only lifecycle in PROJ-3, and deletion would orphan integrations |
| Writes by triggers are not limited by user grants | Every trigger function is `security definer` (DB, §4) | Column grants restrict users, not the system's own bookkeeping |
| Service-role code reaches the admin client only through `scopedDb` or `adminBootstrap` | ESLint import rules + module boundaries (app, §2.2, §2.3) | Keeps every post-bootstrap query org-scoped |
| Idempotent deliveries | Unique `(integration_id, delivery_key)` and `(delivery_id, group_id)` (DB) | Retries from providers and from the UI |
| Signatures verified before processing | Ingestion pipeline (app) | Needs the secret and the raw bytes |
| Secrets never reach the browser | No grants/policies on `integration_secrets`, no SELECT grant on `api_tokens.token_hash`, service-only `get_integration_for_ingest` (DB) + `server-only` admin module (app) | Defense in depth |
| Header masking | Normalizers (app, pure) | Applied once at normalization, unit-tested |
| Attachment size/type limits | Bucket cap + storage policy extension check (DB) + register action (app) | The bucket cannot blocklist MIME types, so the app checks them |

## 14. Testing strategy

**Vitest unit tests** (`npm test`, `vitest.config.ts` includes `src/**/*.test.ts` and `aws/log-forwarder/src/**/*.test.ts`, environment `node`). No DB, no network: fetchers are injected.

| Module | Tests (fixtures from `fixtures/`) |
|---|---|
| `fingerprint.ts` | each normalization rule; two Node log lines differing only in UUID/number/timestamp/IP → same fingerprint; different error types → different (AC 46); frame normalization ignores line numbers and bundle hashes |
| `stack-parse.ts` | Node multi-line, Python traceback, Java with `Caused by`, JSON pino/winston lines, Lambda prefix stripping; level detection; for the Node, Java, and Python fixtures `frames[0]` is the raising function (for Python, the function of the last `File …` line) |
| `domain/rank.test.ts` | `planDropRank`: `(null, null)`, `(a, null)`, `(null, b)`, `(a, b)` with `a < b` return a rank strictly between; equal ranks and inverted ranks return `{ rebalance: true }` and never throw. Tie case: a column `[x: "a0", y: "a0"]` and a drop between x and y → after `rebalanceKeys(2)` and a second `planDropRank`, the three ranks are strictly increasing. `rebalanceKeys(n)` returns `n` strictly increasing keys. Keys produced by SQL `rank_after` (the pgTAP fixture values `a1`, `b00`, `a0`, `b10`, `Z0`, `a2`) are accepted by `generateKeyBetween` as neighbors, and for each fixture input `generateKeyBetween(input, null)` equals the value the pgTAP `rank_after` case expects, so the SQL port and the library cannot drift silently. |
| `services/rank.test.ts` (mocked db) | `resolveDropRank`: a neighbor in another column or equal to the ticket is treated as null; a tie calls `set_column_ranks` once, then returns a rank between the re-read neighbors; a stale inverted order after rebalance falls back to "right after `afterId`"; a rank > 64 chars triggers a rebalance |
| `sentry/verify.ts` | valid signature, tampered body, wrong secret, missing header, length mismatch; an old `sentry-hook-timestamp` does not cause rejection |
| `sentry/delivery-key.ts` | `event_alert` → `event:<id>`; `issue.created` with an event id → the same key as the matching `event_alert`; without → `issue:created:<id>` |
| `sentry/normalize.ts` | `event_alert.json` (type/value, in-app frames innermost first, breadcrumbs, tags object, request with masked `Authorization`/`Cookie`, user, release, environment, web_url); `issue_created.json` (partial); `issue_resolved.json` → signal; `installation.json` → ignored |
| `sns/cert-url.ts` | accepts `https://sns.us-east-1.amazonaws.com/x.pem` and `.amazonaws.com.cn`; rejects http, other hosts (`sns.us-east-1.amazonaws.com.evil.com`, `evil.com/sns.amazonaws.com`), ports, userinfo, non-.pem, region mismatch |
| `sns/verify.ts` | uses `selfsigned` to generate a key + cert in `beforeAll` and signs fixture messages at test time: valid v1 (SHA1), valid v2 (SHA256), tampered `Message`, bad cert host (fetcher spy asserts it was never called), unsupported version, expired cert (AC 44) |
| `sns/schemas.ts` | `SubscriptionConfirmation` without `SubscribeURL` or `Token` → rejected; unknown `Type` → rejected; `Notification` without `Subject` → accepted |
| `sns/normalize-alarm.ts` | ALARM fixture (all fields, region parsed from ARN, console URL), OK → signal, INSUFFICIENT_DATA → ignored, plain notification → generic |
| `logs/normalize.ts` | batch fixture → events, levels, minLevel filtering, console URL encoding |
| `generic/verify.ts` + `crypto/hmac.ts` | valid, bad signature, stale (> 300 s), future skew, malformed header |
| `generic/normalize.ts` | minimal and full payloads; computed fingerprint when absent |
| `priority.ts` | default rules, environment rules, first-match order, default fallback |
| `dedup.ts` | null → create; group without ticket → recreate; done → reopen; open + first comment logic; within window → no comment; after window → comment; AC 34 sequence (4 occurrences → 1 comment) |
| `mask.ts` | header names, case-insensitivity, pattern-based names, query masking |
| `sanitize.ts` | `stripNul` removes U+0000 deeply from strings, arrays, and object values and keys |
| `server/ingestion/pipeline.test.ts` (mocked `scopedDb`) | invalid JSON → fallback `body:` key + `failed`; schema-invalid logs body → fallback key; `22P05` on insert → retried as `raw_text`; connection error → 503; other error → 500; archived target → `ignored` |
| `server/db/scoped.test.ts` | allow-list rejects `profiles`/`principals`/`integration_secrets`; forced `organization_id` filter and insert override; `tickets` builder exposes only `select` |
| `server/ingestion/sns-subscription.test.ts` (mocked `scopedDb`, injected fetch) | a `SubscriptionConfirmation` is inserted before the GET; a duplicate `MessageId` returns `duplicate` and the fetch spy is not called; a failed GET → `failed` / `subscribe_failed:500`, and reprocessing that delivery with a succeeding fetch → `processed` / `subscription_confirmed`; a non-SNS host → `subscribe_url_invalid` with no fetch; an archived target project does not block confirmation; `UnsubscribeConfirmation` → `ignored` |
| `server/ingestion/retry.test.ts` | `isRetryable`: failed → true, ignored/`project_archived` → true, ignored/other reason → false, processed → false, pending received 6 min before `now` → true, pending received 1 min before `now` → false; `retryableFilter(now)` produces the exact `.or(...)` string with the quoted ISO timestamp; `"all_retryable"` selects all three kinds; non-retryable explicit ids → `skipped` |
| `server/ingestion/cron.test.ts` (mocked bootstrap) | `failStrandedDeliveries` runs before `listDueWork`; a stranded row with `attempts = 3` is marked `failed` / `internal_error:stranded` and not processed; a stranded row with `attempts = 1` is processed; `processDelivery` increments `attempts` in a separate call before loading the integration, so a processor that throws still leaves `attempts` incremented |
| `server/ingestion/apply.test.ts` (mocked RPC) | `conflict` → re-read, re-decide, retry (max 3, then `dedup_conflict`); `40P01`/`40001` treated as `conflict`; `p_expected_ticket_id` passed from the read state |
| `lib/domain/zod-i18n.test.ts` | a missing required field maps to `validation.required` (proves `reportInput` is set); a wrong type with a value present maps to `validation.invalid_type`; returned issues carry no `input` |
| `server/auth/auth-errors.test.ts` | each known `AuthError.code` maps to an existing key in both message files; unknown → `auth.errors.unknown` |
| MCP schemas | bad inputs produce English messages without `validation.` substrings |
| `domain/*` | ticket key parsing, project key validation, slug, `toPrefixTsQuery`, rank helpers |
| `messages.test.ts` | es/en key parity and ICU argument parity (AC 24); every value of every closed code list and enum (§6.3 "Key completeness") has its key in both files |
| `enums.test.ts` | TS enum arrays equal generated DB enum unions |
| Lambda `decode/group/chunk/sign` | gzip+base64 fixture decode; control message dropped; Node multi-line trace grouped into one event (AC 45); Python and Java grouping; 1,200 small events → 3 chunks of ≤ 500 events each; chunk byte size ≤ max; a 100 KB multi-byte (UTF-8) message truncated to ≤ 65,536 bytes without splitting a code point; every chunk passes the app's logs body schema (imported in the test); signature matches the app verifier (imports the app's `verifySignedRequest` in the test only) |

**pgTAP DB tests** (`npx supabase test db`, against the seeded local DB):
- `001_rls_enabled`: no public table without RLS (AC 5). `integration_secrets` has zero policies. `anon` has no SELECT on any public table.
- `002_two_org_isolation`: as a Demo-only user, zero rows of Acme in every org-scoped public table and in `storage.objects`. Inserts into Acme rejected (AC 1). Profiles, principals, and RPC assertions per §5.2.
- `003_roles`: viewer insert/update ticket/comment rejected. Member cannot delete a ticket. Admin cannot promote to owner. Last owner cannot be demoted or removed or leave. `transfer_ownership` works for an owner and fails for an admin (AC 3, 4).
- `004_ticket_invariants`: numbering sequential, key format, epic rules (AC 13), status from another project rejected, one activity row per changed field (AC 14), user cannot spoof `last_actor_id`/`reporter_id`. `status_category` is recomputed even when a write sends a wrong value. As `service_role`: an update without `app.actor_id` raises `actor_required`; an update through `update_ticket` with a token actor records that token as the actor. Mutations on an archived project's ticket raise `project_archived` for `authenticated` and for `service_role`. The `create_ticket_for_existing_group` CAS case and the delete-race, close-race, and reopen-race cases (§8.4). A reopen leaves `count_at_last_comment = occurrence_count`. An archived ticket can be unassigned by `unassign_removed_member` but any other field change raises `project_archived`. Comment activity: a comment inserted as `service_role` with `author_id = <token>` and no `app.actor_id` writes `comment_added` with `actor_id = <token>` and `actor_kind = 'api_token'`. `accept_invitation` by a user whose `email_confirmed_at` is null raises `email_not_confirmed`. Ranks: `move_ticket` with `p_rank = null` and a status change gives a rank strictly greater than every other rank in the target column (and `'a0'` in an empty column); with the same status it keeps the rank; `private.rank_after` returns `'a0'` for null and maps `'a0' → 'a1'`, `'a0VVV' → 'a1'`, `'az' → 'b00'`, `'Zz' → 'a0'`, `'b0z' → 'b10'`, `'Yzz' → 'Z0'`, `'a1V' → 'a2'` (values from `fractional-indexing@4.0.0`); 100 consecutive null-rank moves into the same column leave the column max at most 3 characters long; `set_column_ranks` updates only rows still in `p_status_id` and raises `invalid_rank` for arrays of different lengths. The `apply_error_signal` duplicate case (§8.3 step 5). `organizations` and `profiles` reject a locale outside `private.supported_locales()`, and `es`/`en` are reserved slugs.
- `005_privileges`: the column, table, and function privilege assertions of §5.0.
- `006_deletes`: delete a ticket that has activity, comments, labels, an attachment row, and an error group → succeeds, and one `ticket_deleted` activity row exists with `ticket_id is null` and the old key, while the group has `ticket_id is null`. Delete an epic with children → succeeds, and the children have `parent_id is null`. Delete an org with seed-like data → succeeds with no rows left for that org. A member assigned to tickets (one in an archived project) leaves → succeeds and all of those tickets are unassigned. A member who is the default assignee of a project and of an integration leaves → both `default_assignee_id` values are null, and a UI ticket created afterwards in that project (no explicit assignee) succeeds unassigned. Setting `default_assignee_id` to a user of another org raises `assignee_not_member`. An `authenticated` admin `DELETE` on `projects` affects nothing (no grant, `42501`). Delete an org that has projects with integrations → succeeds. In an archived project: a member deleting their own comment or attachment row affects 0 rows, a storage `INSERT` into that project's ticket folder is rejected by the policy, and an admin deleting a ticket still succeeds (§5.1).

**Integration scripts** (run against the local stack, §15): `concurrency-check.ts`, `send-test-event.ts`, `mcp-smoke.ts`. These are not part of `npm test`, because they need Docker.

## 15. Verification plan

Run on Windows PowerShell from the repo root. Each step lists the pass condition.

1. **Tooling (DX-2)**: `docker info` and `npx supabase --version`. If Docker is not running, report a warning and skip steps 4–10, stating that they were not executed. Never fake results.
2. **Static checks**: `npm ci`, then `npm run lint`, `npm run typecheck` (root `tsc --noEmit` + `tsc -p aws/log-forwarder --noEmit`), `npm run format:check`. Zero errors (AC 52).
3. **Unit tests**: `npm test`. All pass (§14).
4. **Local Supabase**: `npx supabase start`, then `npx supabase db reset` (all migrations + seed, no errors), then `npm run db:types` and confirm `git diff --exit-code src/lib/supabase/database.types.ts` (types in sync) (AC 50).
5. **DB tests**: `npx supabase test db`. All pgTAP tests pass (AC 1, 3, 4, 5, 13, 14), including `005_privileges` (column/function grants, service-only RPCs return `42501` for users) and `006_deletes` (ticket, epic, org deletion, member leave). Also confirm `select current_setting('server_version_num')::int >= 170000`.
6. **Concurrency**: `npm run check:concurrency`: 50 parallel `create_ticket` calls as a member user into `LOAD`, asserting 50 distinct numbers and `max - min = 49` (AC 11).
7. **Build**: `npm run build` passes. `npm run check:no-admin-in-client` finds neither the service-role key value nor `lib/supabase/admin` in `.next/static/**` (AC 52, 54).
8. **Dev-server smoke**: copy `.env.example` to `.env.local` with keys from `npx supabase status`, run `npm run dev`, then:
   - `/` redirects to `/es/login` with Spanish UI (AC 23). The login page shows the language switcher, and switching gives `/en/login` in English (I18N-3).
   - Sign up a new user from the UI: the profile and user principal exist afterwards (confirms the `auth.users` trigger reaches `private.handle_new_user`), onboarding creates an org, and creating a project in it shows the 4 default board columns.
   - Log in as `owner@demo.local`, see Demo projects and the board (AC 51).
   - Switch to English and reload, and the choice persists. Then open the bare URL `http://localhost:3000/` and confirm it lands on `/en/…` (cookie redirect). Sign in from a private window with no cookie and confirm the redirect to `profiles.locale` (`en`).
   - Dates on the ticket detail (server-rendered) and on the board (client) show the same local time, with no hydration warning in the console.
   - Visit `/es/no-such/path/here` and see the localized 404.
   - Switch org to Acme, and the URL and data change (AC 2).
   - Drag a card and reload (AC 15).
   - Open two browsers and check that realtime moves arrive (AC 16).
   - Open the Sentry seed ticket and check the error panel (AC 19).
   - Request a magic link, open Mailpit at `http://127.0.0.1:54324`, and sign in (AC 7).
   - Visit a protected URL signed out, then log in and land back on it (AC 8).
   - Viewer user: actions disabled, and a forced action toast shows an error (AC 3, 17).
   - Upload an image (preview) and a > 25 MB file (rejected) (AC 21, 22).
9. **Webhook POSTs**: `npm run send:test-event -- <source> <fixture> --integration <id>` for each fixture. The script reads the seed integration ids/secrets from `supabase/seed.sql` constants (local only) and signs correctly. Checks:
   - Sentry `event_alert` creates a ticket with full context (AC 38).
   - The same fixture again returns `duplicate` (AC 33).
   - A `--bad-signature` flag returns 401 and no ticket (AC 32).
   - Generic minimal payload sent 4× with new `eventId`s gives count 4 and one comment (AC 34). Then move the ticket to done and send again: reopened (AC 35).
   - `issue_resolved` adds a comment (AC 40). `installation` is ignored (AC 41).
   - Logs batch signed: tickets per fingerprint. A stale timestamp returns 401 (AC 47).
   - SNS: real SNS signatures cannot be produced locally, so there is no unsigned bypass mode. The SNS HTTP path is covered by the unit tests and the route test described in the note below (AC 42–44).
   - The generic `curl` example from the README creates a ticket (AC 49).
   - A signed generic body that is not JSON returns `200 failed` and the delivery log shows `invalid_json` under a `body:` key. A signed logs body whose message contains `\u0000` is stored (as `raw_text`) and processed, and does not return 503.
   - Archive the generic integration's target project, send a payload: `200 ignored`, reason `project_archived`, and the banner shows. The delivery shows a "Reintentar" button (retryable per §4.7). Unarchive and click it: the delivery becomes `processed` and the ticket is created.
   - AC 36 (store raw on failure, then retry): with `INGEST_FAULT_INJECTION=1` (honored only when `NODE_ENV !== "production"`), the generic normalizer throws for payloads whose `tags.fault = "inject"`. Send `fixtures/generic/fault.json`: the delivery is `failed` and the raw is stored. Restart the dev server without the flag and click "Retry" in the integration's delivery log: the delivery becomes `processed` and the ticket appears.
10. **MCP**: `npm run mcp:smoke -- --token <token created in UI>` uses `@modelcontextprotocol/sdk` `Client` + `StreamableHTTPClientTransport` against `http://localhost:3000/api/mcp`:
    - It lists the tools and asserts all §7.3 names (AC 27).
    - It checks no token, a wrong token, and a revoked token (pass `--revoked <token>`) → 401 with byte-identical bodies (AC 28). These three checks use plain `fetch` POSTs of an `initialize` request, because the SDK client transport may start OAuth discovery on a 401. It does not assert the description text (§7.2).
    - It runs `create_ticket` (source mcp, activity actor = bot) and `transition_ticket` to `bogus` (tool error) (AC 29).
    - It calls `get_ticket` on the seed Sentry ticket with context fields asserted (AC 30).
    - It sends invalid inputs and expects a `CallToolResult` with `isError === true` whose text contains the invalid field's path, not a JSON-RPC error (AC 31, §7.3).
    - It runs `transition_ticket` on a ticket to another status and asserts the returned ticket sorts last in the target column.
    - It tries cross-org access using an Acme key and expects `not_found` (AC 28).
    - It POSTs a 2 MiB body and expects `413` (SEC-9).
    - It checks that `update_ticket` and `assign_ticket` produce activity rows whose actor is the token principal (AC 29, finding 5).
    - It runs `add_comment` and asserts, by reading `activity` with the service-role client, that the `comment_added` row has `actor_id = <token id>` and `actor_kind = 'api_token'` (MCP-5).
    - It runs `update_ticket` with `labels` and asserts the change succeeds (proves `set_ticket_labels` works as `service_role`).
    - It also runs `npx @modelcontextprotocol/inspector` as a manual check.
11. **AWS IaC (AC 48)**: if `sam` is installed, `sam validate --lint -t aws/log-forwarder/template.yaml` and `sam build`. Otherwise a YAML parse check (`npm run check:sam-yaml`, which uses the `yaml` package with the CloudFormation custom tags `!Ref`/`!Sub`/`!GetAtt`/`!If` registered) and a manual review, reported as such.
12. **Secrets hygiene (AC 53)**: `git status` shows no `.env.local`. A grep for `service_role`/`sb_secret_`/`eyJhbGciOi` in tracked files finds only `.env.example` placeholders. The local default demo JWTs are not committed.

Note on step 9 (SNS HTTP path): a route-level Vitest test (`src/app/api/webhooks/aws-sns/route.test.ts`) calls the route's exported `POST` with the adapter's `verify` dependency stubbed to `true`, to exercise subscription confirmation (mocked `fetch`) and alarm ingestion end to end against a mocked `scopedDb`. The real-signature path is covered by `sns/verify.test.ts`. This is the most that can be verified without real AWS.

## 16. Environment, scripts, seed

`.env.example` (placeholders only, each commented):
```
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_APP_NAME=Manejo de Tareas
NEXT_PUBLIC_APP_LOGO_URL=
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<from `npx supabase status`>
SUPABASE_SERVICE_ROLE_KEY=<from `npx supabase status`, server only>
ORG_CREATION_ENABLED=true
NEXT_PUBLIC_ATTACHMENT_MAX_MB=25
WEBHOOK_MAX_BODY_BYTES_SENTRY=2097152
WEBHOOK_MAX_BODY_BYTES_SNS=524288
WEBHOOK_MAX_BODY_BYTES_LOGS=1048576
WEBHOOK_MAX_BODY_BYTES_GENERIC=1048576
MCP_MAX_BODY_BYTES=1048576
SENTRY_FETCH_TIMEOUT_MS=8000
DEFAULT_TIME_ZONE=UTC
CRON_SECRET=<random string>
LOG_LEVEL=info
INGEST_FAULT_INJECTION=0
```

`vercel.json`: `{ "crons": [{ "path": "/api/cron/process-pending", "schedule": "0 3 * * *" }] }` (daily, Hobby-compatible; the README documents `*/10 * * * *` for Pro, §8.1).

`package.json` scripts: `dev`, `build`, `start`, `lint`, `format`, `format:check`, `typecheck`, `test`, `test:watch`, `db:start` (`supabase start`), `db:stop`, `db:reset`, `db:test` (`supabase test db`), `db:types` (`supabase gen types typescript --local > src/lib/supabase/database.types.ts`; npm runs scripts through `cmd` on Windows, where `>` redirection works), `seed:bulk`, `check:concurrency`, `check:i18n`, `check:no-admin-in-client`, `check:sam-yaml`, `send:test-event`, `mcp:smoke`, `cron:process-pending` (calls the cron route locally with `CRON_SECRET`). All TS scripts run with `tsx`.

`package.json` dependency pins that are exact on purpose: `"mcp-handler": "1.1.0"`, `"@modelcontextprotocol/sdk": "1.26.0"`. `"zod": "^4"`.

`supabase/config.toml` (key settings): `project_id = "manejo_tareas"`, `[db] major_version = 17`, `[api] schemas = ["public","graphql_public"]`, `[auth] site_url = "http://localhost:3000"`, `additional_redirect_urls = ["http://localhost:3000/**"]`, `[auth.email] enable_signup = true`, `enable_confirmations = false`, custom templates `[auth.email.template.magic_link] content_path = "./supabase/templates/magic_link.html"` (and recovery, confirmation), `[storage.buckets.attachments] public = false, file_size_limit = "50MiB"`, Realtime enabled.

`supabase/seed.sql` (fixed UUIDs, local-only demo passwords `Demo1234!`, documented in README):
- Users (inserted into `auth.users` + `auth.identities` with `crypt()`): `owner@demo.local` (owner Demo, member Acme), `admin@demo.local` (admin), `ana@demo.local` (member Demo only), `viewer@demo.local` (viewer), `owner@acme.local` (owner Acme only).
- Orgs: Demo (`demo`) and Acme (`acme`). Projects: Demo `OPS`, `WEB`, `LOAD` (empty, for load/concurrency); Acme `CORE`.
- About 30 tickets across all statuses/types/priorities, an epic `WEB-1` with 3 children, labels, comments, and one attachment row omitted (Storage objects cannot be seeded by SQL; the README notes this).
- Integrations: Demo Sentry (`sentry`, known local secret), Demo SNS, Demo logs, Demo generic, and Acme generic. Secrets are fixed local strings.
- Error data: one Sentry delivery + group + event built from `fixtures/sentry/event_alert.json` (inlined as jsonb) linked to `OPS-7`, and one CloudWatch alarm group linked to `OPS-8`, each with realistic context (AC 19, 30, 51).
- Seed rows set `last_actor_id`/`reporter_id` explicitly. No JWT is present during seeding, so the triggers accept them and record activity as the given principal or `system`.

## 17. Assumptions

1. The role matrix in requirements §2.2 is final for MVP, including viewers seeing raw error payloads (requirements assumption 13).
2. Next.js 16 is the current stable major (verified by the reviewer: 16.4.3).
3. `mcp-handler@1.1.0` with `@modelcontextprotocol/sdk@1.26.0`, both pinned exactly. This is the newest pairing that keeps the locked `@modelcontextprotocol/sdk` package. Moving to `mcp-handler` 2.x means migrating to `@modelcontextprotocol/server` and is future work.
4. `zod@^4` is used app-wide and satisfies the SDK's `^3.25 || ^4.0` dependency range.
5. npm is the package manager.
6. The active org lives in the URL. The `last_org` cookie is only for the landing redirect.
7. Invitations are copyable links, and acceptance requires the invited email to match the signed-in account.
8. Statuses are per-project rows with a `free` workflow in MVP. Reopen targets the project's initial status (`todo`).
9. Sentry resolve and CloudWatch OK only comment. Sentry `unresolved` reopens a `done` ticket.
10. One target project per integration. Routing is done by creating several integrations.
11. Processing is inline with `after()` for Sentry enrichment, plus a cron safety net that runs daily on Vercel Hobby (every 10 minutes on Pro). A delivery stranded by a crash (`pending` for more than 5 minutes) can wait up to a day on Hobby unless an admin retries it from the UI, where it is retryable (§4.7). The cron processes a stranded row at most until `attempts` reaches 3, then marks it `failed` with `internal_error:stranded`.
12. Integration secrets are stored in a restricted table without application-level encryption. Supabase Vault is future hardening.
13. Invitation tokens are stored in plaintext (admins can re-copy links). API tokens are stored hashed.
14. Realtime uses `postgres_changes`. DELETE events cannot be filtered, so every board subscriber receives the uuid (only) of every deleted ticket the Realtime server forwards, including other orgs' ones. The board ignores ids it does not hold.
15. Raw payloads are kept indefinitely (Q11). There is no retention job in MVP.
16. Supabase email templates are bilingual (es/en in one template), because Supabase does not localize templates per user.
17. A first visit is always Spanish (`localeDetection: false`). Later visits use the `NEXT_LOCALE` cookie, applied by the proxy's own redirect because next-intl ignores it when detection is off, and signed-in users follow `profiles.locale`.
18. A new locale needs a message file, a `routing.locales` entry, and a migration that replaces `private.supported_locales()` (used by the `profiles.locale` and `organizations.default_locale` checks and by `private.is_reserved_slug`). Replacing the function does not re-check existing rows, so that migration first runs `do $$ begin if exists (select 1 from public.organizations where lower(slug) = '<code>') then raise exception 'slug_conflicts_with_locale'; end if; end $$;` and fails if an existing org slug equals the new locale code.
19. The board loads all tickets of a project (done column capped at 50 with "show more"). This holds up to roughly 5,000 tickets per project.
20. CloudWatch Logs grouping depends on the subscription filter forwarding continuation lines. The default filter pattern includes them.
21. SNS real-signature verification is tested with locally generated certificates. Live SNS is not testable locally.
22. Seed attachments are not created (Storage objects require the API). AC 21 is verified manually by uploading.
23. Rate limiting is future work. Body-size limits on webhooks and MCP, and an optional `ReservedConcurrency` on the Lambda, are the MVP abuse controls.
24. The org's `default_locale` (default `es`, editable in Settings → General) decides the language of machine-generated ticket descriptions.
25. Supabase local runs Postgres 17 (`[db] major_version = 17`), and Supabase Cloud projects use 15 or later. The column-list `ON DELETE SET NULL (col)` form requires PG15+.
26. The display time zone is the browser's (via the `tz` cookie). Before the cookie exists, and for invalid values, it is `DEFAULT_TIME_ZONE` (default `UTC`). The user can set this to their company's zone (for example `America/Mexico_City`). The company's country is not known.
27. When the target project of an integration is archived, incoming events are stored and marked `ignored` (`project_archived`) rather than rejected, so nothing is lost. Such deliveries count as retryable (§4.7) and can be retried from the UI after unarchiving. The cron does not retry them automatically.
28. A Sentry setup that sends both `issue.created` (without an event id) and `event_alert` for the same first event counts it twice. This is documented, not prevented.
29. Projects cannot be deleted in MVP, only archived (PROJ-3). Deleting the organization removes them.
30. A project or integration default assignee who leaves the org is cleared automatically. Tickets created later in that project or by that integration are unassigned.
31. Invitation acceptance requires a confirmed email (`auth.users.email_confirmed_at`), even where Supabase confirmations are disabled.
32. Tickets created by MCP or ingestion go to the bottom of their initial column (`nextRank`). Reopen, `apply_error_signal` reopen, and MCP transitions call `move_ticket` with `p_rank = null`, which puts the ticket at the bottom of the target column (`private.rank_after`, equal to `generateKeyBetween(max, null)`, so these paths never grow keys and need no rebalance). Concurrent creations or moves can still produce equal ranks. They render in `(rank, created_at, id)` order, and the server rebalances the column the first time a card is dropped next to them (§4.8 `resolveDropRank`), so a tie never makes a drop fail.
33. SNS subscription confirmations are stored before the `SubscribeURL` request and are never re-requested for a duplicate `MessageId`. A failed confirmation is retried by the cron up to 3 attempts, or from the UI.

## 18. Future work hooks (not built)

Workflow editor (`project_status_transitions` + `workflow_mode = restricted`), custom statuses (`project_statuses.name`), scoped tokens (`principals` + a `scopes` column on `api_tokens`), Vault-encrypted secrets, Broadcast-based realtime, routing rules per integration, raw-payload retention job, rate limiting, auto-resolve toggles (Q6), email notifications, and migrating to `mcp-handler` 2.x / `@modelcontextprotocol/server`.

## 19. Responses to the first design review (revision 2, kept for history)

Every finding is addressed. None is backlogged or ignored.

| # | Sev | Response | Where |
|---|---|---|---|
| 1 | HIGH | Addressed. Revoke table/sequence privileges and default privileges from `anon`/`authenticated`, grant table-wide SELECT, re-grant `api_tokens` SELECT without `token_hash`, and grant INSERT/UPDATE by explicit column lists (no `ticket_seq`, `status_category`, `organization_members.user_id`, `profiles.email`, `integrations.type`). `validate_ticket` recomputes `status_category` on every write. Token creation selects explicit columns. pgTAP `005_privileges` asserts with `has_column_privilege`. | §4.3, §4.5, §5.0, §14 |
| 2 | HIGH | Addressed. Revoke EXECUTE on all functions in `public` and `private` from `public`/`anon`/`authenticated` (plus default privileges), grant per function as in the §4.8 "Execute granted to" column, and add the `private.is_service_role()` guard (`42501`) at the top of every service-only function. pgTAP calls them as `anon` and `authenticated` and expects `42501`, and enumerates `pg_proc` for stray grants. | §4.5, §4.8, §5.0, §14 |
| 3 | HIGH | Addressed. Postgres 17 pinned. `ON DELETE SET NULL (col)` on `tickets.parent_id`, `activity.ticket_id`, and `error_groups.ticket_id`. `ticket_deleted` is written with `ticket_id = null`. Child delete triggers return early when the ticket or org is gone. `unassign_removed_member` is security definer, skips org cascades, and is allowed by the archived guard. New pgTAP `006_deletes`. | §1, §4.1, §4.2, §4.3, §4.4, §4.6, §14 |
| 4 | MED | Addressed. Each action first claims the group: insert with `on conflict do nothing` for creation, `version = expected and ticket_id is null` CAS for recreation, version CAS for increment/reopen. Initial group values specified. pgTAP case added. | §8.4 |
| 5 | MED | Addressed. For `service_role`, `set_ticket_actor` reads `app.actor_id` only and raises `actor_required` if missing or foreign; `reporter_id = actor` on insert. New `update_ticket` RPC. `scopedDb` exposes `tickets` as read-only, so service-role ticket writes go through RPCs. | §2.3, §4.3, §4.8, §7.3 |
| 6 | MED | Addressed. `guard_archived_project` trigger for every role on tickets/comments/attachments/ticket_labels. `create_ticket`/`update_ticket` raise `project_archived`. Ingestion marks deliveries `ignored` / `project_archived` with a settings banner. | §4.3, §8.1 step 10, §8.3, §8.4, §10 |
| 7 | MED | Addressed. A single fallback key `body:<sha256(raw)>` for invalid JSON or a missing/throwing adapter key, status `failed`, `last_error` `invalid_json` or `schema_invalid:…`, response 200. | §8.1 steps 7–9 |
| 8 | MED | Addressed. On `22P05`/`22P02`/`22021`, retry the insert with `raw_text` (NUL escaped). 503 only for connectivity/timeout, 500 for other errors. `stripNul` applied to all normalized output. | §4.7, §8.1 step 9, §8.3, §11 |
| 9 | MED | Addressed. `chunkEvents` closes chunks at 500 events or 900,000 bytes; 64 KiB cap measured in UTF-8 bytes on both sides; test with 1,200 events. | §8.9, §9, §14 |
| 10 | MED | Addressed. CN/SAN check dropped (URL host validation is the trust anchor). Envelope is a `z.discriminatedUnion("Type")` with `SubscribeURL`/`Token` required for confirmations; other types → 401. | §8.8, §14 |
| 11 | MED | Addressed. `scopedDb.from()` accepts a typed allow-list and throws otherwise. User identities are read only via embeds from org-scoped rows. Unit test added. | §2.3, §14 |
| 12 | MED | Addressed. `replica identity default` stated. Filtered listener for INSERT/UPDATE, separate unfiltered DELETE listener that removes only ids in the board `Map`. | §4.1, §5.1, §10 |
| 13 | MED | Addressed. `vercel.json` schedule is daily (`0 3 * * *`), `*/10` documented for Pro. Cron also auto-retries `time_budget_exceeded`/`dedup_conflict` with `attempts < 3`. `pg_cron` alternative considered and rejected. | §8.1, §16, §17 |
| 14 | MED | Addressed. The proxy redirects unprefixed paths using a valid `NEXT_LOCALE` cookie and writes the cookie itself; signed-in users are redirected to `profiles.locale`. | §2.5, §6.3, §15 |
| 15 | MED | Addressed. `tz` cookie written by `TimeZoneCookie`, validated against `Intl.supportedValuesOf`, fallback `DEFAULT_TIME_ZONE` (default `UTC`), same value passed to `NextIntlClientProvider`. | §6.3, §12, §16, §17 |
| 16 | MED | Addressed. `AuthError.code` → `auth.errors.<code>` with `unknown` fallback. Delivery reasons, errors, and enrichment failures stored as codes and translated; technical detail shown in a separate block. `[locale]/[...rest]/page.tsx` → `notFound()`. | §2.4, §4.7, §6.1, §6.3, §8.7, §10 |
| 17 | MED | Addressed. `mcp-handler` `1.1.0` and `@modelcontextprotocol/sdk` `1.26.0` pinned exactly. | §1, §16, §17 |
| 18 | MED | Addressed. `withBodyLimit` (default 1 MiB, `MCP_MAX_BODY_BYTES`) returns 413 before auth. | §7.1, §11, §12, §16 |
| 19 | MED | Addressed. Signatures, security mode, grants, and rules added for `transfer_ownership`, `invitation_preview`, `shares_org_with`, `project_archived`, `ticket_in_org`, `try_uuid`, `is_reserved_slug`, `blocked_extensions`, `immutable_unaccent`, `update_ticket`, and `retryDeliveries`. | §4.2, §4.8 |
| 20 | MED | Addressed. `Filter&{LogGroupName}` logical IDs with `DependsOn` on the permission; `ReservedConcurrency` parameter default unset via condition and `AWS::NoValue`; `SourceArn` `log-group:*:*` scoped to account and region, with the reason stated. | §9 |
| 21 | NIT | Addressed. Profile, principal, and RPC cross-org assertions added. | §5.2, §14 |
| 22 | NIT | Addressed. The Sentry timestamp check is dropped; the header is only stored and logged. | §8.7, §14 |
| 23 | NIT | Addressed. `WEBHOOK_MAX_BODY_BYTES_SNS=524288`. | §8.1, §16 |
| 24 | NIT | Addressed. `zod@^4`. | §1, §17 |
| 25 | NIT | Addressed. Named constraint `organizations_slug_not_reserved` mapped to `slug_reserved`; `labels_org_lower_name_idx` and `invitations_live_email_idx` named in DDL. | §4.2, §4.3, §11 |
| 26 | NIT | Addressed. `NEXT_PUBLIC_ATTACHMENT_MAX_MB` everywhere, validated 1–50. | §10, §12 |
| 27 | NIT | Addressed. `check (default_locale in ('es','en'))` and a field in Settings → General. | §4.2, §6.2 |
| 28 | NIT | Addressed differently from the suggestion: shared schemas no longer carry i18n keys at all. The UI translates issues by code (`zod-i18n.ts`), and MCP shows zod's English messages. A test asserts no `validation.` text reaches MCP. | §6.3, §7.3, §14 |
| 29 | NIT | Addressed. `issue.created` uses `event:<id>` when an event id is present; the remaining double count is documented. | §8.7, §14, §17 |
| 30 | NIT | Addressed. Glob patterns `**/supabase/admin` and `**/lib/supabase/admin*` added; `server-only` remains the real guard. | §2.2 |

The unverified PostgREST view embedding noted at the end of the review is also resolved: the list label filter uses a `label_ids uuid[]` column on `ticket_cards` with `.overlaps()` (§4.3, §10).

## 20. Responses to the second design review (revision 3, kept for history)

All 20 findings are addressed. None is backlogged or ignored.

| # | Sev | Response | Where |
|---|---|---|---|
| 1 | HIGH | Addressed. Step 7 of the privilege migration grants `usage on schema private`, `execute on all functions in schema private`, and default EXECUTE privileges on future `private` functions to `service_role`. `005_privileges` asserts `has_schema_privilege('service_role','private','USAGE')` and calls `create_ticket`, `update_ticket`, `move_ticket`, and `set_ticket_labels` as `service_role` with a token actor. `mcp-smoke` exercises the same path over HTTP. | §4.2, §5.0, §14, §15 |
| 2 | MED | Addressed. One rule in §4: every trigger function is `security definer set search_path = ''`, with the full list. `set_ticket_labels` is now definer with explicit member, `ticket_in_org`, and archived checks. pgTAP covers project creation (4 statuses), token and integration creation (principals), and label changes by a member and a viewer, all as `authenticated`. | §4, §4.3, §4.8, §5.0, §14 |
| 3 | MED | Addressed. `apply_error_occurrence` takes `p_expected_ticket_id`. For `increment`/`reopen` it locks the ticket and checks done/not-done against the action, then locks the group with the version and checks `ticket_id`. Any mismatch returns `conflict`, and the existing retry loop re-decides. Lock order is ticket then group, matching a user's delete, and `40P01`/`40001` count as `conflict`. Three race cases added to `004_ticket_invariants`. | §8.4, §14 |
| 4 | MED | Addressed. "Retryable" = `failed`, or `ignored` with `project_archived`, defined once (`isRetryable`) and used by `retryDeliveries`, the UI buttons, and the `"all_retryable"` literal. The cron does not auto-retry archived-ignored rows. | §4.7, §4.8, §8.1, §10, §14, §15, §17 |
| 5 | MED | Addressed as suggested. The pre-processing step is removed. Confirmations are stored first under `sns:<MessageId>`, duplicates never re-GET, `normalize` returns `{ kind: "subscription" }`, and `processDelivery` validates and GETs the URL. `subscribe_failed` is auto-retried by cron (attempts < 3) and from the UI. A new `subscribe_url_invalid` code is final. `UnsubscribeConfirmation` → `ignored`. Control messages bypass the archived-project check. | §4.7, §8.1, §8.3, §8.8, §11, §14 |
| 6 | MED | Addressed. Actor table in §4.6: comment insert/update → `new.author_id`, comment delete → `coalesce(current_actor(), old.author_id)`, attachment insert → `new.uploaded_by`, attachment delete → `current_actor()`. pgTAP and `mcp-smoke` assert that an MCP comment's `comment_added` actor is the token. | §4.6, §7.3, §14, §15 |
| 7 | MED | Addressed with all three parts: `unassign_removed_member` clears `projects`/`integrations.default_assignee_id`; `validate_default_assignee` rejects non-members when the value is set; `create_ticket` and `apply_error_occurrence` apply a default only if the user is still a member. `006_deletes` extended. | §4.2, §4.3, §4.5, §4.8, §8.4, §14 |
| 8 | MED | Addressed. The archived-guard exception compares an explicit column tuple with `is not distinct from`, requires `new.assignee_id is null and old.assignee_id is not null`, and never reads `search_vector`. | §4.3 |
| 9 | NIT | Addressed. `adminBootstrap` (`src/server/db/bootstrap.ts`) holds the four pre-org operations (token lookup, token touch, integration lookup, cron due-work scan). Only `scoped.ts`, `bootstrap.ts`, and `scripts/**` may import the admin module. `scopedDb(orgId)` creates the client itself. | §2.2, §2.3, §2.4, §7.2, §8.1 |
| 10 | NIT | Addressed. `unique (organization_id, id)` on `error_groups` and `integration_deliveries`. Composite FKs for `error_events.group_id`/`delivery_id`, `comments.delivery_id` (with `set null (delivery_id)`), `integration_deliveries.integration_id`, and `project_status_transitions` → `projects`. §5.2 now lists every composite FK and says which identity references are enforced by triggers instead. | §4.3, §4.4, §4.7, §5.2 |
| 11 | NIT | Addressed. Reopen sets `count_at_last_comment = occurrence_count` with `last_comment_at = now()`. | §8.4, §14 |
| 12 | NIT | Addressed. `parseForUi` parses with `{ reportInput: true }` and drops `input`. Server actions and the client resolver (`i18nZodResolver`) both use it. Unit test added. | §6.3, §2.4, §14 |
| 13 | NIT | Addressed. Generic stays `strict`; the §12 row now says provider envelopes are `passthrough` and the generic body is strict. | §12 |
| 14 | NIT | Addressed. Schema-qualification rule added, and `extensions.gen_random_bytes`, `extensions.citext`, and `extensions.gin_trgm_ops` used in the DDL. | §4, §4.2, §4.3 |
| 15 | NIT | Addressed. `accept_invitation` requires `email_confirmed_at is not null` and raises `email_not_confirmed`. pgTAP case added. | §4.8, §11, §14 |
| 16 | NIT | Addressed with the first option: no project DELETE in MVP (no grant, no policy). `integrations.project_id` keeps `no action`, which is safe for org cascades. `006_deletes` now tests org deletion with integrations. | §4.3, §5.0, §5.1, §14, §17 |
| 17 | NIT | Addressed. Index `(integration_id, source_event_id) where source_event_id is not null` on `error_events`. | §4.7 |
| 18 | NIT | Addressed. `nextRank()` puts machine-created tickets at the bottom of the initial column; `create_ticket` requires `p_rank`; reopen and MCP transitions keep the rank; ties ordered by `created_at`. | §4.8, §7.3, §8.4, §17 |
| 19 | NIT | Addressed. Closed code lists exported from `codes.ts` and `enums.ts`; `messages.test.ts` asserts each has a key in both files. | §6.3, §14 |
| 20 | NIT | Addressed. `[locale]/(auth)/layout.tsx` renders `PublicHeader` with `LocaleSwitcher` and `ThemeToggle`. `onboarding` and `invite/[token]` moved into the `(auth)` group. The proxy uses an explicit public-path list, since route groups are not in URLs. | §2.4, §2.5, §6.3, §15 |

The review's unverified item about `supabase_auth_admin` calling a `private` trigger function is handled in §5.0 and checked by the sign-up step added to §15 step 8.

## 21. Responses to the third design review (revision 4, kept for history)

All 12 findings are addressed. None is backlogged or ignored. Decisions already agreed with the user are unchanged: RLS on every table, i18n keys in message files, the MCP tool set, maximum error-context capture, and the fingerprint dedup rules.

| # | Sev | Response | Where |
|---|---|---|---|
| 1 | MED | Addressed as suggested. The client no longer computes ranks. `moveTicket` takes `{ ticketId, statusKey, afterId, beforeId }`. `resolveDropRank` loads the neighbor ranks, and when they tie or are inverted it rebalances the column with `generateNKeysBetween` through a new invoker RPC `set_column_ranks` (one statement, authenticated only, no activity rows), then recomputes. A stale order after rebalance falls back to "right after `afterId`". `move_ticket` with `p_rank = null` and a status change puts the ticket at the bottom of the target column through `private.rank_after(max)` (`'a0'` or `max || 'V'`, a valid fractional-indexing key), which covers MCP `transition_ticket`, ingestion reopen, and signal reopen without a TS round trip. Tests: `domain/rank.test.ts` (tie case, inverted case, SQL-generated key accepted), `services/rank.test.ts`, pgTAP rank cases, and an `mcp-smoke` check. | §4.2, §4.8, §5.0, §7.3, §8.3, §8.4, §10, §11, §12, §14, §15, §17.32 |
| 2 | MED | Addressed as suggested. `processDelivery` step 1 commits `attempts + 1` in its own statement first. The cron selects stranded `pending` rows only while `attempts < 3` and first marks the rest `failed` with `internal_error:stranded` through the new `adminBootstrap.failStrandedDeliveries`. Retryable now includes `pending` older than 5 minutes (`STRANDED_AFTER_MS`), so the UI shows Retry for stranded rows as §17.11 promised. `isRetryable(delivery, now)`, the quoted-timestamp PostgREST filter `retryableFilter(now)`, `retry.test.ts`, and a new `cron.test.ts` are updated. The reason is kept under the existing `internal_error` code with detail `stranded`, so no new error code or message key is needed. | §2.3, §4.7, §4.8, §8.1, §8.3, §10, §11, §14, §17.11 |
| 3 | MED | Addressed as suggested. `FieldError = { key; values? }` and `fieldErrors?: Record<string, FieldError[]>` are defined once in `src/lib/domain/result.ts`. §6.3 refers to that type, and the §11 table row says "`{key, values}` per field". | §6.3, §11 |
| 4 | NIT | Addressed. §7.3 and §11 describe input-validation failures as `isError` tool results with the `MCP error -32602: Input validation error: …` text. `mcp-smoke` asserts `isError === true` and the field path. | §7.3, §11, §15 |
| 5 | NIT | Addressed. §7.2 documents the OAuth `invalid_token` body and the `WWW-Authenticate` header with `resource_metadata`. `mcp-smoke` uses plain `fetch` and asserts only the 401 status and identical bodies. README troubleshooting note added. | §7.2, §11, §15 |
| 6 | NIT | Addressed. §8.6 now says Python's innermost frame is the last frame line in text order and that parsers normalize to innermost first. `stack-parse.ts` tests assert `frames[0]` is the raising function for Node, Java, and Python. | §8.6, §14 |
| 7 | NIT | Addressed. The cron route exports `GET` and `POST` with `maxDuration = 60`. Webhook routes export `maxDuration = 30`. The integration detail page exports `maxDuration = 60` for its `retryDeliveries` action. | §8.1 |
| 8 | NIT | Addressed. `ticket_cards` was already in the `OrgScopedTable` list; it is now explicitly a select-only builder like `tickets`, with `scoped.test.ts` coverage of its forced filter. | §2.3 |
| 9 | NIT | Addressed. `deliveryKey` validates the full body schema for `generic_webhook` and `cloudwatch_logs` and returns `undefined` on failure, so `body:<sha256>` applies. Sentry and SNS read only the id fields. | §8.1 step 8 |
| 10 | NIT | Addressed. `NA(ticket's project)` added to the `comments` and `attachments` DELETE policies and to the storage INSERT policy. `registerAttachment` removes the object on any rejection, including DB errors. Admin ticket deletion still cascades. `006_deletes` covers all three cases. | §5.1, §10, §14 |
| 11 | NIT | Addressed. `private.supported_locales()` is used by the `profiles.locale` and `organizations.default_locale` checks and by `is_reserved_slug`, and is granted to `authenticated`. §17.18 lists the three steps for a new locale, and the migration checks for a conflicting org slug first. | §4.2, §5.0, §14, §17.18 |
| 12 | NIT | Addressed as suggested. `apply_error_signal` inserts the comment first with `on conflict do nothing returning id`, returns `duplicate` when no row comes back, and only then locks the ticket, re-checks `done`, and moves it, all in one transaction. pgTAP case added. | §8.3 step 5, §14 |

The review's unverified CloudWatch Logs filter term (`?"    at "`) now has a README instruction to test it with `aws logs test-metric-filter` and fall back to `""` (§9). The other two unverified items (the `supabase_auth_admin` trigger and Sentry `lastEvent.id`) were already covered by §15 step 8 and §17.28.



## 22. Responses to the fourth design review (revision 5)

This pass raised no HIGH findings. The MEDIUM finding is a correctness defect that would eventually make every transition into an agent-fed column fail with `54000`, and its fix is local to one SQL function, so it is addressed here rather than backlogged. The NIT is a one-word fix. Decisions already agreed with the user are unchanged: RLS on every table, i18n keys in message files, the MCP tool set, maximum error-context capture, and the fingerprint dedup rules.

| # | Sev | Response | Where |
|---|---|---|---|
| 1 | MED | Addressed as suggested. `private.rank_after(p_max)` is now a SQL port of the library's `incrementInteger` and returns exactly `generateKeyBetween(p_max, null)`, dropping the fractional part, so null-rank moves from MCP `transition_ticket`, ingestion reopen, and `apply_error_signal` reopen no longer grow keys. The full function body is in §4.8. The "keys grow by one character" sentence is removed. pgTAP `004_ticket_invariants` gets the eight reviewer cases plus a 100-move length check, and `domain/rank.test.ts` asserts the same fixtures against `generateKeyBetween` so the port and the library cannot drift. The alternative (computing `nextRank` in TypeScript for MCP transitions) was rejected because it leaves the SQL-only `apply_error_signal` path unbounded. The 64-char lazy rebalance in `resolveDropRank` stays as a safety net for board drops. | §4.8, §14, §17.32 |
| 2 | NIT | Addressed. The §8.1 `failStrandedDeliveries` statement now ends `returning id, organization_id, integration_id`, matching the §2.3 signature and the `{deliveryId, integrationId}` error log. | §8.1 |
