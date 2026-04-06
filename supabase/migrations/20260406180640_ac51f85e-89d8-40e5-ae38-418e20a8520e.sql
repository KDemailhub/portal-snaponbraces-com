-- Drop the existing restrictive INSERT policy
DROP POLICY IF EXISTS "Authenticated can insert notifications" ON public.notifications;

-- Create a new policy allowing any authenticated user to insert notifications for any recipient
-- This is needed because notifications are system-generated: a regular user submitting a case
-- should be able to create a notification for an admin, and vice versa
CREATE POLICY "Authenticated can insert notifications"
ON public.notifications
FOR INSERT
TO authenticated
WITH CHECK (true);