create table public.approval_phone_allowlist (
  org_id uuid not null,
  user_id uuid not null,
  phone_number text not null check (phone_number ~ '^\+[1-9][0-9]{7,14}$'),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (org_id, phone_number),
  foreign key (org_id, user_id) references public.memberships (org_id, user_id) on delete cascade
);

create index approval_phone_allowlist_user_idx on public.approval_phone_allowlist (org_id, user_id);

alter table public.approval_phone_allowlist enable row level security;
-- Do not FORCE RLS here: the SECURITY DEFINER resolver must locate a verified
-- sender before an app.user_id exists. The app role is not the table owner and
-- has no BYPASSRLS privilege, so normal app queries still use the member policy.

create policy approval_phone_allowlist_select_member on public.approval_phone_allowlist
  for select using (public.is_org_member(org_id));

revoke all on public.approval_phone_allowlist from public;
grant select on public.approval_phone_allowlist to ignite_alpha_app;

create policy message_events_insert_member on public.message_events
  for insert with check (public.is_org_member(org_id));

create function public.resolve_approval_sender(target_approval_id uuid, target_phone text)
returns table (org_id uuid, user_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  sender_org_id uuid;
  sender_user_id uuid;
begin
  for sender_org_id, sender_user_id in
    select p.org_id, p.user_id from public.approval_phone_allowlist p
    where p.phone_number = target_phone and p.verified_at is not null
  loop
    perform set_config('app.user_id', sender_user_id::text, true);
    if exists (
      select 1 from public.approvals a
      where a.id = target_approval_id and a.org_id = sender_org_id and a.requested_for = sender_user_id
    ) then
      return query select sender_org_id, sender_user_id;
      return;
    end if;
  end loop;
end;
$$;

revoke all on function public.resolve_approval_sender(uuid, text) from public;
grant execute on function public.resolve_approval_sender(uuid, text) to ignite_alpha_app;

grant execute on function public.decide_approval(uuid, public.approval_status, text) to ignite_alpha_app;
