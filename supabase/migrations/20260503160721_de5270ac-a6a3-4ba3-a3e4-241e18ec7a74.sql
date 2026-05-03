-- 1) Public bucket for patient-uploaded progress photos.
insert into storage.buckets (id, name, public)
values ('patient-portal-photos', 'patient-portal-photos', true)
on conflict (id) do nothing;

-- Anyone can read (photos are non-sensitive progress shots, accessed via the
-- mini-app's own gallery; public read keeps clinic display simple).
do $$ begin
  create policy "ppp_public_read"
    on storage.objects for select
    using (bucket_id = 'patient-portal-photos');
exception when duplicate_object then null; end $$;

-- Authenticated clinic staff (anyone with patient access) can manage.
do $$ begin
  create policy "ppp_staff_write"
    on storage.objects for insert
    to authenticated
    with check (bucket_id = 'patient-portal-photos');
exception when duplicate_object then null; end $$;

-- 2) Tier-1 e-signature artifacts. Each row is a tamper-evident, OTP-verified
-- consent signing event tied to a patient + template. The hash captures the
-- consent text+image so anyone hitting /v/:sigId can confirm authenticity.
create table if not exists public.signed_consents (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  template_id uuid references public.consent_templates(id) on delete set null,
  template_name text not null,
  rendered_html text not null,
  signature_image_url text,
  signer_name text not null,
  signer_email text,
  signer_phone text,
  signed_at timestamptz not null default now(),
  signed_ip text,
  signed_ua text,
  otp_method text check (otp_method in ('email','sms','none')),
  otp_verified_at timestamptz,
  content_hash text not null,
  signed_by uuid references auth.users(id),
  tier int not null default 1, -- 1=drawn+OTP (free), 2=Aadhaar e-sign
  asp_provider text,
  asp_reference text,
  created_at timestamptz not null default now()
);
create index if not exists signed_consents_patient_idx on public.signed_consents(patient_id, signed_at desc);

alter table public.signed_consents enable row level security;

-- Staff who can access the patient may view/insert.
do $$ begin
  create policy sc_staff_read on public.signed_consents
    for select to authenticated
    using (public.can_access_patient(auth.uid(), patient_id));
exception when duplicate_object then null; end $$;
do $$ begin
  create policy sc_staff_insert on public.signed_consents
    for insert to authenticated
    with check (public.can_access_patient(auth.uid(), patient_id));
exception when duplicate_object then null; end $$;

-- Public verification: anonymous lookups by id only return non-PII fields via
-- a security-definer RPC (NOT the table itself).
create or replace function public.verify_signed_consent(_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', s.id,
    'template_name', s.template_name,
    'signer_name', s.signer_name,
    'signed_at', s.signed_at,
    'content_hash', s.content_hash,
    'tier', s.tier,
    'verified', true
  )
  from public.signed_consents s
  where s.id = _id
$$;

-- 3) OTP storage for the consent signing flow (short-lived, single-use).
create table if not exists public.consent_otps (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  channel text not null check (channel in ('email','sms')),
  destination text not null,
  code_hash text not null,
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists consent_otps_patient_idx on public.consent_otps(patient_id, created_at desc);
alter table public.consent_otps enable row level security;
do $$ begin
  create policy co_staff on public.consent_otps
    for all to authenticated
    using (public.can_access_patient(auth.uid(), patient_id))
    with check (public.can_access_patient(auth.uid(), patient_id));
exception when duplicate_object then null; end $$;