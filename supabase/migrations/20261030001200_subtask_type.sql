-- Subtasks (feature: subtasks). The enum value is added in its own migration:
-- a value added by ALTER TYPE cannot be used in the same transaction, and
-- 20261030001300_subtasks.sql uses it.
alter type public.ticket_type add value if not exists 'subtask';
