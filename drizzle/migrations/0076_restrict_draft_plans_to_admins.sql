do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'treatment_plans'
      and policyname = 'draft plans admin only'
  ) then
    create policy "draft plans admin only"
      on public.treatment_plans
      as restrictive
      for select
      to authenticated
      using (
        status is distinct from 'draft'
        or public.has_role((select auth.uid()), 'admin'::text)
      );
  end if;
end $$;