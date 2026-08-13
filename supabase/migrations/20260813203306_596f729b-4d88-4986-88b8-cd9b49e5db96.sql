ALTER TABLE public.entity_users
  ADD CONSTRAINT entity_users_role_check
  CHECK (role IS NULL OR role IN ('owner','admin','manager','member','viewer'))
  NOT VALID;

ALTER TABLE public.entity_users VALIDATE CONSTRAINT entity_users_role_check;

COMMENT ON COLUMN public.entity_users.role IS 'Org-scoped role: owner|admin|manager|member|viewer. Not yet read by has_permission (step 1 of org-scoped access control).';