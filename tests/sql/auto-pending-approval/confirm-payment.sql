-- Install the new policy after testing migration and release of historic
-- automatic savings. Use its real posting, review, debt-sync and undo paths.
alter table public.bill_date_moves add column is_skipped boolean not null default false;
\ir ../../../supabase/migrations/20261223084250_close_matched_bill_payment.sql
\ir ../../../supabase/migrations/20261224224335_confirm_matched_payment_difference.sql

savepoint payment_difference;
\ir ../../../supabase/migrations/20260715001742_bill_transaction_matching.sql
\ir ../../../supabase/migrations/20260721030354_preserve_reconciled_bill_links.sql
\ir ../../../supabase/migrations/20260827235209_optimize_startup_debt_sync.sql
revoke execute on function public.unmatch_transaction_from_bill(text) from authenticated;
revoke insert,update,delete on public.bill_transaction_matches from authenticated;
select test.assert(not has_function_privilege('anon',
  'public.close_matched_bill_payment(text,text,date,numeric,numeric)','execute')
  and not has_function_privilege('authenticated',
  'private.try_pending_auto_match(public.pending_plan_matches,public.transactions,numeric)','execute'),
  'Automatic matching and closing keep their original role boundaries');

-- Older confirmed ordinary matches can have a missing linked ID. Require
-- the actual reconciliation and canonical reason, then restore that link.
savepoint older_bill;
insert into public.transactions(id,user_id,household_id,budget_id,date,amount,category,note,
  source,plaid_account_id,plaid_transaction_id,review_status)
select 'prior',user_id,household_id,budget_id,test.due()::text,-80,'Other',name,
  'plaid','fake-provider-1','fake-ordinary','needs_review' from public.bills where id='under-plan';
select test.editor();
select public.reconcile_transaction('prior','bill','under-plan',test.due(),100,'partial',null);
alter table public.transactions disable trigger transactions_preserve_reconciled_bill_link;
update public.transactions set linked_bill_id='above-plan' where id='prior';
select test.must_fail($$select public.close_matched_bill_payment('prior','under-plan',test.due(),80,100)$$,
  'Conflicting canonical link rejected','unavailable');
update public.transactions set linked_bill_id=null,match_reason=null where id='prior';
select test.must_fail($$select public.close_matched_bill_payment('prior','under-plan',test.due(),80,100)$$,
  'Missing link requires confirmed match reason','unavailable');
update public.transactions set match_reason='confirmed_bill_match' where id='prior';
alter table public.transactions enable trigger transactions_preserve_reconciled_bill_link;
select test.assert(public.close_matched_bill_payment('prior','under-plan',test.due(),80,100)
  @> '{"transaction":{"linked_bill_id":"under-plan"},"override":{"paid_amount":80,"custom_amount":80}}',
  'Ordinary charge with verified review and missing link can be closed');
select public.undo_transaction_reconciliation('prior');
select test.assert((select paid_amount=0 and custom_amount is null from public.monthly_overrides where bill_id='under-plan'),
  'Undo works on repaired ordinary match');
rollback to older_bill;

-- A $90 monthly debt posted for $86 five days before its moved due date.
insert into public.bills(id,user_id,household_id,budget_id,name,amount,category,due_day,created_at,is_debt,balance)
select 'discover',user_id,household_id,budget_id,'Discover',90,'Debt',22,'fixture',true,1000
from public.bills where id='bill-1';
insert into public.bill_date_moves(id,household_id,budget_id,bill_id,from_date,to_date)
select 'move',household_id,budget_id,id,'2026-12-22','2026-12-28' from public.bills where id='discover';
insert into public.transactions(id,user_id,household_id,budget_id,date,amount,category,note,
  source,plaid_account_id,plaid_transaction_id,review_status)
select 'paid',user_id,household_id,budget_id,'2026-12-23',-86,'Other',name,
  'plaid','fake-provider-1','fake-discover','needs_review' from public.bills where id='discover';
select test.editor();
select public.reconcile_transaction('paid','bill','discover','2026-12-28',90,'partial',null);
select public.sync_due_debt_transactions('2026-12-24','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select test.assert((select balance=914 from public.bills where id='discover')
  and (select debt_applied_bill_id='discover' and debt_applied_amount=86 from public.transactions where id='paid'),
  'Only the posted principal has been applied before the editor confirms');
create function test.close_debt() returns jsonb language sql security invoker as $$
  select public.close_matched_bill_payment('paid','discover','2026-12-28',86,90)
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
select test.must_fail('select test.close_debt()', 'Viewer cannot close a debt', 'unavailable');
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
select test.must_fail('select test.close_debt()', 'Other household cannot close a debt', 'unavailable');
select test.editor();
select test.must_fail($$select public.close_matched_bill_payment('paid','discover','2026-12-23',86,90)$$,
  'Posting date cannot replace the reviewed occurrence', 'unavailable');
select test.must_fail($$select public.close_matched_bill_payment('paid','discover','2026-12-28',87,90)$$,
  'Stale amount rejected', 'amount changed');
reset role;
savepoint stale;
update public.transactions set debt_applied_amount=85 where id='paid';
select test.must_fail('select test.close_debt()', 'Changed principal rejected','bill changed');
update public.transactions set debt_applied_amount=86,debt_applied_bill_id='debt-1' where id='paid';
select test.must_fail('select test.close_debt()', 'Other debt rejected','bill changed');
rollback to stale;
update public.monthly_overrides set planned_debt_amount=95 where bill_id='discover';
select test.must_fail('select test.close_debt()', 'Edited plan rejected','bill amount changed');
rollback to stale;
update public.bill_transaction_matches set baseline_paid_amount=5 where transaction_id='paid';
select test.must_fail('select test.close_debt()', 'Cannot misattribute a manual amount','manual payment');
rollback to stale;
update public.monthly_overrides set custom_amount=90 where bill_id='discover';
select test.must_fail('select test.close_debt()', 'Pre-existing manual estimate protected','bill amount changed');
rollback to stale;
update public.monthly_overrides set planned_debt_amount=90,required_debt_amount=80 where bill_id='discover';
select test.must_fail('select test.close_debt()', 'Optional debt extra cannot be released twice','optional extra');
rollback to stale;
insert into public.bill_date_moves(id,household_id,budget_id,bill_id,from_date,to_date)
select 'second-move',household_id,budget_id,id,'2027-01-22','2026-12-28' from public.bills where id='discover';
select test.must_fail('select test.close_debt()', 'Multiple obligations on one date rejected','More than one payment');
rollback to stale;
savepoint snapshot;
update public.monthly_overrides set planned_debt_amount=90,required_debt_amount=90 where bill_id='discover';
select test.assert(test.close_debt() @> '{"override":{"planned_debt_amount":90,"required_debt_amount":90}}',
  'Saved debt requirement and plan are unchanged');
rollback to snapshot;
set local role authenticated;
select test.assert(test.close_debt() @> '{"transaction":{"amount":-86,"review_allocations":[{"settlement":"full","amount":86,"plannedAmount":90}]},
  "override":{"paid_amount":86,"actual_amount":86,"custom_amount":null,"planned_debt_amount":null,"required_debt_amount":null,"paid_date":"2026-12-23"}}',
  'Editor closes the moved installment without changing its amount, date or schedule');
select test.assert(test.close_debt()=test.close_debt(), 'A retry is idempotent');
reset role;
select public.sync_due_debt_transactions('2026-12-24','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select test.assert((select balance=914 and amount=90 and due_day=22 from public.bills where id='discover')
  and (select settlement='full' and matched_amount=86 and planned_amount=90 and occurrence_date='2026-12-28'
    from public.bill_transaction_matches where transaction_id='paid')
  and (select r.settlement='full' and r.allocations=t.review_allocations and t.debt_applied_amount=86
    from public.transaction_reconciliations r join public.transactions t on t.id=r.transaction_id where t.id='paid')
  and not exists (select 1 from public.extra_payments),
  'A second sync leaves principal at $914. No new spending or automatic rollover');
select public.undo_transaction_reconciliation('paid');
select public.sync_due_debt_transactions('2026-12-24','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select test.assert((select balance=1000 and amount=90 from public.bills where id='discover')
  and (select amount=-86 and linked_bill_id is null and debt_applied_amount=0 from public.transactions where id='paid')
  and (select paid_amount=0 and actual_amount is null from public.monthly_overrides where bill_id='discover'),
  'Undo restores principal once and keeps the bank debit');

-- The posting and the original hold agree for all three payments.
update public.bills set is_debt=true,balance=1000 where id='edited-plan';
insert into public.monthly_overrides(id,user_id,bill_id,month,year,custom_amount,household_id,budget_id)
select 'custom',user_id,id,extract(month from test.due())-1,extract(year from test.due()),114.70,
  household_id,budget_id from public.bills where id='under-plan';
set local role authenticated;
select test.editor();
select test.assign('hold-under','under-plan',estimate=>114.70);
select test.assign('hold-edited','edited-plan',estimate=>100);
select test.assign('hold-above','above-plan',estimate=>100);
set local role service_role;
select test.service();
select test.post('hold-under');
select test.post('hold-edited');
select test.post('hold-above');
set local role authenticated;
select test.editor();
select test.assert(test.auto('hold-under') and test.auto('hold-edited') and test.auto('hold-above'),
  'Both smaller payments and the larger debit still auto-match');
reset role;
select test.assert((select count(*)=2 from public.bill_transaction_matches m join public.transactions t on t.id=m.transaction_id
    where t.auto_matched and m.settlement='partial' and t.review_allocations->0->>'settlement'='partial'
      and m.transaction_id in ('tx-hold-under','tx-hold-edited'))
  and (select settlement='full' from public.bill_transaction_matches where transaction_id='tx-hold-above')
  and not exists (select 1 from private.auto_bill_savings)
  and not exists (select 1 from public.extra_payments),
  'Lower bills and debts wait for a choice, overpayment behavior is unchanged');
set local role authenticated;
select test.assert(public.close_matched_bill_payment('tx-hold-under','under-plan',test.due(),90.26,114.70)
   @> '{"transaction":{"auto_matched":true,"review_allocations":[{"settlement":"full"}]},"override":{"custom_amount":114.70}}',
  'Automatic bill retains existing estimate on confirmation');
select test.assert(public.close_matched_bill_payment('tx-hold-edited','edited-plan',test.due(),84.55,100)
   @> '{"transaction":{"auto_matched":true,"review_allocations":[{"settlement":"full"}]},"override":{"paid_amount":84.55}}',
  'Automatic debt confirmation before principal sync only settles the matched amount');
reset role;
select public.sync_due_debt_transactions(test.due(),'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select test.assert((select balance=915.45 from public.bills where id='edited-plan')
  and not exists (select 1 from private.auto_bill_savings)
  and not exists (select 1 from public.extra_payments),
  'Confirming an auto-match does not route its remainder or overstate principal');
select public.undo_transaction_reconciliation('tx-hold-under');
select test.assert((select custom_amount=114.70 and paid_amount=0 from public.monthly_overrides where id='custom')
  and not test.auto('hold-under'), 'Auto-match undo retains custom estimate and never reapproves silently');
rollback to payment_difference;
