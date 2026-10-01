select public.access_parity_take('before: Kartik and Vasudha become doctors + clinic owners');

create or replace function public.purchase_request_approvers(_request uuid)
returns setof uuid language sql stable security definer set search_path to 'public' as $$
  select distinct eu.user_id
    from public.purchase_requests r
    join public.entity_users eu on eu.org_id = r.org_id and eu.removed_at is null
   where r.id = _request
     and (r.requested_by = auth.uid() or public.can_approve_purchase_for(auth.uid(), r.org_id))
     and coalesce(public.org_lead_of(eu.user_id, r.org_id), false);
$$;
revoke execute on function public.purchase_request_approvers(uuid) from public, anon;
grant execute on function public.purchase_request_approvers(uuid) to authenticated;

update public.user_roles ur set role = 'doctor'
  from public.profiles p
 where p.user_id = ur.user_id
   and p.email in ('drkartik@kdx.8shield.net','drvasudha@kdx.8shield.net')
   and ur.role = 'admin';

select public.access_parity_take('after: Kartik and Vasudha become doctors + clinic owners');