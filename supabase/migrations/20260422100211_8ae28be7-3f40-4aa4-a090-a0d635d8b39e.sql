-- Quick Capture inbox tables
CREATE TABLE public.quick_captures (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  body_text TEXT,
  teeth JSONB NOT NULL DEFAULT '[]'::jsonb,
  captured_at TIMESTAMPTZ,
  suggested_patient_id UUID,
  labels TEXT[] NOT NULL DEFAULT '{}'::text[],
  status TEXT NOT NULL DEFAULT 'pending',
  attached_to JSONB,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_quick_captures_user_status_created
  ON public.quick_captures (user_id, status, created_at DESC);
CREATE INDEX idx_quick_captures_suggested_patient
  ON public.quick_captures (suggested_patient_id);

ALTER TABLE public.quick_captures ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own captures"
  ON public.quick_captures
  FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Admins manage all captures"
  ON public.quick_captures
  FOR ALL
  TO authenticated
  USING (has_role(auth.uid(), 'admin'))
  WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE TRIGGER update_quick_captures_updated_at
  BEFORE UPDATE ON public.quick_captures
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- Attachments
CREATE TABLE public.quick_capture_attachments (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  capture_id UUID NOT NULL REFERENCES public.quick_captures(id) ON DELETE CASCADE,
  file_url TEXT NOT NULL,
  file_name TEXT,
  file_type TEXT,
  file_size INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_quick_capture_attachments_capture
  ON public.quick_capture_attachments (capture_id);

ALTER TABLE public.quick_capture_attachments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users access own capture attachments"
  ON public.quick_capture_attachments
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.quick_captures c
      WHERE c.id = quick_capture_attachments.capture_id
        AND (c.user_id = auth.uid() OR has_role(auth.uid(), 'admin'))
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.quick_captures c
      WHERE c.id = quick_capture_attachments.capture_id
        AND (c.user_id = auth.uid() OR has_role(auth.uid(), 'admin'))
    )
  );

-- Realtime publication
ALTER PUBLICATION supabase_realtime ADD TABLE public.quick_captures;
ALTER PUBLICATION supabase_realtime ADD TABLE public.quick_capture_attachments;