create extension if not exists pgcrypto;

create type public.approval_status as enum ('pending', 'approved', 'rejected', 'expired');
create type public.task_status as enum ('queued', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled');

-- The Next.js server sets app.user_id inside a transaction after Supabase Auth
-- verifies the user. The database connection string is never sent to browsers.
create function public.current_app_user_id()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.user_id', true), '')::uuid;
$$;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);

create table public.memberships (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

create table public.repositories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  github_repo_id bigint not null,
  full_name text not null,
  default_branch text not null default 'main',
  installation_id bigint not null,
  created_at timestamptz not null default now(),
  unique (org_id, github_repo_id)
);

create table public.business_profiles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  repository_id uuid not null references public.repositories(id) on delete cascade,
  profile jsonb not null default '{}'::jsonb check (jsonb_typeof(profile) = 'object'),
  confidence numeric(4,3) check (confidence between 0 and 1),
  sources text[] not null default '{}',
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now(),
  unique (org_id, repository_id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  repository_id uuid references public.repositories(id) on delete set null,
  agent text not null check (agent in ('devbot', 'adbot', 'socialbot', 'business_analyst')),
  status public.task_status not null default 'queued',
  title text not null,
  request jsonb not null default '{}'::jsonb,
  result jsonb,
  inngest_event_id text unique,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  status public.approval_status not null default 'pending',
  requested_action jsonb not null,
  requested_for uuid,
  decided_by uuid,
  comment text check (comment is null or length(comment) <= 4000),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create table public.message_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  message_sid text not null unique,
  from_number text not null,
  received_at timestamptz not null default now()
);

create function public.is_org_member(target_org uuid)
returns boolean
language sql
stable
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = target_org and m.user_id = public.current_app_user_id()
  );
$$;

create index memberships_user_idx on public.memberships (user_id, org_id);
create index tasks_org_created_idx on public.tasks (org_id, created_at desc);
create index approvals_org_status_idx on public.approvals (org_id, status) where status = 'pending';

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.repositories enable row level security;
alter table public.business_profiles enable row level security;
alter table public.tasks enable row level security;
alter table public.approvals enable row level security;
alter table public.message_events enable row level security;

alter table public.organizations force row level security;
alter table public.memberships force row level security;
alter table public.repositories force row level security;
alter table public.business_profiles force row level security;
alter table public.tasks force row level security;
alter table public.approvals force row level security;
alter table public.message_events force row level security;

create policy organizations_select_member on public.organizations
  for select using (public.is_org_member(id));
create policy organizations_insert_authenticated on public.organizations
  for insert with check (public.current_app_user_id() is not null);

create policy memberships_select_self on public.memberships
  for select using (user_id = public.current_app_user_id());
create policy memberships_insert_owner on public.memberships
  for insert with check (user_id = public.current_app_user_id() and role = 'owner');

create policy repositories_select_member on public.repositories
  for select using (public.is_org_member(org_id));
create policy repositories_insert_member on public.repositories
  for insert with check (public.is_org_member(org_id));
create policy repositories_update_member on public.repositories
  for update using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));

create policy business_profiles_select_member on public.business_profiles
  for select using (public.is_org_member(org_id));
create policy business_profiles_insert_member on public.business_profiles
  for insert with check (public.is_org_member(org_id));
create policy business_profiles_update_member on public.business_profiles
  for update using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));

create policy tasks_select_member on public.tasks
  for select using (public.is_org_member(org_id));
create policy tasks_insert_member on public.tasks
  for insert with check (public.is_org_member(org_id) and created_by = public.current_app_user_id());
create policy tasks_update_member on public.tasks
  for update using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));

create policy approvals_select_member on public.approvals
  for select using (public.is_org_member(org_id));
create policy approvals_insert_member on public.approvals
  for insert with check (public.is_org_member(org_id));
create policy approvals_update_pending on public.approvals
  for update using (public.is_org_member(org_id) and status = 'pending')
  with check (public.is_org_member(org_id) and decided_by = public.current_app_user_id() and status in ('approved', 'rejected'));

create policy message_events_select_member on public.message_events
  for select using (public.is_org_member(org_id));
