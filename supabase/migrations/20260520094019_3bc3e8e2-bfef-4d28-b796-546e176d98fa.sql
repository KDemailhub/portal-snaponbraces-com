-- Branding settings (single-row, admin-managed)
CREATE TABLE IF NOT EXISTS public.branding_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL DEFAULT 'global' UNIQUE,
  logo_url text,
  watermark_text text DEFAULT '',
  watermark_opacity numeric NOT NULL DEFAULT 0.25 CHECK (watermark_opacity >= 0 AND watermark_opacity <= 1),
  watermark_position text NOT NULL DEFAULT 'bottom-right' CHECK (watermark_position IN ('top-left','top-right','bottom-left','bottom-right','center','tiled')),
  allow_companion_download boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
ALTER TABLE public.branding_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "branding read" ON public.branding_settings;
CREATE POLICY "branding read" ON public.branding_settings FOR SELECT USING (true);
DROP POLICY IF EXISTS "branding admin write" ON public.branding_settings;
CREATE POLICY "branding admin write" ON public.branding_settings FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
INSERT INTO public.branding_settings (scope, watermark_text) VALUES ('global', 'SnapOn Braces') ON CONFLICT (scope) DO NOTHING;

INSERT INTO storage.buckets (id, name, public) VALUES ('branding', 'branding', true) ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS "branding bucket public read" ON storage.objects;
CREATE POLICY "branding bucket public read" ON storage.objects FOR SELECT USING (bucket_id = 'branding');
DROP POLICY IF EXISTS "branding bucket admin write" ON storage.objects;
CREATE POLICY "branding bucket admin write" ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'branding' AND public.has_role(auth.uid(), 'admin'))
  WITH CHECK (bucket_id = 'branding' AND public.has_role(auth.uid(), 'admin'));

-- Companion mini-portal section toggles
ALTER TABLE public.patients
  ADD COLUMN IF NOT EXISTS companion_sections jsonb NOT NULL DEFAULT
  '{"messaging":true,"photos":true,"aligner":true,"appointments":true,"records":false,"plans":true}'::jsonb;

-- aligner_progress_photos
CREATE TABLE IF NOT EXISTS public.aligner_progress_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  treatment_id uuid REFERENCES public.aligner_treatments(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL,
  stage_no integer,
  arch text CHECK (arch IS NULL OR arch IN ('upper','lower','both')),
  file_url text,
  storage_path text,
  caption text,
  uploaded_by uuid,
  source text NOT NULL DEFAULT 'staff' CHECK (source IN ('staff','companion')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_app_patient ON public.aligner_progress_photos(patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_treatment ON public.aligner_progress_photos(treatment_id, stage_no);
ALTER TABLE public.aligner_progress_photos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "app read" ON public.aligner_progress_photos;
CREATE POLICY "app read" ON public.aligner_progress_photos FOR SELECT TO authenticated
  USING (public.can_access_patient(auth.uid(), patient_id));
DROP POLICY IF EXISTS "app insert" ON public.aligner_progress_photos;
CREATE POLICY "app insert" ON public.aligner_progress_photos FOR INSERT TO authenticated
  WITH CHECK (public.can_access_patient(auth.uid(), patient_id));
DROP POLICY IF EXISTS "app delete" ON public.aligner_progress_photos;
CREATE POLICY "app delete" ON public.aligner_progress_photos FOR DELETE TO authenticated
  USING (uploaded_by = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- patient_companion_records
CREATE TABLE IF NOT EXISTS public.patient_companion_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  title text NOT NULL,
  description text,
  file_url text,
  storage_path text,
  asset_id uuid,
  shared_by uuid,
  shared_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_pcr_patient ON public.patient_companion_records(patient_id, shared_at DESC);
ALTER TABLE public.patient_companion_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pcr read" ON public.patient_companion_records;
CREATE POLICY "pcr read" ON public.patient_companion_records FOR SELECT TO authenticated
  USING (public.can_access_patient(auth.uid(), patient_id));
DROP POLICY IF EXISTS "pcr write" ON public.patient_companion_records;
CREATE POLICY "pcr write" ON public.patient_companion_records FOR ALL TO authenticated
  USING (public.can_access_patient(auth.uid(), patient_id))
  WITH CHECK (public.can_access_patient(auth.uid(), patient_id));

-- Realtime
ALTER TABLE public.aligner_progress_photos REPLICA IDENTITY FULL;
ALTER TABLE public.patient_companion_records REPLICA IDENTITY FULL;
ALTER TABLE public.branding_settings REPLICA IDENTITY FULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='aligner_progress_photos') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.aligner_progress_photos'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='patient_companion_records') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.patient_companion_records'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='branding_settings') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.branding_settings'; END IF;
END $$;