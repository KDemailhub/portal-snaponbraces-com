-- =========================================================================
-- Batch 1: Granular permission system (data-driven RBAC)
-- =========================================================================

-- 1. permissions catalog
CREATE TABLE IF NOT EXISTS public.permissions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module      text NOT NULL,
  action      text NOT NULL,
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (module, action)
);

-- 2. role -> permission defaults
CREATE TABLE IF NOT EXISTS public.role_permissions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role          text NOT NULL,
  permission_id uuid NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  scope         text NOT NULL DEFAULT 'global',  -- 'global'|'own'|'assigned'|'company'
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (role, permission_id)
);

-- 3. per-user overrides (additive grant or explicit deny)
CREATE TABLE IF NOT EXISTS public.user_permission_overrides (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL,
  permission_id uuid NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  granted       boolean NOT NULL,
  scope         text NOT NULL DEFAULT 'global',
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid,
  UNIQUE (user_id, permission_id)
);

CREATE INDEX IF NOT EXISTS idx_role_perm_role        ON public.role_permissions(role);
CREATE INDEX IF NOT EXISTS idx_user_perm_override_u  ON public.user_permission_overrides(user_id);

-- 4. Enable RLS
ALTER TABLE public.permissions               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_permission_overrides ENABLE ROW LEVEL SECURITY;

-- 5. Policies
DROP POLICY IF EXISTS "permissions readable by authenticated" ON public.permissions;
CREATE POLICY "permissions readable by authenticated"
  ON public.permissions FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "permissions admin write" ON public.permissions;
CREATE POLICY "permissions admin write"
  ON public.permissions FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "role_perms readable by authenticated" ON public.role_permissions;
CREATE POLICY "role_perms readable by authenticated"
  ON public.role_permissions FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "role_perms admin write" ON public.role_permissions;
CREATE POLICY "role_perms admin write"
  ON public.role_permissions FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "user_overrides self read" ON public.user_permission_overrides;
CREATE POLICY "user_overrides self read"
  ON public.user_permission_overrides FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "user_overrides admin write" ON public.user_permission_overrides;
CREATE POLICY "user_overrides admin write"
  ON public.user_permission_overrides FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 6. Resolver function
CREATE OR REPLACE FUNCTION public.has_permission(_user uuid, _module text, _action text)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _perm_id uuid;
  _user_role text;
  _override boolean;
BEGIN
  IF _user IS NULL THEN RETURN false; END IF;

  -- Admin always wins
  IF public.has_role(_user, 'admin') THEN RETURN true; END IF;

  SELECT id INTO _perm_id FROM public.permissions
   WHERE module = _module AND action = _action;
  IF _perm_id IS NULL THEN RETURN false; END IF;

  -- Explicit user override (grant or deny) wins over role default
  SELECT granted INTO _override
    FROM public.user_permission_overrides
   WHERE user_id = _user AND permission_id = _perm_id;
  IF _override IS NOT NULL THEN
    RETURN _override;
  END IF;

  -- Fall back to role default
  SELECT role INTO _user_role FROM public.user_roles WHERE user_id = _user LIMIT 1;
  IF _user_role IS NULL THEN _user_role := 'user'; END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.role_permissions
    WHERE role = _user_role AND permission_id = _perm_id
  );
END;
$$;

-- 7. Seed permissions catalog
INSERT INTO public.permissions (module, action) VALUES
  ('clinical','view'),('clinical','create'),('clinical','edit'),('clinical','approve'),('clinical','delete'),('clinical','export'),('clinical','administer'),
  ('design','view'),('design','create'),('design','edit'),('design','approve'),('design','delete'),('design','export'),('design','administer'),
  ('production','view'),('production','create'),('production','edit'),('production','approve'),('production','delete'),('production','export'),('production','administer'),
  ('dispatch','view'),('dispatch','create'),('dispatch','edit'),('dispatch','approve'),('dispatch','delete'),('dispatch','export'),('dispatch','administer'),
  ('invoicing','view'),('invoicing','create'),('invoicing','edit'),('invoicing','approve'),('invoicing','delete'),('invoicing','export'),('invoicing','administer'),
  ('finance','view'),('finance','create'),('finance','edit'),('finance','approve'),('finance','delete'),('finance','export'),('finance','administer'),
  ('crm','view'),('crm','create'),('crm','edit'),('crm','approve'),('crm','delete'),('crm','export'),('crm','administer'),
  ('communications','view'),('communications','create'),('communications','edit'),('communications','approve'),('communications','delete'),('communications','export'),('communications','administer'),
  ('assets','view'),('assets','create'),('assets','edit'),('assets','approve'),('assets','delete'),('assets','export'),('assets','administer'),
  ('kanban','view'),('kanban','create'),('kanban','edit'),('kanban','approve'),('kanban','delete'),('kanban','export'),('kanban','administer'),
  ('audit','view'),('audit','create'),('audit','edit'),('audit','approve'),('audit','delete'),('audit','export'),('audit','administer'),
  ('settings','view'),('settings','create'),('settings','edit'),('settings','approve'),('settings','delete'),('settings','export'),('settings','administer'),
  ('presets','view'),('presets','create'),('presets','edit'),('presets','approve'),('presets','delete'),('presets','export'),('presets','administer'),
  ('kiosk','view'),('kiosk','create'),('kiosk','edit'),('kiosk','approve'),('kiosk','delete'),('kiosk','export'),('kiosk','administer')
ON CONFLICT (module, action) DO NOTHING;

-- 8. Seed role defaults (mirrors current App.tsx route guards)
-- Helper CTE pattern: for each (role, module, action) tuple insert if not exists.
WITH defs(role, module, action) AS (
  VALUES
    -- admin gets everything
    ('admin','clinical','view'),('admin','clinical','create'),('admin','clinical','edit'),('admin','clinical','approve'),('admin','clinical','delete'),('admin','clinical','export'),('admin','clinical','administer'),
    ('admin','design','view'),('admin','design','create'),('admin','design','edit'),('admin','design','approve'),('admin','design','delete'),('admin','design','export'),('admin','design','administer'),
    ('admin','production','view'),('admin','production','create'),('admin','production','edit'),('admin','production','approve'),('admin','production','delete'),('admin','production','export'),('admin','production','administer'),
    ('admin','dispatch','view'),('admin','dispatch','create'),('admin','dispatch','edit'),('admin','dispatch','approve'),('admin','dispatch','delete'),('admin','dispatch','export'),('admin','dispatch','administer'),
    ('admin','invoicing','view'),('admin','invoicing','create'),('admin','invoicing','edit'),('admin','invoicing','approve'),('admin','invoicing','delete'),('admin','invoicing','export'),('admin','invoicing','administer'),
    ('admin','finance','view'),('admin','finance','create'),('admin','finance','edit'),('admin','finance','approve'),('admin','finance','delete'),('admin','finance','export'),('admin','finance','administer'),
    ('admin','crm','view'),('admin','crm','create'),('admin','crm','edit'),('admin','crm','approve'),('admin','crm','delete'),('admin','crm','export'),('admin','crm','administer'),
    ('admin','communications','view'),('admin','communications','create'),('admin','communications','edit'),('admin','communications','approve'),('admin','communications','delete'),('admin','communications','export'),('admin','communications','administer'),
    ('admin','assets','view'),('admin','assets','create'),('admin','assets','edit'),('admin','assets','approve'),('admin','assets','delete'),('admin','assets','export'),('admin','assets','administer'),
    ('admin','kanban','view'),('admin','kanban','edit'),('admin','kanban','administer'),
    ('admin','audit','view'),('admin','audit','export'),('admin','audit','administer'),
    ('admin','settings','view'),('admin','settings','edit'),('admin','settings','administer'),
    ('admin','presets','view'),('admin','presets','create'),('admin','presets','edit'),('admin','presets','delete'),('admin','presets','administer'),
    ('admin','kiosk','view'),('admin','kiosk','administer'),
    -- doctor: clinical full, communications/assets full, invoicing+crm view+create+edit, kanban view
    ('doctor','clinical','view'),('doctor','clinical','create'),('doctor','clinical','edit'),('doctor','clinical','approve'),('doctor','clinical','export'),
    ('doctor','communications','view'),('doctor','communications','create'),('doctor','communications','edit'),
    ('doctor','assets','view'),('doctor','assets','create'),('doctor','assets','edit'),
    ('doctor','invoicing','view'),('doctor','invoicing','create'),('doctor','invoicing','edit'),
    ('doctor','crm','view'),('doctor','crm','create'),('doctor','crm','edit'),
    ('doctor','kanban','view'),('doctor','kanban','edit'),
    ('doctor','design','view'),('doctor','production','view'),('doctor','dispatch','view'),
    -- clinical role
    ('clinical','clinical','view'),('clinical','clinical','create'),('clinical','clinical','edit'),
    ('clinical','communications','view'),('clinical','communications','create'),('clinical','communications','edit'),
    ('clinical','assets','view'),('clinical','assets','create'),('clinical','assets','edit'),
    ('clinical','invoicing','view'),('clinical','crm','view'),
    ('clinical','kanban','view'),
    -- coordinator
    ('coordinator','clinical','view'),('coordinator','clinical','create'),('coordinator','clinical','edit'),
    ('coordinator','communications','view'),('coordinator','communications','create'),('coordinator','communications','edit'),
    ('coordinator','assets','view'),('coordinator','assets','create'),('coordinator','assets','edit'),
    ('coordinator','invoicing','view'),('coordinator','invoicing','create'),('coordinator','invoicing','edit'),
    ('coordinator','crm','view'),('coordinator','crm','create'),('coordinator','crm','edit'),
    ('coordinator','kanban','view'),('coordinator','kanban','edit'),
    ('coordinator','production','view'),('coordinator','dispatch','view'),
    -- designer
    ('designer','design','view'),('designer','design','create'),('designer','design','edit'),
    ('designer','production','view'),('designer','production','edit'),
    ('designer','clinical','view'),('designer','assets','view'),('designer','assets','create'),
    ('designer','communications','view'),('designer','communications','create'),
    ('designer','kanban','view'),('designer','kanban','edit'),
    -- production
    ('production','production','view'),('production','production','create'),('production','production','edit'),
    ('production','design','view'),('production','dispatch','view'),
    ('production','clinical','view'),('production','assets','view'),('production','assets','create'),
    ('production','communications','view'),('production','communications','create'),
    ('production','kanban','view'),('production','kanban','edit'),
    -- dispatch
    ('dispatch','dispatch','view'),('dispatch','dispatch','create'),('dispatch','dispatch','edit'),
    ('dispatch','production','view'),
    ('dispatch','clinical','view'),('dispatch','assets','view'),
    ('dispatch','communications','view'),('dispatch','communications','create'),
    ('dispatch','kanban','view'),('dispatch','kanban','edit'),
    -- accounts
    ('accounts','invoicing','view'),('accounts','invoicing','create'),('accounts','invoicing','edit'),('accounts','invoicing','approve'),('accounts','invoicing','export'),
    ('accounts','finance','view'),('accounts','finance','create'),('accounts','finance','edit'),('accounts','finance','approve'),('accounts','finance','export'),
    ('accounts','crm','view'),('accounts','crm','create'),('accounts','crm','edit'),
    ('accounts','clinical','view'),('accounts','production','view'),
    ('accounts','communications','view'),('accounts','communications','create'),
    ('accounts','assets','view'),
    ('accounts','kanban','view'),
    -- customer_agent
    ('customer_agent','crm','view'),('customer_agent','crm','create'),('customer_agent','crm','edit'),
    ('customer_agent','communications','view'),('customer_agent','communications','create'),('customer_agent','communications','edit'),
    ('customer_agent','clinical','view'),('customer_agent','invoicing','view'),
    ('customer_agent','assets','view'),
    ('customer_agent','kanban','view'),
    -- patient (own scope)
    ('patient','clinical','view'),('patient','invoicing','view'),('patient','communications','view'),('patient','communications','create'),('patient','assets','view'),
    -- user (default)
    ('user','clinical','view'),('user','clinical','create'),('user','clinical','edit'),
    ('user','communications','view'),('user','communications','create'),('user','communications','edit'),
    ('user','assets','view'),('user','assets','create'),('user','assets','edit'),
    ('user','invoicing','view'),('user','crm','view'),('user','kanban','view')
)
INSERT INTO public.role_permissions (role, permission_id, scope)
SELECT d.role, p.id,
       CASE WHEN d.role = 'patient' THEN 'own' ELSE 'global' END
FROM defs d
JOIN public.permissions p ON p.module = d.module AND p.action = d.action
ON CONFLICT (role, permission_id) DO NOTHING;