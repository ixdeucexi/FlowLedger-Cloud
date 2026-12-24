-- Run with psql in a fresh empty throwaway database only. No real bank records.
\set ON_ERROR_STOP on
begin;
\ir ../account-forecasts/fixture.sql

-- Restore the pending lifecycle, RLS, review and Undo triggers omitted from
-- the account fixture. Use the actual migrations and reconciliation RPCs.
drop table public.pending_plan_matches;
\ir ../../../supabase/migrations/20260715113446_collapse_plaid_mirrors_after_review.sql
\ir ../../../supabase/migrations/20260728011948_reconcile_manual_planned_transactions.sql
\ir ../../../supabase/migrations/20260728060934_harden_manual_transaction_reconciliation.sql
\ir ../../../supabase/migrations/20260730063821_pending_plan_matches.sql
\ir ../../../supabase/migrations/20260730063922_optimize_pending_plan_matches.sql
\ir ../../../supabase/migrations/20260730070515_harden_pending_plan_matches.sql
\ir ../../../supabase/migrations/20260813173723_allow_manual_pending_activity_matches.sql
\ir ../../../supabase/migrations/20261022142938_allow_debt_linked_manual_matching.sql
\ir ../../../supabase/migrations/20261111155130_account_forecasts_and_savings_apy.sql
\ir ../../../supabase/migrations/20261220091742_assign_pending_bucket.sql
\ir ../../../supabase/migrations/20261220135710_approve_cross_month_manual_payment.sql
create table public.bill_date_moves(id text primary key, household_id uuid, budget_id uuid,
  bill_id text, from_date date, to_date date, custom_amount numeric);
grant select,insert,update on public.pending_plan_matches, public.plaid_transactions, public.transactions to service_role;
grant select on public.goals, public.transaction_reconciliations to service_role;
set constraints all immediate;

update public.goals set target_date=date_trunc('month',current_date)::date::text where id='bucket-1';
-- The bank belongs to the owner. Their editor makes the assignments.
create function test.editor() returns void language sql as $$
  select set_config('request.jwt.claim.role','authenticated',true);
  select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
$$;
create function test.service() returns void language sql as $$
  select set_config('request.jwt.claim.sub','',true);
  select set_config('request.jwt.claim.role','service_role',true);
$$;
create function test.due() returns date language sql stable as $$
  select date_trunc('month',current_date)::date + 14
$$;
insert into public.bills (id,user_id,household_id,budget_id,name,amount,category,due_day,created_at,is_debt,balance)
select 'debt-1',user_id,household_id,budget_id,'FAKE loan',80,'Debt',15,'fixture',true,1000
from public.bills where id='bill-1';
insert into public.bills (id,user_id,household_id,budget_id,name,amount,category,due_day,created_at)
select 'old-bill',user_id,household_id,budget_id,'FAKE water',100,'Utilities',15,'fixture'
from public.bills where id='bill-1';
insert into public.bills (id,user_id,household_id,budget_id,name,amount,category,due_day,created_at,is_debt,balance)
select x.id,user_id,household_id,budget_id,x.id,100,'Utilities',15,'fixture',x.debt,x.remaining
from public.bills cross join (values
  ('under-plan',false,0), ('above-plan',false,0), ('capped-debt',true,105), ('edited-plan',false,0)
) x(id,debt,remaining) where bills.id='bill-1';
insert into public.transactions (id,user_id,household_id,budget_id,date,amount,category,note,source)
select 'entry',user_id,household_id,budget_id,test.due()::text,-30,'Food','Groceries','manual'
from public.bills where id='bill-1';

insert into public.plaid_transactions(id,user_id,household_id,plaid_account_id,plaid_transaction_id,
  transaction_date,name,amount,pending,raw,created_at,updated_at)
select gen_random_uuid(),a.user_id,a.household_id,a.id,x.hold,test.due(),x.hold,x.amount,true,'{}',now(),now()
from public.plaid_accounts a cross join (values
  ('hold-old',-100), ('hold-bill',-100), ('hold-debt',-80), ('hold-entry',-30),
  ('hold-bucket',-25.71), ('hold-extra',-40), ('hold-other',-100), ('hold-created',-30),
  ('hold-under',-90.26), ('hold-above',-115.78), ('hold-capped',-105.01), ('hold-edited',-84.55)
) x(hold,amount) where a.plaid_account_id='fake-provider-1';

create function test.assign(hold text,target text,kind text default 'bill',due date default test.due(),estimate numeric default null)
returns void language sql security invoker as $$
  insert into public.pending_plan_matches(user_id,household_id,budget_id,created_by,pending_plaid_transaction_id,
    pending_account_id,target_type,target_id,target_name,occurrence_date,planned_amount,pending_amount,pending_transaction_date)
  select auth.uid(),p.household_id,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',auth.uid(),hold,
    p.plaid_account_id::text,kind,target,coalesce(b.name,'Groceries'),due,coalesce(estimate,-p.amount),-p.amount,p.transaction_date
  from public.plaid_transactions p left join public.bills b on b.id=target where p.plaid_transaction_id=hold
$$;
create function test.assign_bucket(hold text) returns jsonb language sql security invoker as $$
  select public.assign_pending_bucket(hold,'bucket-1',household_id,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    -amount,plaid_account_id::text,transaction_date,null) from public.plaid_transactions where plaid_transaction_id=hold
$$;
create function test.post(hold text,same_id boolean default false,final_amount numeric default null,
  bank_account text default null) returns void language plpgsql security invoker as $$
declare posted_id text := case when same_id then hold else 'posted-'||hold end;
begin
  insert into public.transactions(id,user_id,household_id,budget_id,date,amount,category,note,
    source,plaid_transaction_id,plaid_account_id,review_status,account_id)
  select 'tx-'||hold,user_id,household_id,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',test.due()::text,
    coalesce(-final_amount,amount),'Other',name,'plaid',posted_id,'fake-provider-1','needs_review',bank_account
  from public.plaid_transactions where plaid_transaction_id=hold;
  if same_id then
    update public.plaid_transactions set pending=false, amount=coalesce(-final_amount,amount),
      flowledger_transaction_id='tx-'||hold,removed_at=null where plaid_transaction_id=hold;
  else
    insert into public.plaid_transactions(id,user_id,household_id,plaid_account_id,flowledger_transaction_id,
      plaid_transaction_id,transaction_date,name,amount,pending,raw,created_at,updated_at)
    select gen_random_uuid(),user_id,household_id,plaid_account_id,'tx-'||hold,posted_id,test.due(),name,
      coalesce(-final_amount,amount),false,jsonb_build_object('pending_transaction_id',hold),now(),now()
    from public.plaid_transactions where plaid_transaction_id=hold;
    update public.plaid_transactions set removed_at=now() where plaid_transaction_id=hold;
  end if;
  update public.pending_plan_matches set status='ready_review',posted_transaction_id='tx-'||hold,
    posted_plaid_transaction_id=posted_id,posted_amount=coalesce(final_amount,pending_amount)
  where pending_plaid_transaction_id=hold and status in ('active','expired');
  if not found then raise exception 'Missing pending link for %',hold; end if;
end $$;

set local role authenticated;
select test.editor();
select test.assign('hold-old','old-bill');
select test.assign('hold-debt','debt-1');
set local role service_role;
select test.service();
select test.post('hold-old');
reset role;
select test.editor();
-- The journal remembers a manual edit made before the transaction marker existed.
create table private.flo_creation_receipts(actor_id uuid,household_id uuid,budget_id uuid,created_at timestamptz);
\ir ../../../supabase/migrations/20261030065552_recent_changes_journal.sql
update public.transactions set note='Edited' where id='manual-1';

-- Migration under test
\ir ../../../supabase/migrations/20261220202600_auto_approve_pending_match.sql

select test.assert((select private.recent_change_reason(c) is null
  from private.recent_changes c where c.entity_id='manual-1'),'Prior manual edits remain undoable');

-- Only an unambiguous and still-current pending bill can be enrolled on upgrade.
set local role authenticated;
select test.assign('hold-under','under-plan',estimate=>100);
select test.assign('hold-above','above-plan',estimate=>100);
select test.assign('hold-edited','edited-plan',estimate=>100);
update public.pending_plan_matches set updated_at=now()+interval '1 hour' where pending_plaid_transaction_id='hold-above';
reset role;
update public.bills set category='Other' where id='edited-plan';
select test.assert(not exists (select 1 from private.pending_auto_intents i join public.pending_plan_matches l
  on l.id=i.match_id where l.target_type='bill' and l.planned_amount <> l.pending_amount),
  'Old policy did not capture holds for variable bills');
\ir ../../../supabase/migrations/20261221210258_exact_pending_post_auto_approval.sql
\ir ../../../supabase/migrations/20261222022744_auto_bill_savings.sql
select test.assert((select count(*)=1 and bool_and(l.pending_plaid_transaction_id='hold-under' and i.actor_id=l.created_by)
  from private.pending_auto_intents i join public.pending_plan_matches l on i.match_id=l.id
  where l.target_type='bill' and l.planned_amount <> l.pending_amount),
  'Only the unchanged active assignment with a known editor is enrolled');
-- Exercise fresh assignments for the rest of the fixture.
delete from public.pending_plan_matches where pending_plaid_transaction_id in ('hold-under','hold-above','hold-edited');

set local role authenticated;
select test.assert((select not auto_approval_ready and auto_approval_user_id is null from public.pending_plan_matches
  where pending_plaid_transaction_id='hold-old'), 'Existing posted transactions are left alone');
select test.assign('hold-bill','bill-1');
update public.pending_plan_matches set auto_approval_ready=true,auto_approval_user_id=auth.uid()
where pending_plaid_transaction_id='hold-bill';
select test.assert((select not auto_approval_ready and auto_approval_user_id is null from public.pending_plan_matches
  where pending_plaid_transaction_id='hold-bill'),'Only a trusted posting can enable approval');
select test.assign('hold-entry','entry','manual');
select test.assign_bucket('hold-bucket');
select test.assign_bucket('hold-extra');
reset role;
select test.assert((select count(*)=5 from public.pending_plan_matches where status='active')
  and not exists(select 1 from public.transaction_reconciliations)
  and (select current_amount=0 from public.goals where id='bucket-1'), 'Assigning holds does not spend or mark anything paid');

set local role service_role;
select test.service();
select test.post('hold-bill');
-- A bank can expire a pending row and later post it under the original ID.
update public.pending_plan_matches set status='expired' where pending_plaid_transaction_id='hold-debt';
update public.plaid_transactions set removed_at=now() where plaid_transaction_id='hold-debt';
select test.post('hold-debt',true);
select test.post('hold-entry');
select test.post('hold-bucket');
-- Sync can replay an identical posting before the editor opens the app.
update public.pending_plan_matches set posted_amount=posted_amount,updated_at=now()+interval '1 minute'
  where pending_plaid_transaction_id in ('hold-bucket','hold-bill','hold-entry','hold-debt');
reset role;
select test.editor();

select test.assert((select count(*)=4 from public.pending_plan_matches
  where auto_approval_ready and auto_approval_user_id=auth.uid() and status='ready_review'),
  'Only first postings of current assignments can be approved, including an existing verified hold');

-- This helper models one client proposal. Only the RPC determines whether
-- the current records and the original assignment still match that proposal.
create function test.auto(hold text,patch jsonb default '{}',eligible boolean default true)
returns boolean language plpgsql security invoker as $$
declare m public.pending_plan_matches%rowtype;
begin
  select * into strict m from public.pending_plan_matches where pending_plaid_transaction_id=hold;
  m := jsonb_populate_record(m,patch);
  return (public.auto_approve_pending_match(m.id,m.household_id,m.budget_id,m.posted_transaction_id,
    m.target_type,m.target_id,m.occurrence_date,m.posted_amount,case when eligible then m.planned_amount end,eligible)->>'approved')::boolean;
end $$;
select test.assert(not has_function_privilege('anon',
  'public.auto_approve_pending_match(uuid,uuid,uuid,text,text,text,date,numeric,numeric,boolean)','execute')
  and not has_table_privilege('authenticated','private.pending_auto_intents','select,insert,update,delete'),
  'Anonymous callers and clients cannot access private assignments');
set local role authenticated;
select test.assert(not test.auto('hold-old'),'Existing ready reviews are never enrolled');
select test.assert(not test.auto('hold-extra'),'An active hold cannot be approved');
reset role;


-- A bill estimate may be higher or lower than the amount already authorized.
savepoint variable_bills;
set local role authenticated;
select test.editor();
select test.assign('hold-under','under-plan',estimate=>100);
select test.assign('hold-above','above-plan',estimate=>100);
select test.assign('hold-capped','capped-debt',estimate=>100);
select test.assign('hold-edited','edited-plan',estimate=>100);
reset role;
update public.bills set amount=84.55 where id='edited-plan';
set local role service_role;
select test.service();
savepoint changed_bank_amount;
select test.post('hold-under',false,90.27);
select test.post('hold-above',false,100);
set local role authenticated;
select test.editor();
select test.assert(not test.auto('hold-under') and not test.auto('hold-above')
  and not exists (select 1 from public.transaction_reconciliations),
  'A cent difference still needs approval, even when the final amount equals the bill estimate');
rollback to changed_bank_amount;

select test.post('hold-under');
select test.post('hold-above',true);
select test.post('hold-capped');
select test.post('hold-edited');
update public.pending_plan_matches set posted_amount=90.26, updated_at=now()+interval '1 minute'
  where pending_plaid_transaction_id='hold-under';
savepoint stale_proposal;
set local role authenticated;
select test.editor();
select test.assert(not test.auto('hold-under','{"planned_amount":90.26}'),
  'Client cannot replace the estimate with the lower payment amount');
rollback to stale_proposal;
set local role authenticated;
select test.editor();
select test.assert(test.auto('hold-under') and test.auto('hold-above'),
  'The assigned debits cleared for their exact amounts');
select test.assert(not test.auto('hold-under') and not test.auto('hold-above'),
  'Variable bill replays do not pay twice');
select test.assert(not test.auto('hold-capped') and not test.auto('hold-edited'),
  'Overpaying a debt and changing an estimate each require manual review');
reset role;
select test.assert((select matched_amount=90.26 and planned_amount=100 and settlement='full'
    from public.bill_transaction_matches where transaction_id='tx-hold-under')
  and (select matched_amount=115.78 and planned_amount=100 and settlement='full'
    from public.bill_transaction_matches where transaction_id='tx-hold-above')
  and (select paid_amount=90.26 and actual_amount=90.26 and custom_amount=90.26 from public.monthly_overrides where bill_id='under-plan')
  and (select paid_amount=115.78 from public.monthly_overrides where bill_id='above-plan')
  and (select count(*)=2 from public.transaction_reconciliations),
  'Bill settlement preserves the estimate and applies only the money actually debited');
select test.assert((select count(*)=1 and bool_and(transaction_id='tx-hold-under' and amount=9.74
    and status='pending' and routed_amount=0 and actor_id=auth.uid()) from private.auto_bill_savings)
  and (select amount=100 from public.bills where id='under-plan'),
  'Only the verified under-budget payment generates savings, leaving the next estimate intact');
select test.assert(not has_function_privilege('anon','public.get_auto_bill_savings(uuid,uuid)','execute')
  and not has_table_privilege('authenticated','private.auto_bill_savings','select,insert,update,delete'),
  'No anonymous or direct ledger access');

-- The base fixture includes only the forward bill RPC. Restore its
-- companion here for actual Undo, then roll this fixture back with the bills.
\ir ../../../supabase/migrations/20260715001742_bill_transaction_matching.sql
revoke execute on function public.unmatch_transaction_from_bill(text) from authenticated;
revoke insert, update, delete on public.bill_transaction_matches from authenticated;

create function test.savings() returns jsonb language sql security invoker as $$
  select public.get_auto_bill_savings('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1')
$$;
savepoint receipt;
set local role authenticated;
select test.assert(jsonb_array_length(test.savings())=1 and test.savings()->0 @>
  '{"transaction_id":"tx-hold-under","status":"pending","amount":9.74,"is_actor":true}'::jsonb
  and not (test.savings()->0 ? 'actor_id'), 'Only the assigning editor owns this savings decision');
select test.assert(public.get_auto_bill_savings('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1')='[]'::jsonb,'A different budget cannot see the notice');
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
select test.assert(test.savings()->0->>'is_actor'='false','A household member can see the notice but does not own it');
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
select test.assert(test.savings()='[]'::jsonb,'Outsiders cannot read another household’s bill savings');
select test.editor();
select public.undo_transaction_reconciliation('tx-hold-under');
select test.assert((select paid_amount=0 and actual_amount is null and custom_amount is null
    from public.monthly_overrides where bill_id='under-plan'),
  'Undo restores the pre-match month estimate when the automatic override is untouched');
select test.assert(test.savings()='[]'::jsonb and not test.auto('hold-under'),
  'Undo removes the pending notice and cannot automatically settle the same payment again');
rollback to receipt;

savepoint preserve_estimate;
update public.monthly_overrides set custom_amount=101.25 where bill_id='under-plan';
set local role authenticated;
select public.undo_transaction_reconciliation('tx-hold-under');
select test.assert((select custom_amount=101.25 from public.monthly_overrides where bill_id='under-plan'),
  'Undo leaves a later estimate edit intact');
rollback to preserve_estimate;

\ir route.sql
rollback to variable_bills;

-- A debit can clear before a moved due date. Preserve a pre-existing
-- monthly estimate and leave the recurring bill untouched.
savepoint moved_bill;
insert into public.bill_date_moves (id, household_id, budget_id, bill_id, from_date, to_date)
select 'earlier', household_id, budget_id, id, test.due(), test.due()+4
  from public.bills where id='under-plan';
insert into public.monthly_overrides(id,user_id,bill_id,month,year,custom_amount,household_id,budget_id)
select 'custom-estimate',user_id,id,extract(month from test.due())-1,extract(year from test.due()),114.70,
  household_id,budget_id from public.bills where id='under-plan';
set local role authenticated;
select test.editor();
select test.assign('hold-under','under-plan',due=>test.due()+4,estimate=>114.70);
set local role service_role;
select test.service();
select test.post('hold-under');
set local role authenticated;
select test.editor();
select test.assert(test.auto('hold-under'), 'A payment can clear before its moved due date');
reset role;
select test.assert((select amount=24.44 and prior_custom_amount=114.70 from private.auto_bill_savings
    where transaction_id='tx-hold-under')
  and (select settlement='full' and occurrence_date=test.due()+4 from public.bill_transaction_matches
    where transaction_id='tx-hold-under')
  and (select amount=100 from public.bills where id='under-plan')
  and not exists (select 1 from public.extra_payments),
  'Only the actual difference is saved for this moved occurrence, without a duplicate payment');
\ir ../../../supabase/migrations/20260715001742_bill_transaction_matching.sql
set local role authenticated;
select public.undo_transaction_reconciliation('tx-hold-under');
select test.assert((select custom_amount=114.70 from public.monthly_overrides where id='custom-estimate'),
  'Undo restores a pre-existing monthly estimate');
rollback to moved_bill;

-- A smaller debt installment still leaves principal due. Unlike an
-- ordinary variable bill, its shortfall must never fund another debt.
savepoint under_debt;
update public.bills set is_debt=true,balance=900 where id='under-plan';
set local role authenticated;
select test.editor();
select test.assign('hold-under','under-plan',estimate=>100);
set local role service_role;
select test.service();
select test.post('hold-under');
set local role authenticated;
select test.editor();
select test.assert(test.auto('hold-under'),'The exact smaller debt installment posts once');
reset role;
select test.assert((select settlement='partial' and matched_amount=90.26
    from public.bill_transaction_matches where transaction_id='tx-hold-under')
  and not exists (select 1 from private.auto_bill_savings)
  and not exists (select 1 from public.extra_payments),
  'A debt shortfall cannot become bill savings or a new extra payment');
rollback to under_debt;
\ir confirm-payment.sql

savepoint changed_then_restored;
set local role service_role;
select test.service();
update public.pending_plan_matches set posted_amount=25.72 where pending_plaid_transaction_id='hold-bucket';
update public.pending_plan_matches set posted_amount=25.71 where pending_plaid_transaction_id='hold-bucket';
set local role authenticated;
select test.editor();
select test.assert(not test.auto('hold-bucket'), 'A changed posting is never rearmed by a replay of the original amount');
rollback to changed_then_restored;

-- A manual plan is replaced as a whole. Linked debt amounts cannot be
-- changed automatically as the replacement transfers applied principal.
savepoint variable_manual;
insert into public.transactions (id,user_id,household_id,budget_id,date,amount,category,note,source,linked_bill_id)
select x.id,t.user_id,t.household_id,t.budget_id,test.due()::text,x.amount,'Food','Groceries','manual',x.debt
from public.transactions t cross join (values
  ('manual-less',-27,null), ('manual-more',-110,null), ('manual-debt',-80,'debt-1')
) x(id,amount,debt) where t.id='entry';
set local role authenticated;
select test.editor();
select test.assign('hold-created','manual-less','manual',estimate=>27);
select test.assign('hold-other','manual-more','manual',estimate=>110);
select test.assign('hold-edited','manual-debt','manual',estimate=>80);
set local role service_role;
select test.service();
select test.post('hold-created');
select test.post('hold-other');
select test.post('hold-edited');
set local role authenticated;
select test.editor();
savepoint revised_manual;
update public.transactions set amount=-30 where id='manual-less';
select test.assert(not test.auto('hold-created'),'Manual estimate changes after assignment require review');
rollback to revised_manual;
select test.assert(not test.auto('hold-edited') and (select removed_at is null from public.transactions where id='manual-debt'),
  'A different planned amount on a debt-linked manual transaction stays in review');
select test.assert(test.auto('hold-created') and test.auto('hold-other'),
  'A verified unchanged payment can replace a lower or higher ordinary manual estimate');
select test.assert((select count(*)=2 from public.transactions where id in ('manual-less','manual-more') and removed_at is not null)
  and (select amount=-30 and category='Food' and note='Groceries' and auto_matched from public.transactions where id='tx-hold-created')
  and (select settlement='full' and planned_amount=27 from public.transaction_reconciliations where transaction_id='tx-hold-created')
  and (select settlement='full' and planned_amount=110 from public.transaction_reconciliations where transaction_id='tx-hold-other'),
  'Only actual posted amounts remain, using the notes, categories and saved manual estimates');
select public.undo_manual_transaction_reconciliation('tx-hold-created');
select test.assert(not test.auto('hold-created') and (select removed_at is null and amount=-27 from public.transactions where id='manual-less'),
  'Undo restores the original estimate without reapplying the payment');
rollback to variable_manual;

-- Create Transaction writes the manual row and then routes it to a bank
-- account inside one RPC. The saved intent must include that final routing.
savepoint created_manual;
set local role authenticated;
select test.editor();
select public.create_pending_activity_transaction_with_account('hold-created','created-entry',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  -30,test.due(),'Food','Groceries',null,'bank:00000000-0000-4000-8000-000000000001');
select test.assert((select forecast_account_ref='bank:00000000-0000-4000-8000-000000000001'
  from public.transactions where id='created-entry'), 'Create Transaction saves the bank account');

savepoint edited_before_post;
update public.transactions set category='Dining' where id='created-entry';
set local role service_role;
select test.service();
select test.post('hold-created');
set local role authenticated;
select test.editor();
select test.assert(not test.auto('hold-created'),'Editing the manual entry before posting requires review');
select test.assert((select category='Dining' and removed_at is null from public.transactions where id='created-entry')
  and (select not auto_approval_ready and status='ready_review' from public.pending_plan_matches
    where pending_plaid_transaction_id='hold-created'), 'The edited entry survives and remains available for manual matching');
rollback to edited_before_post;

set local role service_role;
select test.service();
select test.post('hold-created');
set local role authenticated;
select test.editor();
savepoint edited_after_post;
update public.transactions set forecast_account_ref=null where id='created-entry';
select test.assert(not test.auto('hold-created'),'Changing the saved account after posting requires review');
rollback to edited_after_post;

select test.assert(test.auto('hold-created'),'A newly created transaction with its original account is approved');
select test.assert((select removed_at is not null from public.transactions where id='created-entry')
  and (select auto_matched and review_resolution='manual' and linked_plan_id='created-entry'
    and note='Groceries' and category='Food' from public.transactions where id='tx-hold-created'),
  'The posted charge replaces the new manual entry and retains its note and category');
select public.undo_manual_transaction_reconciliation('tx-hold-created');
select test.assert(not test.auto('hold-created'),'Undo of Create Transaction never re-applies the match');
select test.assert((select removed_at is null and note='Groceries' and category='Food'
    and forecast_account_ref='bank:00000000-0000-4000-8000-000000000001' from public.transactions where id='created-entry')
  and (select not auto_matched and review_status='needs_review' and linked_plan_id is null
    and note='hold-created' and category='Other' from public.transactions where id='tx-hold-created')
  and (select not auto_approval_ready and status='ready_review' from public.pending_plan_matches
    where pending_plaid_transaction_id='hold-created'),
  'Undo restores the original manual transaction and posted bank row');
rollback to created_manual;

-- A change in the settled amount requires manual review. A later correction
-- must not turn the same posting into a fresh approval attempt.
savepoint different_total;
set local role service_role;
select test.service();
select test.post('hold-extra',false,41);
reset role;
select test.editor();
set local role authenticated;
select test.assert(not test.auto('hold-extra'),'Changed settlement cannot auto-approve');
set local role service_role;
select test.service();
update public.transactions set amount=-40 where id='tx-hold-extra';
update public.plaid_transactions set amount=-40 where plaid_transaction_id='posted-hold-extra';
update public.pending_plan_matches set posted_amount=40 where pending_plaid_transaction_id='hold-extra';
reset role;
select test.editor();
set local role authenticated;
select test.assert(not test.auto('hold-extra'),'A later correction cannot re-enable automatic approval');
rollback to different_total;

savepoint wrong_cash_account;
set local role service_role;
select test.service();
select test.post('hold-extra',false,null,'manual-checking');
reset role;
select test.editor();
set local role authenticated;
select test.assert(not test.auto('hold-extra','{"planned_amount":200}'),'Conflicting transaction account is rejected');
rollback to wrong_cash_account;

-- Roll back every simulated change, including any consumed invitation to
-- auto-approve. Each case starts with the same valid pending -> posted pair.
set constraints all deferred;
do $$
declare x record;
begin
  for x in select * from (values
    ('hold-bill', $q$update public.transactions set amount=-100.01 where id='tx-hold-bill'$q$),
    ('hold-bill', $q$update public.transactions set pending=true where id='tx-hold-bill'$q$),
    ('hold-bill', $q$update public.transactions set user_edited_at=now() where id='tx-hold-bill'$q$),
    ('hold-bill', $q$update public.transactions set iso_currency_code='EUR' where id='tx-hold-bill'$q$),
    ('hold-bill', $q$update public.plaid_transactions set iso_currency_code='CAD' where plaid_transaction_id='posted-hold-bill'$q$),
    ('hold-bill', $q$update public.transactions set reviewed_at=now() where id='tx-hold-bill'$q$),
    ('hold-bill', $q$update public.transactions set reviewed_by=auth.uid() where id='tx-hold-bill'$q$),
    ('hold-bill', $q$update public.transactions set transfer_group_id='test' where id='tx-hold-bill'$q$),
    ('hold-bill', $q$update public.transactions set review_allocations='[{"amount":25}]' where id='tx-hold-bill'$q$),
    ('hold-bill', $q$update public.plaid_transactions set removed_at=null where plaid_transaction_id='hold-bill'$q$),
    ('hold-bill', $q$insert into public.transactions select (jsonb_populate_record(t,'{"id":"copy"}')).*
      from public.transactions t where id='tx-hold-bill'$q$),
    ('hold-bill', $q$insert into public.plaid_transactions select (jsonb_populate_record(t,
        jsonb_build_object('id',gen_random_uuid(),'plaid_transaction_id','posted-copy','flowledger_transaction_id',null))).*
      from public.plaid_transactions t where plaid_transaction_id='posted-hold-bill'$q$),
    ('hold-bill', $q$update public.plaid_transactions set raw='{}' where plaid_transaction_id='posted-hold-bill'$q$),
    ('hold-bill', $q$update public.plaid_transactions set raw='{"pending_transaction_id":"hold-other"}' where plaid_transaction_id='posted-hold-bill'$q$),
    ('hold-bill', $q$update public.plaid_transactions set amount=-99.99 where plaid_transaction_id='posted-hold-bill'$q$),
    ('hold-bill', $q$update public.plaid_transactions set removed_at=now() where plaid_transaction_id='posted-hold-bill'$q$),
    ('hold-bill', $q$update public.plaid_transactions set plaid_account_id='00000000-0000-4000-8000-000000000002' where plaid_transaction_id='posted-hold-bill'$q$),
    ('hold-bill', $q$update public.plaid_transactions set flowledger_transaction_id='tx-hold-old' where plaid_transaction_id='posted-hold-bill'$q$),
    ('hold-bill', $q$update public.plaid_accounts set is_active=false where plaid_account_id='fake-provider-1'$q$),
    ('hold-bill', $q$update public.plaid_accounts set currency_code='EUR' where plaid_account_id='fake-provider-1'$q$),
    ('hold-bill', $q$update public.household_plans set tier='free'$q$),
    ('hold-bill', $q$update public.bills set amount=100.01 where id='bill-1'$q$),
    ('hold-bill', $q$insert into public.monthly_overrides(id,user_id,household_id,budget_id,bill_id,month,year,paid_amount,paid_date)
      select 'already-paid',user_id,household_id,budget_id,id,extract(month from test.due())-1,extract(year from test.due()),amount,test.due()
      from public.bills where id='bill-1'$q$),
    ('hold-bill', $q$with posted as (
        update public.plaid_transactions set transaction_date=(test.due()+interval '1 month')::date
        where plaid_transaction_id='posted-hold-bill' returning transaction_date)
      update public.transactions set date=posted.transaction_date::text from posted where id='tx-hold-bill'$q$),
    ('hold-bill', $q$update public.bills set due_day=16 where id='bill-1'$q$),
    ('hold-bill', $q$update public.bills set funding_account_ref='manual:manual-checking' where id='bill-1'$q$),
    ('hold-bill', $q$insert into public.bill_date_moves select 'move',household_id,budget_id,id,test.due(),test.due()+1,null from public.bills where id='bill-1'$q$),
    ('hold-bill', $q$select test.assign('hold-other','bill-1')$q$),
    ('hold-entry', $q$update public.transactions set amount=-30.01 where id='entry'$q$),
    ('hold-entry', $q$update public.transactions set account_id='manual-checking' where id='entry'$q$),
    ('hold-bucket', $q$update public.goals set closed_at=now() where id='bucket-1'$q$),
    ('hold-bucket', $q$update public.goals set current_amount=5 where id='bucket-1'$q$),
    ('hold-bucket', $q$update public.goals set current_amount=185 where id='bucket-1'$q$)
  ) as attempts(hold,statement) loop
    begin
      execute x.statement;
      set local role authenticated;
      perform test.assert(not test.auto(x.hold),'Rejected '||x.statement);
      reset role;
      perform test.assert(not exists(select 1 from public.transaction_reconciliations)
        and (select status='ready_review' from public.pending_plan_matches where pending_plaid_transaction_id=x.hold),
        'Mismatch stays available for review');
      raise sqlstate 'P9001';
    exception when sqlstate 'P9001' then null; end;
  end loop;
end $$;
set local role authenticated;
do $$
declare patch jsonb;
begin
  foreach patch in array array[
    '{"household_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"}'::jsonb,
    '{"budget_id":null}'::jsonb,
    '{"target_type":"manual"}'::jsonb,
    '{"target_id":"old-bill"}'::jsonb,
    '{"posted_transaction_id":"tx-hold-old"}'::jsonb,
    '{"posted_amount":100.01}'::jsonb,
    '{"planned_amount":99.99}'::jsonb,
    jsonb_build_object('occurrence_date',test.due()+1)
  ] loop
    begin
      perform test.assert(not test.auto('hold-bill',patch),'Rejected stale proposal '||patch::text);
      raise sqlstate 'P9001';
    exception when sqlstate 'P9001' then null; end;
  end loop;
end $$;

set constraints all immediate;
savepoint ineligible;
select test.assert(not test.auto('hold-bill','{}',false),'Client declines uncertain candidate');
select test.assert(not test.auto('hold-bill'),'Uncertain match stays manual on refresh');
select public.reconcile_transaction('tx-hold-bill','bill','bill-1',test.due(),100,'exact');
select test.assert((select review_status='matched' and not auto_matched from public.transactions where id='tx-hold-bill'),
  'The normal manual flow still works without labeling the result automatic');
rollback to ineligible;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
select test.assert(not test.auto('hold-bill'),'A household viewer cannot approve');
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select test.assert(not test.auto('hold-bill'),'Only the editor who made the assignment can use its auto approval');
select test.editor();

select test.assert(test.auto('hold-bill'),'Exact bill is automatically approved');
select test.assert(test.auto('hold-debt'),'Exact scheduled debt payment is automatically approved');
select test.assert(test.auto('hold-entry'),'The selected manual entry is reconciled');
select test.assert(test.auto('hold-bucket'),'Exact charge automatically counts as partial bucket spending');
select test.assert(not test.auto('hold-bucket'),'A refresh cannot approve a completed link again');
reset role;

select test.assert((select count(*)=4 from public.transaction_reconciliations)
  and (select count(*)=4 from public.pending_plan_matches m join public.transactions t on t.id=m.posted_transaction_id
    where t.auto_matched and t.review_status='matched' and t.reviewed_by=auth.uid() and m.status='completed')
  and (select status='ready_review' from public.pending_plan_matches where pending_plaid_transaction_id='hold-old'),
  'Four original approvals attributed to the editor, no duplicate transactions or historical approvals');
select test.assert((select paid_amount=100 and actual_amount=100 from public.monthly_overrides where bill_id='bill-1')
  and (select paid_amount=80 and actual_amount=80 from public.monthly_overrides where bill_id='debt-1')
  and (select count(*)=2 from public.bill_transaction_matches where occurrence_date=test.due() and settlement='exact'),
  'One exact payment recorded per bill and debt');
select test.assert((select removed_at is not null from public.transactions where id='entry')
  and (select linked_plan_id='entry' and note='Groceries' from public.transactions where id='tx-hold-entry'),
  'Manual entry is replaced exactly once and metadata retained');
select test.assert((select current_amount=25.71 from public.goals where id='bucket-1')
  and (select settlement='partial' from public.transaction_reconciliations where transaction_id='tx-hold-bucket')
  and (select status='active' from public.pending_plan_matches where pending_plaid_transaction_id='hold-extra'),
  'The remaining bucket and the other hold are preserved');

savepoint second_purchase;
set local role service_role;
select test.service();
select test.post('hold-extra');
set local role authenticated;
select test.editor();
select test.assert(test.auto('hold-extra','{"planned_amount":174.29}'),'Second hold uses the refreshed gross amount');
select test.assert((select current_amount=65.71 from public.goals where id='bucket-1'),
  'Both assigned purchases count exactly once');
rollback to second_purchase;

set local role authenticated;
select public.undo_transaction_reconciliation('tx-hold-bucket');
select test.assert(not test.auto('hold-bucket'),'Undo never re-applies on the next refresh');
reset role;
select test.assert((select current_amount=0 from public.goals where id='bucket-1')
  and (select status='ready_review' from public.pending_plan_matches where pending_plaid_transaction_id='hold-bucket')
  and (select review_status='needs_review' and not auto_matched from public.transactions where id='tx-hold-bucket')
  and not exists(select 1 from public.transaction_reconciliations where transaction_id='tx-hold-bucket'),
  'Undo restores money and leaves the transaction available for review');
rollback;
