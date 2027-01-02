#!/usr/bin/env bash
# Usage: TEST_DATABASE_URL=postgres://owner@host/empty_db npm run test:rls
# Use a throwaway database: this creates tables and a role.
set -euo pipefail
: "${TEST_DATABASE_URL:?set TEST_DATABASE_URL to an empty throwaway database}"
cd "$(dirname "$0")/.."
run() { psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -qtA "$@"; }
run -c "do \$\$ begin if not exists (select from pg_roles where rolname='ignite_alpha_app') then create role ignite_alpha_app nologin; end if; end \$\$;"
for file in db/migrations/*.sql; do run -f "$file" >/dev/null; done
run >/dev/null <<'SQL'
create role rls_test nologin nobypassrls;
grant rls_test to current_user;
grant usage on schema public to rls_test;
grant select, insert, update, delete on all tables in schema public to rls_test;
SQL

A=11111111-1111-1111-1111-111111111111
B=22222222-2222-2222-2222-222222222222
ORG=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa
TASK=bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb
as() { echo "set role rls_test; begin; set local app.user_id='$1'; $2; commit;"; }
allow() { run -c "$(as "$1" "$2")" >/dev/null && echo "ok   $3"; }
deny() {
  if out=$(run -c "$(as "$1" "$2")" 2>&1); then echo "FAIL $3"; exit 1; fi
  grep -q 'row-level security' <<<"$out" || { echo "FAIL $3: $out"; exit 1; }
  echo "ok   $3"
}
approval="insert into approvals(org_id,task_id,status,requested_action) values('$ORG','$TASK'"

allow $A "insert into organizations(id,name) values('$ORG','t'); insert into memberships values('$ORG','$A','owner')" "creator becomes owner"
deny $B "insert into memberships values('$ORG','$B','owner')" "stranger cannot join"
allow $A "insert into tasks(id,org_id,agent,title,created_by) values('$TASK','$ORG','devbot','t','$A')" "member creates task"
deny $A "$approval,'approved','{}')" "cannot insert approved approval"
allow $A "$approval,'pending','{}')" "pending approval allowed"
