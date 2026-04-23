create table public.report_presets (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  spec jsonb not null default '{}'::jsonb,
  is_shared boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_report_presets_owner on public.report_presets(owner_id);
create index idx_report_presets_shared on public.report_presets(is_shared) where is_shared = true;

alter table public.report_presets enable row level security;

create policy "report_presets_select"
  on public.report_presets for select
  to authenticated
  using (
    owner_id = auth.uid()
    or is_shared = true
    or public.has_role(auth.uid(), 'admin')
  );

create policy "report_presets_insert"
  on public.report_presets for insert
  to authenticated
  with check (owner_id = auth.uid());

create policy "report_presets_update"
  on public.report_presets for update
  to authenticated
  using (owner_id = auth.uid() or public.has_role(auth.uid(), 'admin'))
  with check (owner_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

create policy "report_presets_delete"
  on public.report_presets for delete
  to authenticated
  using (owner_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

create trigger update_report_presets_updated_at
  before update on public.report_presets
  for each row execute function public.update_updated_at_column();