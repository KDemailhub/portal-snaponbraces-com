-- Allow admins to INSERT email templates
CREATE POLICY "Admins can insert email templates"
ON public.email_templates
FOR INSERT
TO authenticated
WITH CHECK (has_role(auth.uid(), 'admin'::text));

-- Allow admins to UPDATE email templates
CREATE POLICY "Admins can update email templates"
ON public.email_templates
FOR UPDATE
TO authenticated
USING (has_role(auth.uid(), 'admin'::text));

-- Allow admins to DELETE email templates
CREATE POLICY "Admins can delete email templates"
ON public.email_templates
FOR DELETE
TO authenticated
USING (has_role(auth.uid(), 'admin'::text));