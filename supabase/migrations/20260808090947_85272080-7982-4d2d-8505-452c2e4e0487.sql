-- Repoint the automation dispatcher cron at the in-app task endpoint.
DO $$
DECLARE jid int;
BEGIN
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'event-dispatcher-every-minute';
  IF jid IS NOT NULL THEN
    PERFORM cron.unschedule(jid);
  END IF;
END $$;

SELECT cron.schedule(
  'event-dispatcher-every-minute',
  '* * * * *',
  $$
  select net.http_post(
    url:='https://project--90be5553-ecc9-485b-b2d3-99a182a172d1.lovable.app/api/public/tasks/event-dispatcher',
    headers:='{"Content-Type": "application/json", "x-task-key": "49cc3d3f5a59b419cebfb097e5893c42e075f29807c8b83b"}'::jsonb,
    body:=concat('{"time": "', now(), '"}')::jsonb
  ) as request_id;
  $$
);
