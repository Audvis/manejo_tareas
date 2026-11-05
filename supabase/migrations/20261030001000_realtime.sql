-- design §10 Realtime: postgres_changes on tickets. DELETE events carry only the
-- primary key with replica identity default (documented and accepted for MVP).

alter publication supabase_realtime add table public.tickets;
alter table public.tickets replica identity default;
