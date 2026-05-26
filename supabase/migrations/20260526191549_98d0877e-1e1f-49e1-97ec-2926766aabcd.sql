
-- Add uploader column for asset access policy (own vs others)
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS uploaded_by uuid;
CREATE INDEX IF NOT EXISTS idx_assets_uploaded_by ON public.assets(uploaded_by);

-- Backfill from patients.user_id for legacy rows
UPDATE public.assets a
SET uploaded_by = p.user_id
FROM public.patients p
WHERE a.uploaded_by IS NULL AND a.case_id = p.id;

-- Trigger to auto-fill uploaded_by on insert when missing
CREATE OR REPLACE FUNCTION public.set_asset_uploaded_by()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.uploaded_by IS NULL THEN
    NEW.uploaded_by := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assets_uploaded_by ON public.assets;
CREATE TRIGGER trg_assets_uploaded_by
BEFORE INSERT ON public.assets
FOR EACH ROW EXECUTE FUNCTION public.set_asset_uploaded_by();
