
-- 1) New permission keys covering patient-facing self-service features
INSERT INTO public.permissions (module, action, resource, description) VALUES
  ('aligner',      'manage', 'self',           'Confirm/backtrack own aligner changes'),
  ('aligner',      'view',   'self',           'View own aligner treatment progress'),
  ('appointments', 'create', 'self_book',      'Patient self-books appointment slots'),
  ('appointments', 'edit',   'self_reschedule','Patient reschedules own appointments'),
  ('assets',       'create', 'progress_photo', 'Patient uploads own progress photos'),
  ('clinical',     'view',   'own_notes',      'Patient views own clinical notes'),
  ('clinical',     'view',   'own_consents',   'Patient views own consents'),
  ('clinical',     'edit',   'sign_consent',   'Patient signs own consent forms'),
  ('invoicing',    'view',   'own_invoices',   'Patient views own invoices'),
  ('invoicing',    'view',   'own_receipts',   'Patient views own receipts')
ON CONFLICT (module, action, COALESCE(resource, '')) DO NOTHING;

-- 2) Grant the new permissions to the patient role by default.
INSERT INTO public.role_permissions (role, permission_id)
SELECT 'patient', p.id
FROM public.permissions p
WHERE (p.module, p.action, COALESCE(p.resource, '')) IN (
  ('aligner','manage','self'),
  ('aligner','view','self'),
  ('appointments','create','self_book'),
  ('appointments','edit','self_reschedule'),
  ('assets','create','progress_photo'),
  ('clinical','view','own_notes'),
  ('clinical','view','own_consents'),
  ('clinical','edit','sign_consent'),
  ('invoicing','view','own_invoices'),
  ('invoicing','view','own_receipts')
)
ON CONFLICT DO NOTHING;

-- 3) Also grant the aligner.* and assets.create.progress_photo keys to clinic/doctor/coordinator
--    so that staff who manage aligners inherit the new fine-grained surface.
INSERT INTO public.role_permissions (role, permission_id)
SELECT r.role, p.id
FROM (VALUES ('clinic'),('doctor'),('coordinator'),('admin')) r(role)
CROSS JOIN public.permissions p
WHERE (p.module, p.action, COALESCE(p.resource, '')) IN (
  ('aligner','manage','self'),
  ('aligner','view','self'),
  ('assets','create','progress_photo'),
  ('appointments','edit','self_reschedule')
)
ON CONFLICT DO NOTHING;
