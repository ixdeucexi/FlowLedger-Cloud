import type { Transaction } from "./financialProjectionTypes";

export interface BillOccurrenceMatchLike {
  amount?: number;
  plannedAmount?: number;
  settlement?: string;
}
export interface BillOccurrencePaymentInput {
  occurrenceDate: string;
  scheduledAmount: number;
  frequency: string;
  match?: BillOccurrenceMatchLike;
  monthlyPaidAmount?: number;
  monthlyPaidDate?: string;
}

export interface BillOccurrencePaymentView {
  scheduledAmount: number;
  paidAmount: number;
  remainingAmount: number;
  isPaid: boolean;
  isPartial: boolean;
}

function currency(value: number | undefined): number {
  const safe = Math.max(0, Number(value) || 0);
  return Math.round((safe + Number.EPSILON) * 100) / 100;
}

/** Resolve one bill occurrence without leaking a month paid total to every date. */
export function resolveBillOccurrencePayment(input: BillOccurrencePaymentInput): BillOccurrencePaymentView {
  const matchedPaid = currency(input.match?.amount);
  const hasExactMatch = Boolean(input.match);
  const matchClosesOccurrence = input.match?.settlement === "exact" || input.match?.settlement === "full";
  const reviewedPlanned = currency(input.match?.plannedAmount);
  const scheduledAmount = matchClosesOccurrence
    ? matchedPaid
    : input.match?.settlement === "partial" && reviewedPlanned > 0.005
      ? reviewedPlanned
      : currency(input.scheduledAmount);
  const isMultiOccurrence = input.frequency === "weekly" || input.frequency === "biweekly";
  const legacyPaid = !hasExactMatch && input.monthlyPaidDate === input.occurrenceDate
    ? currency(input.monthlyPaidAmount)
    : 0;
  // Legacy weekly/biweekly overrides may contain a whole-month total. They can
  // settle their dated occurrence, but must not overstate or spill to another.
  const paidAmount = hasExactMatch
    ? matchedPaid
    : isMultiOccurrence
      ? Math.min(scheduledAmount, legacyPaid)
      : legacyPaid;
  const remainingAmount = currency(Math.max(0, scheduledAmount - paidAmount));
  const isPaid = scheduledAmount > 0.005 && paidAmount >= scheduledAmount - 0.005;

  return {
    scheduledAmount,
    paidAmount,
    remainingAmount,
    isPaid,
    isPartial: paidAmount > 0.005 && !isPaid,
  };
}

/** A partial bank match must be closed on its original allocation. Never guess
 * which posting to edit from a monthly total or from a split payment. */
export function singlePartialBillMatch(
  transactions: readonly Transaction[],
  billId: string,
  occurrenceDate: string,
): Transaction | undefined {
  const matches = transactions.filter(tx => !tx.deleted_at && !tx.removed_at && !tx.pending
    && tx.review_status === "matched" && tx.review_allocations?.some(allocation =>
      allocation.type === "bill" && allocation.targetId === billId && allocation.occurrenceDate === occurrenceDate));
  if (matches.length !== 1) return;
  const [tx] = matches;
  if (tx.source !== "plaid" || tx.review_resolution !== "bill" || tx.transfer_group_id
    || (tx.linked_bill_id !== billId && (tx.linked_bill_id != null || tx.match_reason !== "confirmed_bill_match"))
    || (tx.debt_applied_bill_id != null && tx.debt_applied_bill_id !== billId)
    || tx.matched_occurrence_date !== occurrenceDate || tx.review_allocations?.length !== 1) return;
  const [allocation] = tx.review_allocations;
  if (allocation.settlement !== "partial" || allocation.amount <= 0 || !Number.isFinite(tx.amount) || tx.amount >= 0 || currency(-tx.amount) !== currency(allocation.amount)
    || currency(allocation.plannedAmount) <= currency(allocation.amount)) return;
  return tx;
}
