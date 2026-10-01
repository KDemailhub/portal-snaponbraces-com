select public.access_parity_take('before: clinic owners approve clinic purchases');

create or replace function public.can_approve_purchase_for(_user uuid, _org uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.can_approve_purchase(_user)
      or (_org is not null and coalesce(public.org_lead_of(_user, _org), false));
$$;
revoke execute on function public.can_approve_purchase_for(uuid, uuid) from public, anon;
grant execute on function public.can_approve_purchase_for(uuid, uuid) to authenticated;

drop policy purchase_requests_select on public.purchase_requests;
create policy purchase_requests_select on public.purchase_requests for select to authenticated
using (requested_by = auth.uid() or public.can_approve_purchase_for(auth.uid(), org_id));

drop policy purchase_requests_update_approver on public.purchase_requests;
create policy purchase_requests_update_approver on public.purchase_requests for update to authenticated
using (public.can_approve_purchase_for(auth.uid(), org_id))
with check (public.can_approve_purchase_for(auth.uid(), org_id));

create or replace function public.purchase_request_guard()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status IN ('approved','rejected','changes_requested') THEN
      IF NOT public.can_approve_purchase_for(auth.uid(), NEW.org_id) THEN
        RAISE EXCEPTION 'Only a head of department, clinic owner or admin can decide a purchase request';
      END IF;
      IF OLD.status <> 'pending_approval' THEN
        RAISE EXCEPTION 'Only a request awaiting approval can be decided (current: %)', OLD.status;
      END IF;
      NEW.decided_by := auth.uid();
      NEW.decided_at := now();
    END IF;
    IF NEW.status = 'pending_approval' AND OLD.status IN ('draft','changes_requested') THEN
      NEW.submitted_at := now();
    END IF;
    IF NEW.status = 'ordered' THEN
      IF OLD.status <> 'approved' THEN
        RAISE EXCEPTION 'A purchase must be approved before it is ordered';
      END IF;
      NEW.ordered_by := auth.uid();
      NEW.ordered_at := now();
    END IF;
    IF NEW.status = 'received' THEN
      IF OLD.status NOT IN ('approved','ordered') THEN
        RAISE EXCEPTION 'Only an approved or ordered purchase can be received';
      END IF;
      NEW.received_by := auth.uid();
      NEW.received_at := now();
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

create or replace function public.receive_purchase_request(_request_id uuid, _notes text default null)
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
DECLARE
  r public.purchase_requests;
  l record;
  applied int := 0;
BEGIN
  SELECT * INTO r FROM public.purchase_requests WHERE id = _request_id;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Purchase request not found'; END IF;
  IF NOT (r.requested_by = auth.uid() OR public.can_approve_purchase_for(auth.uid(), r.org_id)
          OR public.has_permission(auth.uid(), 'inventory', 'edit')) THEN
    RAISE EXCEPTION 'Not allowed to receive this purchase';
  END IF;
  IF r.status NOT IN ('approved','ordered') THEN
    RAISE EXCEPTION 'Only an approved or ordered purchase can be received';
  END IF;
  FOR l IN SELECT * FROM public.purchase_request_lines WHERE request_id = _request_id LOOP
    IF l.item_id IS NOT NULL THEN
      UPDATE public.inventory_items SET current_stock = COALESCE(current_stock, 0) + l.qty WHERE id = l.item_id;
      INSERT INTO public.inventory_transactions (item_id, qty, transaction_type, notes, created_by)
      VALUES (l.item_id, l.qty, 'restock',
              COALESCE(_notes, 'Purchase request ' || COALESCE(r.request_no, left(r.id::text, 8))), auth.uid());
      applied := applied + 1;
    END IF;
  END LOOP;
  UPDATE public.purchase_requests SET status = 'received', decision_note = COALESCE(_notes, decision_note) WHERE id = _request_id;
  RETURN jsonb_build_object('ok', true, 'lines_stocked', applied);
END;
$function$;

select public.access_parity_take('after: clinic owners approve clinic purchases');