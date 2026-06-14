-- Audit pass 5: extend realtime publication so multi-user UI signals fire.
-- - expenses: needed by Billing detail (audit 2.1) — co-edited with receipts
-- - presets:  needed by AdminCatalogIO live counts when admins add/edit
--             entries from PresetForms or another open admin tab
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname='supabase_realtime' and schemaname='public' and tablename='expenses') then
    execute 'alter publication supabase_realtime add table public.expenses';
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname='supabase_realtime' and schemaname='public' and tablename='presets') then
    execute 'alter publication supabase_realtime add table public.presets';
  end if;
end$$;

-- Ensure full row payloads (UPDATE shows both old & new) so subscribers can
-- match by id without an extra select.
alter table public.expenses replica identity full;
alter table public.presets  replica identity full;
