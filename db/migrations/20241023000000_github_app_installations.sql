create table public.github_install_states (
  id uuid primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index github_install_states_expiry_idx on public.github_install_states (expires_at) where consumed_at is null;

create table public.github_installations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  installation_id bigint not null unique,
  account_login text not null,
  granted_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

alter table public.github_install_states enable row level security;
alter table public.github_install_states force row level security;
alter table public.github_installations enable row level security;
alter table public.github_installations force row level security;

create policy github_install_states_select_self on public.github_install_states
  for select using (user_id = public.current_app_user_id() and public.is_org_member(org_id));
create policy github_install_states_insert_member on public.github_install_states
  for insert with check (user_id = public.current_app_user_id() and public.is_org_member(org_id));
create policy github_install_states_update_self on public.github_install_states
  for update using (user_id = public.current_app_user_id() and public.is_org_member(org_id))
  with check (user_id = public.current_app_user_id() and public.is_org_member(org_id));

create policy github_installations_select_member on public.github_installations
  for select using (public.is_org_member(org_id));
create policy github_installations_insert_member on public.github_installations
  for insert with check (public.is_org_member(org_id));
create policy github_installations_update_member on public.github_installations
  for update using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));
