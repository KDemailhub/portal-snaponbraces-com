-- 1) Add soft-delete columns where missing
ALTER TABLE public.receipts ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false;
ALTER TABLE public.receipts ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.receipts ADD COLUMN IF NOT EXISTS deleted_by uuid;

ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS deleted_by uuid;

ALTER TABLE public.settings_entities ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.settings_entities ADD COLUMN IF NOT EXISTS deleted_by uuid;

ALTER TABLE public.presets ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false;
ALTER TABLE public.presets ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.presets ADD COLUMN IF NOT EXISTS deleted_by uuid;

-- 2) User archive snapshot table — used to soft-delete & restore team users
CREATE TABLE IF NOT EXISTS public.user_archives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  email text,
  display_name text,
  role text,
  password_hint text,
  snapshot jsonb NOT NULL,             -- full {profile, role, assignments, user_metadata}
  archived_by uuid,
  archived_by_name text,
  archived_at timestamptz NOT NULL DEFAULT now(),
  restored_at timestamptz,
  restored_by uuid
);

ALTER TABLE public.user_archives ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage user archives" ON public.user_archives;
CREATE POLICY "Admins manage user archives" ON public.user_archives
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE INDEX IF NOT EXISTS idx_user_archives_user_id ON public.user_archives(user_id);
CREATE INDEX IF NOT EXISTS idx_user_archives_archived_at ON public.user_archives(archived_at DESC);