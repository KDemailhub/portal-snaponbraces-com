ALTER TABLE public.assets
  ADD COLUMN IF NOT EXISTS is_thumbnail boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS assets_thumbnail_case_idx
  ON public.assets (case_id) WHERE is_thumbnail;

-- Helper: enforce one thumbnail per case (clear siblings when a new one is set).
CREATE OR REPLACE FUNCTION public.clear_sibling_thumbnails()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.is_thumbnail = true AND NEW.case_id IS NOT NULL THEN
    UPDATE public.assets
       SET is_thumbnail = false
     WHERE case_id = NEW.case_id
       AND id <> NEW.id
       AND is_thumbnail = true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assets_one_thumbnail ON public.assets;
CREATE TRIGGER trg_assets_one_thumbnail
  AFTER INSERT OR UPDATE OF is_thumbnail ON public.assets
  FOR EACH ROW
  WHEN (NEW.is_thumbnail = true)
  EXECUTE FUNCTION public.clear_sibling_thumbnails();