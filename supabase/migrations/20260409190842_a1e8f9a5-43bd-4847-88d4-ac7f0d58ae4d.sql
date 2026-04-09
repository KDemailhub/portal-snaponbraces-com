-- Allow admin and accounts to update/delete receipts
CREATE POLICY "Admins can update receipts" ON public.receipts FOR UPDATE TO authenticated USING (has_role(auth.uid(), 'admin'::text));
CREATE POLICY "Admins can delete receipts" ON public.receipts FOR DELETE TO authenticated USING (has_role(auth.uid(), 'admin'::text));
CREATE POLICY "Accounts can update receipts" ON public.receipts FOR UPDATE TO authenticated USING (has_role(auth.uid(), 'accounts'::text));
CREATE POLICY "Accounts can delete receipts" ON public.receipts FOR DELETE TO authenticated USING (has_role(auth.uid(), 'accounts'::text));