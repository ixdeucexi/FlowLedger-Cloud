import {
  resolveForecastAccountReference, transactionForecastAccountRef,
  type ForecastAccountDescriptor, type ForecastAccountRef,
} from "./accountForecasts";
import { adjacentBillMatchCandidates } from "./billMatchCandidates";
import { manualActivityMatchCandidates } from "./billMatching";
import { dateOnlyToLocalDate } from "./dateLabels";
import { isDebtPaymentPaused } from "./debtPaymentPause";
import type { Bill, Goal, MonthlyOverride, PendingBankTransaction, Transaction } from "./financialProjectionTypes";
import { postedPendingApproval, type PendingPlanMatch } from "./pendingPlanMatches";
import { matchedOccurrenceAllocations, occurrenceKey } from "./reviewCenter";
import { bucketAvailability, bucketReservations, isEligibleSpendingBucketMatch, sumBucketHolds } from "./spendingBuckets";

interface ApprovalInput {
  userId: string;
  attemptedIds?: ReadonlySet<string>;
  pendingPlanMatches: PendingPlanMatch[];
  transactions: Transaction[];
  pendingBankTransactions: readonly PendingBankTransaction[];
  bills: readonly Bill[];
  goals: readonly Goal[];
  forecastAccounts: readonly ForecastAccountDescriptor[];
  getMonthlyBills: (month: number, year: number) => Bill[];
  getBillOccurrencesInMonth: (bill: Bill, month: number, year: number) => number[];
  getBillOccurrenceAmount: (bill: Bill, date: string) => number;
  getOverride: (billId: string, month: number, year: number) => MonthlyOverride | undefined;
}

interface Approval {
  link: PendingPlanMatch;
  transaction: Transaction | undefined;
  eligible: boolean;
  plannedAmount: number | null;
}

function validAmount(value: number): boolean {
  const cents = Math.round(value * 100);
  return Number.isSafeInteger(cents) && cents > 0 && cents / 100 === value;
}

function assignedToPayer(
  ref: string | null | undefined,
  payer: ForecastAccountRef,
  accounts: readonly ForecastAccountDescriptor[],
) {
  return ref == null || resolveForecastAccountReference(ref, accounts) === payer;
}

function billAmount(
  input: ApprovalInput, link: PendingPlanMatch, posted: Transaction, payer: ForecastAccountRef,
  allocations: ReturnType<typeof matchedOccurrenceAllocations>,
): number | null {
  const date = link.occurrence_date;
  // Bill reconciliation also writes a monthly override in the posting month.
  if (posted.date.slice(0, 7) !== date.slice(0, 7)) return null;
  const bills = input.bills.filter(bill => bill.id === link.target_id);
  const bill = bills[0];
  if (bills.length !== 1 || bill.name !== link.target_name
    || !assignedToPayer(bill.funding_account_ref, payer, input.forecastAccounts)
    || (bill.is_debt && (!(bill.balance >= link.pending_amount) || isDebtPaymentPaused(bill, date)))
    || allocations.has(occurrenceKey(bill.id, date))) return null;

  const override = input.getOverride(bill.id, Number(date.slice(5, 7)) - 1, Number(date.slice(0, 4)));
  if (override) {
    const separatePayment = (bill.frequency === "weekly" || bill.frequency === "biweekly")
      && override.paid_date && override.paid_date !== date;
    if (!separatePayment && (override.paid_amount !== 0 || override.actual_amount != null || override.paid_date)) return null;
  }

  const [candidate] = adjacentBillMatchCandidates(
    posted.date,
    (month, year) => input.getMonthlyBills(month, year).filter(item => item.id === bill.id),
    input.getBillOccurrencesInMonth, input.getBillOccurrenceAmount,
    (item, day) => allocations.get(occurrenceKey(item.id, day)), link, input.getOverride,
  );
  // The bank's pending and posted amounts must agree. The saved bill estimate
  // is a separate check so a partial payment still leaves the remainder due.
  return candidate?.occurrenceDates.length === 1 && candidate.occurrenceDates[0] === date
    && candidate.plannedAmount === link.planned_amount
    ? candidate.plannedAmount : null;
}

function manualAmount(
  input: ApprovalInput, link: PendingPlanMatch, posted: Transaction, payer: ForecastAccountRef,
  manual: Transaction | undefined,
): number | null {
  if (!manual || (manual.source != null && manual.source !== "manual")
    || manual.plaid_transaction_id || manual.plaid_account_id || manual.linked_income_id
    || manual.date !== link.occurrence_date || manual.date.slice(0, 7) !== link.pending_transaction_date.slice(0, 7)
    || (manual.note?.trim() || manual.category || "Manual Activity") !== link.target_name
    || !assignedToPayer(manual.forecast_account_ref, payer, input.forecastAccounts)
    || (manual.account_id && !assignedToPayer(`manual:${manual.account_id}`, payer, input.forecastAccounts))) return null;
  // Only this bank-confirmed replacement can reach across a month boundary.
  const [candidate] = manualActivityMatchCandidates(
    [manual, posted], posted.date, posted.id, input.bills, false, input.pendingPlanMatches,
  );
  if (candidate?.billId !== link.target_id || candidate.plannedAmount !== link.planned_amount) return null;
  // Only replace a debt payment automatically if the bank charge also agrees
  // with the original entry. A different amount may affect its principal.
  const debtLinked = manual.linked_bill_id != null || manual.debt_applied_bill_id != null
    || (manual.debt_applied_amount ?? 0) !== 0;
  return debtLinked && candidate.plannedAmount !== link.pending_amount ? null : candidate.plannedAmount;
}

/** Only the member who assigned the pending payment can consume its one-shot
 * approval. Submit failed checks too, so changing a plan or undoing a match
 * later cannot silently make a charge eligible again. */
export function autoPendingApprovals(input: ApprovalInput): Approval[] {
  const { userId, pendingPlanMatches: matches, pendingBankTransactions: pending, transactions, forecastAccounts } = input;
  if (!userId) return [];
  const buckets = new Set<string>();
  const ready = matches.filter(link => {
    if (link.status !== "ready_review" || link.auto_approval_ready !== true || link.auto_approval_user_id !== userId) return false;
    // An attempted charge still reserves funds and counts in duplicate checks.
    // It must not take the next approval slot if its response was lost.
    if (input.attemptedIds?.has(link.id)) return false;
    // Recheck the next charge against the refreshed balance after the first RPC.
    if (link.target_type === "bucket") {
      if (buckets.has(link.target_id)) return false;
      buckets.add(link.target_id);
    }
    return true;
  });
  if (!ready.length) return [];

  const ids = new Set(ready.map(link => link.posted_transaction_id));
  const providers = new Set(ready.map(link => link.posted_plaid_transaction_id));
  const billIds = new Set<string>();
  for (const link of ready) {
    if (link.target_type === "manual") ids.add(link.target_id);
    if (link.target_type === "bill") billIds.add(link.target_id);
  }
  const byId = new Map<string, Transaction | undefined>();
  const byProvider = new Map<string, Transaction | undefined>();
  const linkedBills = new Set<string>();
  for (const row of transactions) {
    if (ids.has(row.id)) byId.set(row.id, byId.has(row.id) ? undefined : row);
    if (row.plaid_transaction_id && providers.has(row.plaid_transaction_id)) {
      byProvider.set(row.plaid_transaction_id, byProvider.has(row.plaid_transaction_id) ? undefined : row);
    }
    if (row.linked_bill_id && billIds.has(row.linked_bill_id) && row.amount < 0 && !row.pending && !row.deleted_at && !row.removed_at) {
      linkedBills.add(occurrenceKey(row.linked_bill_id, row.matched_occurrence_date ?? row.date));
    }
  }
  const reservations = buckets.size ? bucketReservations(matches, pending, transactions) : [];
  const holds = sumBucketHolds(reservations);
  let allocations: ReturnType<typeof matchedOccurrenceAllocations> | undefined;

  function plannedAmount(link: PendingPlanMatch, row: Transaction | undefined): number | null {
    if (!row?.plaid_transaction_id || !link.id || postedPendingApproval(row, matches, forecastAccounts) !== link
      || byProvider.get(row.plaid_transaction_id) !== row
      || !validAmount(link.pending_amount) || !validAmount(link.planned_amount)
      || link.pending_amount !== link.posted_amount || -row.amount !== link.pending_amount
      || !dateOnlyToLocalDate(row.date) || !dateOnlyToLocalDate(link.pending_transaction_date)
      || !dateOnlyToLocalDate(link.occurrence_date)
      || row.auto_matched || row.user_edited_at || row.reviewed_at || row.reviewed_by || row.review_resolution
      || row.review_allocations?.length || row.transfer_group_id || row.linked_bill_id
      || row.linked_income_id || row.linked_plan_id || row.linked_plan_type || row.matched_occurrence_date
      || row.debt_applied_bill_id || row.debt_applied_amount
      || pending.some(item => item.plaid_transaction_id === link.pending_plaid_transaction_id)) return null;
    const payer = transactionForecastAccountRef(row, forecastAccounts);
    if (!payer || (row.account_id && !assignedToPayer(`manual:${row.account_id}`, payer, forecastAccounts))) return null;
    if (matches.some(other => other !== link && (other.status === "active" || other.status === "ready_review") && (
      other.pending_plaid_transaction_id === link.pending_plaid_transaction_id
      || other.posted_transaction_id === row.id || other.posted_plaid_transaction_id === row.plaid_transaction_id
      || (other.target_type === link.target_type && other.target_id === link.target_id
        && (link.target_type === "manual" || (link.target_type === "bill" && other.occurrence_date === link.occurrence_date)))
    ))) return null;

    if (link.target_type === "bill") {
      if (linkedBills.has(occurrenceKey(link.target_id, link.occurrence_date))) return null;
      allocations ??= matchedOccurrenceAllocations(transactions, "bill");
      return billAmount(input, link, row, payer, allocations);
    }
    if (link.target_type === "manual") return manualAmount(input, link, row, payer, byId.get(link.target_id));
    if (link.target_type !== "bucket" || link.occurrence_date !== link.pending_transaction_date
      || link.pending_amount > link.planned_amount) return null;
    // A refresh that is missing any competing debit cannot prove availability.
    const assigned = matches.filter(item => item.target_type === "bucket" && item.target_id === link.target_id
      && (item.status === "active" || item.status === "ready_review"));
    if (assigned.length !== reservations.filter(item => item.bucketId === link.target_id).length) return null;
    const goals = input.goals.filter(goal => goal.id === link.target_id);
    const goal = goals[0];
    if (goals.length !== 1 || goal.name !== link.target_name || !isEligibleSpendingBucketMatch(goal)
      || !assignedToPayer(goal.funding_account_ref, payer, forecastAccounts)
      || !validAmount(goal.target_amount) || (goal.current_amount !== 0 && !validAmount(goal.current_amount))) return null;
    // Aggregate holds include this purchase exactly once. Reconciliation expects
    // the gross remainder and can never spend money reserved for another hold.
    const { remaining, held } = bucketAvailability(goal, holds);
    const gross = Math.round(remaining * 100) / 100;
    return gross >= held && held >= link.pending_amount ? gross : null;
  }

  return ready.map(link => {
    const transaction = link.posted_transaction_id ? byId.get(link.posted_transaction_id) : undefined;
    const amount = plannedAmount(link, transaction);
    return { link, transaction, eligible: amount !== null, plannedAmount: amount };
  });
}
