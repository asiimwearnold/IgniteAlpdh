create table public.integration_credentials (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  created_by uuid not null,
  name text not null check (length(trim(name)) between 1 and 80),
  token_prefix text not null unique,
  token_hash text not null unique,
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at is null or expires_at > created_at)
);

create index integration_credentials_org_idx on public.integration_credentials (org_id, created_at desc);
create index integration_credentials_active_prefix_idx on public.integration_credentials (token_prefix) where revoked_at is null;

alter table public.integration_credentials enable row level security;
alter table public.integration_credentials force row level security;

create policy integration_credentials_select_member on public.integration_credentials
  for select using (public.is_org_member(org_id));
create policy integration_credentials_authenticate on public.integration_credentials
  for select using (token_hash = nullif(current_setting('app.integration_token_hash', true), ''));
create policy integration_credentials_insert_member on public.integration_credentials
  for insert with check (public.is_org_member(org_id) and created_by = public.current_app_user_id());
create policy integration_credentials_revoke_member on public.integration_credentials
  for update using (public.is_org_member(org_id) and revoked_at is null)
  with check (public.is_org_member(org_id) and revoked_at is not null);
create policy integration_credentials_touch on public.integration_credentials
  for update using (token_hash = nullif(current_setting('app.integration_token_hash', true), ''))
  with check (token_hash = nullif(current_setting('app.integration_token_hash', true), '') and revoked_at is null);

revoke all on public.integration_credentials from public;
