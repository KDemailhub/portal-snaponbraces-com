ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS assigned_user_id UUID,
  ADD COLUMN IF NOT EXISTS visible_to_client BOOLEAN DEFAULT false;