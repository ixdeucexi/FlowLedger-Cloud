-- Fresh disposable PostgreSQL database only. Everything here is synthetic.
\set ON_ERROR_STOP on
begin;
\ir ../account-forecasts/fixture.sql
\ir ../../../supabase/migrations/20260715001742_bill_transaction_matching.sql
\ir ../../../supabase/migrations/20260715113446_collapse_plaid_mirrors_after_review.sql
\ir ../../../supabase/migrations/20261111155130_account_forecasts_and_savings_apy.sql
alter table public.transactions add column auto_matched boolean default false;
create table public.bill_date_moves(household_id uuid,budget_id uuid,bill_id text,
  from_date date,to_date date,custom_amount numeric,is_skipped boolean default false);
set constraints all immediate;
set local check_function_bodies=on;
\ir ../../../supabase/migrations/20261223084250_close_matched_bill_payment.sql

select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
insert into public.bills (id,user_id,household_id,budget_id,name,amount,due_day,frequency,start_date,next_payment_date,created_at)
select 'phone',user_id,household_id,budget_id,'Quarterly phone',55,22,'quarterly','2026-12-22','2026-12-22','fixture'
from public.bills where id='bill-1';
insert into public.transactions (id,user_id,household_id,budget_id,date,amount,category,note,
  source,plaid_account_id,plaid_transaction_id,review_status)
select 'first',user_id,household_id,budget_id,'2026-12-22',-37.93,'Other','Quarterly phone',
  'plaid','fake-provider-1','fake-post','needs_review'
from public.bills where id='phone';
select public.reconcile_transaction('first','bill','phone','2026-12-22',55,'partial',null);
-- Reproduce the old Mark paid action which wrote the estimate over the actual.
update public.monthly_overrides set paid_amount=55 where bill_id='phone';
create function test.confirm() returns jsonb language sql security invoker as $$
  select public.close_matched_bill_payment('first','phone','2026-12-22',37.93,55)
$$;
select test.assert(not has_function_privilege('anon',
  'public.close_matched_bill_payment(text,text,date,numeric,numeric)','execute'),'Anonymous RPC denied');
set local role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
select test.must_fail('select test.confirm()', 'Viewer cannot confirm', 'unavailable');
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
select test.must_fail('select test.confirm()', 'Other household cannot confirm', 'unavailable');
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select test.must_fail($$select public.close_matched_bill_payment('first','phone','2026-12-22',37,55)$$,
  'Stale rounded payment is rejected', 'amount changed');
select test.must_fail($$select public.close_matched_bill_payment('first','phone','2027-03-22',37.93,55)$$,
  'Another quarter is rejected', 'unavailable');
reset role;
insert into public.pending_plan_matches(user_id,household_id,budget_id,created_by,pending_plaid_transaction_id,
  target_id,target_name,occurrence_date,planned_amount,pending_amount,pending_transaction_date)
select user_id,household_id,budget_id,user_id,'hold',id,name,'2026-12-22',55,17.07,'2026-12-22'
from public.bills where id='phone';
select test.must_fail('select test.confirm()', 'Pending charge requires review first', 'Another payment');
update public.pending_plan_matches set status='ready_review' where pending_plaid_transaction_id='hold';
select test.must_fail('select test.confirm()', 'Ready for review still requires a decision', 'Another payment');
update public.pending_plan_matches set status='cancelled' where pending_plaid_transaction_id='hold';
update public.bill_transaction_matches set baseline_paid_amount=1 where transaction_id='first';
select test.must_fail('select test.confirm()', 'A manual paid amount cannot be lost','manual payment');
update public.bill_transaction_matches set baseline_paid_amount=0,baseline_actual_amount=1 where transaction_id='first';
select test.must_fail('select test.confirm()', 'Manual actual amount also blocks reclassification','manual payment');
update public.bill_transaction_matches set baseline_actual_amount=null where transaction_id='first';
insert into public.bill_date_moves(household_id,budget_id,bill_id,from_date,to_date)
select household_id,budget_id,id,'2027-03-22','2026-12-30' from public.bills where id='phone';
select test.must_fail('select test.confirm()', 'A second installment moved into this month','moved payment');
update public.bill_date_moves set from_date='2026-12-22',to_date='2027-01-01';
select test.must_fail('select test.confirm()', 'An installment moved out of this month','moved payment');
update public.bill_date_moves set to_date=from_date,custom_amount=55;
select test.must_fail('select test.confirm()', 'Date-specific price takes priority','separate amount');
update public.bill_date_moves set is_skipped=true;
update public.bills set is_debt=true where id='phone';
select test.must_fail('select test.confirm()', 'Debt cannot be closed here', 'bill changed');
update public.bills set is_debt=false where id='phone';
update public.monthly_overrides set custom_amount=62 where bill_id='phone';
select test.must_fail('select test.confirm()', 'A new estimate is not overwritten','amount changed');
update public.monthly_overrides set custom_amount=55 where bill_id='phone';
select test.must_fail('select test.confirm()', 'Matching estimate still protects the prior custom amount','amount changed');
select test.assert((select custom_amount=55 from public.monthly_overrides where bill_id='phone'),
  'A pre-existing monthly edit is preserved');
update public.monthly_overrides set custom_amount=null where bill_id='phone';
update public.transactions set auto_matched=true where id='first';
select test.must_fail('select test.confirm()', 'An automatic match cannot be converted manually','automatic match');
update public.transactions set auto_matched=null where id='first';
select test.must_fail('select test.confirm()', 'Uncertain automatic status cannot be converted manually','automatic match');
update public.transactions set auto_matched=false where id='first';
select test.assert((select settlement='partial' from public.bill_transaction_matches where transaction_id='first')
  and (select paid_amount=55 from public.monthly_overrides where bill_id='phone'),
  'Rejected requests leave payment records intact');

set local role authenticated;
select test.assert(test.confirm() @> '{"transaction":{"amount":-37.93,"review_allocations":[{"settlement":"full","amount":37.93,"plannedAmount":55}]},
  "override":{"paid_amount":37.93,"actual_amount":37.93,"custom_amount":37.93,"month":11,"year":2026}}',
  'Editor confirms the posted amount and receives both saved rows');
select test.assert(test.confirm()=test.confirm(),'Repeated confirmation is idempotent');
reset role;
select test.assert((select settlement='full' and matched_amount=37.93 and planned_amount=55
    from public.bill_transaction_matches where transaction_id='first')
  and (select r.settlement='full' and r.allocations=t.review_allocations and t.amount=-37.93
    from public.transaction_reconciliations r join public.transactions t on t.id=r.transaction_id where t.id='first')
  and (select amount=55 and frequency='quarterly' and next_payment_date='2026-12-22' from public.bills where id='phone')
  and (select count(*)=1 from public.monthly_overrides where bill_id='phone'),
  'Match, review and occurrence agree without changing recurring amount or cadence');
select public.undo_transaction_reconciliation('first');
select test.assert((select paid_amount=0 and actual_amount is null and paid_date is null and custom_amount is null
    from public.monthly_overrides where bill_id='phone')
  and (select amount=-37.93 and linked_bill_id is null from public.transactions where id='first'),
  'Undo restores planned amount and retains the original posted cash');
-- A second posted charge for the same date prevents accidental closure.
insert into public.transactions (id,user_id,household_id,budget_id,date,amount,category,note,
  source,plaid_account_id,plaid_transaction_id,review_status)
select 'second',user_id,household_id,budget_id,'2026-12-22',-10,'Other','Another payment',
  'plaid','fake-provider-1','another-post','needs_review'
from public.bills where id='phone';
select public.reconcile_transaction('first','bill','phone','2026-12-22',55,'partial',null);
select public.reconcile_transaction('second','bill','phone','2026-12-22',55,'partial',null);
select test.must_fail('select test.confirm()', 'Duplicate charge needs review', 'Another payment');
select public.undo_transaction_reconciliation('second');

-- Separate weekly installments remain independent, with an accurate monthly sum.
update public.bills set frequency='weekly',day_of_week=2 where id='phone';
update public.transactions set date='2026-12-29' where id='second';
select public.reconcile_transaction('second','bill','phone','2026-12-29',55,'partial',null);
select test.assert(test.confirm() @> '{"override":{"paid_amount":47.93,"actual_amount":47.93,"custom_amount":null}}',
  'Other installments are included in the month total without changing the per-date amount');
select test.assert((select settlement='partial' from public.transaction_reconciliations where transaction_id='second'),
  'Confirmation does not affect the next installment');
rollback;
