-- Runs in the isolated variable_bills savepoint after the actual auto-match.
-- Restore helpers omitted by the minimal account-forecast fixture.
\ir ../../../supabase/migrations/20260820072711_route_spending_bucket_remainder.sql
\ir ../../../supabase/migrations/20261222022746_plan_auto_bill_savings.sql

insert into public.household_settings(household_id,budget_id,payment_method,debt_payoff_enabled,time_zone)
select household_id,budget_id,'snowball',true,'UTC' from public.bills where id='debt-1'
on conflict(household_id) do update set payment_method='snowball',debt_payoff_enabled=true,time_zone='UTC';
update public.bills set due_day=extract(day from current_date),balance=1000 where id='debt-1';

create function test.route(d date default current_date,increment numeric default 9.74,
  existing_id text default null,previous numeric default 0,sources jsonb default '[]',prior jsonb default '[]')
returns jsonb language sql as $$
  select public.plan_auto_bill_savings('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','tx-hold-under', d, case when d is not null then 'debt-1' end,
    increment,existing_id,previous,sources,prior,
    jsonb_build_array(jsonb_build_object('billId','debt-1','billName','FAKE loan',
      'payment',increment+previous,'paymentDate',d,'balanceBefore',920,'balanceAfter',920-previous-increment,'paidOff',false)))
$$;
create function test.release() returns jsonb language sql as $$
  select public.release_auto_bill_savings('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','tx-hold-under')
$$;

create function test.rejected(command text,expected text)
returns boolean language plpgsql security invoker as $$
begin
  execute command;
  return false;
exception when others then
  if sqlerrm not like '%'||expected||'%' then raise; end if;
  return true;
end
$$;
savepoint no_target;
set local role authenticated;
select test.editor();
select test.assert(test.route(null,0)->>'status'='available','No eligible payment leaves the difference available');
select test.assert(test.route()->>'status'='available' and not exists(select 1 from public.extra_payments),
  'A consumed decision never rolls over on a later sync');
rollback to no_target;

savepoint blocked;
set local role authenticated;
select test.editor();
select test.assert(test.rejected('select test.route(current_date,10)','Savings or plan changed'),
  'A rollover may not exceed the verified difference');
select test.assert(test.rejected('select test.route(current_date - 1)','Savings or plan changed'),
  'An old payment date is ineligible');
select test.assert(test.rejected($q$select test.route((date_trunc('month',current_date)+interval '2 months')::date)$q$,
  'Savings or plan changed'),'No open-ended monthly carryover');
select test.assert(test.rejected($q$select public.release_auto_bill_savings('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1','tx-hold-under')$q$,'Household editor access'),
  'Another budget cannot receive or release this money');
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select test.assert(test.rejected('select test.route()','Refresh this bill match'),'Another member cannot route the editor’s savings');
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
select test.assert(test.rejected('select test.route()','Household editor access'),'Viewer cannot change the plan');
select test.editor();
reset role;
update public.household_settings set debt_payoff_enabled=false;
select test.assert(test.rejected('select test.route()','Snowball planning is disabled'),'Disabled snowball keeps the money available');
update public.household_settings set debt_payoff_enabled=true;
update public.bills set debt_payment_pauses=jsonb_build_array(jsonb_build_object(
  'start_date',current_date,'resume_date',current_date+1)) where id='debt-1';
select test.assert(test.rejected('select test.route()','payment is unavailable'),'Paused debts receive no extra');
update public.bills set debt_payment_pauses='[]',funding_account_ref='bank:00000000-0000-4000-8000-000000000002'
  where id='debt-1';
select test.assert(test.rejected('select test.route()','same checking account'),'No routing across checking accounts');
update public.bills set funding_account_ref=null,balance=85 where id='debt-1';
select test.assert(test.rejected('select test.route()','Debt balance changed'),'The installment and extra cannot exceed principal');
select test.assert((select status='pending' from private.auto_bill_savings where transaction_id='tx-hold-under')
  and not exists(select 1 from public.extra_payments),'A stale or rejected preview never consumes the decision');
rollback to blocked;

savepoint next_month;
update public.bills set due_day=1 where id='debt-1';
set local role authenticated;
select test.editor();
select test.assert(test.route((date_trunc('month',current_date)+interval '1 month')::date,3.20)->>'status'='routed',
  'Limited room can roll a partial contribution into the next month');
select test.assert((select amount=3.20 and payment_date=(date_trunc('month',current_date)+interval '1 month')::date
    and sources->0 @> '{"type":"bill_surplus","debtId":"debt-1","reviewTransactionId":"tx-hold-under",
                       "autoRollover":true,"pendingBalanceApply":true,"amount":3.2}'::jsonb from public.extra_payments)
  and (test.savings()->0->>'amount')::numeric - (test.savings()->0->>'routed_amount')::numeric = 6.54,
  'Unallocated savings stay available');
rollback to next_month;

savepoint combined;
insert into public.extra_payments(id,user_id,household_id,budget_id,year,month,amount,payment_date,sources,allocations)
select 'prior',user_id,household_id,budget_id,extract(year from current_date),extract(month from current_date)-1,
  15,current_date,'[{"type":"manual","amount":15,"pendingBalanceApply":true}]',
  jsonb_build_array(jsonb_build_object('billId',id,'billName',name,'payment',15,'paymentDate',current_date,
    'balanceBefore',920,'balanceAfter',905,'paidOff',false))
from public.bills where id='debt-1';
set local role authenticated;
select test.editor();
select test.assert(test.rejected('select test.route()','Savings or plan changed'),
  'A missing or stale month snapshot cannot overwrite someone else’s plan');
select test.assert((select test.route(current_date,9.74,id,amount,sources,allocations)->>'status'='routed'
  from public.extra_payments where id='prior'),'A current snapshot appends to a pending extra');
select test.assert((select amount=24.74 and jsonb_array_length(sources)=2
  and (allocations->0->>'payment')::numeric=24.74 from public.extra_payments where id='prior'),
  'The regular payment and bill savings are counted exactly once');
select test.assert(test.release()->>'status'='released','Release a shared payment contribution');
select test.assert((select amount=15 and sources='[{"type":"manual","amount":15,"pendingBalanceApply":true}]'::jsonb
  and (allocations->0->>'payment')::numeric=15 and (allocations->0->>'balanceAfter')::numeric=905
  from public.extra_payments where id='prior'),'Make available preserves earlier snowball funding');
rollback to combined;

set local role authenticated;
select test.editor();
select test.assert((test.route()->>'status')='routed','A verified savings decision attaches a pending source');
select test.assert(test.route()->>'status'='routed' and (select count(*)=1 and sum(amount)=9.74 from public.extra_payments),
  'A second client cannot roll the same bill savings twice');
select test.assert((select balance=1000 from public.bills where id='debt-1'),'Planned funds do not pay down debt early');
select test.assert(test.rejected($q$select public.undo_transaction_reconciliation('tx-hold-under')$q$,'Make the savings available'),
  'Undo match cannot orphan an active rollover');
select test.assert(test.rejected($q$update public.extra_payments set sources='[]'$q$,'Make the bill savings available'),
  'A stale planner cannot discard active savings');
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select test.assert(test.rejected('select test.release()','Refresh this bill match'),'Only the assigning editor can release');
select test.editor();
reset role;

savepoint bank_correction;
set local role service_role;
select test.service();
update public.transactions set amount=-90.27 where id='tx-hold-under';
reset role;
select test.assert(not exists(select 1 from public.extra_payments)
  and (select status='released' from private.auto_bill_savings where transaction_id='tx-hold-under'),
  'A real bank correction withdraws an unposted contribution');
rollback to bank_correction;

savepoint posted_rollover;
insert into public.transactions(id,user_id,household_id,budget_id,date,amount,source,category,note,review_status)
select 'posted-extra',user_id,household_id,budget_id,current_date::text,-9.74,'plaid','Debt','FAKE loan','needs_review'
  from public.bills where id='debt-1';
set local role authenticated;
select test.editor();
select public.reconcile_snowball_transaction('posted-extra','debt-1',current_date,9.74,'exact',null);
select test.assert(test.rejected('select test.release()','already posted'),'Posted money cannot be released');
set local role service_role;
select test.service();
update public.transactions set amount=-90.27 where id='tx-hold-under';
reset role;
select test.assert((select amount=-90.27 from public.transactions where id='tx-hold-under')
  and (select amount=9.74 from public.extra_payments)
  and (select balance=990.26 from public.bills where id='debt-1'),
  'Bank corrections still import without unwinding a posted contribution');
rollback to posted_rollover;

set local role authenticated;
select test.editor();
select test.assert(test.release()->>'status'='released','Release removes only the planned extra');
select test.assert(test.release()->>'status'='released' and test.route()->>'status'='released'
  and not exists(select 1 from public.extra_payments),'Make available is idempotent and prevents automatic re-routing');
select test.assert((select auto_matched and review_status='matched' and linked_bill_id='under-plan'
    from public.transactions where id='tx-hold-under')
  and (select paid_amount=90.26 from public.monthly_overrides where bill_id='under-plan')
  and (select balance=1000 from public.bills where id='debt-1'),
  'The original posted bill and debt principal are untouched');
select public.undo_transaction_reconciliation('tx-hold-under');
select test.assert(test.savings()='[]'::jsonb,'After release, the separate manual Undo action still works');
reset role;
