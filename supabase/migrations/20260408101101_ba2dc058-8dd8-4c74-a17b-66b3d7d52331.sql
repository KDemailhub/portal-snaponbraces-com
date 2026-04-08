
-- Link invoices to production jobs
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS production_job_id uuid;

-- Inventory items table
CREATE TABLE inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text DEFAULT 'material',
  unit text DEFAULT 'pcs',
  current_stock numeric DEFAULT 0,
  min_stock numeric DEFAULT 0,
  cost_per_unit numeric DEFAULT 0,
  supplier text,
  notes text,
  is_deleted boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);

-- Inventory transactions table
CREATE TABLE inventory_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  job_id uuid REFERENCES production_jobs(id) ON DELETE SET NULL,
  qty numeric NOT NULL,
  transaction_type text NOT NULL DEFAULT 'use',
  notes text,
  created_by uuid,
  created_at timestamptz DEFAULT now()
);

-- RLS
ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage inventory" ON inventory_items FOR ALL
  TO authenticated USING (has_role(auth.uid(), 'admin'))
  WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE POLICY "Staff read inventory" ON inventory_items FOR SELECT
  TO authenticated USING (
    has_role(auth.uid(), 'production') OR has_role(auth.uid(), 'coordinator')
    OR has_role(auth.uid(), 'dispatch') OR has_role(auth.uid(), 'accounts')
  );

CREATE POLICY "Admins manage transactions" ON inventory_transactions FOR ALL
  TO authenticated USING (has_role(auth.uid(), 'admin'))
  WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE POLICY "Production staff can insert transactions" ON inventory_transactions FOR INSERT
  TO authenticated WITH CHECK (
    has_role(auth.uid(), 'production') OR has_role(auth.uid(), 'coordinator')
  );

CREATE POLICY "Staff read transactions" ON inventory_transactions FOR SELECT
  TO authenticated USING (
    has_role(auth.uid(), 'production') OR has_role(auth.uid(), 'coordinator')
    OR has_role(auth.uid(), 'accounts')
  );

-- Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE inventory_items;
ALTER PUBLICATION supabase_realtime ADD TABLE inventory_transactions;
