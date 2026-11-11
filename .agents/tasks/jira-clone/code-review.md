# Multi-tenant Jira clone with MCP server and error-to-ticket ingestion

This review covers `ba64e4a..HEAD` on `main`. The change builds the whole application from the approved design (revision 5): a Next.js 16 App Router frontend, Supabase migrations with RLS on every table, an org-scoped service-role wrapper (`scopedDb`) for MCP, ingestion and cron, and four signed webhook sources that share one pipeline with optimistic-concurrency dedup in plpgsql. The security core holds up. Signatures are verified on the raw body with constant-time compares, the SNS certificate host is pinned to the topic's region before any fetch, the dev bypasses are gated on `NODE_ENV !== "production"`, API tokens are stored only as SHA-256 hashes, Markdown renders through `rehype-sanitize` with no raw HTML, and no cross-org leak was found in RLS, the RPCs or the service-role paths.

Watch for: the Sentry enrichment base URL is a tenant-controlled outbound fetch whose response is stored and returned (SSRF, including `http://localhost` in production); `ORG_CREATION_ENABLED=false` can be bypassed by calling the RPC directly; a column rank rebalance rewrites `updated_at` on every ticket in the column; a rejected board move leaves the card stuck in its optimistic state.

**Verdict**: CHANGES_REQUESTED (0 HIGH, 4 MEDIUM, 10 NIT)

## High-level view

Tenant isolation has three layers that agree with each other. RLS with column-level grants governs user traffic. Composite `(organization_id, id)` foreign keys block cross-org references at the row level. `scopedDb(orgId)` forces the org filter, the `organization_id` on inserts, and `p_org_id` on every RPC. The open question is outbound: Sentry enrichment fetches a URL chosen by an org admin, and with org creation open every user who signs up is an org admin.

Ingestion dedup follows design §8.4. Each action claims the group with one CAS statement, increments and reopens lock the ticket before the group, and replays of a delivery or a signal are absorbed by unique keys. Ticket numbering serializes on the project row. The remaining correctness gap is narrow: occurrences for a group whose ticket sits in an archived project, after the integration was moved to another project, are dropped for good.

Board ordering uses fractional keys, `(created_at, id)` tie-breaks and a lazy column rebalance. The rebalance is a plain ticket `UPDATE`, so the `updated_at` trigger touches every card in the column. That reorders the default list sort, pollutes MCP `updatedSince`, and fans out one realtime refetch per card. On the client, a rejected `moveTicket` promise (network drop, or a stale action ID after a deploy) skips the optimistic-state cleanup.

The org creation flag only gates the server action. The `create_organization` RPC checks a GUC that nothing sets, and the README does not document it.

The verification log states its gaps. SNS RSA verification ran only in unit tests, Sentry enrichment never succeeded live, SAM was never deployed, and the plan skipped `scoped.test.ts`. That leaves the main isolation primitive without a test.

<details>
<summary>Issues (14)</summary>

1. **[MEDIUM] SSRF through `sentryBaseUrl`**: `src/lib/errors/integration-config.ts:59`, `src/server/ingestion/enrich-sentry.ts:119-120`. Any https host and `http://localhost` are accepted in production, and a trailing `#`/`?` neutralizes the appended API path. Allow localhost only behind `devFlag`, reject query/fragment/userinfo/non-root paths, and restrict hosts to `*.sentry.io` plus an operator allow-list.
2. **[MEDIUM] Org creation flag bypass**: `supabase/migrations/20261030000700_functions_rpc.sql:20`, `src/server/actions/orgs.ts:116`. With `ORG_CREATION_ENABLED=false`, `rpc/create_organization` still works for any signed-in user. Set the GUC from setup and document it, or default the SQL check to closed and keep the DB and the env flag in sync.
3. **[MEDIUM] Rebalance bumps `updated_at` for a whole column**: `src/server/services/rank.ts:55-85`, `functions_rpc.sql:411-438`, `20261030000300_projects_tickets.sql:445`. This reorders the "updated" sort, makes MCP `updatedSince` return every card in the column, changes which done cards are shown, and causes N realtime refetches. It also fails in done columns over 5,000 tickets. Skip `touch_updated_at` for rank-only updates and bound the rebalance (or exclude done columns).
4. **[MEDIUM] Board move stuck on a rejected action**: `src/components/board/Board.tsx:171-211`. A rejected `moveTicket` promise never clears `pendingIds`/`pending`, so the card stays pending and ignores realtime until reload. Wrap the call in `try/catch/finally`, with the cleanup in `finally` and an error toast in `catch`.
5. **[NIT] Last-owner race**: `supabase/migrations/20261030000200_identity_tenancy.sql:298-327`. Two owners demoting each other or leaving at the same time can leave zero owners. Lock the org's owner rows or take a per-org advisory lock in the trigger.
6. **[NIT] Attachment size trusted from the client**: `src/server/actions/attachments.ts:52-57`, `supabase/migrations/20261030000900_storage.sql:4`. The declared size is checked, but the bucket allows 50 MB and unregistered uploads are orphaned. Read the object's stored size before inserting the row and align `file_size_limit` with `NEXT_PUBLIC_ATTACHMENT_MAX_MB`.
7. **[NIT] Token revocation is reversible**: `supabase/migrations/20261030000800_rls.sql:73`. Admins can set `revoked_at = null` through PostgREST. Add a trigger that rejects un-revoking.
8. **[NIT] SNS auto-confirms any topic when the allow-list is empty**: `src/lib/errors/sns/verify.ts:104-108`. This is the design's accepted trade-off. Default new SNS integrations to reject until a topic ARN is set, or confirm subscriptions only for listed topics.
9. **[NIT] Markdown injection in machine-written descriptions**: `src/server/ingestion/describe.ts:15-17, 62`. Payload fields in table cells can embed remote images or links. Escape Markdown punctuation or wrap the values in inline code.
10. **[NIT] No security headers**: `next.config.ts`. Add `headers()` with `frame-ancestors 'none'`, a basic CSP, `Referrer-Policy` and `X-Content-Type-Options`.
11. **[NIT] Occurrences lost after an integration changes project**: `src/server/ingestion/pipeline.ts:316` together with `apply_error_occurrence`. Groups whose ticket lives in an archived old project are `ignored/project_archived` on every retry. Re-ticket them in the current project, or warn when `project_id` changes.
12. **[NIT] `scopedDb` has no test**: `src/server/db/scoped.ts`. Add a small Vitest with a mock client covering the forced filter, the forced `organization_id`, the allow-list and the read-only `tickets`/`ticket_cards` builders.
13. **[NIT] Casts and duplicated helpers**: there are 31 `as never`/`as unknown as`. `readCapped` is in `adapters/sns.ts:16` and `enrich-sentry.ts:18`. `quote` and the filter building are in `queries/list.ts:108` and `mcp/tools/search_tickets.ts:34`. The UUID regex is in 3 files and the admin client memo in `scoped.ts:42` and `bootstrap.ts:18`. Extract shared modules and typed RPC wrappers, and split `pipeline.ts`.
14. **[NIT] Query fan-out**: `src/server/queries/projects.ts:59` runs one count per project. MCP `get_error_event` with `eventsLimit: 50` and `includeRaw` can load 50 × 2 MiB delivery bodies. Use one grouped count, and cap the raw payloads per call.

</details>

<details>
<summary>Details</summary>

### Sentry enrichment base URL is an open outbound fetch

`sentryBaseUrl` (`src/lib/errors/integration-config.ts:59`) accepts any `https:` URL, plus `http:` for `localhost`/`127.0.0.1`, in every environment. `enrichSentryEvent` (`src/server/ingestion/enrich-sentry.ts:119-120`) appends a fixed path, fetches with the integration's own bearer token, stores the JSON object in `error_events.enriched_raw`, and copies normalized fields from it into the event. MCP `get_error_event` returns `enriched_raw`, and the error panel shows the normalized fields. Only trailing slashes are stripped, so a base ending in `#` or `?` neutralizes the appended path:

```
sentryBaseUrl = "http://127.0.0.1:8080/internal/config#"
→ GET http://127.0.0.1:8080/internal/config   (fragment not sent)
```

With `ORG_CREATION_ENABLED=true` (the default), anyone who signs up owns an org and can set this field. On Vercel, the reachable surface is the lambda's loopback and the public internet, so the practical impact is low (**likely**). On a self-hosted or containerized deployment, this is a read SSRF against loopback services and internal HTTPS hosts that answer with a JSON object (**confirmed** code path). `redirect: "error"`, the 2 MiB cap and the JSON-object check narrow it without closing it. Design §8.2 chose "https, or http for localhost". This finding argues that choice does not fit a self-serve multi-tenant deployment. The code matches the design.

### Org creation gate enforced only in the server action

`createOrganization` (`src/server/actions/orgs.ts:116`) checks `env.ORG_CREATION_ENABLED`. The `create_organization` RPC (`functions_rpc.sql:20`) is granted to `authenticated` and checks only the `app.org_creation_enabled` GUC, which no migration, script or README step sets. Any signed-in user can call `POST /rest/v1/rpc/create_organization` with the public anon key and their JWT while the operator believes creation is closed (**confirmed**). The design calls the GUC optional hardening, but with no documentation the env flag reads as a security control when it is a UI toggle. It also matters for the SSRF above, because this is how an attacker becomes an org admin.

### Column rebalance rewrites `updated_at` for the whole column

`resolveDropRank` (`src/server/services/rank.ts:55-85`) rebalances through `set_column_ranks` (`functions_rpc.sql:411-438`), which updates `rank` on every other ticket of the column. The unconditional `t90_touch` trigger (`projects_tickets.sql:445`) sets `updated_at = now()` on each of them (**confirmed**). Design §10 expects ties from concurrent creates and from bottom-of-column moves, and keys over 64 characters trigger a rebalance too, so this path runs during normal use.

```
drop between tied cards ─▶ set_column_ranks(N rows) ─▶ N × updated_at = now()
                                                    ├─▶ list default sort "updated": whole column jumps to the top
                                                    ├─▶ MCP search_tickets updatedSince: all N reported as changed
                                                    ├─▶ done column (loaded by updated_at desc): a different 50 shown
                                                    └─▶ N realtime UPDATEs → N ticket_cards refetches per open board
```

The board loads only 50 done cards, but a drop in the done column rebalances the entire column. Above 5,000 tickets `set_column_ranks` raises `invalid_rank` and the drop fails (**likely**).

### Board optimistic move has no failure path for a rejected action

`Board.move` (`src/components/board/Board.tsx:171-211`) adds the card to `pendingIds`, awaits `moveTicket(...)`, and handles `{ ok: false }`. The server action promise itself can reject, on a network drop or on "Failed to find Server Action" after a new deployment. When that happens, the `pendingIds.current.delete` and `setPending` cleanup is skipped, and because the call is fired with `void`, the rejection is unhandled (**confirmed**). The card stays at its optimistic slot with the pending style, and `useBoardRealtime` drops every event for it (`isPending`) until a reload.

### Smaller security observations

`protect_last_owner` (`identity_tenancy.sql:298-327`) checks for another owner with a plain `exists`. Under READ COMMITTED, two owners who demote each other or leave at the same moment each see the other as still an owner, so both succeed and the org has no owner (**likely**, low probability). After that, no one can delete the org or transfer ownership without direct database access.

`registerAttachment` (`attachments.ts:52-57`) validates the size and MIME type the browser declares, after the object is already in Storage. The bucket limit (`storage.sql:4`) is a fixed 50 MB, while the app default is 25 MB. A member can therefore store up to 50 MB under any declared size, and an upload whose registration never runs stays orphaned (**confirmed**).

`grant update (name, revoked_at) on public.api_tokens` (`rls.sql:73`) lets an admin revive a revoked token by setting `revoked_at = null` (**confirmed**). TOK-3 reads as final revocation.

With an empty `allowedTopicArns`, `verifySnsMessage` (`sns/verify.ts:104-108`) accepts any verified topic in the matching region, and the pipeline automatically GETs its `SubscribeURL`. Anyone with an AWS account who learns the ingestion URL can subscribe their own topic and create tickets. Every org member, including viewers, can see that URL (**confirmed**, accepted in the design).

`describeTicket` (`describe.ts:15-17, 62`) escapes only `|` and newlines in table cells. `environment`, `release`, `service` and `errorType` come from the signed payload, so a value such as `![x](https://tracker.example/p.gif)` renders as a remote image for every viewer, because the sanitizer allows `https` images (**confirmed**). The sender needs the signing secret, so this is a tracking or defacement vector, not XSS.

`next.config.ts` sets no response headers: no CSP, no `frame-ancestors`/`X-Frame-Options`, no `Referrer-Policy` (**confirmed**).

### Ingestion edge case when an integration changes project

`processDelivery` gates on `integration.project_archived` (`pipeline.ts:316`), the integration's current target. Existing error groups keep their tickets in the old project. If an admin moves the integration to a new project and archives the old one, the next occurrence of an old group hits `guard_archived_project` inside `apply_error_occurrence` on increment or reopen. The delivery becomes `ignored/project_archived` on every retry, so those occurrences are never counted and no new ticket is created (**likely**).

### Verification evidence

The gaps in `verification.md` that matter for this review are these. Every live SNS run used `SNS_SIGNATURE_BYPASS=1`, so RSA verification was exercised only in unit tests with self-signed certificates. Sentry enrichment never succeeded live. `sam validate` and `sam deploy` never ran (cfn-lint only). The plan deliberately dropped `scoped.test.ts`, `pipeline.test.ts`, `apply.test.ts` and the `005_privileges`/`006_deletes` pgTAP files from design §14. The pgTAP suites cover RLS and the dedup races. `scopedDb`, the primitive that keeps service-role code inside one org, has no test of its forced filter, forced `organization_id` or allow-list.

</details>

<details>
<summary>File map</summary>

Full diff: `git diff ba64e4a..HEAD`.

- `supabase/migrations/…0100–1000`: enums, tenancy and helpers, projects/tickets with numbering and validation triggers, comments/attachments/activity, tokens and integrations, ingestion tables and `apply_error_*`, RPCs, RLS and grants, storage bucket and policies, realtime publication.
- `supabase/seed.sql`, `supabase/tests/001–004`: local demo data (public demo secrets only), 136 pgTAP assertions.
- `src/server/db/{scoped,bootstrap}.ts`: org-scoped service-role wrapper and pre-org lookups.
- `src/server/ingestion/**`: webhook pipeline, per-source adapters, dedup apply, retry, cron, Sentry enrichment, ticket description.
- `src/lib/errors/**`: normalizers, fingerprinting, stack parsing, masking, signature verification, integration config schemas.
- `src/lib/crypto/**`: HMAC scheme, constant-time compare, API token generation and hashing.
- `src/server/mcp/**`, `src/app/api/mcp/route.ts`: token auth, body limit, 11 tools.
- `src/app/api/webhooks/**`, `src/app/api/cron/**`: route handlers.
- `src/server/{actions,services,queries}/**`: server actions, shared services, page queries.
- `src/components/**`: board with realtime, list and filters, ticket detail, comments, attachments, error context panel, settings, shadcn/ui.
- `src/proxy.ts`, `src/i18n/**`, `messages/{es,en}.json`: locale routing, auth gate, translations.
- `aws/log-forwarder/**`: Lambda forwarder and SAM template.
- `scripts/**`, `fixtures/**`: smoke, concurrency, test-event and check scripts, provider fixtures.
- `README.md`, `docs/screenshots/**`, `.env.example`, configs.

</details>

## Responses

Review fixes round 1. Evidence is in `verification.md` under "Review fixes round 1".

1. **[MEDIUM] SSRF through `sentryBaseUrl`: fixed** (`cf824a4`).
   - The schema accepts only a bare origin: no path, query, fragment, backslash or userinfo, and https unless the host is localhost.
   - The update action and every enrichment fetch also check the host. Allowed hosts are `sentry.io`, `*.sentry.io` (default port) and the `host[:port]` entries in `SENTRY_ALLOWED_HOSTS`. Localhost is allowed only when `devFlag` is on.
   - Before fetching, the host is resolved, and the fetch is refused if any address is loopback, private, link-local, CGNAT, multicast or reserved (`url_not_allowed`, with i18n in es and en). The fetch uses the bare origin.
   - Redirects (`redirect: "error"`), the 2 MiB cap and `SENTRY_FETCH_TIMEOUT_MS` were already in place.
   - Residual: DNS rebinding between the check and the fetch. Pinning the address needs a custom undici dispatcher.
2. **[MEDIUM] Org creation flag bypass: fixed** (`5e040ea`).
   - New migration `20261030001100_review_fixes.sql`. `create_organization` now reads `private.app_settings` and is closed by default.
   - `public.sync_app_settings` (service role only) receives `ORG_CREATION_ENABLED` from `src/instrumentation.ts` at startup and before each org creation.
   - Documented in the README (Spanish setup section and English summary).
   - Applied migrations were not edited.
3. **[MEDIUM] Rebalance bumps `updated_at`: fixed** (`5e040ea`).
   - `set_column_ranks` sets the transaction-local `app.rank_rebalance` flag.
   - The new tickets touch trigger keeps `updated_at` and `last_actor_id` when only `rank` changed. Rank is not an activity field, so no activity is written.
   - Normal moves still bump `updated_at` (pgTAP 005).
   - Deferred: the 5,000-ticket cap and bounding rebalances in large done columns. That changes the rank algorithm (partial rebalance) and needs its own design.
4. **[MEDIUM] Board move stuck on a rejected action: fixed** (`25b67df`).
   - The call is wrapped in `try/catch/finally`. `finally` clears `pendingIds`/`pending`, which reverts the optimistic overlay.
   - `catch` shows `board.moveFailed` (es and en) and runs `resync()` to recover realtime events that were ignored while the move was pending.
   - Verified live in headless Edge.
5. **[NIT] Last-owner race: fixed** (`5e040ea`). `protect_last_owner` takes a per-org `pg_advisory_xact_lock` before its check. The second transaction then sees the first one's committed change.
6. **[NIT] Attachment size trusted from the client: fixed** (`0ab2705`, `5e040ea`).
   - `registerAttachment` reads the stored object size with `storage.info()`, rejects it above `NEXT_PUBLIC_ATTACHMENT_MAX_MB`, and stores that size.
   - The bucket `file_size_limit` defaults to 25 MB (migration and `config.toml`) and is synced from `NEXT_PUBLIC_ATTACHMENT_MAX_MB` by `sync_app_settings`.
   - Deferred: cleanup of orphaned objects whose registration never runs. It needs a scheduled sweep (cron job), which is a new feature.
7. **[NIT] Token revocation is reversible: fixed** (`5e040ea`). The trigger `forbid_token_unrevoke` rejects any change to `revoked_at` once it is set.
8. **[NIT] SNS auto-confirms any topic when the allow-list is empty: deferred.** This is the trade-off the design accepted (§8.2). Defaulting to reject changes how new SNS integrations behave for users, so it is a product decision.
9. **[NIT] Markdown injection in machine-written descriptions: fixed** (`10a6710`). Table cells escape `` \ ` * _ [ ] < > ! | ~ ``, so payload values cannot form images, links, HTML or extra columns.
10. **[NIT] No security headers: partly fixed** (`4164878`).
    - Added `frame-ancestors 'none'`, `base-uri 'self'` and `object-src 'none'` CSP, plus `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` and `X-Content-Type-Options: nosniff`.
    - Deferred: a `script-src` CSP. It needs per-request nonces in the proxy, and a wrong policy breaks hydration.
11. **[NIT] Occurrences lost after an integration changes project: deferred.** Re-ticketing in the current project changes the dedup and ticket-ownership semantics of `apply_error_occurrence`. That is larger than a NIT fix and needs a design decision.
12. **[NIT] `scopedDb` has no test: fixed** (`de20b5e`). `src/server/db/scoped.test.ts` covers the forced filter, the forced `organization_id`, the allow-list, the read-only `tickets`/`ticket_cards` builders and `p_org_id` on RPCs.
13. **[NIT] Casts and duplicated helpers: deferred.** This is a broad refactor across ingestion, MCP and queries, including splitting `pipeline.ts`. It carries regression risk and was out of scope for this round.
14. **[NIT] Query fan-out: deferred.**
    - A grouped open-ticket count needs a new RPC or view with grants. Today the counts run in parallel.
    - Capping raw payloads in MCP `get_error_event` changes the tool's output contract.
    - Both are left for a performance pass.

## Round 2

Confirmation review of the fix commits `25b67df..423257a` (`git diff 25b67df^..423257a`). All four round 1 MEDIUMs are fixed, and the fixes introduce no regression in the code paths they touch. The open MCP smoke failure comes from the server, not from the script: an oversized chunked body gets a 413 that advertises `Connection: keep-alive`, and then the server resets the socket. The next request that reuses that socket fails. A targeted run against `next dev` reproduced this every time. The code dates from before this round, but the brief asked for it to be judged and raised as a MEDIUM if it is a server bug, so it is raised here.

Watch for: the chunked 413 connection reset in `readBodyLimited`, which affects `/api/mcp` and all four webhook routes (**confirmed**, reproduced).

**Verdict**: CHANGES_REQUESTED (0 HIGH, 1 MEDIUM, 2 NIT)

### High-level view

The SSRF fix layers several checks. The schema accepts only a bare origin. The update action and every enrichment fetch check the host against `sentry.io`, `*.sentry.io` (default port) and the operator's `SENTRY_ALLOWED_HOSTS`. Localhost passes only under `devFlag`, so never in production. Before the fetch, DNS resolution must return only public addresses. Redirects, the 2 MiB cap and the timeout are unchanged. DNS rebinding between the check and the fetch is a known residual, and the allow-list limits it: a tenant cannot choose a host whose DNS they control. The fetch-time re-check also refuses a URL written straight into `integrations.config` through PostgREST. One operator-facing limit, documented in `.env.example`: a self-hosted Sentry on a private network cannot be used even when it is listed in `SENTRY_ALLOWED_HOSTS`.

The org creation flag now lives in the database and is closed by default. `create_organization` reads `private.app_settings`. Only the service role can write it, through `sync_app_settings`, which the app calls at startup and before each org creation. A direct RPC with the flag off was refused live.

The rank-only rebalance keeps `updated_at` and `last_actor_id`. A transaction-local GUC marks the update, and the trigger compares every column except rank. Rebalanced rows still emit realtime UPDATEs, which is inherent because the board needs the new ranks. The 5,000-row cap is deferred, which is acceptable.

The board move now always clears the pending state in `finally`. A rejected promise shows a toast and resyncs.

Of the deferred NITs, #8 (a trade-off the design accepted), #11 (needs a dedup design decision), #13 (a broad refactor) and #14 (a new RPC, and a change to the MCP output contract) all have acceptable reasons. The partial deferrals in #3, #6 and #10 are acceptable too.

<details>
<summary>Issues (3)</summary>

1. **[MEDIUM] Chunked 413 resets a keep-alive connection**: `src/server/http/read-body.ts:28-30`, used by `src/server/mcp/body-limit.ts:26` and `src/server/ingestion/pipeline.ts:461-464`. When a chunked body crosses the limit, the server cancels the body stream, sends 413 with `Connection: keep-alive`, and then resets the socket. The client's next request on that pooled socket fails with `ECONNRESET`. Fix: mark the response `Connection: close` on the overflow path, or drain the rest of the body up to a fixed cap before responding. Then confirm that the full `npm run mcp:smoke` passes unchanged.
2. **[NIT] Bare URLs in description cells still autolink**: `src/server/ingestion/describe.ts:17-19`. The escaping blocks images and `[]()` links, but GFM autolink literals such as `https://…` or `www.…` in `environment`/`release`/`service` still render as clickable links. Escape `:` (or wrap the cell values in inline code) if links from payloads should be inert.
3. **[NIT] Attachment registration not re-verified after the `storage.info()` change**: `src/server/actions/attachments.ts:58-75`. Every upload now depends on `storage.info()` succeeding. No live upload ran in round 1 (the verification log covers DB, SSRF, board, MCP and ingest only). Re-run the AC 21/22 upload checks once.

</details>

<details>
<summary>Details</summary>

#### Chunked 413: the server resets the socket after advertising keep-alive

The full smoke passes the chunked check itself. The failure is the next request: the SDK's `notifications/initialized` POST inside `client.connect` fails with `write ECONNRESET`, after `initialize` has succeeded on another pooled socket. To separate a server bug from a client artifact, the following ran against `next dev` (Next 16.4.5): a warm-up POST, an 8 × 256 KiB chunked POST, then four small POSTs on the same `fetch` pool.

```
warm-up: 401 keep-alive
chunked: 413 connection: keep-alive   (client pushed all 8 chunks)
next #0: 401
next #1: FAIL ECONNRESET              ← reused the 413 socket
next #2: 401
next #3: 401
```

The result was identical in three runs. The same sequence with a 2 MiB body that has a `Content-Length` header never fails, because that path returns 413 without touching the stream, and Node discards the unread body and keeps the connection usable. The chunked path calls `reader.cancel()` (`read-body.ts:28`) on Next's request body stream (`next/dist/server/body-streams.js`, `requestToBodyStream`). The cancel ends Next's `for await` over the `IncomingMessage` early, and that most likely destroys the request and its socket after the 413 has gone out with `Connection: keep-alive` (**likely**: the reset is reproduced, but this step inside Next was traced from its source, not instrumented). A plain Node `http` server with the same cancel pattern did not reproduce the reset, which points to Next's adapter combined with the cancel.

This is (a), a server defect. The 413 status and body are correct, but the server advertises a reusable connection and then kills it. RFC 9112 §9.6 expects a server that stops reading a request to signal `Connection: close` and close gracefully, so that the client neither reuses the socket nor gets a reset. Any pooled client (the MCP SDK, agents, webhook senders that chunk) loses the request that follows an oversized one. The scope is per-connection and needs an oversized body first, so it is not a cross-tenant DoS. It does make the SEC-9 path fail in a way callers cannot interpret, and it makes the smoke suite unreliable. The same helper backs the webhook routes.

</details>

## Round 2 responses

1. **[MEDIUM] Chunked 413 resets a keep-alive connection: fixed in `e2f6b55`.**
   - `withBodyLimit` (`src/server/mcp/body-limit.ts`) and `handleWebhook` (`src/server/ingestion/pipeline.ts`) now send `Connection: close` on the 413. `readBodyLimited` is unchanged and still cancels the stream at the limit, so the server never buffers more than `maxBytes`.
   - Next 16 passes the header through under `next dev`, and undici then opens a new socket for the next request. Draining was not needed, so it was not added.
   - Reproduction (warm-up, 8 × 256 KiB chunked POST, 4 small POSTs on one pool): before the fix 3/10 runs had an `ECONNRESET`; after it 10/10 passed on `/api/mcp` and 6/6 on `/api/webhooks/generic/<uuid>`. The unmodified `npm run mcp:smoke` passed 54/54 three times in a row.
2. **[NIT] Bare URLs in description cells: fixed in `2d3e73b` (test type fix in `892e058`).** Environment, release and service now go in an inline code span sized to the value's longest backtick run, with `|` escaped. Labels, the integration name and the placeholder keep the round 1 escaping. `describe.test.ts` renders through the app's `Markdown` component and checks that a URL, a `www.` host and an email produce no `<a>`.
3. **[NIT] Attachments after the `storage.info()` change: re-verified live, no code change.** AC 21 (upload, inline preview, stored size equal to `size_bytes`, signed-URL download with identical bytes) and AC 22 (26 MB rejected in the UI with nothing stored, and a direct 26 MB Storage upload rejected by the bucket) passed 4/4. Evidence is in `verification.md` "Review fixes round 2".

## Round 3

Confirmation review of the round 2 fixes, `git diff 423257a..HEAD` (`2d3e73b`, `e2f6b55`, `892e058`, `b761a24`, `62845c1`). The chunked 413 MEDIUM is fixed on `/api/mcp` and all four webhook routes. The inline-code cells make plain URLs inert, and the attachment re-verification is in the evidence. A targeted render check found two remaining gaps in the description fix. A backslash right before a `|` still breaks out of the code span, and `errorType` was left on the old escaping, so a URL there still autolinks. Both are NITs because the sender needs the integration's signing secret. No regressions were found, and the working tree has no content changes.

Watch for: payload values with `\|` escape the inline code span and autolink again (**confirmed**, rendered). `errorType` URLs still autolink (**confirmed**, rendered).

**Verdict**: APPROVED (0 HIGH, 0 MEDIUM, 2 NIT)

### High-level view

The keep-alive fix covers all five routes with one change per file. `withBodyLimit` wraps every `/api/mcp` export. `handleWebhook` is the single entry point for the generic, Sentry, SNS and AWS-logs routes, and it has one overflow return. `readBodyLimited` still cancels at the limit, so the SEC-9 memory bound holds. The `Content-Length` 413 now closes the connection too, which costs the client one reconnect. Only the generic webhook was exercised live (6/6 runs). The other three webhook routes are covered by the shared code path, not by a run.

Backtick escaping in `codeCell` holds. The fence is one backtick longer than the longest run in the value, and the value is padded when it starts or ends with a backtick. The gap is backslashes. A `\` placed before the escaped `\|` turns the pipe back into a cell separator.

`git status` lists `next.config.ts` and `src/server/mcp/body-limit.ts` as modified, but `git diff HEAD` is empty and both files hash to the `HEAD` blobs (`c085342`, `e169db6`). The `M` is a stale index stat under `core.autocrlf=true`, and `git update-index --refresh` clears it. `next.config.ts` did not change in `423257a..HEAD`. Its last commit is `4164878`, the round 1 security headers.

<details>
<summary>Issues (2)</summary>

1. **[NIT] `\|` in a payload value escapes the inline code span**: `src/server/ingestion/describe.ts:25`. A backslash before `|` becomes `\\|`. The GFM table parser reads that as an escaped backslash followed by a real cell separator, so the code span loses its closing fence, the text before the pipe renders as Markdown with autolinks, and the rest of the value is dropped. Neutralize backslashes that precede `|` (for example, replace `|` with a lookalike, or break the `\` run before `\|`), and add a `describe.test.ts` case such as `https://evil.example/a\|x`.
2. **[NIT] `errorType` still autolinks**: `src/server/ingestion/describe.ts:73-74`. `errorType` comes from the signed payload, just like environment/release/service, but it stays on `cell()`, which does not escape `:` or `www.`. A value of `https://evil.example/login` renders as a clickable link. Route it through `payload()` too.

</details>

<details>
<summary>Details</summary>

#### Backslash-pipe breakout in `codeCell`

`codeCell` escapes `|` as `\|` but leaves backslashes alone, because backslashes are literal inside a code span. The GFM table tokenizer runs before inline parsing, and there `\\` is an escape pair. So when the value has a backslash right before a pipe, the pipe becomes a real separator. A throwaway render through the app's `Markdown` component (deleted after the run) showed this:

```
environment = "https://evil.example/a\|x"
markdown:  | Environment | `https://evil.example/a\\|x` |
html:      <td>`<a href="https://evil.example/a%5C%5C" ...>https://evil.example/a\\</a></td>
```

The extra cell is dropped because the header has two columns. That limits the breakout: an `![img](…)` placed after the pipe did not render in the same check. What survives is the text before the pipe, which renders as Markdown with autolinks. That is the behavior round 2 NIT #2 asked to remove (**confirmed**). The `describe.test.ts` pipe case uses `a|b` without a backslash, so it does not cover this.

#### `errorType` left on the round 1 escaping

The round 2 finding named environment, release and service, and the fix covers exactly those three. `errorType` is the fourth payload value in the table (round 1 listed it). It still goes through `cell()`, and a URL in it rendered as `<a href="https://evil.example/login" …>` in the same probe (**confirmed**). `rehype-sanitize` and `rel="noopener noreferrer nofollow"` limit this to a phishing link.

</details>
