# Subtasks as full tickets with DB-enforced hierarchy, hidden-by-default board toggle and close warning

Review of `c4aa103..HEAD` (feature commits 4175a08, 28914f1, edcdae1, c7f535c, 80362fc, b68edde), 2026-11-13.

The change adds `subtask` as a fifth ticket type and enforces the hierarchy epic -> bug/task/story -> subtask in `private.validate_ticket`. A new BEFORE DELETE trigger deletes a parent's subtasks with it, and `ticket_cards` gains `parent_key`. The board and the list hide subtasks unless `?subtasks=1` (or `type=subtask` in the list) is set. Cards show the parent key, and the ticket detail gets a subtasks section with progress, an inline "add subtask" form, a two-level breadcrumb and a new Status field. Closing a bug/task/story with open subtasks is never blocked: the `moveTicket` action and MCP `transition_ticket` return `openSubtasks`, and the board drag and the detail Status field turn it into a warning toast. All three user decisions (1 A, 2 hidden until the filter is on, 3 A) are implemented as specified, and the new migrations do not touch applied ones.

Watch for: the parent-type checks read the parent row without a lock, so a concurrent "make it an epic" and "add a subtask" can both commit (likely). The close warning fires on every move that ends in a done status, including reordering inside the Done column (confirmed). The parent picker only loads the 300 most recent bug/task/story tickets, so an older parent shows as "Choose the parent ticket" on the subtask's detail (confirmed).

Findings: 0 HIGH, 3 MEDIUM, 6 NIT (JSON verdict CHANGES_REQUESTED).

**Verdict**: NEEDS_CHANGES

## High-level view

All hierarchy rules live in one trigger, `validate_ticket`, which `20261030001300_subtasks.sql` replaces with a copy of the 20261030000300 version plus the new subtask rules. The enum value is added in its own migration because Postgres cannot use a new enum value in the same transaction. Project and organization are immutable on tickets, so "moving a parent to another project" cannot happen. The one gap is concurrency. The parent's type is read without a row lock, and the FK check's KEY SHARE lock does not conflict with a type update, so the `has_subtasks` and `invalid_subtask_parent` checks can each miss the other transaction's write.

Cascade delete is a BEFORE DELETE trigger that removes subtasks before the FK `SET NULL` reaches them, and each subtask writes its own `ticket_deleted` activity row. It skips org and project cascades, and `validate_ticket` has a narrow exemption so the FK set-null during an org cascade does not trip `subtask_requires_parent`. The server action now cleans the storage prefixes of the subtasks too. It still does so before the DB delete, as it did for the parent.

Subtasks are hidden in both views by default. The board filters them in its server query, in its realtime `resync`, and in the realtime `upsert` handler. The handler reads the current toggle through the hook's handler ref, so a hidden subtask's INSERT/UPDATE does not leak onto the board. The toggle lives only in the URL (`subtasks=1`), and the board's own links preserve it. In the list, `type=subtask` also shows subtasks, but the checkbox reads only `subtasks=1`, so it stays unchecked while subtasks are listed (confirmed). The projects page's open-ticket count still counts every ticket, so it now includes subtasks that the default board hides (confirmed).

The close warning is computed server-side after the move from the ticket's new status category alone. It is therefore shown once per action and cannot be skipped from either UI path, but it repeats on moves that do not close anything: reordering inside Done, or moving between two done-category statuses. MCP `transition_ticket` has the same behavior. Its output contract (`openSubtasks` always present, `warning` optional) and `get_ticket`'s new `parent`/`subtasks`/`subtaskProgress` fields are additive. `children` keeps its epic-only meaning.

The parent picker merges epics and bug/task/story tickets into one capped list (200 + 300 per project on the board and detail, 500 + 1000 org-wide in the projects-page dialog). Projects past those caps lose older parents from the picker. A subtask whose parent is outside the cap renders as having no parent in the Parent field.

i18n is complete: es and en have identical key sets (checked by script), including the plural `closeWarning` message, the four new error codes and the validation key. The verification evidence covers the rules, the MCP contract and the UI flows convincingly. It does not cover concurrency, the project-delete cascade branch, the realtime gate, or moves within the done column.

<details>
<summary>Issues (9)</summary>

1. **MEDIUM: Unlocked parent read in hierarchy checks** (`supabase/migrations/20261030001300_subtasks.sql:57`, `:78-80`). A subtask insert/re-parent and a parent's type change to epic can both commit, which leaves an epic with a subtask. Add `for share` to the parent lookup in `validate_ticket` and add a two-session pgTAP or script test.
2. **MEDIUM: Close warning repeats on non-closing moves** (`src/server/services/tickets.ts:214-226`, `src/server/actions/tickets.ts:99`, `src/server/mcp/tools/transition_ticket.ts:46`). Reordering a closed parent inside Done, or moving it between done statuses, shows "X was closed with N open subtasks" again. Warn only when the previous status category was not `done`: read it in `resolveMoveTarget` (MCP: from the resolved ref) and pass it to `closeWarning`.
3. **MEDIUM: Parent picker truncation** (`src/server/queries/tickets.ts:212-213`, `:281-282`; `src/components/tickets/ParentPicker.tsx:67`). Only the newest 300 bug/task/story tickets (1000 org-wide on the projects page) are offered. A subtask whose parent is older shows "Choose the parent ticket" on its detail, and older parents cannot be picked. Always include the current `parentId` in the options, and either raise the cap per project or switch the picker to a server-side search.
4. **NIT: Committed move reported as failure** (`src/server/actions/tickets.ts:99`, `src/server/mcp/tools/transition_ticket.ts:46`). If the open-subtasks count query fails, the action returns an error after `move_ticket` committed, and the board reverts the card. Catch the count error, log it and return `openSubtasks: 0`.
5. **NIT: Delete text mentions subtasks for every type** (`messages/en.json:416`, `messages/es.json:416`). Epics (whose children are kept) and subtasks get "Its subtasks ... will be deleted." Use a separate description for bug/task/story and keep the old one for epics and subtasks.
6. **NIT: Subtask storage cleanup ordering** (`src/server/actions/tickets.ts:181-216`). Prefixes are removed before the DB delete, one sequential list/remove pair per subtask, and a subtask created between the lookup and the delete keeps its storage objects. Run the cleanup after a successful delete (or in parallel) and accept or document the orphan window.
7. **NIT: List toggle state disagrees with the type filter** (`src/components/tickets/ShowSubtasksToggle.tsx:15`). With `type=subtask` the list shows subtasks while "Show subtasks" stays unchecked. Derive `checked` from `showSubtasks()` or disable the checkbox when the type filter includes subtask.
8. **NIT: Project open-ticket count includes subtasks** (`src/server/queries/projects.ts:65-69`, unchanged query whose meaning changed). The projects page count no longer matches the default board. Exclude subtasks or label the count as including them.
9. **NIT: Coverage gaps**. Nothing tests concurrent hierarchy writes, the project-delete branch of `delete_subtasks`, the realtime hidden-subtask gate, or a move within the done column. Add pgTAP for the project cascade and unit/UI checks for the other two.

</details>

<details>
<summary>Details</summary>

## Hierarchy rules in `validate_ticket` and the concurrent type-change race

The parent lookup is a plain `select ... into v_parent` (line 57). Under READ COMMITTED (likely):

```
T1: insert subtask S (parent P = story)      T2: update P set type = 'epic'
  validate: reads P.type = story  -> ok         locks P (NO KEY UPDATE)
  FK check: KEY SHARE on P  (compatible)        validate: exists subtask child of P?
  commit                                          -> T1 not committed, none seen -> ok
                                                commit
=> P is an epic with subtask S
```

KEY SHARE (the FK check) and NO KEY UPDATE (a non-key column update) do not conflict, so neither transaction waits. The same race applies to re-parenting a subtask under P. If that epic is later deleted, `delete_subtasks` skips epics, the FK sets S.parent_id to null, and the cascade exemption at line 50 lets the null through, which leaves an orphan subtask. Adding `for share` to the parent lookup closes both directions. If T1 locks first, T2's row lock waits, and T2's `exists` check then runs on a fresh snapshot that sees S. If T2 locks first, T1's `for share` waits and returns the epic version, so T1 raises `invalid_subtask_parent`. The pre-existing `invalid_parent`/`epic_has_children` pair has the same shape, and the same one-word fix covers it.

## Cascade delete, activity and storage cleanup

The `subtask_requires_parent` exemption only applies when the old parent row is gone, which outside a cascade can only happen through the race above. The project-cascade branch of `delete_subtasks` (`not exists projects`) is untested; only the org cascade is.

The `deleteTicket` action now looks up the subtask ids and removes `<org>/<subtask>/` prefixes in a sequential loop, before calling the DB delete. A failed DB delete therefore leaves tickets whose attachments are already gone (the existing behavior for the parent, now extended to N tickets). A subtask created between the lookup and the delete is removed by the trigger, but its storage prefix is never cleaned.

## Close warning on board drag, detail Status field and MCP

`closeWarning` returns the open-subtask count whenever the moved ticket's new `status_category` is `done`, and it ignores where the ticket came from (confirmed). Dragging a closed parent to reorder it within Done sends `moveTicket` with the same status key, `move_ticket` returns a done row, and the toast says the ticket "was closed" again. Moving between two done-category statuses, or calling `transition_ticket` on an already-closed ticket, does the same. `resolveMoveTarget` already reads the ticket. Selecting its `status_category` there and warning only on a not-done to done transition fixes all paths.

The count runs after `move_ticket` has committed. If it throws, `withAction` returns an error, the board's `move()` drops the optimistic overlay, and the card snaps back to its old column. The realtime UPDATE that arrived during the pending window was ignored, so the card stays there until the next event or refresh. MCP callers likewise see an error for a transition that succeeded.

## Parent picker caps

`listParentOptions` fetches 200 epics and 300 bug/task/story tickets by `number desc`. `listParentOptionsByProject` fetches 500 and 1000 across all active projects in one query, so a single busy project can crowd the others out. `ParentPicker` resolves the displayed value with `options.find`, so a subtask whose parent is not among the newest 300 shows the placeholder "Choose the parent ticket" in the Parent field, even though the breadcrumb shows the real parent. That parent cannot be re-picked, and older tickets cannot be chosen as parents from the create dialog. The inline "add subtask" form on the parent's detail is unaffected. The board page also now ships up to 500 options on every render for writers, instead of up to 200.

## Test coverage

The pgTAP file, the UI script (11 checks) and the MCP walkthrough (20 checks plus the 55/55 smoke) back every user decision with DB-level confirmation. Not tested: concurrent hierarchy writes, the project-delete cascade branch, storage cleanup of subtask attachments, the realtime hidden-subtask gate, and a move within or between done statuses (which would have exposed the repeated warning).

</details>

<details>
<summary>File map</summary>

- `supabase/migrations/20261030001200_subtask_type.sql`: adds the `subtask` enum value.
- `supabase/migrations/20261030001300_subtasks.sql`: replaces `validate_ticket` with the subtask rules, adds the `delete_subtasks` trigger, `ticket_cards.parent_key` and the open-subtasks index.
- `supabase/seed.sql`: two subtasks of OPS-10.
- `supabase/tests/006_subtasks.test.sql`: pgTAP for rules, codes, cascade.
- `src/lib/domain/subtasks.ts` (+ test): hierarchy helpers, warning and toggle logic.
- `src/lib/domain/{enums,schemas,codes}.ts`, `src/server/db/errors.ts`, `src/lib/supabase/database.types.ts`: type, refine, error codes, regenerated types.
- `src/lib/board/cards.ts`, `src/server/queries/board.ts`, `src/app/.../board/page.tsx`, `src/components/board/Board.tsx`: subtask filter, parent key, realtime gate, drag warning.
- `src/server/queries/list.ts`, `src/components/list/FiltersBar.tsx`, `src/components/tickets/ShowSubtasksToggle.tsx`: list default and toggle.
- `src/server/queries/{tickets,ticket-detail}.ts`: parent options, parent epic, subtasks as children, statuses.
- `src/components/tickets/{TicketDetail,TicketFields,AddSubtaskForm,ParentPicker,CreateTicketDialog,TicketCard,TicketTypeIcon}.tsx`: subtasks section, Status field, parent picker (replaces `EpicPicker.tsx`), card parent key, icon.
- `src/server/actions/tickets.ts`, `src/server/services/tickets.ts`: `openSubtasks` on move, subtask storage cleanup on delete.
- `src/server/mcp/tools/{create,update,get,search,transition}_ticket.ts`: descriptions, `parent`/`subtasks`/`openSubtasks` outputs.
- `src/app/.../projects/page.tsx`, `.../settings/page.tsx`: renamed parent options.
- `messages/{en,es}.json`: subtask strings, error codes, delete text.
- `README.md`, `.agents/tasks/jira-clone/verification.md`, `evidence/subtasks/*`: docs and evidence.

Full diff: `git -C c:\Users\USER\Documents\Madad_Solutions\Repositorios\manejo_tareas diff c4aa103..HEAD`

</details>

## Responses

All 9 findings are fixed. Evidence: `verification.md`, section "Feature: subtasks - review fixes", and `evidence/subtasks-review/`.

1. **MEDIUM, unlocked parent read: fixed** (`08aaf71`, test `4815318`). The new migration `20261030001400_hierarchy_locks.sql` replaces `validate_ticket`. The parent lookup now takes `FOR SHARE`, which conflicts with the row lock of any UPDATE of the parent, so each side of the race waits for the other. The two type-change checks (`epic_has_children`, `has_subtasks`) now run as one children query. They rely on the UPDATE's own row lock on the parent, which every child insert or re-parent must wait for. The guarantee assumes READ COMMITTED (the PostgREST/RPC default); this is documented in the migration. Applied migrations were not edited. `npm run check:hierarchy-race` runs 6 two-session scenarios (insert, re-parent and the epic/child pair, each in both orders). Before the migration all 6 committed an invalid row. After it, all 6 wait on the lock and fail with the expected code.
2. **MEDIUM, close warning on non-closing moves: fixed** (`566a1e8`). `closesTicket(previous, next)` is true only for not-done -> done. `resolveMoveTarget` returns the ticket's current `status_category`, and MCP `resolveTicket` reads it from the resolved ref. `closeWarning` takes the previous category, so the board drag, the detail Status field (both use `moveTicket`) and MCP `transition_ticket` apply the same rule. The MCP `openSubtasks` description was updated. UI: a reorder within Done changed the rank without a toast. MCP: done -> done returned `openSubtasks: 0` and no warning.
3. **MEDIUM, parent picker truncation: fixed** (`100bf7a`, `cfb6482`). `listParentOptions` always adds the current `parentId` when it is not among the newest 200/300. The subtask picker now searches the server: the new `searchParentOptions` action is debounced by 250 ms and limited to bug/task/story of the project (minus the ticket itself). It ranks an exact key first, then full-text matches newest first, 20 at most. With 320 newer tasks, OPS-13 still showed parent OPS-10, and a search found and saved old OPS-3. The epic picker keeps its preloaded list.
4. **NIT, committed move reported as failure: fixed** (`566a1e8`). `closeWarning` catches a failed count, logs `tickets.close_warning.count_failed` at error level, and returns 0. Both the action and MCP use it.
5. **NIT, delete text: fixed** (`801d21f`). The new key `tickets.delete.descriptionWithSubtasks` (es and en) is used for bug/task/story. `description` is back to the text without subtasks, for epics and subtasks.
6. **NIT, storage cleanup ordering: fixed** (`ef4b112`). The ticket and subtask prefixes are removed after a successful DB delete, in parallel (`Promise.all`). A failed delete leaves the files in place. The doc comment records the remaining orphan window: files of a subtask created between the lookup and the delete stay in storage, and failed cleanups are only logged. The admin storage delete policy does not depend on the ticket row, so a cleanup after the delete still works.
7. **NIT, list toggle vs type filter: fixed** (`8961483`). The toggle derives `checked` from `showSubtasks()` and is disabled when the type filter includes subtask.
8. **NIT, projects page open count: fixed** (`d31a04c`). `countOpenTickets` excludes subtasks, matching the default board.
9. **NIT, coverage gaps: closed** (`4815318`, `2be8be4`, `566a1e8`, `08aaf71`). The new tests are a pgTAP project-delete cascade with subtasks, unit tests for the extracted realtime `upsertCard` (a hidden subtask's insert/update leaves the board unchanged), domain tests for done -> done, and the concurrency script. The UI script checks the reorder within Done.

## Round 2: confirmation of the review fixes

Review of `08aaf71^..145b328` (11 fix commits plus the docs commit), 2026-11-13. Evidence judged from `verification.md` ("Feature: subtasks - review fixes") and `evidence/subtasks-review/`; suites not re-run.

All 3 MEDIUM and all 6 NIT findings from round 1 are fixed. The hierarchy race is closed by a new migration that adds `for share` to the parent lookup in `validate_ticket`. The race script fails 6/6 without it and passes 6/6 with it, and session 2 is shown waiting on a lock. The close warning now depends on the previous status category on all three paths. The subtask parent picker searches the server, scoped to the org, the project and bug/task/story, and the detail always offers the current parent. One new NIT: a failed parent search shows "No results" instead of an error.

Watch for: a failed `searchParentOptions` call looks the same as an empty result in the picker (confirmed, minor).

Findings: 0 HIGH, 0 MEDIUM, 1 NIT (JSON verdict APPROVED).

**Verdict**: APPROVED

### High-level view (round 2)

`20261030001400_hierarchy_locks.sql` is a new file. No applied migration was edited (the diff's only migration entry is an `A`). Its `validate_ticket` body matches 20261030001300 except for two changes. The parent lookup takes `for share`. The `epic_has_children` and `has_subtasks` checks are merged into one children query that is equivalent to the old pair, because `subtask_type_change` already rejects any type change to or from subtask. The type-change path needs no lock of its own, since Postgres locks the updated row before the BEFORE trigger runs. `for share` conflicts with that `NO KEY UPDATE` lock, so each ordering of the race now serializes. The trigger statements run under READ COMMITTED, so each one sees the other session's commit.

The race test is meaningful. It uses two real psql sessions, and it requires `wait_event_type = 'Lock'` for session 2 plus the expected error code and zero invalid rows. Before the fix, all 6 scenarios report `wait=Client`, `committed` and one invalid row. After it, all 6 report `wait=Lock` and the expected rule. That covers insert, re-parent and epic/child, each in both orders.

The lock adds no deadlock cycle in the app's write paths. A child write holds only the shared lock on its parent and its own row, and nothing in `create_ticket`, `update_ticket` or the activity triggers then updates the parent in the same transaction. Two child inserts under the same parent share the lock without blocking each other. A delete of the parent waits on the child and then removes it through `delete_subtasks`. A delete that commits first makes the child's lookup fail with `invalid_subtask_parent`. Ingestion creates parentless bugs, so it never takes the shared lock. The remaining cost is that a parent's own update (title, move, rank rebalance) briefly waits behind an in-flight child insert.

`closesTicket(previous, next)` is used by `closeWarning`. The board drag and the detail Status field get `previous` from `resolveMoveTarget` (which now selects `status_category`), and MCP gets it from `resolveTicket`'s new `status_category` column. The UI evidence shows one toast on a close, none on a reorder within Hecho, none on reopen, and one on re-close. The MCP evidence shows the same for todo->done, done->done, done->in_progress and in_progress->done. The count failure now logs `tickets.close_warning.count_failed` and returns 0, so a committed move is never reported as failed.

`searchSubtaskParents` filters on `organization_id`, `project_id` and `type in (bug, task, story)`, and RLS scopes the read for the calling user. Input is limited to 1-100 characters by `searchParentsSchema`. It reaches the DB only as an exact `eq("key", …)` after `TICKET_KEY_REGEX`, or as a tsquery from `toPrefixTsQuery`, which keeps only `[a-z0-9]` words. That path has no `ilike` and no hand-built filter string, so neither wildcards nor PostgREST filter injection apply. An exact key ranks first, then up to 20 full-text matches, newest first. `listParentOptions` adds the current parent when it falls outside the newest 200/300, and the UI evidence confirms this with 324 newer tickets.

The NITs are fixed as described in the Responses: the separate delete text, storage cleanup after the delete in parallel (the storage delete and select policies depend only on the path's org, so cleanup after the row is gone still works), the toggle derived from `showSubtasks()` and locked under `type=subtask`, the open count excluding subtasks, and the new pgTAP, unit, script and UI coverage.

<details>
<summary>Issues (1)</summary>

1. **NIT: Parent search failure shown as "No results"** (`src/components/tickets/ParentPicker.tsx`, `useParentSearch`: `result.ok ? result.data : []`). A server error during the search renders "Sin resultados / No results", which reads as "no such parent". Show an error string (or a toast) when `result.ok` is false.

</details>

<details>
<summary>Details (round 2)</summary>

#### Lock placement in `validate_ticket`

```
child write (INSERT / parent_id change)      parent type change (UPDATE P)
  select … from tickets where id = P           row lock P (NO KEY UPDATE) taken
    for share   <── conflicts ──>              before the BEFORE trigger runs
  check P.type                                 exists(children of P)?  fresh snapshot
```

If the child goes first, the parent UPDATE waits, and its `exists` query sees the committed child: `has_subtasks` / `epic_has_children`. If the type change goes first, the child's `for share` waits and returns the committed epic (or task) version: `invalid_subtask_parent` / `invalid_parent`. The lookup only runs when `parent_id` is set or changed, so ordinary updates of a child do not lock its parent. The guarantee relies on READ COMMITTED, as the migration states. A REPEATABLE READ caller would get a serialization error instead of the rule's error code. No app path uses REPEATABLE READ.

#### Close warning inputs

`previousCategory` is read in a separate statement before `move_ticket`. Two concurrent moves of the same open ticket into Done could therefore both warn. The window is tiny, and the cost is a duplicate toast, so it is not counted as a finding.

#### Test coverage (round 2)

The round 1 gaps are covered by the race script, the pgTAP project cascade, `cards.test.ts` for the realtime gate, the done->done domain tests, and the UI reorder-within-Done check. Not tested: a failing parent search (the NIT above), and a REPEATABLE READ caller of the hierarchy checks (no such caller exists).

</details>

<details>
<summary>File map (round 2)</summary>

- `supabase/migrations/20261030001400_hierarchy_locks.sql`: new `validate_ticket` with `for share` on the parent lookup and the merged children check.
- `scripts/hierarchy-race-check.ts`, `package.json`: two-session race script (`check:hierarchy-race`).
- `supabase/tests/006_subtasks.test.sql`: project-delete cascade with subtasks.
- `src/lib/domain/subtasks.ts` (+ test), `src/server/services/tickets.ts`, `src/server/actions/tickets.ts`, `src/server/mcp/refs.ts`, `src/server/mcp/tools/transition_ticket.ts`: `closesTicket`, previous category, count failure logged, `searchParentOptions`, storage cleanup after the delete.
- `src/server/queries/tickets.ts`, `src/server/queries/ticket-detail.ts`, `src/lib/domain/schemas.ts`: `searchSubtaskParents`, current parent always offered, search schema.
- `src/components/tickets/{ParentPicker,TicketFields,TicketDetail,CreateTicketDialog,ShowSubtasksToggle}.tsx`: server search, delete text by type, toggle state.
- `src/lib/board/cards.ts` (+ test), `src/components/board/Board.tsx`: extracted `upsertCard`.
- `src/server/queries/projects.ts`: open count without subtasks.
- `messages/{en,es}.json`: `tickets.delete.descriptionWithSubtasks`.
- `.agents/tasks/jira-clone/verification.md`, `evidence/subtasks-review/*`: evidence.

Full diff: `git -C c:\Users\USER\Documents\Madad_Solutions\Repositorios\manejo_tareas diff 08aaf71^..145b328`

</details>
