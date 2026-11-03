# Requirements: Jira clone with MCP server and error-to-ticket ingestion

Working name: **manejo_tareas** (final product name is an open question, see §9).

## 1. Summary

Build a multi-tenant issue tracker (a Jira clone) for the user's company. The same codebase must also work as a public portfolio piece and as the base for a product sold to other companies later. That raises the bar on code quality, README, and UX polish beyond an internal tool.

The app has three pillars:

1. **Task management core**: organizations, projects, tickets (bug/task/story/epic), Kanban board, list view, ticket detail, comments, attachments, activity history.
2. **MCP server** inside the app so AI agents (Kiro, Claude Desktop, Cursor) can read and modify tickets with per-org API tokens.
3. **Error ingestion**: Sentry, AWS CloudWatch (Alarms via SNS, Logs via a forwarding Lambda) and a generic signed webhook turn errors into deduplicated bug tickets. The goal is to capture as much debugging context as possible (stack trace, breadcrumbs, request, user, release, environment, raw payload).

The UI is Spanish by default with English as the second language.

**Stack (locked by the user):** Next.js latest stable (App Router, TypeScript strict), Tailwind CSS, shadcn/ui, Supabase (Postgres, Auth, Realtime, Storage) via `@supabase/ssr`, `@modelcontextprotocol/sdk` (Streamable HTTP), next-intl or equivalent. Local development runs on the Supabase CLI (Docker). The deploy target is Vercel. The AWS side uses a Node.js/TypeScript Lambda with CloudFormation or SAM.

## 2. Actors, roles and multi-tenancy

### 2.1 Actors

| Actor | Description |
|---|---|
| Human user | Authenticated Supabase Auth user. May belong to several organizations. |
| Organization role | Per-membership role: `owner`, `admin`, `member`, `viewer`. |
| API token (MCP client / agent) | Per-org bearer token used by AI agents through the MCP endpoint. Acts as a bot identity within one org. |
| Integration (Sentry / CloudWatch SNS / Logs forwarder / generic webhook) | External system that pushes signed events into one org. Acts as a system identity. |
| Anonymous visitor | Can only reach login, signup, magic-link, and invitation-acceptance pages. |

### 2.2 Role permissions (MVP)

| Capability | owner | admin | member | viewer |
|---|---|---|---|---|
| View projects, tickets, comments, attachments, activity, error events | ✓ | ✓ | ✓ | ✓ |
| Create/edit/transition/assign tickets, comment, upload attachments | ✓ | ✓ | ✓ | ✗ |
| Edit/delete own comments | ✓ | ✓ | ✓ | ✗ |
| Delete any comment, delete tickets | ✓ | ✓ | ✗ | ✗ |
| Create/edit/archive projects | ✓ | ✓ | ✗ | ✗ |
| Invite members, change roles (up to admin), remove members | ✓ | ✓ | ✗ | ✗ |
| Promote to/demote from owner, transfer ownership, delete org | ✓ | ✗ | ✗ | ✗ |
| Manage API tokens and integrations | ✓ | ✓ | ✗ | ✗ |
| Edit org settings (name, slug) | ✓ | ✓ | ✗ | ✗ |

Assumption: this matrix is a reasonable default. The user did not specify it. The design must enforce it in the database (RLS and/or security-definer functions), not only in the UI.

### 2.3 Multi-tenancy rules

- MT-1: Every domain table carries `organization_id`. Access is governed by RLS based on the caller's membership and role in that organization.
- MT-2: A user can belong to multiple organizations and switch the active organization from the UI. The active organization is reflected in the URL (e.g. `/[locale]/[orgSlug]/...`) so links are shareable and unambiguous. This is an assumption. The design may choose another mechanism if it justifies the choice.
- MT-3: A newly signed-up user with no membership can create an organization and becomes its `owner`.
- MT-4: An organization must always have at least one owner. The last owner cannot leave, be removed, or be demoted.
- MT-5: Data from one organization must never be readable or writable from another organization's context. This holds for UI sessions, MCP tokens, and integration webhooks alike.
- MT-6: Server-side code that uses the Supabase service-role key (webhooks, MCP) must explicitly scope every query by the organization resolved from the token or integration. It must never trust an org id supplied in the request body.

## 3. Functional requirements

### 3.1 Authentication and onboarding (AUTH)

- AUTH-1: Sign up and sign in with email + password.
- AUTH-2: Sign in with a magic link. Locally, emails are delivered to the Supabase CLI mail catcher (Inbucket/Mailpit).
- AUTH-3: Sign out. Session refresh via `@supabase/ssr` middleware so server components see the current user.
- AUTH-4: Password reset by email.
- AUTH-5: A user profile (display name, avatar optional, preferred locale) is created automatically on first sign-up.
- AUTH-6: Unauthenticated users hitting protected routes are redirected to login and returned to the original URL afterwards.
- AUTH-7: Invitation acceptance: an invited email receives a link. After sign-up or sign-in with that email, the user joins the org with the invited role. Invitations expire (default 7 days) and can be revoked.

Assumption: invitation emails use Supabase Auth's email capability or a copyable invite link shown in settings. Transactional email notifications in general are out of scope (§7). The design must pick one approach. A copyable link is acceptable for MVP.

### 3.2 Organizations (ORG)

- ORG-1: Create an organization with name and unique slug.
- ORG-2: Organization switcher in the app shell lists all of the user's memberships.
- ORG-3: Org settings page with tabs/sections: General, Members & Invitations, API Tokens, Integrations.
- ORG-4: Members: list members with role. Invite by email with a role. Change role and remove a member, subject to §2.2 and MT-4.
- ORG-5: Pending invitations: list, revoke, copy link.

### 3.3 Projects (PROJ)

- PROJ-1: Create a project with name, key, and optional description. The key is 2–10 uppercase letters/digits starting with a letter (e.g. `OPS`) and unique within the organization.
- PROJ-2: The project key is immutable after creation in MVP. Ticket keys are derived from it and stored URLs depend on it.
- PROJ-3: List projects in the org. Archive or unarchive a project. Archived projects are hidden by default and read-only.
- PROJ-4: Project settings: name, description, default assignee (optional).

### 3.4 Tickets (TKT)

- TKT-1: Ticket types: `bug`, `task`, `story`, `epic`.
- TKT-2: Each ticket receives a sequential, per-project number generated atomically in the database. Its human key is `<PROJECTKEY>-<n>` (e.g. `OPS-123`). Numbers never repeat within a project, including under concurrent creation from UI, MCP, and webhooks. Gaps are acceptable (e.g. after a deleted ticket).
- TKT-3: Fields: title (required, 1–255 chars), description (Markdown, rendered safely), status, priority, assignee (org member, optional), reporter (user, or a bot/integration identity for machine-created tickets), labels (multiple, org-scoped), due date (optional), parent epic (optional), source (`manual`, `mcp`, `sentry`, `cloudwatch_alarm`, `cloudwatch_logs`, `webhook`), created/updated timestamps.
- TKT-4: Epics can have child tickets. A non-epic ticket can have at most one parent epic. An epic cannot have a parent. The epic detail view lists its children with their status.
- TKT-5: Statuses in MVP: `todo` → `in_progress` → `in_review` → `done`. Any transition between these four is allowed in MVP. Assumption: Jira-like freedom, no strict linear enforcement. The schema must model statuses and workflows so that per-project configurable workflows (custom statuses, allowed transitions) can be added later without a breaking migration. No workflow configuration UI in MVP.
- TKT-6: Priorities: `lowest`, `low`, `medium`, `high`, `highest`. Assumption: Jira's standard five levels.
- TKT-7: Labels: created on the fly or picked from existing org labels. Name unique per org, case-insensitive. Optional color.
- TKT-8: Create ticket from the UI (dialog), from MCP, and from error ingestion.
- TKT-9: Edit any field inline on the ticket detail view.
- TKT-10: Delete ticket (admin/owner only), with confirmation.
- TKT-11: Tickets are addressable by their key at a stable URL (e.g. `/[locale]/[orgSlug]/browse/OPS-123`).

### 3.5 Board, list and detail views (VIEW)

- VIEW-1 Kanban board per project, with one column per status. Cards show key, title, type icon, priority icon, assignee avatar, labels, and an error badge with occurrence count when the ticket comes from an error event.
- VIEW-2 Drag & drop between columns changes status. Drag & drop within a column changes order (rank). The UI updates optimistically and rolls back with a visible error if the server rejects the change.
- VIEW-3 Realtime: changes made by other users, MCP agents, or webhooks (create, move, update, delete) appear on open boards without a reload, via Supabase Realtime. Realtime delivery respects RLS.
- VIEW-4 List view per project (and optionally across all projects of the org) with filters: status, assignee (including "unassigned" and "me"), priority, type, label, source. Text search over key, title, and description. Sorting by created, updated, priority, and due date. Pagination or incremental loading.
- VIEW-5 Filters and search are reflected in the URL query string so views can be shared and bookmarked.
- VIEW-6 Ticket detail as a page and/or a drawer opened from board/list, deep-linkable. It shows all fields, description, child tickets (epics), comments, attachments, activity history, and the error context panel (VIEW-7).
- VIEW-7 Error context panel for error-generated tickets: source with a link back (Sentry issue URL / CloudWatch console URL), level, environment, release, service, first seen, last seen, occurrence count, message, collapsible stack trace (frames with file, function, line, and in-app highlighting where available), breadcrumbs (timeline), tags, request info (method, URL, headers with sensitive values masked), user context, and a viewer for the raw payload (collapsed by default). If several error events or fingerprints are linked, the panel shows the most recent with a way to see the others.
- VIEW-8 Empty, loading, and error states for every view, in both languages.
- VIEW-9 Responsive layout usable on tablet and desktop. Mobile is a read-mostly best effort. Light and dark theme.

### 3.6 Comments, attachments and activity (COL)

- COL-1 Comments in Markdown. Create, edit own, delete own, and admins can delete any. Comments show author (user, bot token, or integration), timestamp, and an "edited" marker.
- COL-2 Attachments uploaded to Supabase Storage in an org-scoped path. Storage policies restrict read/write to members of that org (write excludes viewers). Show file name, size, uploader, and date. Inline preview for images. Download for others. Delete (uploader or admin).
- COL-3 Attachment limits: max 25 MB per file by default (configurable via env). Block executable MIME types. Assumption: these defaults are reasonable for MVP.
- COL-4 Activity/audit history: every change to a ticket field (status, priority, assignee, title, description, labels, due date, parent, type) is recorded with actor, actor kind (user / api_token / integration / system), old value, new value, and timestamp. Comment and attachment add/remove events are also recorded. Recording happens in the database (not only in application code) so that changes from any path (UI, MCP, webhooks) are captured consistently.
- COL-5 Activity entries render as human-readable, translated sentences in the detail view.

### 3.7 Internationalization (I18N)

- I18N-1 Spanish (`es`) is the default locale. English (`en`) is the second.
- I18N-2 All UI strings live in message files (`messages/es.json`, `messages/en.json` or equivalent). No hard-coded user-facing strings in components. This includes validation error messages, toasts, empty states, and emails/templates that the app controls.
- I18N-3 Language switcher in the app shell and on auth pages. The choice persists (cookie and/or user profile) and is reflected in the URL locale segment.
- I18N-4 DB enums and stored values (status, priority, type, role, source, level, activity kinds) are language-neutral keys. Labels are translated in the UI.
- I18N-5 Dates, relative times, and numbers are formatted per locale.
- I18N-6 Adding a third language requires only a new message file and a config entry.
- I18N-7 MCP tool names, descriptions, and responses are in English (agent-facing). Ticket content is stored as entered.

### 3.8 API tokens (TOK)

- TOK-1 Admins/owners create API tokens per organization with a name and optional expiry.
- TOK-2 The token secret is shown exactly once at creation. Only a hash (plus a short non-secret prefix for identification) is stored.
- TOK-3 Token list shows name, prefix, creator, created at, last used at, and expiry. Tokens can be revoked. Revocation takes effect on the next request.
- TOK-4 Each token has an associated bot identity (e.g. "Agent: <token name>"). Actions are attributed to it in activity and comments.
- TOK-5 Assumption: in MVP, tokens have full read/write access within their org, equivalent to the `member` role, with no admin capabilities. Scoped/read-only tokens are future work (see open question Q4).

### 3.9 MCP server (MCP)

- MCP-1 MCP endpoint inside the same Next.js app at `/api/mcp`, implemented with the official `@modelcontextprotocol/sdk` using the Streamable HTTP transport. It must run on Vercel serverless (stateless mode acceptable).
- MCP-2 Authentication via `Authorization: Bearer <token>`. Missing, invalid, expired, or revoked tokens are rejected with 401 and no data leakage. The organization is derived solely from the token.
- MCP-3 Every tool input is validated with zod. Invalid input returns a structured MCP tool error describing the problem.
- MCP-4 Tools (all scoped to the token's org):
  - `list_projects`: id, key, name, description, archived flag.
  - `search_tickets`: filters (project key, status, assignee by id/email, priority, type, label, source, updated since) plus free text. Paginated with a sane default limit (e.g. 20, max 100).
  - `get_ticket`: by key (`OPS-123`) or id. Returns all fields, labels, parent/children, comments, attachment metadata, and linked error events with their normalized context (stack trace, breadcrumbs, tags, request, user, release, environment, occurrence count, first/last seen, source link). The raw payload is available on request, e.g. via an `include_raw` flag or a dedicated tool such as `get_error_event`.
  - `create_ticket`: project key, type, title, optional description, priority, assignee, labels, parent epic, due date.
  - `update_ticket`: partial update of editable fields.
  - `transition_ticket`: change status. Validates that the target status exists and the transition is allowed by the project's workflow.
  - `assign_ticket`: assign or unassign by member id or email.
  - `add_comment`: Markdown comment.
  - `list_members`: id, display name, email, role.
- MCP-5 All MCP mutations are attributed to the token's bot identity in activity history (COL-4) and mark `source = mcp` on tickets created via MCP.
- MCP-6 Tool descriptions are written so an agent can use them without extra docs. Responses are concise JSON-friendly text plus structured content where the SDK supports it.
- MCP-7 The token's `last_used_at` is updated (throttled is acceptable).
- MCP-8 README documents connecting from Kiro, Claude Desktop, and Cursor (config snippets, local URL, how to create a token). For clients that only support stdio, the README documents a bridge (e.g. `mcp-remote`).

### 3.10 Error ingestion: common pipeline (ING)

- ING-1 `integrations` per org: type (`sentry`, `cloudwatch_sns`, `cloudwatch_logs`, `generic_webhook`), name, enabled flag, type-specific config, target project, default priority, default assignee, priority mapping rules, and a signing secret. Secrets and API auth tokens are never returned to the browser after creation, except secrets shown once at creation (same pattern as TOK-2). Assumption: they are stored so that only server-side code can read them. The design decides between encryption and a restricted table/column.
- ING-2 Each integration has a unique, unguessable ingestion URL (e.g. `/api/webhooks/sentry/<integrationId>`) shown in settings with copy-to-clipboard and setup hints.
- ING-3 Every received request is first verified (signature/HMAC/SNS cert). Unverified requests are rejected (401/403) and are not processed. They may be logged in a minimal form without the payload.
- ING-4 Verified raw events are stored before processing, in full (jsonb), with receive time, integration, source event id, and processing status (`pending`, `processed`, `failed`, `ignored`) plus the last error message. Raw storage succeeds even if normalization/ticketing later fails.
- ING-5 Idempotency: a duplicate delivery with the same source event id for the same integration is acknowledged (2xx) and not processed twice.
- ING-6 Webhook handlers respond quickly (target < 2 s p95 locally, well under Sentry/SNS timeouts). Heavy work (e.g. fetching the full Sentry event) must not risk exceeding provider timeouts. The design decides between inline processing with a time budget and deferred processing.
- ING-7 Failed events can be retried from the Integrations settings UI (per event or "retry all failed"). The UI shows a recent-events log per integration with status and error.
- ING-8 Normalized error event fields: source, fingerprint, title, message, level, environment, release, service, stack trace (structured frames where available, plus raw text), breadcrumbs, tags, request info, user context, first_seen, last_seen, occurrence count, link back to the source, and a reference to the raw payload(s).
- ING-9 Deduplication by (organization, integration or source, fingerprint):
  - New fingerprint → create a `bug` ticket in the integration's target project with title from the error, description summarizing the error (message, environment, release, link), priority from mapping rules, default assignee, `source` set accordingly, reporter = integration identity.
  - Existing fingerprint with an open (not `done`) ticket → increment occurrence count, update last_seen (and latest release/environment if changed), add an occurrence comment throttled (at most one per fingerprint per configurable window, default 1 hour, summarizing the count since the last comment).
  - Existing fingerprint whose ticket is `done` → reopen the ticket (status back to `todo`, assumption) and add a comment explaining the regression with the new occurrence details.
  - Existing fingerprint whose ticket was deleted → create a new ticket (assumption).
- ING-10 Priority mapping: configurable per integration as ordered rules from source level/severity (and optionally environment) to priority, with a default. Sensible defaults ship: `fatal`/`critical` → `highest`, `error` → `high`, `warning` → `medium`, `info`/`debug` → `low`; CloudWatch `ALARM` → `high`.
- ING-11 Sensitive data handling: headers such as `Authorization`, `Cookie`, `Set-Cookie`, and `X-Api-Key` are masked in normalized request info shown in the UI. The raw payload is stored as received but visible only to org members. Assumption: payloads may contain PII. Visibility is restricted to members via RLS.
- ING-12 Ingestion actions (ticket created/reopened, occurrence comments) are attributed to the integration identity in activity history.
- ING-13 Disabled integrations reject requests with a clear non-2xx status. Assumption: they do not store events.

### 3.11 Sentry (SEN)

- SEN-1 Webhook endpoint for a Sentry Internal Integration.
- SEN-2 Verify the `Sentry-Hook-Signature` header (HMAC-SHA256 of the raw body with the integration's client secret) using a constant-time comparison. Use `Sentry-Hook-Resource` to route.
- SEN-3 Handle `event_alert` (event alerts / issue alert rule actions) and `issue` resources (`created`, `resolved`, `assigned`, `ignored`, `unresolved` where applicable). Acknowledge `installation` and unknown resources without error and mark them `ignored`.
- SEN-4 Extract: exception type/value, stack trace frames (filename, function, lineno, colno, in_app, context lines when present), breadcrumbs, tags, contexts (browser, os, runtime, device, trace), request (method, url, headers, query, data), user (id, email, username, ip), release, environment, platform, server name, Sentry issue id/short id, and the issue URL (`web_url`).
- SEN-5 Fingerprint: prefer the Sentry issue id (Sentry already groups events), scoped to the integration.
- SEN-6 If the payload is partial (e.g. `issue.created` without event details) and the integration config has a Sentry auth token + org slug (and region/base URL for self-hosted or EU), fetch the latest/full event via the Sentry API to enrich the error event. Failure to fetch is non-fatal. The event is stored with available data and the failure is noted.
- SEN-7 Sentry `issue.resolved`: Assumption: record it as an activity/comment on the linked ticket ("Resolved in Sentry") but do not change ticket status automatically. See Q6. Sentry `issue.unresolved` behaves like a regression (ING-9 reopen rule) if the ticket is done.

### 3.12 AWS CloudWatch Alarms via SNS (CWA)

- CWA-1 HTTPS endpoint receiving SNS messages (`Notification`, `SubscriptionConfirmation`, `UnsubscribeConfirmation`).
- CWA-2 Verify the SNS message signature (SignatureVersion 1 SHA1 and 2 SHA256). Fetch the signing certificate only from a URL whose scheme is `https` and whose host matches `sns.<region>.amazonaws.com` (or `*.amazonaws.com` / `amazonaws.com.cn`). Cache certificates. Reject anything else.
- CWA-3 Auto-confirm `SubscriptionConfirmation` by calling the `SubscribeURL`, but only after signature verification and only if the URL host is an AWS SNS host. Optionally restrict to an allow-listed TopicArn from integration config.
- CWA-4 Parse CloudWatch alarm JSON in `Message`: AlarmName, AlarmDescription, NewStateValue, OldStateValue, NewStateReason, StateChangeTime, Region, AWSAccountId, AlarmArn, Trigger (MetricName, Namespace, Statistic, Dimensions, Threshold, ComparisonOperator, EvaluationPeriods, Period). Build a CloudWatch console URL for the alarm.
- CWA-5 Fingerprint by alarm ARN (or account+region+alarm name). `ALARM` state → ingestion rules (ING-9). `OK` state → comment on the linked open ticket ("Alarm returned to OK"), no status change (assumption, see Q6). `INSUFFICIENT_DATA` → stored, ignored for ticketing by default.
- CWA-6 Non-alarm SNS notifications (plain text or other JSON) are stored and ticketed through the generic path with best-effort title/message.
- CWA-7 Idempotency key: SNS `MessageId`.

### 3.13 AWS CloudWatch Logs via Lambda forwarder (CWL)

- CWL-1 A Node.js/TypeScript AWS Lambda in `aws/log-forwarder/` subscribed to one or more log groups through a CloudWatch Logs subscription filter.
- CWL-2 The Lambda decodes the base64 + gzip payload, drops `CONTROL_MESSAGE`s, groups log events (e.g. joins multi-line stack traces belonging to the same error), and POSTs batches as JSON to the app's ingestion URL. Requests are HMAC-SHA256 signed with a shared secret and a timestamp header to prevent replay (assumption: a 5-minute tolerance window).
- CWL-3 Payload sent includes log group, log stream, account, region, subscription filter name(s), and the events (id, timestamp, message). The Lambda handles payloads within Lambda/HTTP size limits by chunking. It retries transient failures with backoff and logs failures to its own CloudWatch log.
- CWL-4 The app parses error lines and stack traces (at least Node.js/JavaScript, Python, Java/JVM formats; JSON-structured logs with `level`/`message`/`stack` fields), and extracts level, message, error type, and frames.
- CWL-5 Fingerprinting normalizes away volatile parts: numbers, UUIDs, hex ids, timestamps, IPs, quoted values, request ids, memory addresses. It combines error type + normalized message + top in-app frames + log group. Two occurrences of the same error with different ids map to the same fingerprint.
- CWL-6 Non-error lines in a batch are ignored for ticketing. Assumption: the subscription filter pattern does most of the filtering. The app also applies a level/keyword heuristic.
- CWL-7 Link back: CloudWatch Logs console URL for the log group/stream (and Logs Insights or a time-windowed link if feasible).
- CWL-8 Idempotency key: CloudWatch log event id (per event) and/or batch id.
- CWL-9 IaC: CloudFormation or SAM template(s) to deploy the Lambda (with config for endpoint URL and secret via parameters, the secret ideally from Secrets Manager or SSM), the subscription filter(s), the SNS topic + HTTPS subscription for alarms, and the required IAM permissions with least privilege.
- CWL-10 Step-by-step setup docs (Spanish) for both AWS paths, including how to test with a sample alarm (`aws cloudwatch set-alarm-state`) and a sample log line.

### 3.14 Generic signed webhook (GEN)

- GEN-1 Endpoint accepting a documented JSON schema (title, message, level, environment, release, service, stack trace text or frames, tags, request, user, fingerprint optional, event id, url optional, extra arbitrary jsonb).
- GEN-2 HMAC-SHA256 signature of `timestamp + "." + rawBody` in a header, verified with constant-time comparison and a replay window. The README documents it with a `curl`/Node example.
- GEN-3 If no fingerprint is provided, compute one using the same normalization as CWL-5.

### 3.15 Developer experience, seed and docs (DX)

- DX-1 Supabase local via CLI: `supabase/config.toml`, schema only in `supabase/migrations/*.sql`, and `supabase/seed.sql` with a demo org, several users with different roles (known demo passwords documented for local only), 2–3 projects, tickets across all statuses/types/priorities including an epic with children, labels, comments, and at least one Sentry-sourced and one CloudWatch-sourced ticket with realistic error context.
- DX-2 Before claiming local verification, the implementer checks `docker info` and `npx supabase --version`. If Docker is not running, this is reported as a warning rather than faked.
- DX-3 `.env.example` lists every env var with comments. No secrets committed. The existing `.gitignore` already excludes `.env*` except `.env.example`.
- DX-4 Scripts: dev, build, lint, format, typecheck, test, and DB helpers (e.g. generate Supabase types).
- DX-5 Generated Supabase TypeScript types are used for DB access.
- DX-6 README in Spanish (English section optional): product overview, feature list, architecture diagram/description, tech stack, folder structure, local setup (prerequisites, `supabase start`, migrations, seed, env, run), demo credentials, MCP connection guide (Kiro, Claude Desktop, Cursor), Sentry setup guide, CloudWatch Alarms + Logs setup guide, generic webhook spec, deploy to Vercel + Supabase cloud notes, security notes, roadmap/future work, and screenshots if possible.
- DX-7 Sample payload fixtures (Sentry event_alert, issue.created, issue.resolved; SNS SubscriptionConfirmation and alarm Notification; CloudWatch Logs batch with multi-line stack traces; generic webhook), committed and used by tests and optionally by a local "send test event" script.

## 4. Non-functional requirements

### 4.1 Security

- SEC-1 RLS enabled on every table in exposed schemas, with no exceptions. Policies are based on membership and role. Tables containing secrets are not readable by `anon`/`authenticated` at all.
- SEC-2 The Supabase service-role key is used only in server-side webhook and MCP handlers (and server-only utilities they call). It is never imported into client components or exposed via `NEXT_PUBLIC_*`. Server-only modules are guarded (e.g. `server-only` package).
- SEC-3 zod validation at every trust boundary: webhook bodies (after signature check), MCP inputs, server actions/forms, route params, and search params.
- SEC-4 Signature checks use constant-time comparison on the raw request body, before any JSON parsing affects behavior.
- SEC-5 Tokens and integration secrets: generated with a CSPRNG, at least 32 bytes of entropy. API tokens are stored hashed (SHA-256 is acceptable for high-entropy tokens). Shown once.
- SEC-6 Markdown rendering is sanitized (no raw HTML execution / XSS). Links open safely.
- SEC-7 SSRF protection: the only outbound fetches triggered by inbound data are the SNS cert/SubscribeURL (host-validated) and the Sentry API (base URL from admin config). No arbitrary URL fetches from payloads.
- SEC-8 Storage bucket(s) are private. Access goes through org-scoped policies or signed URLs.
- SEC-9 Basic abuse protection on ingestion and MCP: request body size limit (e.g. 1 MB for webhooks, larger for log batches if justified), and rate limiting as a documented future item if not implemented.
- SEC-10 Secrets and raw tokens never appear in logs. Server logs include request id, integration id, and outcome.

### 4.2 Performance

- PERF-1 Board and list pages for a project with 1,000 tickets render the first view in under 1.5 s locally. The list uses server-side filtering and pagination.
- PERF-2 Text search uses a Postgres full-text or trigram index, not unindexed `ILIKE` on large text.
- PERF-3 Indexes on foreign keys and common filters (organization_id, project_id, status, assignee, fingerprint, source event id).
- PERF-4 Realtime subscriptions are scoped (per project/board) to avoid broadcasting the whole org.
- PERF-5 Webhook acknowledgment latency per ING-6.

### 4.3 Code quality and maintainability

- QUAL-1 TypeScript `strict`, no `any` without justification. ESLint (Next config) + Prettier configured, and `lint`/`typecheck` pass with zero errors.
- QUAL-2 Idiomatic App Router: server components by default, client components only where interactivity requires. Mutations via server actions (UI) or route handlers (webhooks, MCP).
- QUAL-3 Clean folder structure with domain logic (normalizers, fingerprinting, signature verification, priority mapping, ticket key parsing) as pure, framework-independent modules under a `lib/`-style directory so they are unit-testable.
- QUAL-4 Focused unit tests (no large suite) for: fingerprinting/normalization, Sentry normalizer, SNS normalizer + signature verification, CloudWatch Logs parser, generic webhook HMAC verification, priority mapping, dedup decision logic (pure function: new / increment / reopen), and the Lambda's decode/group logic. Tests use the fixtures from DX-7. The test runner is Vitest (assumption, the design confirms).
- QUAL-5 Consistent, accessible UI built with shadcn/ui: keyboard navigation, focus states, ARIA labels, sufficient contrast. Drag & drop has a keyboard alternative (e.g. status select).

### 4.4 Portability and operations

- PORT-1 Runs locally on Windows (PowerShell), macOS, and Linux with Node LTS, Docker, and Supabase CLI. Scripts avoid bash-only syntax or document alternatives.
- PORT-2 Deployable to Vercel + Supabase Cloud with only env var changes and `supabase db push`. No reliance on long-running servers or local filesystem state.
- PORT-3 Package manager: one, with a committed lockfile. Assumption: pnpm or npm, the design picks.
- PORT-4 Org-agnostic: no company-specific names hard-coded. Branding (app name, logo) is configurable so the product can be offered to other companies.

## 5. MVP scope

In scope: everything in §3 and §4.

## 6. Out of scope (future work, listed in README roadmap)

- Sprints/scrum, backlog grooming, story points, velocity.
- Workflow editor UI and custom statuses UI (schema-ready only).
- Reports, dashboards, burndown charts.
- Email/push/Slack notifications, @mentions notifications, watchers.
- Billing, plans, subscription management, self-serve SaaS signup flows beyond creating an org.
- SSO/SAML/OAuth providers (GitHub/Google login), unless trivially enabled via Supabase config. Not required.
- Scoped/read-only API tokens and per-tool permissions (see Q4).
- Rate limiting infrastructure beyond body-size limits.
- Additional error sources (Datadog, New Relic, GCP, Azure), alert-to-ticket for non-error AWS events.
- Ticket links beyond epic→child (blocks/duplicates/relates), subtasks, custom fields, time tracking.
- Bulk edit, import from Jira/CSV.
- Full E2E test suite.
- Languages beyond es/en.

## 7. Assumptions (summary)

1. The role matrix in §2.2 applies.
2. The active org lives in the URL path.
3. Status transitions are free among the four MVP statuses.
4. Priorities use Jira's five levels.
5. Reopen sets status to `todo`.
6. Sentry resolve and CloudWatch OK only comment and never auto-close (see Q6).
7. MCP tokens have member-level access to their whole org.
8. Invitations can be shared as a copyable link. No custom email sending.
9. The occurrence-comment throttle defaults to 1 hour.
10. Attachments are limited to 25 MB.
11. Tests use Vitest.
12. MCP and agent-facing text is in English.
13. Raw error payloads are visible to all org members, including viewers.

## 8. Acceptance criteria

### Multi-tenancy & roles
1. A user who is a member of org A and not of org B gets zero rows from every domain table of org B through the Supabase client with the anon key. Verified with SQL policy checks or tests run as that user.
2. A user who belongs to two orgs can switch between them in the UI. Projects and tickets shown change accordingly, and the URL reflects the active org.
3. A `viewer` cannot create, edit, transition, or comment on tickets. The UI hides or disables these actions, and direct DB writes are rejected by RLS.
4. The last owner of an org cannot be removed or demoted. The operation fails with a translated error.
5. Every table in the `public` schema has RLS enabled. A check query (e.g. over `pg_tables.rowsecurity`) returns no table without RLS.

### Auth
6. A new user can sign up with email/password, sign in, and sign out locally.
7. A magic link sent locally appears in the Supabase mail catcher and signs the user in.
8. Visiting a protected URL while signed out redirects to login and, after login, returns to that URL.
9. An invitation link joins the user to the org with the invited role. An expired or revoked invitation shows an error and grants nothing.

### Projects & tickets
10. Creating a project with key `OPS` succeeds. Creating another project in the same org with `ops` or `OPS` fails with a validation error. The same key in a different org succeeds.
11. Creating 50 tickets concurrently in one project (e.g. a script firing parallel inserts) produces 50 unique sequential numbers with no duplicates.
12. Ticket `OPS-1` is reachable at its key URL and shows all fields.
13. An epic shows its child tickets. Setting an epic as parent of another epic, or giving an epic a parent, is rejected.
14. Changing status, priority, assignee, labels, due date, or title creates one activity entry each, with actor, old value, and new value. This holds whether the change comes from the UI, MCP, or ingestion.

### Board, list, detail
15. Dragging a card from `todo` to `in_progress` persists the status, and the card stays there after a reload.
16. With the same board open in two browsers, a move in one appears in the other within ~2 s without a reload. A ticket created via MCP or a webhook also appears.
17. If the server rejects a drag (e.g. a viewer, or a network error), the card returns to its original column and an error toast appears.
18. List view filters (status, assignee, priority, type, label, source) and text search return the correct subsets on seed data. The URL contains the filter state, and opening that URL reproduces the view.
19. An error-generated ticket's detail shows the error context panel: source link, level, environment, release, service, first/last seen, count, collapsible stack trace, breadcrumbs, tags, request with masked `Authorization`/`Cookie`, user context, and a collapsed raw payload.

### Comments, attachments, activity
20. A member can add, edit, and delete their own comment. An admin can delete anyone's. Markdown with `<script>` renders without executing.
21. An uploaded image previews inline. A member of another org cannot fetch it, either via a direct storage URL or via the API.
22. A file over the size limit is rejected with a translated error.

### I18N
23. A first visit with no preference renders in Spanish. Switching to English changes all visible UI strings on board, list, detail, settings, and auth pages, and the choice persists across reload.
24. A grep for user-facing literal strings in components finds none outside message files (spot-check review). Both `es` and `en` files have identical key sets, checked by a test or script.
25. Status/priority/type values are stored as neutral keys (`in_progress`, `high`, `bug`) regardless of UI language.

### API tokens & MCP
26. Creating a token shows the secret once. After closing the dialog it cannot be retrieved. The DB contains only the hash and prefix.
27. An MCP client (e.g. MCP Inspector, or Claude Desktop/Kiro via config) connects to `http://localhost:3000/api/mcp` with the token and lists all tools in MCP-4.
28. A request without a token, with a wrong token, or with a revoked token gets 401. A token from org A cannot read or modify org B's tickets via any tool, even by passing B's ticket key or ids.
29. `create_ticket` via MCP creates a ticket with `source = mcp`, attributed to the token's bot identity in activity. `transition_ticket` to an invalid status returns a tool error.
30. `get_ticket` on a Sentry-generated seed ticket returns the stack trace, breadcrumbs, tags, request, user, release, environment, occurrence count, and source URL.
31. Invalid tool inputs (e.g. missing title, bad priority) return descriptive validation errors and do not throw unhandled exceptions.

### Ingestion: common
32. A webhook with a bad or missing signature is rejected with 401/403 and creates no ticket.
33. Delivering the same event (same source event id) twice creates one raw event record and one effect. The second delivery returns 2xx.
34. A first occurrence creates a `bug` ticket in the target project with priority from the mapping rules and default assignee. Three more occurrences of the same fingerprint within the throttle window increment the count to 4, update last_seen, and add at most one occurrence comment.
35. After the ticket is moved to `done`, a new occurrence reopens it (status `todo`) and adds a regression comment.
36. If normalization throws for a payload, the raw event is still stored with status `failed` and an error message, and it can be retried from the integrations UI after a fix.
37. Changing the mapping rules (e.g. `warning` → `high`) changes the priority of subsequently created tickets.

### Sentry
38. The `event_alert` fixture with a valid `Sentry-Hook-Signature` creates a ticket whose error context includes exception type/value, in-app frames, breadcrumbs, tags, request, user, release, environment, and the Sentry issue URL.
39. The `issue.created` fixture without event details, with an API token configured, triggers an enrichment fetch. If the fetch fails, the event is still stored and ticketed with the partial data.
40. The `issue.resolved` fixture adds a comment/activity to the linked ticket and does not change its status (per assumption 6).
41. `installation` and unknown resources return 2xx and are stored as `ignored`.

### CloudWatch SNS
42. A signed `SubscriptionConfirmation` fixture triggers a GET to the `SubscribeURL`, mocked in tests. A message whose `SigningCertURL` host is not an AWS SNS host is rejected without any outbound fetch.
43. The alarm `Notification` fixture in `ALARM` state creates a ticket with alarm name, reason, metric, namespace, dimensions, threshold, region, account, and a working console URL. The `OK` fixture adds a comment.
44. Signature verification unit tests cover a valid v1 message, a valid v2 message, a tampered message, and a bad cert host.

### CloudWatch Logs
45. Unit tests: the Lambda decodes a gzipped base64 fixture, drops control messages, and groups a multi-line Node.js stack trace into one event.
46. Two log lines differing only in UUIDs, numbers, and timestamps produce the same fingerprint. Two different error types produce different fingerprints.
47. A signed batch POST to the app creates one ticket per distinct fingerprint, and repeated batches increment counts. A request with a stale timestamp (> 5 min) or bad HMAC is rejected.
48. `sam build` / `sam validate` (or `aws cloudformation validate-template`) passes on the IaC template, or, if AWS tooling is unavailable, the template is at least syntactically valid YAML and reviewed. The docs explain deployment step by step.

### Generic webhook
49. A `curl` example from the README, with a correctly computed signature, creates a ticket. Without `fingerprint`, a fingerprint is computed.

### DX & quality
50. With Docker running: `npx supabase start` succeeds, `npx supabase db reset` applies all migrations and the seed without errors, and the app runs with `.env.example` values copied to `.env.local` plus local keys.
51. The demo users from the README can log in and see seed data, including at least one Sentry and one CloudWatch error ticket.
52. `lint`, `typecheck`, `test`, and `build` scripts all pass.
53. No secret (service-role key, tokens, real webhook secrets) is committed. `.env.example` contains placeholders only.
54. A search of client bundles/components shows no import of the service-role client.
55. The README contains: setup guide, architecture, MCP guide for Kiro/Claude Desktop/Cursor, Sentry guide, CloudWatch Alarms + Logs guide, generic webhook spec, roadmap with the out-of-scope items.

## 9. Open questions and ambiguities

- **Q1 Product name and branding.** The repo is `manejo_tareas`. Is there a product name/logo for the portfolio and future sale? Assumption: the name is configurable, with a placeholder used in MVP.
- **Q2 Org creation policy.** Can any signed-up user create an org, or should signup be invite-only for the company deployment? Assumption: any user can create an org (needed for the future multi-company use). An env flag to disable public signup is a cheap addition the design may include.
- **Q3 Role matrix.** §2.2 is inferred. Confirm whether members may delete tickets, or whether viewers may comment.
- **Q4 Token permissions.** Should tokens support read-only or project-scoped access in MVP? Assumption: no, member-level access to the whole org.
- **Q5 One integration → one project?** Is a single target project per integration enough, or should routing rules exist (e.g. by Sentry project, log group, or environment → different projects)? Assumption: one target project per integration. Users can create multiple integrations of the same type for routing.
- **Q6 Auto-resolve.** When Sentry marks an issue resolved or a CloudWatch alarm returns to OK, should the ticket auto-move to `done`? Assumption: comment only. A per-integration toggle could be added later.
- **Q7 Reopen target status.** Should reopen go to `todo` or `in_progress`? Assumption: `todo`.
- **Q8 Occurrence comment throttle window.** 1 hour default. Should it be configurable per integration in the UI? Assumption: configurable in integration config, with the default exposed in UI.
- **Q9 Environments.** Should events from non-production environments (e.g. `staging`, `development`) create tickets? Assumption: yes, but mapping rules can lower priority by environment. An "ignore environments" list per integration is desirable.
- **Q10 Processing model on Vercel.** Inline processing versus a queue (e.g. a Postgres-backed job table processed by a cron or `after()` callback). The requirement is only ING-4/6/7. The design decides.
- **Q11 Retention.** How long are raw payloads kept? Assumption: indefinitely in MVP, with retention as future work.
- **Q12 PII in payloads.** Is visibility for all org members acceptable, or should raw payloads be restricted to admins? Assumption: all members.
- **Q13 Ticket description editor.** "Rich/markdown description": a Markdown editor with preview, or a WYSIWYG editor storing Markdown? Assumption: Markdown textarea with preview (simpler, agent-friendly since MCP reads/writes Markdown). The design may choose a lightweight WYSIWYG that stores Markdown.
- **Q14 Ticket ordering on board.** Manual rank within a column is assumed (VIEW-2). Confirm this is wanted versus sorting by priority.
- **Q15 Supabase CLI/Docker on this machine.** Not yet verified. The implementation step must check (DX-2) and report.
