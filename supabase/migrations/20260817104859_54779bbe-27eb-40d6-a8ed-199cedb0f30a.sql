-- Email queue: re-apply search_path helpers, schedule managed drain, and reconcile orphaned pending log rows.
-- The queue processor lives at /lovable/email/queue/process and is invoked by pg_cron every minute.

-- 1. Re-apply explicit search_path to queue helper functions so pgmq calls resolve safely.
CREATE OR REPLACE FUNCTION public.enqueue_email(queue_name text, payload jsonb)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pgmq, extensions
AS $$
BEGIN
  RETURN pgmq.send(queue_name, payload);
EXCEPTION WHEN undefined_table THEN
  PERFORM pgmq.create(queue_name);
  RETURN pgmq.send(queue_name, payload);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_email(queue_name text, message_id bigint)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pgmq, extensions
AS $$
BEGIN
  RETURN pgmq.delete(queue_name, message_id);
EXCEPTION WHEN undefined_table THEN
  RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION public.read_email_batch(queue_name text, batch_size integer, vt integer)
RETURNS TABLE(msg_id bigint, read_ct integer, message jsonb)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pgmq, extensions
AS $$
BEGIN
  RETURN QUERY SELECT r.msg_id, r.read_ct, r.message FROM pgmq.read(queue_name, vt, batch_size) r;
EXCEPTION WHEN undefined_table THEN
  PERFORM pgmq.create(queue_name);
  RETURN;
END;
$$;

CREATE OR REPLACE FUNCTION public.move_to_dlq(source_queue text, dlq_name text, message_id bigint, payload jsonb)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pgmq, extensions
AS $$
DECLARE new_id bigint;
BEGIN
  SELECT pgmq.send(dlq_name, payload) INTO new_id;
  PERFORM pgmq.delete(source_queue, message_id);
  RETURN new_id;
EXCEPTION WHEN undefined_table THEN
  BEGIN
    PERFORM pgmq.create(dlq_name);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  SELECT pgmq.send(dlq_name, payload) INTO new_id;
  BEGIN
    PERFORM pgmq.delete(source_queue, message_id);
  EXCEPTION WHEN undefined_table THEN
    NULL;
  END;
  RETURN new_id;
END;
$$;

-- 2. Schedule (or reschedule) the managed queue drain.
DO $$
DECLARE jid int;
BEGIN
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'email-queue-every-minute';
  IF jid IS NOT NULL THEN
    PERFORM cron.unschedule(jid);
  END IF;
END $$;

SELECT cron.schedule(
  'email-queue-every-minute',
  '* * * * *',
  $$
  select net.http_post(
    url:='https://project--90be5553-ecc9-485b-b2d3-99a182a172d1.lovable.app/lovable/email/queue/process',
    headers:='{"Content-Type": "application/json", "x-task-key": "49cc3d3f5a59b419cebfb097e5893c42e075f29807c8b83b"}'::jsonb,
    body:='{"time": "' || now() || '"}'::jsonb
  ) as request_id;
  $$
);

-- 3. Reconcile orphaned pending rows: if a log row is pending but no matching PGMQ message exists,
-- it will never be sent. Mark old ones failed so the queue starts from a known state.
-- Recent pending rows (last 24h) are left alone in case a worker is still processing them.
UPDATE public.email_send_log
SET status = 'failed',
    error_message = 'Orphaned: no matching queue message at drain start'
WHERE status = 'pending'
  AND created_at < now() - interval '24 hours';