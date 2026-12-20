-- Run with psql against a fresh, empty throwaway database. This fixture rolls back.
\set ON_ERROR_STOP on
begin;
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create schema private;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.role() returns text language sql as $$select current_setting('request.jwt.claim.role',true)$$;
create function public.is_household_member(uuid) returns boolean language sql as $$
  select $1='11111111-1111-4111-8111-111111111111' and auth.uid() is not null
$$;
create function public.is_household_editor(uuid) returns boolean language sql as $$
  select public.is_household_member($1) and auth.uid() in ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
$$;
create function private.is_household_editor(uuid) returns boolean language sql as $$select public.is_household_editor($1)$$;
create function private.forecast_account_details(uuid,uuid,text,boolean default false)
returns jsonb language sql as $$select jsonb_build_object('ref',$3)$$;
create table households(id uuid primary key);
create table budgets(id uuid primary key, household_id uuid);
create table household_plans(household_id uuid, tier text);
create table goals(id text primary key, household_id uuid, budget_id uuid, name text, goal_type text, current_amount numeric,
  target_amount numeric, closed_at timestamptz, archived_at timestamptz);
create table bills(id text primary key,household_id uuid,budget_id uuid,is_debt boolean);
create table transactions(id text primary key, household_id uuid, budget_id uuid, source text, pending boolean, amount numeric,
  removed_at timestamptz, deleted_at timestamptz, import_hash text, transfer_group_id text, linked_bill_id text,
  linked_plan_id text, review_status text, review_resolution text, category text, date text, match_reason text, plaid_transaction_id text);
create table transaction_reconciliations(id text);
create table plaid_accounts(id uuid primary key, household_id uuid, is_active boolean);
create table plaid_transactions(household_id uuid, plaid_transaction_id text, pending boolean, removed_at timestamptz,
  amount numeric, transaction_date date, plaid_account_id uuid, name text, merchant_name text);
grant usage on schema auth,private to authenticated;
grant select on all tables in schema public to authenticated;
\ir ../../../supabase/migrations/20260730063821_pending_plan_matches.sql
\ir ../../../supabase/migrations/20260730063922_optimize_pending_plan_matches.sql
\ir ../../../supabase/migrations/20260730070515_harden_pending_plan_matches.sql
\ir ../../../supabase/migrations/20260813173723_allow_manual_pending_activity_matches.sql
\ir ../../../supabase/migrations/20261022142938_allow_debt_linked_manual_matching.sql
\ir ../../../supabase/migrations/20261220091742_assign_pending_bucket.sql

insert into auth.users values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
insert into households values ('11111111-1111-4111-8111-111111111111');
insert into budgets select '22222222-2222-4222-8222-222222222222',id from households;
insert into household_plans select id,'pro' from households;
insert into plaid_accounts select '33333333-3333-4333-8333-333333333333',id,true from households;
insert into plaid_transactions
select household_id,charge.id,true,null,charge.amount,'2026-12-20',a.id,'Market',null
from plaid_accounts a cross join (values ('one',-25),('two',-30),('three',-40),('four',-10),('credit',20),('pending-hold:1',-30),('blank',-25)) charge(id,amount);
update plaid_transactions set name='Pending bank hold' where plaid_transaction_id='blank';
insert into goals
select x.id,b.household_id,b.id,x.id,'planned_expense',20,100,null,null
from budgets b cross join (values ('food'),('kids'),('closed'),('archived'),('savings'),('spent'),('legacy'),('foreign')) x(id);
update goals set closed_at=now() where id='closed';
update goals set archived_at=now() where id='archived';
update goals set goal_type='savings' where id='savings';
update goals set current_amount=target_amount where id='spent';
update goals set budget_id=null where id='legacy';
update goals set target_amount=45 where id='kids';
update goals set household_id=gen_random_uuid() where id='foreign';
insert into bills select 'power',household_id,id,false from budgets;

create function fixture_assert(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAILED %',label; end if;
  raise notice 'PASS %',label;
end$$;
create function fixture_error(statement text, expected text) returns void language plpgsql as $$
begin
  begin
    execute statement;
    set constraints all immediate;
  exception when others then
    if position(expected in sqlerrm)=0 then raise; end if;
    raise notice 'PASS rejected %',expected;
    return;
  end;
  raise exception 'FAILED expected error % for %',expected,statement;
end$$;
create function fixture_assign(charge text,bucket text,amount numeric,prior text default null,
  budget uuid default '22222222-2222-4222-8222-222222222222',account text default '33333333-3333-4333-8333-333333333333',
  dated date default '2026-12-20') returns jsonb language sql as $$
  select public.assign_pending_bucket(charge,bucket,'11111111-1111-4111-8111-111111111111',budget,amount,account,dated,prior)
$$;
set constraints all immediate;
select fixture_assert(not has_function_privilege('anon','public.assign_pending_bucket(text,text,uuid,uuid,numeric,text,date,text)','EXECUTE')
  and not has_function_privilege('authenticated','private.pending_bucket_total(uuid,uuid,text)','EXECUTE'),'anon and private helper restricted');
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
select fixture_error($q$select fixture_assign('one','food',25)$q$,'edit access');
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
reset role;
update household_plans set tier='free';
set role authenticated;
select fixture_error($q$select fixture_assign('one','food',25)$q$,'Pro plan');
reset role;
update household_plans set tier='pro';
set role authenticated;
select fixture_error($q$select fixture_assign('pending-hold:1','food',30)$q$,'transaction details');
select fixture_error($q$select fixture_assign('blank','food',25)$q$,'current pending expense');
select fixture_error($q$select fixture_assign('credit','food',20)$q$,'current pending expense');
select fixture_error($q$select fixture_assign('one','food',24)$q$,'current pending expense');
select fixture_error($q$select fixture_assign('one','food',25,dated=>'2026-12-19')$q$,'current pending expense');
select fixture_error($q$select fixture_assign('one','food',25,account=>'unknown')$q$,'no longer pending');
select fixture_error($q$select fixture_assign('one','food',25,budget=>gen_random_uuid())$q$,'valid household budget');
select fixture_error($q$select fixture_assign('one','food',25,budget=>null)$q$,'open spending bucket');
select fixture_error($q$select fixture_assign('one','closed',25)$q$,'open spending bucket');
select fixture_error($q$select fixture_assign('one','archived',25)$q$,'open spending bucket');
select fixture_error($q$select fixture_assign('one','foreign',25)$q$,'open spending bucket');
select fixture_error($q$select fixture_assign('one','savings',25)$q$,'open spending bucket');
select fixture_error($q$select fixture_assign('one','spent',25)$q$,'money left');
select fixture_assert(fixture_assign('four','legacy',10,budget=>null)->>'target_id'='legacy','null legacy budget matches only null');
select fixture_assert(fixture_assign('one','food',25)->>'target_type'='bucket','assignment');
select fixture_assert(fixture_assign('one','food',25)=fixture_assign('one','food',25),'identical retry');
select fixture_assert((select count(*)=0 from transactions) and (select current_amount=20 from goals where id='food'),'no expense or premature spending');
select fixture_error($q$select fixture_assign('one','kids',25)$q$,'assignment changed');
select fixture_error($q$select fixture_assign('one',null,25,'kids')$q$,'assignment changed');
update pending_plan_matches set target_type='bill',target_id='power' where pending_plaid_transaction_id='one';
delete from pending_plan_matches where pending_plaid_transaction_id='one';
select fixture_assert((select target_type='bucket' from pending_plan_matches where pending_plaid_transaction_id='one'),'other APIs cannot steal or drop a bucket assignment');
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
select fixture_assert(fixture_assign('one','kids',25,'food')->>'target_id'='kids','another household editor can reassign');
select fixture_assert(fixture_assign('one',null,25,'kids')->>'status'='cancelled','remove');
select fixture_assert(fixture_assign('one',null,25,'kids')->>'status'='cancelled','retry removal');
select fixture_assert(fixture_assign('one','food',25)->>'status'='active','reuse released assignment');
select fixture_assert((fixture_assign('two','food',30)->>'planned_amount')::numeric=55,'second assignment sees the remaining amount');
select fixture_error($q$select fixture_assign('three','food',40)$q$,'Other pending charges');
select fixture_assert((fixture_assign('three','kids',40)->>'planned_amount')::numeric=25,'lone overage retains split limit');
reset role;
update plaid_transactions set amount=-10 where plaid_transaction_id='three';
set role authenticated;
select fixture_error($q$select fixture_assign('three','food',40,'kids')$q$,'current pending expense');
select fixture_assert(fixture_assign('three','food',10,'kids')->>'target_id'='food','reassign after bank amount change');
reset role;
select fixture_assert((select private.pending_bucket_total(household_id,id,'food')=65 from budgets),'updated hold amount counted instead of stale amount');
reset role;
select fixture_error($q$delete from goals where id='food'$q$,'pending charges');
select fixture_error($q$update goals set archived_at=now() where id='food'$q$,'pending charges');
select fixture_error($q$update goals set closed_at=now() where id='food'$q$,'pending charges');
set role authenticated;
select fixture_assert(fixture_assign('three',null,40,'food')->>'status'='cancelled','remove even if the pending amount changed');
update pending_plan_matches set target_type='bill',target_id='power',status='active' where pending_plaid_transaction_id='three';
select fixture_assert((select target_type='bill' from pending_plan_matches where pending_plaid_transaction_id='three'),'released assignment can be matched to a bill');
select fixture_error($q$select fixture_assign('three','food',10)$q$,'another match');
reset role;
select fixture_error($q$update goals set target_amount=74 where id='food'$q$,'pending charges');
select fixture_error($q$update goals set current_amount=46 where id='food'$q$,'pending charges');
update goals set current_amount=45 where id='food';
select fixture_assert((select current_amount=45 from goals where id='food'),'available unreserved purchase');
update plaid_transactions set pending=false where plaid_transaction_id='one';
insert into transactions(id,household_id,budget_id,amount,source,date,review_status,plaid_transaction_id)
select 'posted',household_id,id,-20,'plaid','2026-12-21','needs_review','new-ledger' from budgets;
select set_config('request.jwt.claim.role','service_role',true);
update pending_plan_matches set posted_transaction_id='posted',posted_plaid_transaction_id='new-ledger',posted_amount=20,status='ready_review' where pending_plaid_transaction_id='one';
select fixture_error($q$select fixture_assign('one','kids',25,'food')$q$,'no longer pending');
select fixture_assert((select private.pending_bucket_total(household_id,id,'food')=50 from budgets),'ready_review uses actual posted amount once');
set constraints all deferred;
update goals set current_amount=65 where id='food';
update transactions set review_status='matched' where id='posted';
set constraints all immediate;
select fixture_assert((select private.pending_bucket_total(household_id,id,'food')=30 from budgets),'review completes only this assignment');
update goals set current_amount=45 where id='food';
update transactions set review_status='needs_review' where id='posted';
select fixture_assert((select private.pending_bucket_total(household_id,id,'food')=50 from budgets),'review Undo restores reservation');
update plaid_transactions set removed_at=now() where plaid_transaction_id='two';
update pending_plan_matches set status='expired' where pending_plaid_transaction_id='two';
update transactions set review_status='categorized' where id='posted';
update goals set closed_at=now() where id='food';
select fixture_assert((select status='cancelled' from pending_plan_matches where pending_plaid_transaction_id='two'),'closed bucket cannot revive expired link');
rollback;
