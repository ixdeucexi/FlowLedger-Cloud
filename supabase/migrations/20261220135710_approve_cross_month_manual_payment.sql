-- Keep the existing private reconciliation RPC, including its transaction locks,
-- editor/plan checks, debt metadata transfer, undo snapshot and grants. Expand
-- only the same-month guard for a payment already matched while pending.
do $migration$
declare
  rpc regprocedure := 'private.reconcile_manual_transaction(text,text,date,numeric,text)'::regprocedure;
  definition text := pg_get_functiondef(rpc);
  old_guard constant text := $before$if date_trunc('month', v_manual.date::date) is distinct from date_trunc('month', v_tx.date::date) then
    raise exception 'Manual and posted transactions must be in the same month';
  end if;$before$;
  new_guard constant text := $after$if date_trunc('month', v_manual.date::date) is distinct from date_trunc('month', v_tx.date::date) then
    -- Both transaction rows are already locked. Also lock the saved link so
    -- that a cancellation cannot race approval. Identity comes from the bank
    -- ledger, not the payee name or the amount of a similar transaction.
    perform 1
    from public.pending_plan_matches link
    join public.plaid_transactions posted
      on posted.user_id = v_tx.user_id
      and posted.household_id = v_tx.household_id
      and posted.flowledger_transaction_id = v_tx.id
      and posted.plaid_transaction_id = v_tx.plaid_transaction_id
      and posted.plaid_account_id::text = link.pending_account_id
      and not posted.pending and posted.removed_at is null
      and posted.amount = v_tx.amount and posted.transaction_date = p_occurrence_date
    join public.plaid_accounts account
      on account.id = posted.plaid_account_id and account.user_id = posted.user_id
      and account.household_id = posted.household_id and account.plaid_account_id = v_tx.plaid_account_id
    where link.household_id = v_tx.household_id and link.budget_id is not distinct from v_tx.budget_id
      and link.status = 'ready_review' and link.target_type = 'manual'
      and link.target_id = v_manual.id and link.occurrence_date = v_manual.date::date
      and (v_manual.source is null or v_manual.source = 'manual')
      and link.planned_amount = -v_manual.amount and link.planned_amount = p_planned_amount
      and date_trunc('month', link.pending_transaction_date) = date_trunc('month', link.occurrence_date)
      and link.pending_amount > 0 and link.pending_amount < 'Infinity'::numeric
      and link.pending_plaid_transaction_id not like 'pending-hold:%'
      and nullif(link.pending_plaid_transaction_id, '') is not null
      and link.pending_plaid_transaction_id = coalesce(nullif(posted.raw->>'pending_transaction_id', ''), posted.plaid_transaction_id)
      and link.posted_transaction_id = v_tx.id and link.posted_plaid_transaction_id = v_tx.plaid_transaction_id
      and link.posted_amount = -v_tx.amount and link.posted_amount < 'Infinity'::numeric
      and p_settlement = case when v_tx.amount = v_manual.amount then 'exact' else 'full' end
      and not exists (
        select 1 from public.pending_plan_matches other
        where other.household_id = link.household_id and other.id <> link.id and other.status = 'ready_review'
          and (other.posted_transaction_id = v_tx.id or other.posted_plaid_transaction_id = v_tx.plaid_transaction_id)
      )
    for update of link;
    if not found then
      raise exception 'Only a verified pending match can replace a manual entry from another month. Refresh Activity and check the payment.';
    end if;
  end if;$after$;
begin
  if position(old_guard in definition) = 0
    or position('private.forecast_posted_cash_account(' in definition) = 0
    or position('private.has_review_center_entitlement(' in definition) = 0 then
    raise exception 'Manual review checks differ from the expected version. Inspect the RPC before applying this change.';
  end if;
  execute replace(definition, old_guard, new_guard);
end
$migration$;
