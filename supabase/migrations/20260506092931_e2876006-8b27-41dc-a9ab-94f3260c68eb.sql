-- Seed receptionist role_permissions if missing.
INSERT INTO public.role_permissions (role, permission_id)
SELECT 'receptionist', p.id
FROM public.permissions p
WHERE (p.module, p.action, COALESCE(p.resource,'')) IN (
  ('clinical','view',''), ('clinical','create',''), ('clinical','edit',''),
  ('communications','view',''), ('communications','create',''), ('communications','edit',''),
  ('kiosk','view',''), ('kiosk','create',''), ('kiosk','edit',''),
  ('kanban','view',''),
  ('invoicing','view',''), ('invoicing','create',''),
  ('crm','view',''),
  ('audit','view',''),
  ('presets','view','')
)
ON CONFLICT DO NOTHING;
