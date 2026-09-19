-- 1. Private key store for the background task routes
create table if not exists public.task_keys (
  name text primary key,
  secret text not null,
  created_at timestamptz not null default now()
);
grant all on public.task_keys to service_role;
alter table public.task_keys enable row level security;

insert into public.task_keys (name, secret)
values ('cron', encode(gen_random_bytes(32), 'hex'))
on conflict (name) do nothing;

-- 2. Throttle bookkeeping for wake-on-event
create table if not exists public.task_wakes (
  name text primary key,
  last_at timestamptz not null default now()
);
grant all on public.task_wakes to service_role;
alter table public.task_wakes enable row level security;

-- 3. Wake the dispatcher immediately (throttled, never fatal to the caller)
create or replace function public.wake_event_dispatcher()
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  k text;
  fresh boolean := false;
begin
  insert into public.task_wakes (name, last_at) values ('event_dispatcher', now())
  on conflict (name) do update set last_at = now()
    where public.task_wakes.last_at < now() - interval '15 seconds'
  returning true into fresh;

  if not coalesce(fresh, false) then
    return;
  end if;

  select secret into k from public.task_keys where name = 'cron';
  if k is null then return; end if;

  perform net.http_post(
    url := 'https://project--f8bfb716-ec2c-4611-b9c4-cdcb56aa1d32.lovable.app/api/public/tasks/event-dispatcher',
    headers := json_build_object('Content-Type','application/json','x-task-key',k)::jsonb,
    body := '{}'::jsonb
  );
exception when others then
  raise warning 'wake_event_dispatcher failed: %', sqlerrm;
end;
$$;

revoke all on function public.wake_event_dispatcher() from public, anon, authenticated;

-- 4. emit_event now nudges the dispatcher after recording the event
create or replace function public.emit_event(_event_type text, _aggregate_type text, _aggregate_id uuid, _patient_id uuid DEFAULT NULL::uuid, _payload jsonb DEFAULT '{}'::jsonb, _caused_by uuid DEFAULT NULL::uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
DECLARE
  _new_id uuid;
  _depth integer := 0;
  _actor uuid := auth.uid();
  _actor_type text := CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'user' END;
BEGIN
  IF _event_type IS NULL OR btrim(_event_type) = '' THEN
    RAISE WARNING 'emit_event: empty event type';
    RETURN NULL;
  END IF;

  IF _caused_by IS NOT NULL THEN
    SELECT depth + 1 INTO _depth FROM public.domain_events WHERE id = _caused_by;
    IF _depth IS NULL THEN _depth := 0; END IF;
    IF _depth > 5 THEN
      RAISE WARNING 'emit_event: max chain depth exceeded for %', _event_type;
      RETURN NULL;
    END IF;
  END IF;

  INSERT INTO public.domain_events (
    event_type, aggregate_type, aggregate_id, patient_id,
    payload, caused_by_event_id, depth, actor_id, actor_type,
    next_attempt_at
  ) VALUES (
    _event_type, _aggregate_type, _aggregate_id, _patient_id,
    COALESCE(_payload, '{}'::jsonb), _caused_by, _depth, _actor, _actor_type,
    now()
  )
  RETURNING id INTO _new_id;

  PERFORM public.wake_event_dispatcher();

  RETURN _new_id;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'emit_event failed for %: %', _event_type, SQLERRM;
  RETURN NULL;
END;
$function$;

-- 5. Hourly backstops (reconciliation only; the wake above carries normal traffic)
do $$
declare
  k text;
  base text := 'https://project--f8bfb716-ec2c-4611-b9c4-cdcb56aa1d32.lovable.app';
  hdr text;
begin
  select secret into k from public.task_keys where name = 'cron';
  hdr := json_build_object('Content-Type','application/json','x-task-key',k)::text;

  begin perform cron.unschedule('event-dispatcher-hourly'); exception when others then null; end;
  begin perform cron.unschedule('agent-pulse-hourly'); exception when others then null; end;

  perform cron.schedule('event-dispatcher-hourly', '0 * * * *',
    format($f$select net.http_post(url:=%L, headers:=%L::jsonb, body:='{}'::jsonb)$f$,
           base || '/api/public/tasks/event-dispatcher', hdr));

  perform cron.schedule('agent-pulse-hourly', '7 * * * *',
    format($f$select net.http_post(url:=%L, headers:=%L::jsonb, body:='{}'::jsonb)$f$,
           base || '/api/public/tasks/agent-pulse', hdr));
end $$;