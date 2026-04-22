-- Structured per-item rows for case requests
CREATE TABLE public.case_request_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_request_id uuid NOT NULL REFERENCES public.case_requests(id) ON DELETE CASCADE,
  preset_id uuid REFERENCES public.presets(id) ON DELETE SET NULL,
  item_code text,
  item_name text NOT NULL,
  qty numeric NOT NULL DEFAULT 1,
  unit text,
  rate numeric NOT NULL DEFAULT 0,
  arch_scope text,
  tooth_selection jsonb NOT NULL DEFAULT '[]'::jsonb,
  parameters jsonb NOT NULL DEFAULT '{}'::jsonb,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  sort_order int NOT NULL DEFAULT 0,
  linked_phase_id uuid,
  linked_invoice_id uuid,
  linked_invoice_line_idx int,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_case_request_items_case ON public.case_request_items(case_request_id);
CREATE INDEX idx_case_request_items_preset ON public.case_request_items(preset_id);
CREATE INDEX idx_case_request_items_phase ON public.case_request_items(linked_phase_id);
CREATE INDEX idx_case_request_items_invoice ON public.case_request_items(linked_invoice_id);

ALTER TABLE public.case_request_items ENABLE ROW LEVEL SECURITY;

-- Mirror case_requests access model
CREATE POLICY "Admins manage case_request_items"
  ON public.case_request_items
  FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'::text))
  WITH CHECK (has_role(auth.uid(), 'admin'::text));

CREATE POLICY "Owners read case_request_items"
  ON public.case_request_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.case_requests cr
      WHERE cr.id = case_request_items.case_request_id
        AND (cr.user_id = auth.uid()
             OR has_role(auth.uid(), 'admin'::text)
             OR has_role(auth.uid(), 'customer_agent'::text)
             OR has_role(auth.uid(), 'sales'::text)
             OR has_role(auth.uid(), 'coordinator'::text))
    )
  );

CREATE POLICY "Owners write case_request_items"
  ON public.case_request_items
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.case_requests cr
      WHERE cr.id = case_request_items.case_request_id
        AND (cr.user_id = auth.uid() OR has_role(auth.uid(), 'admin'::text))
    )
  );

CREATE POLICY "Owners update case_request_items"
  ON public.case_request_items
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.case_requests cr
      WHERE cr.id = case_request_items.case_request_id
        AND (cr.user_id = auth.uid() OR has_role(auth.uid(), 'admin'::text))
    )
  );

CREATE POLICY "Owners delete case_request_items"
  ON public.case_request_items
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.case_requests cr
      WHERE cr.id = case_request_items.case_request_id
        AND (cr.user_id = auth.uid() OR has_role(auth.uid(), 'admin'::text))
    )
  );

-- updated_at trigger
CREATE TRIGGER trg_case_request_items_updated
  BEFORE UPDATE ON public.case_request_items
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Backlink columns on phases / invoices
ALTER TABLE public.phases
  ADD COLUMN IF NOT EXISTS case_request_item_id uuid;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS case_request_item_id uuid;

CREATE INDEX IF NOT EXISTS idx_phases_case_request_item ON public.phases(case_request_item_id);
CREATE INDEX IF NOT EXISTS idx_invoices_case_request_item ON public.invoices(case_request_item_id);

-- Realtime
ALTER TABLE public.case_request_items REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE public.case_request_items;