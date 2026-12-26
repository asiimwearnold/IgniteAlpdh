-- Enforce tenant consistency even for service-role writes and background workers.
alter table public.repositories add constraint repositories_org_id_id_key unique (org_id, id);
alter table public.tasks add constraint tasks_org_id_id_key unique (org_id, id);

alter table public.business_profiles
  add constraint business_profiles_repository_same_org_fk
  foreign key (org_id, repository_id)
  references public.repositories (org_id, id) on delete cascade;

alter table public.tasks drop constraint tasks_repository_id_fkey;
alter table public.tasks
  add constraint tasks_repository_same_org_fk
  foreign key (org_id, repository_id)
  references public.repositories (org_id, id) on delete set null (repository_id);

alter table public.approvals drop constraint approvals_task_id_fkey;
alter table public.approvals
  add constraint approvals_task_same_org_fk
  foreign key (org_id, task_id)
  references public.tasks (org_id, id) on delete cascade;

-- The first owner must be created atomically with the organization. This avoids
-- a window where an organization exists without any member able to access it.
create function public.create_organization(org_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_org_id uuid;
  current_user_id uuid := (select auth.uid());
  clean_name text := trim(org_name);
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if clean_name is null or length(clean_name) < 1 or length(clean_name) > 120 then
    raise exception 'Organization name must be between 1 and 120 characters' using errcode = '22023';
  end if;

  insert into public.organizations (name) values (clean_name) returning id into new_org_id;
  insert into public.memberships (org_id, user_id, role) values (new_org_id, current_user_id, 'owner');
  return new_org_id;
end;
$$;

revoke all on function public.create_organization(text) from public;
grant execute on function public.create_organization(text) to authenticated;

-- Clients may decide a pending approval, but must not be able to rewrite the
-- action they are approving. Route the transition through this atomic function.
drop policy if exists "members can decide pending approvals" on public.approvals;
revoke update on public.approvals from authenticated;

create function public.decide_approval(
  target_approval_id uuid,
  decision public.approval_status,
  decision_comment text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  target_org_id uuid;
  target_expiry timestamptz;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if decision not in ('approved'::public.approval_status, 'rejected'::public.approval_status) then
    raise exception 'Decision must be approved or rejected' using errcode = '22023';
  end if;

  select a.org_id, a.expires_at into target_org_id, target_expiry
  from public.approvals a
  where a.id = target_approval_id and a.status = 'pending'
  for update;

  if target_org_id is null or not public.is_org_member(target_org_id) then
    raise exception 'Pending approval not found' using errcode = 'P0002';
  end if;
  if target_expiry is not null and target_expiry <= now() then
    raise exception 'Approval has expired' using errcode = '22023';
  end if;

  update public.approvals
  set status = decision,
      decided_by = current_user_id,
      comment = decision_comment,
      decided_at = now()
  where id = target_approval_id and status = 'pending';

  if not found then
    raise exception 'Approval is no longer pending' using errcode = '40001';
  end if;
end;
$$;

revoke all on function public.decide_approval(uuid, public.approval_status, text) from public;
grant execute on function public.decide_approval(uuid, public.approval_status, text) to authenticated;

-- Realtime carries only tenant-filtered records; RLS remains the authorization boundary.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tasks'
  ) then
    alter publication supabase_realtime add table public.tasks;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'approvals'
  ) then
    alter publication supabase_realtime add table public.approvals;
  end if;
end;
$$;
