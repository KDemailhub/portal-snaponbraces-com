INSERT INTO public.role_permissions (role, permission_id)
SELECT r.role, p.id
FROM (VALUES ('user'),('lab'),('clinic')) AS r(role)
CROSS JOIN public.permissions p
WHERE p.module='tools' AND p.action='view'
ON CONFLICT DO NOTHING;