-- design §3, §4: extensions, the private helper schema, and every domain enum.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;
create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create schema if not exists private;

-- Ascending, so `role >= 'member'` works.
create type public.org_role as enum ('viewer', 'member', 'admin', 'owner');
create type public.ticket_type as enum ('bug', 'task', 'story', 'epic');
-- Ascending, used for sorting.
create type public.ticket_priority as enum ('lowest', 'low', 'medium', 'high', 'highest');
create type public.ticket_source as enum (
  'manual', 'mcp', 'sentry', 'cloudwatch_alarm', 'cloudwatch_logs', 'webhook'
);
create type public.status_category as enum ('todo', 'in_progress', 'done');
-- Absence of a principal means `system`.
create type public.principal_kind as enum ('user', 'api_token', 'integration');
create type public.integration_type as enum (
  'sentry', 'cloudwatch_sns', 'cloudwatch_logs', 'generic_webhook'
);
create type public.delivery_status as enum ('pending', 'processed', 'failed', 'ignored');
-- Ascending.
create type public.error_level as enum ('debug', 'info', 'warning', 'error', 'fatal');
create type public.enrichment_status as enum ('not_needed', 'pending', 'done', 'failed');
create type public.comment_kind as enum ('user', 'system');
create type public.workflow_mode as enum ('free', 'restricted');
create type public.activity_kind as enum (
  'ticket_created',
  'field_changed',
  'label_added',
  'label_removed',
  'comment_added',
  'comment_edited',
  'comment_deleted',
  'attachment_added',
  'attachment_removed',
  'ticket_deleted',
  'error_linked',
  'error_regressed',
  'external_signal'
);
