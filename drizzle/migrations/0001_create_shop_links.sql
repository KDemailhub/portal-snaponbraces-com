CREATE TABLE public.shop_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  token_prefix text NOT NULL,
  pin_hash text,
  recipient_name text NOT NULL,
  recipient_email text,
  note text,
  expires_at timestamptz NOT NULL,
  max_uses integer NOT NULL DEFAULT 25,
  uses integer NOT NULL DEFAULT 0,
  revoked_at timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX shop_links_created_by_idx ON public.shop_links (created_by, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON public.shop_links TO authenticated;
GRANT ALL ON public.shop_links TO service_role;

ALTER TABLE public.shop_links ENABLE ROW LEVEL SECURITY;

-- Staff who may price and send estimates manage shop links; the public browse
-- path never reads this table through the Data API (server-only, token-hashed).
CREATE POLICY "Staff read shop links"
ON public.shop_links FOR SELECT TO authenticated
USING (public.has_permission(auth.uid(), 'storefront', 'manage') OR created_by = auth.uid());

CREATE POLICY "Staff create shop links"
ON public.shop_links FOR INSERT TO authenticated
WITH CHECK (created_by = auth.uid() AND public.has_permission(auth.uid(), 'storefront', 'manage'));

CREATE POLICY "Staff revoke shop links"
ON public.shop_links FOR UPDATE TO authenticated
USING (public.has_permission(auth.uid(), 'storefront', 'manage') OR created_by = auth.uid())
WITH CHECK (public.has_permission(auth.uid(), 'storefront', 'manage') OR created_by = auth.uid());

-- storefront.manage: who may mint an external browse link (a price list).
INSERT INTO public.permissions (module, action, resource, description)
SELECT 'storefront', 'manage', NULL, 'Create and revoke external shop browse links'
WHERE NOT EXISTS (
  SELECT 1 FROM public.permissions WHERE module = 'storefront' AND action = 'manage' AND resource IS NULL
);

INSERT INTO public.role_permissions (role, permission_id, scope)
SELECT r.role, p.id, 'global'
FROM (VALUES ('accounts'),('sales'),('receptionist'),('coordinator')) AS r(role)
CROSS JOIN public.permissions p
WHERE p.module = 'storefront' AND p.action = 'manage' AND p.resource IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.role_permissions rp
    WHERE rp.role = r.role AND rp.permission_id = p.id AND rp.scope = 'global'
  );