create table public.visual_guides (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  image_path text not null,
  module_tag text not null default 'general',
  visible_roles text[] not null default '{all}',
  sort_order integer not null default 0,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create index visual_guides_module_sort_idx
  on public.visual_guides (module_tag, sort_order)
  where is_deleted = false;

alter table public.visual_guides enable row level security;

create policy "auth read guides"
  on public.visual_guides
  for select
  to authenticated
  using (is_deleted = false);

create policy "admin write guides"
  on public.visual_guides
  for all
  to authenticated
  using (has_role(auth.uid(), 'admin'))
  with check (has_role(auth.uid(), 'admin'));

create trigger trg_visual_guides_updated_at
  before update on public.visual_guides
  for each row execute function public.update_updated_at_column();

drop table if exists public.manual_topics cascade;