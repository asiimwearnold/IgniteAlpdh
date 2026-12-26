alter table public.repositories add constraint repositories_org_id_id_key unique (org_id, id);
alter table public.tasks add constraint tasks_org_id_id_key unique (org_id, id);

alter table public.business_profiles drop constraint business_profiles_repository_id_fkey;
alter table public.business_profiles
  add constraint business_profiles_repository_same_org_fk
  foreign key (org_id, repository_id) references public.repositories (org_id, id) on delete cascade;

alter table public.tasks drop constraint tasks_repository_id_fkey;
alter table public.tasks
  add constraint tasks_repository_same_org_fk
  foreign key (org_id, repository_id) references public.repositories (org_id, id) on delete set null (repository_id);

alter table public.approvals drop constraint approvals_task_id_fkey;
alter table public.approvals
  add constraint approvals_task_same_org_fk
  foreign key (org_id, task_id) references public.tasks (org_id, id) on delete cascade;

create function public.guard_approval_decision()
returns trigger
language plpgsql
as $$
begin
  if old.org_id is distinct from new.org_id
    or old.task_id is distinct from new.task_id
    or old.requested_action is distinct from new.requested_action
    or old.requested_for is distinct from new.requested_for
    or old.expires_at is distinct from new.expires_at then
    raise exception 'Approval request details are immutable';
  end if;
  if old.status <> 'pending' or new.status not in ('approved', 'rejected') then
    raise exception 'Only pending approvals can be decided';
  end if;
  if new.decided_by is distinct from public.current_app_user_id() then
    raise exception 'Decision actor must be the current user';
  end if;
  return new;
end;
$$;

create trigger approvals_guard_decision
before update on public.approvals
for each row execute function public.guard_approval_decision();

create function public.decide_approval(target_approval_id uuid, decision public.approval_status, decision_comment text default null)
returns void
language plpgsql
as $$
declare
  current_user_id uuid := public.current_app_user_id();
  target_expires_at timestamptz;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if decision not in ('approved', 'rejected') then raise exception 'Decision must be approved or rejected'; end if;

  select a.expires_at into target_expires_at
  from public.approvals a
  where a.id = target_approval_id and a.status = 'pending' and public.is_org_member(a.org_id)
  for update;
  if not found then raise exception 'Pending approval not found'; end if;
  if target_expires_at is not null and target_expires_at <= now() then raise exception 'Approval has expired'; end if;

  update public.approvals
  set status = decision, decided_by = current_user_id, comment = decision_comment, decided_at = now()
  where id = target_approval_id and status = 'pending';
  if not found then raise exception 'Approval is no longer pending'; end if;
end;
$$;

revoke all on function public.decide_approval(uuid, public.approval_status, text) from public;
