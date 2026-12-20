-- Run only on a fresh, empty PostgreSQL fixture database with psql. No live data.
\set ON_ERROR_STOP on
begin;
\ir ../account-forecasts/fixture.sql
\ir ../../../supabase/migrations/20261111155130_account_forecasts_and_savings_apy.sql
\ir ../../../supabase/migrations/20261220135710_approve_cross_month_manual_payment.sql
select test.assert(not has_function_privilege('anon','private.reconcile_manual_transaction(text,text,date,numeric,text)','execute')
  and has_function_privilege('authenticated','private.reconcile_manual_transaction(text,text,date,numeric,text)','execute'),
  'approval retains the prior RPC privileges');

insert into public.transactions(id,user_id,household_id,budget_id,date,amount,category,note,source,plaid_transaction_id,plaid_account_id,review_status)
select e.id,a.user_id,a.household_id,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',e.d,e.amount,'Food','Market',e.source,e.provider,e.account,e.status
from public.plaid_accounts a cross join (values
  ('entry','2026-12-30',-101,'manual',null,null,'legacy_reviewed'),
  ('similar','2026-12-30',-101,'manual',null,null,'legacy_reviewed'),
  ('payment','2027-01-02',-102.43,'plaid','posted','fake-provider-1','needs_review')
) e(id,d,amount,source,provider,account,status) where a.plaid_account_id='fake-provider-1';

insert into public.plaid_transactions(id,user_id,household_id,plaid_account_id,flowledger_transaction_id,plaid_transaction_id,
  transaction_date,name,amount,pending,raw,created_at,updated_at)
select gen_random_uuid(),user_id,household_id,id,'payment','posted','2027-01-02','Market',-102.43,false,
  '{"pending_transaction_id":"hold"}'::jsonb,now(),now() from public.plaid_accounts where plaid_account_id='fake-provider-1';

select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
create function test.approve(target text default 'entry', paid date default '2027-01-02', planned numeric default 101,
  settlement text default 'full') returns jsonb language sql security invoker as $$
  select public.reconcile_manual_transaction('payment',target,paid,planned,settlement)
$$;
select test.must_fail('select test.approve()','no unrelated cross-month replacement','verified pending match');
insert into public.pending_plan_matches(user_id,household_id,budget_id,created_by,pending_plaid_transaction_id,pending_account_id,
  target_type,target_id,target_name,occurrence_date,planned_amount,pending_amount,pending_transaction_date,status,
  posted_transaction_id,posted_plaid_transaction_id,posted_amount)
select auth.uid(),household_id,budget_id,auth.uid(),'hold','00000000-0000-4000-8000-000000000001',
  'manual',id,'Market',date::date,101,100,'2026-12-31','ready_review','payment','posted',102.43 from public.transactions where id='entry';

set role authenticated;
select test.must_fail($q$select test.approve('similar')$q$,'other entry with same amount and date','verified pending match');
select test.must_fail($q$select test.approve(paid=>'2027-01-03')$q$,'stale posted date','posted transaction date changed');
select test.must_fail($q$select test.approve(planned=>100.99)$q$,'stale plan amount','verified pending match');
select test.must_fail($q$select test.approve(settlement=>'exact')$q$,'amount changed since pending','verified pending match');
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
select test.must_fail('select test.approve()','viewer access denied','edit access');
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
reset role;

-- Seed malformed prior states without bypassing the immutable-link trigger.
create function test.seed_link(patch jsonb) returns void language plpgsql as $$
declare saved public.pending_plan_matches;
begin
  delete from public.pending_plan_matches where target_id='entry' returning * into saved;
  insert into public.pending_plan_matches select * from jsonb_populate_record(saved,patch);
end $$;

-- Each attempted edit runs in its own rolled-back subtransaction.
do $$
declare attempt text;
begin
  foreach attempt in array array[
    $q$select test.seed_link(jsonb_build_object('status','cancelled'))$q$,
    $q$select test.seed_link(jsonb_build_object('status','expired'))$q$,
    $q$select test.seed_link(jsonb_build_object('status','active'))$q$,
    $q$select test.seed_link(jsonb_build_object('target_type','bill'))$q$,
    $q$select test.seed_link(jsonb_build_object('occurrence_date','2026-12-31'))$q$,
    $q$select test.seed_link(jsonb_build_object('pending_transaction_date','2026-11-30'))$q$,
    $q$select test.seed_link(jsonb_build_object('planned_amount',100))$q$,
    $q$select test.seed_link(jsonb_build_object('posted_amount',102.42))$q$,
    $q$select test.seed_link(jsonb_build_object('posted_transaction_id',null))$q$,
    $q$select test.seed_link(jsonb_build_object('posted_plaid_transaction_id','other'))$q$,
    $q$select test.seed_link(jsonb_build_object('pending_account_id','00000000-0000-4000-8000-000000000002'))$q$,
    $q$select test.seed_link(jsonb_build_object('budget_id',null))$q$,
    $q$select test.seed_link(jsonb_build_object('household_id','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'))$q$,
    $q$update plaid_transactions set amount=-100$q$,
    $q$update plaid_transactions set transaction_date='2027-01-03'$q$,
    $q$update plaid_transactions set raw='{"pending_transaction_id":"other"}'$q$,
    $q$update plaid_transactions set removed_at=now()$q$,
    $q$update plaid_transactions set pending=true$q$,
    $q$update plaid_transactions set flowledger_transaction_id='other'$q$,
    $q$update plaid_transactions set plaid_account_id='00000000-0000-4000-8000-000000000002'$q$
  ] loop
    begin
      execute attempt;
      perform test.must_fail('select test.approve()',attempt,'verified pending match');
      raise sqlstate 'P9001';
    exception when sqlstate 'P9001' then null;
    end;
  end loop;
end $$;

savepoint same_month;
update transactions set date='2027-01-01' where id='similar';
select test.assert(test.approve('similar')->>'resolution'='manual','same month still supports unlinked entries');
rollback to same_month;

savepoint same_id;
update plaid_transactions set raw='{}' where plaid_transaction_id='posted';
select test.seed_link(jsonb_build_object('pending_plaid_transaction_id','posted'));
select test.assert(test.approve()->>'resolution'='manual','bank kept the same provider ID');
rollback to same_id;

set role authenticated;
select test.assert(test.approve()->>'resolution'='manual','household editor approves the original entry and changed final amount');
select test.must_fail('select test.approve()','second approval blocked','already been reviewed');
reset role;
select test.assert((select removed_at is not null from transactions where id='entry')
  and (select removed_at is null from transactions where id='similar')
  and (select linked_plan_id='entry' and review_status='matched' and amount=-102.43 from transactions where id='payment')
  and (select count(*)=1 from transaction_reconciliations where transaction_id='payment'),
  'only the selected manual row was replaced and only one review was recorded');
rollback;
