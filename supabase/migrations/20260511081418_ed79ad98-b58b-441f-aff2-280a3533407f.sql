INSERT INTO public.event_reactions (event_type, name, handler, is_active, run_order, config)
VALUES
  ('user.role_assigned', 'Notify assigned user', 'notify_user_from_payload', true, 10,
   jsonb_build_object(
     'payload_key', 'user_id',
     'title', 'Welcome — your role is set',
     'body', 'You have been granted access. Tap to open your workspace.'
   )),
  ('user.role_assigned', 'Notify admins', 'notify_role', true, 20,
   jsonb_build_object(
     'roles', jsonb_build_array('admin'),
     'title', 'Role assigned',
     'body', 'A user role was assigned or updated.'
   ))
ON CONFLICT DO NOTHING;