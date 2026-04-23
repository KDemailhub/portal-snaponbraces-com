-- Tools library: admin-uploaded docs, images, and self-contained mini-apps
CREATE TABLE public.tools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text,
  kind text NOT NULL CHECK (kind IN ('document','image','app')),
  storage_path text NOT NULL,
  entry_file text,
  version int NOT NULL DEFAULT 1,
  icon text DEFAULT 'Wrench',
  category text DEFAULT 'general',
  visibility text NOT NULL DEFAULT 'everyone' CHECK (visibility IN ('everyone','roles','users')),
  allowed_roles text[] NOT NULL DEFAULT '{}',
  allowed_user_ids uuid[] NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  is_deleted boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_tools_active ON public.tools (is_active, is_deleted);
CREATE INDEX idx_tools_visibility ON public.tools (visibility);

ALTER TABLE public.tools ENABLE ROW LEVEL SECURITY;

-- Helper: does the current user have ANY of the listed roles?
CREATE OR REPLACE FUNCTION public.user_has_any_role(_user_id uuid, _roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id
      AND role::text = ANY(_roles)
  );
$$;

CREATE POLICY "Admins manage tools"
ON public.tools FOR ALL TO authenticated
USING (has_role(auth.uid(), 'admin'))
WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE POLICY "Users read assigned tools"
ON public.tools FOR SELECT TO authenticated
USING (
  is_active = true
  AND is_deleted = false
  AND (
    has_role(auth.uid(), 'admin')
    OR visibility = 'everyone'
    OR (visibility = 'roles' AND public.user_has_any_role(auth.uid(), allowed_roles))
    OR (visibility = 'users' AND auth.uid() = ANY(allowed_user_ids))
  )
);

-- View tracking
CREATE TABLE public.tool_views (
  tool_id uuid NOT NULL REFERENCES public.tools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  last_viewed_at timestamptz NOT NULL DEFAULT now(),
  view_count int NOT NULL DEFAULT 1,
  PRIMARY KEY (tool_id, user_id)
);

ALTER TABLE public.tool_views ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own tool_views"
ON public.tool_views FOR ALL TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

CREATE POLICY "Admins read all tool_views"
ON public.tool_views FOR SELECT TO authenticated
USING (has_role(auth.uid(), 'admin'));

-- updated_at trigger
CREATE TRIGGER trg_tools_updated_at
BEFORE UPDATE ON public.tools
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

-- Storage bucket (private)
INSERT INTO storage.buckets (id, name, public)
VALUES ('tools', 'tools', false)
ON CONFLICT (id) DO NOTHING;

-- Storage policies: only admins can write directly; reads go through edge function (service role)
CREATE POLICY "Admins upload tools files"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'tools' AND has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins update tools files"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'tools' AND has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins delete tools files"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'tools' AND has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins read tools files"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'tools' AND has_role(auth.uid(), 'admin'));