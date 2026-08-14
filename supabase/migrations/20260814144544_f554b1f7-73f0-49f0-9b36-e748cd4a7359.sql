CREATE TABLE IF NOT EXISTS public.lock_backfill_proof (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  taken_at timestamptz NOT NULL DEFAULT now(),
  result jsonb NOT NULL
);
GRANT SELECT ON public.lock_backfill_proof TO authenticated;
GRANT ALL ON public.lock_backfill_proof TO service_role;
ALTER TABLE public.lock_backfill_proof ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read lock backfill proof" ON public.lock_backfill_proof
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

DO $$
DECLARE
  _admin uuid;
  inv public.invoices;
  res jsonb;
  outcome jsonb;
BEGIN
  SELECT user_id INTO _admin FROM public.user_roles WHERE role = 'admin' LIMIT 1;

  SELECT i.* INTO inv
  FROM public.invoices i
  JOIN public.invoice_lock_backfill b ON b.invoice_id = i.id AND b.batch = 'item1c'
  WHERE i.is_locked = true AND i.is_deleted = false AND coalesce(i.amount_usd,0) > 5
  ORDER BY i.amount_usd ASC
  LIMIT 1;

  BEGIN
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', _admin::text, 'role', 'authenticated')::text, true);

    res := public.issue_credit_note(inv.id, 1.00, 'item 1c proof — rolled back, not a real correction');

    outcome := jsonb_build_object(
      'pass', (res ->> 'credit_note_number') IS NOT NULL,
      'target_invoice', inv.invoice_number,
      'target_amount', inv.amount_usd,
      'target_was_locked', inv.is_locked,
      'credit_note_number', res ->> 'credit_note_number',
      'invoice_status_after', res ->> 'invoice_status',
      'invoice_balance_after', res ->> 'invoice_balance_due',
      'rolled_back', true
    );

    -- Force a rollback of this subtransaction so the proof leaves no trace.
    RAISE EXCEPTION 'ROLLBACK_PROOF';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_PROOF' THEN
      outcome := jsonb_build_object('pass', false, 'target_invoice', inv.invoice_number, 'error', SQLERRM);
    END IF;
  END;

  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO public.lock_backfill_proof (result) VALUES (coalesce(outcome, jsonb_build_object('pass', false, 'error', 'no outcome')));
END $$;