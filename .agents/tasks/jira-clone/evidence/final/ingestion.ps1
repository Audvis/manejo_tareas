# Final gate item 5: signed fixture POSTs per source against the running dev
# server (started with SNS_SIGNATURE_BYPASS=1). For each source: create,
# repeat twice (dedupe + throttled comment), move to done as owner, repeat
# again (reopen). Run from the repo root.
$ErrorActionPreference = "Continue"
$org = "10000000-0000-4000-8000-000000000001"
$owner = "00000000-0000-4000-8000-000000000001"

function Psql([string]$sql) {
  $sql | docker exec -i supabase_db_manejo_tareas psql -U postgres -q -P pager=off
}
function Send([string]$source, [string]$fixture, [string[]]$extra = @()) {
  Write-Output "> send:test-event $source $fixture $($extra -join ' ')"
  npx tsx scripts/send-test-event.ts $source $fixture @extra 2>&1 | ForEach-Object { "$_" }
}
function State([string]$fp) {
  Psql @"
select left(g.fingerprint, 40) as fingerprint, t.key, t.status_key as status, g.occurrence_count, g.count_at_last_comment,
       (select count(*) from comments c where c.ticket_id = t.id and c.system_kind = 'error_occurrences') as occ_comments,
       (select count(*) from comments c where c.ticket_id = t.id and c.system_kind = 'error_regressed') as regressed_comments
  from error_groups g join ticket_cards t on t.id = g.ticket_id
 where g.id = (select id from error_groups where integration_id = '$fp' order by created_at desc limit 1);
"@
}
function Done([string]$fp) {
  Write-Output "> move ticket of $fp to done as owner@demo.local (move_ticket RPC, authenticated role)"
  Psql @"
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$owner', 'role', 'authenticated', 'email', 'owner@demo.local')::text, true);
set local role authenticated;
select (public.move_ticket('$org', (select ticket_id from public.error_groups where integration_id = '$fp' order by created_at desc limit 1), 'done', null)).rank as done_rank;
commit;
"@
}
function Cycle([string]$title, [string]$source, [string]$fixture, [string]$fp) {
  Write-Output ""
  Write-Output "===== $title ====="
  Write-Output "-- before"
  Psql "select count(*) as groups_of_integration from error_groups where integration_id = '$fp';"
  Send $source $fixture
  Write-Output "-- after create"
  State $fp
  Send $source $fixture @("--new-event-id")
  Send $source $fixture @("--new-event-id")
  Write-Output "-- after 2 repeats (count +2; one error_occurrences comment, the 2nd repeat is throttled)"
  State $fp
  Send $source $fixture
  Write-Output "-- after resending the identical delivery (idempotent, no change expected)"
  State $fp
  Done $fp
  State $fp
  Send $source $fixture @("--new-event-id")
  Write-Output "-- after repeat on done ticket (reopened to todo, error_regressed comment)"
  State $fp
}

Write-Output "===== SNS SubscriptionConfirmation ====="
Send sns subscription_confirmation
Psql "select delivery_key, status, status_reason from integration_deliveries where integration_id = '30000000-0000-4000-8000-000000000002' order by received_at desc limit 1;"

Write-Output "===== Sentry issue_created (new issue 4630012345, created from the issue resource) ====="
Send sentry issue_created
Psql "select g.fingerprint, t.key, t.status_key, g.occurrence_count from error_groups g join ticket_cards t on t.id = g.ticket_id where g.fingerprint = 'sentry:4630012345';"
Cycle "Sentry event_alert (fixture copy with issue_id 4699990002, a new issue)" sentry ".agents/tasks/jira-clone/evidence/final/fixtures/sentry_event_alert_new_issue.json" "30000000-0000-4000-8000-000000000001"
Cycle "SNS CloudWatch alarm (orders-latency-p99)" sns alarm_notification_alarm "30000000-0000-4000-8000-000000000002"
Cycle "CloudWatch Logs forwarder (node_multiline)" logs node_multiline "30000000-0000-4000-8000-000000000003"
Cycle "Generic webhook (minimal)" generic minimal "30000000-0000-4000-8000-000000000004"

Write-Output ""
Write-Output "===== deliveries summary ====="
Psql "select i.type, d.status, count(*) from integration_deliveries d join integrations i on i.id = d.integration_id group by 1, 2 order by 1, 2;"
