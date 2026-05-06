
INSERT INTO public.permissions (module, action, resource) VALUES
  ('inventory','view',NULL),('inventory','create',NULL),('inventory','edit',NULL),
  ('inventory','delete',NULL),('inventory','export',NULL),('inventory','administer',NULL),
  ('inventory','view','vendor_cost'),('inventory','view','lot_audit'),
  ('knowledge','view',NULL),('knowledge','create',NULL),('knowledge','edit',NULL),
  ('knowledge','delete',NULL),('knowledge','administer',NULL),
  ('vendor','view',NULL),('vendor','create',NULL),('vendor','edit',NULL),
  ('vendor','approve',NULL),('vendor','delete',NULL),('vendor','export',NULL),
  ('analytics','view',NULL),('analytics','export',NULL),
  ('appointments','view',NULL),('appointments','create',NULL),('appointments','edit',NULL),
  ('appointments','delete',NULL),('appointments','export',NULL),
  ('tools','view',NULL),('tools','administer',NULL),
  ('critical_transitions','view',NULL),('critical_transitions','export',NULL),
  ('invoicing','approve','refund'),
  ('invoicing','edit','credit_note'),
  ('production','edit','outsource'),
  ('production','edit','lot'),
  ('clinical','edit','procedures'),
  ('clinical','edit','notes'),
  ('clinical','edit','findings')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.custom_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  label text NOT NULL,
  base_role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
ALTER TABLE public.custom_roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage custom roles" ON public.custom_roles;
CREATE POLICY "Admins manage custom roles" ON public.custom_roles
  FOR ALL USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));
DROP POLICY IF EXISTS "Authenticated read custom roles" ON public.custom_roles;
CREATE POLICY "Authenticated read custom roles" ON public.custom_roles
  FOR SELECT USING (auth.role() = 'authenticated');

DO $$
DECLARE
  r record;
  pid uuid;
BEGIN
  FOR r IN (
    SELECT * FROM (VALUES
      ('accounts','inventory','view',NULL::text),
      ('accounts','inventory','export',NULL),
      ('accounts','inventory','view','vendor_cost'),
      ('accounts','vendor','view',NULL),
      ('accounts','vendor','export',NULL),
      ('accounts','analytics','view',NULL),
      ('accounts','analytics','export',NULL),
      ('accounts','critical_transitions','view',NULL),
      ('accounts','tools','view',NULL),
      ('coordinator','inventory','view',NULL),
      ('coordinator','inventory','create',NULL),
      ('coordinator','inventory','edit',NULL),
      ('coordinator','vendor','view',NULL),
      ('coordinator','vendor','edit',NULL),
      ('coordinator','analytics','view',NULL),
      ('coordinator','appointments','view',NULL),
      ('coordinator','appointments','create',NULL),
      ('coordinator','appointments','edit',NULL),
      ('coordinator','knowledge','view',NULL),
      ('coordinator','tools','view',NULL),
      ('coordinator','critical_transitions','view',NULL),
      ('doctor','knowledge','view',NULL),
      ('doctor','appointments','view',NULL),
      ('doctor','appointments','create',NULL),
      ('doctor','appointments','edit',NULL),
      ('doctor','tools','view',NULL),
      ('receptionist','appointments','view',NULL),
      ('receptionist','appointments','create',NULL),
      ('receptionist','appointments','edit',NULL),
      ('receptionist','appointments','delete',NULL),
      ('receptionist','knowledge','view',NULL),
      ('receptionist','tools','view',NULL),
      ('production','inventory','view',NULL),
      ('production','inventory','create',NULL),
      ('production','inventory','edit',NULL),
      ('production','vendor','view',NULL),
      ('production','vendor','edit',NULL),
      ('production','knowledge','view',NULL),
      ('production','tools','view',NULL),
      ('designer','inventory','view',NULL),
      ('designer','vendor','view',NULL),
      ('designer','knowledge','view',NULL),
      ('designer','tools','view',NULL),
      ('dispatch','inventory','view',NULL),
      ('dispatch','inventory','edit',NULL),
      ('dispatch','vendor','view',NULL),
      ('dispatch','tools','view',NULL),
      ('customer_agent','knowledge','view',NULL),
      ('customer_agent','tools','view',NULL),
      ('customer_agent','appointments','view',NULL),
      ('sales','vendor','view',NULL),
      ('sales','analytics','view',NULL),
      ('sales','tools','view',NULL)
    ) AS t(role, module, action, resource)
  )
  LOOP
    SELECT id INTO pid FROM public.permissions
      WHERE module = r.module AND action = r.action
        AND resource IS NOT DISTINCT FROM r.resource
      LIMIT 1;
    IF pid IS NOT NULL THEN
      INSERT INTO public.role_permissions (role, permission_id)
        VALUES (r.role, pid)
        ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
END $$;
