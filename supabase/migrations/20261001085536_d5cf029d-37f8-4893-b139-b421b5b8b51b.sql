create or replace function public.purchase_request_stamp_org()
returns trigger language plpgsql security definer set search_path to 'public' as $$
BEGIN
  IF NEW.org_id IS NULL THEN
    SELECT CASE WHEN count(DISTINCT eu.org_id) = 1 THEN min(eu.org_id::text)::uuid END
      INTO NEW.org_id
      FROM public.entity_users eu
     WHERE eu.user_id = COALESCE(NEW.requested_by, auth.uid())
       AND eu.removed_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
revoke execute on function public.purchase_request_stamp_org() from public, anon, authenticated;
create trigger purchase_request_stamp_org before insert on public.purchase_requests
for each row execute function public.purchase_request_stamp_org();