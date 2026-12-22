-- Run only with psql in a fresh disposable database. All rows are synthetic.
\set ON_ERROR_STOP on
begin;
\ir ../account-forecasts/fixture.sql
\ir ../../../supabase/migrations/20260715113446_collapse_plaid_mirrors_after_review.sql
\ir ../../../supabase/migrations/20261111155130_account_forecasts_and_savings_apy.sql

-- Match the public wrapper and private Undo used with the live review RPC.
alter function public.undo_transaction_reconciliation(text) set schema private;
create function public.undo_transaction_reconciliation(p_transaction_id text) returns jsonb
  language sql security invoker set search_path='' as $$
    select private.undo_transaction_reconciliation(p_transaction_id)
  $$;
revoke all on function public.undo_transaction_reconciliation(text) from public, anon;
grant execute on function public.undo_transaction_reconciliation(text) to authenticated;
set constraints all immediate;
set local check_function_bodies=on;
\ir ../../../supabase/migrations/20261222144500_reconcile_early_income.sql

-- The monthly amount changes in January. Its original payday has been skipped
-- and replaced with a manually entered December deposit.
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
insert into public.incomes(id,user_id,household_id,budget_id,name,amount,frequency,start_date,
  next_payment_date,amount_history,excluded_dates,deposit_account_ref)
select 'pay',user_id,household_id,budget_id,'Payroll',1300,'monthly','2026-09-04','2026-09-04',
  '[{"effective_from":"2027-01-01","amount":1500}]','["2027-01-04"]',
  'bank:00000000-0000-4000-8000-000000000001'
from public.incomes where id='income-1';

insert into public.transactions(id,user_id,household_id,budget_id,date,amount,category,note,
  source,plaid_account_id,plaid_transaction_id,review_status)
select v.id,user_id,household_id,budget_id,'2026-12-22',1500,'Other',v.id,
  'plaid','fake-provider-1','post-'||v.id,'needs_review'
from public.incomes cross join (values('deposit'),('second')) v(id) where incomes.id='pay';

insert into public.transactions(id,user_id,household_id,budget_id,date,amount,category,note,forecast_account_ref)
select 'entry',user_id,household_id,budget_id,'2026-12-28',1500,'Income','  PAYROLL ',deposit_account_ref
from public.incomes where id='pay';

insert into public.incomes(id,user_id,household_id,budget_id,name,amount,frequency,start_date,next_payment_date,excluded_dates)
select 'outside-pay',user_id,household_id,budget_id,'Payroll',1500,'monthly','2026-09-04','2026-09-04','["2027-01-04"]'
from public.accounts where id='foreign-manual';

select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
insert into public.transactions(id,user_id,household_id,budget_id,date,amount,category,note,forecast_account_ref)
select 'foreign-entry',user_id,household_id,budget_id,'2026-12-28',1500,'Income','Payroll',
  'bank:00000000-0000-4000-8000-000000000006' from public.incomes where id='outside-pay';

-- Helper defaults describe the exact selection visible on the original bank row.
create function test.match(
  bank text default 'deposit', income text default 'pay', payday date default '2027-01-04',
  planned numeric default 1500, posted date default '2026-12-22', label text default 'Payroll',
  skipped boolean default true, entry text default 'entry', entry_date date default '2026-12-28'
) returns jsonb language sql security invoker as $$
  select public.reconcile_early_income(bank,income,payday,planned,posted,label,skipped,entry,entry_date)
$$;

select test.assert(not has_function_privilege('anon',
  'public.reconcile_early_income(text,text,date,numeric,date,text,boolean,text,date)','execute'),
  'An anonymous client cannot match a paycheck');
set local role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
select test.must_fail('select test.match()',
  'Household viewer cannot match a deposit', 'posted deposit is unavailable');
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
select test.must_fail('select test.match()',
  'Another household cannot review this deposit', 'posted deposit is unavailable');
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select test.must_fail($$select test.match(income=>'outside-pay')$$,
  'Foreign income is unavailable', 'payday changed');
select test.must_fail($$select test.match(payday=>'2027-01-05',skipped=>false)$$,
  'Payday must still be on the plan', 'scheduled payday next month');
select test.must_fail($$select test.match(payday=>'2027-02-04',skipped=>false)$$,
  'Only the next month is eligible', 'Deposit details changed');
select test.must_fail('select test.match(skipped=>false)',
  'A skipped payday cannot be silently reactivated', 'payday changed');
select test.must_fail('select test.match(planned=>1499.99)',
  'A single cent matters', 'Deposit details changed');
select test.must_fail($$select test.match(posted=>'2026-12-21')$$,
  'Stale bank date', 'Deposit details changed');
select test.must_fail($$select test.match(label=>'Different payroll')$$,
  'Stale income name', 'payday changed');
select test.must_fail($$select test.match(entry_date=>'2026-12-29')$$,
  'Stale manual date', 'manual income changed');
select test.must_fail($$select test.match(bank=>'bank-savings-1')$$,
  'An expense is not a deposit', 'posted deposit is unavailable');
select test.must_fail('select test.match(entry=>null)',
  'Incomplete manual selection', 'Deposit details changed');
select test.must_fail($$select test.match(entry=>'second')$$,
  'Cannot retire another bank deposit', 'manual income changed');

select test.must_fail($$select test.match(entry=>'foreign-entry')$$,
  'Foreign manual deposit is unavailable', 'manual income changed');

savepoint manual_edits;
update public.transactions set date='2026-12-21' where id='entry';
select test.must_fail($$select test.match(entry_date=>'2026-12-21')$$,
  'An earlier manual transaction is not the moved payday', 'manual income changed');
update public.transactions set date='2026-12-28',import_hash='other-import' where id='entry';
select test.must_fail('select test.match()',
  'Imported rows cannot be silently removed', 'manual income changed');
rollback to manual_edits;
update public.transactions set note='Freelance' where id='entry';
select test.must_fail('select test.match()',
  'Different manual description', 'manual income changed');
update public.transactions set note='Payroll', amount=1500.01 where id='entry';
select test.must_fail('select test.match()',
  'Different manual amount', 'manual income changed');
update public.transactions set amount=1500,forecast_account_ref='bank:00000000-0000-4000-8000-000000000002'
  where id='entry';
select test.must_fail('select test.match()',
  'Manual deposit in a different bank account', 'same bank account');
rollback to manual_edits;

savepoint schedule_edits;
update public.incomes set amount_history='[]' where id='pay';
select test.must_fail('select test.match()',
  'The January raise was removed', 'payday changed or has already been received');
rollback to schedule_edits;
select test.assert(not exists(select 1 from public.transaction_reconciliations)
  and (select review_status='needs_review' from public.transactions where id='deposit')
  and (select removed_at is null from public.transactions where id='entry'),
  'Rejected matches leave the ledger and manual entry intact');

savepoint keep_both;
select test.match(entry=>null,entry_date=>null);
select test.assert((select removed_at is null from public.transactions where id='entry')
  and (select not (restore_snapshot ? 'suppressedMirrorIds') from public.transaction_reconciliations
    where transaction_id='deposit'), 'Keeping a separate payment leaves it untouched');
rollback to keep_both;

-- Use the same RPC to match an active payday, preserving unrelated cash.
savepoint active_payday;
update public.incomes set excluded_dates='[]' where id='pay';
select test.must_fail('select test.match()',
  'The skip was cleared after opening Review', 'payday changed');
select test.match(skipped=>false,entry=>null,entry_date=>null);
select test.assert((select matched_occurrence_date='2027-01-04' and linked_income_id='pay'
  from public.transactions where id='deposit')
  and (select removed_at is null from public.transactions where id='entry'),
  'Active January paycheck matched without suppressing a manual row');
rollback to active_payday;

select test.match();
select test.assert((select date='2026-12-22' and amount=1500 and plaid_account_id='fake-provider-1'
  and linked_income_id='pay' and matched_occurrence_date='2027-01-04'
  and review_status='matched' and review_resolution='income' and reviewed_by=auth.uid()
  and review_allocations @> '[{"type":"income","targetId":"pay","occurrenceDate":"2027-01-04",
    "amount":1500,"plannedAmount":1500,"settlement":"exact","earlyIncome":true}]'
  from public.transactions where id='deposit'),
  'January is settled on the original December deposit');
select test.assert((select excluded_dates='["2027-01-04"]' and next_payment_date='2026-09-04'
  from public.incomes where id='pay')
  and (select removed_at is not null and deleted_at is null from public.transactions where id='entry')
  and (select sum(amount)=1500 from public.transactions where id in ('deposit','entry') and removed_at is null),
  'The explicit replacement leaves one cash event and preserves recurring dates');

select test.assert(test.match()->>'retry'='true', 'An identical request is recognized as a retry');
select test.must_fail('select test.match(entry=>null,entry_date=>null)',
  'Changing the choice is not a retry', 'different review');
select test.assert((select count(*)=1 from public.transaction_reconciliations)
  and (select restore_snapshot->'suppressedMirrorIds'='["entry"]' and allocations=review_allocations
    from public.transaction_reconciliations r join public.transactions t on t.id=r.transaction_id
    where r.transaction_id='deposit'),
  'Retry keeps exactly one reconciliation and one undo link');
select test.must_fail($$select test.match(bank=>'second',entry=>null,entry_date=>null)$$,
  'Two deposits cannot close the same occurrence', 'payday changed or has already been received');

select public.undo_transaction_reconciliation('deposit');
select test.assert(not exists(select 1 from public.transaction_reconciliations)
  and (select review_resolution is null and matched_occurrence_date is null and linked_income_id is null
    and review_allocations='[]' and category='Other' and date='2026-12-22'
    from public.transactions where id='deposit')
  and (select removed_at is null and review_status='legacy_reviewed' and note='  PAYROLL '
    and amount=1500 and date='2026-12-28' from public.transactions where id='entry')
  and (select excluded_dates='["2027-01-04"]' from public.incomes where id='pay'),
  'Ordinary Undo restores both rows and preserves the preexisting skip');
rollback;
