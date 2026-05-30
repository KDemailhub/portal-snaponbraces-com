UPDATE public.notification_templates
SET
  title_template = 'Appointment booked — {{patient_name}}',
  body_template = '{{date}} {{time}} · {{type}} · {{duration}} min'
WHERE event_type = 'appointment_created';

UPDATE public.notification_templates
SET
  title_template = 'Appointment requested — {{patient_name}}',
  body_template = '{{date}} {{time}} · {{type}}'
WHERE event_type = 'appointment_requested';

WITH blank_appointment_notifications AS (
  SELECT n.id AS notification_id,
         a.patient_id,
         p.patient_name,
         a.appointment_date,
         a.start_time,
         a.type,
         a.duration_minutes,
         row_number() OVER (
           PARTITION BY n.id
           ORDER BY abs(extract(epoch FROM (n.created_at - a.created_at)))
         ) AS rn
  FROM public.notifications n
  JOIN public.patients p
    ON n.user_id IN (p.user_id, p.primary_user_id, p.secondary_user_id)
  JOIN public.appointments a
    ON a.patient_id = p.id
   AND a.created_at BETWEEN n.created_at - interval '5 minutes' AND n.created_at + interval '5 minutes'
  WHERE lower(n.title) = 'appointment booked'
    AND (n.body IS NULL OR btrim(coalesce(n.body, '')) = '')
)
UPDATE public.notifications n
SET title = 'Appointment booked — ' || b.patient_name,
    body = to_char(b.appointment_date, 'DD/MM/YYYY') || ' ' || left(b.start_time::text, 5) ||
           ' · ' || coalesce(b.type, 'appointment') ||
           ' · ' || coalesce(b.duration_minutes::text, '30') || ' min',
    link = '/patient/' || b.patient_id::text || '?tab=appointments'
FROM blank_appointment_notifications b
WHERE n.id = b.notification_id
  AND b.rn = 1;

UPDATE public.notifications
SET body = ''
WHERE body IS NULL;