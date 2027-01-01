-- Only the person creating a workspace, in that same transaction, may become its first owner.
alter table public.organizations add column created_by uuid;
alter table public.organizations alter column created_by set default public.current_app_user_id();

create policy organizations_select_bootstrap on public.organizations
  for select using (created_by = public.current_app_user_id() and created_at = now());

drop policy memberships_insert_owner on public.memberships;
create policy memberships_insert_owner on public.memberships
  for insert with check (
    user_id = public.current_app_user_id() and role = 'owner'
    and exists (select 1 from public.organizations o
      where o.id = org_id and o.created_by = public.current_app_user_id() and o.created_at = now())
  );

-- New approvals must start undecided.
drop policy approvals_insert_member on public.approvals;
create policy approvals_insert_member on public.approvals
  for insert with check (
    public.is_org_member(org_id) and status = 'pending'
    and decided_by is null and decided_at is null and comment is null
  );
