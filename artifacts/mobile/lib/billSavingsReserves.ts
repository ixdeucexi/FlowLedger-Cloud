import type { CategorySnowballReserve } from "./categoryPlanning";
import type { ExtraPayment } from "./financialProjectionTypes";
import { matchedOccurrenceAllocations, occurrenceKey, type ReviewTransactionLike } from "./reviewCenter";

export interface BillSavingsReserve {
  date: string;
  amount: number;
  transactionId: string;
  billId: string;
}

const cents = (value: number) => Number.isFinite(value) ? Math.max(0, Math.round(value * 100)) : 0;

/** Saved extras already enter the cash forecast on their payment date. Only
 * the outstanding share of a routed payment difference is held before then. */
export function billSavingsReserves(
  payments: readonly ExtraPayment[] = [],
  transactions: (ReviewTransactionLike & { linked_plan_id?: string; deleted_at?: string | null })[] = [],
): BillSavingsReserve[] {
  const scheduled = payments.filter(payment => payment.payment_date && payment.sources?.some(
    source => (source.autoRollover || source.confirmedDifference) && source.type === "bill_surplus" && source.pendingBalanceApply,
  ));
  if (!scheduled.length) return [];
  const charges = transactions.filter(t => !t.pending && !t.removed_at && !t.deleted_at && t.amount < 0);
  const posted = matchedOccurrenceAllocations(charges, "extra_principal", "snowball");
  const paidPlans = new Set(charges.filter(t => t.linked_plan_id && !t.review_allocations?.some(a =>
    a.type === "extra_principal" && a.targetId && a.occurrenceDate && t.review_status === "matched"
      && t.review_resolution === "snowball")).map(t => t.linked_plan_id));
  const claimed = new Set<string>();
  const reserves: BillSavingsReserve[] = [];
  for (const payment of scheduled) {
    if (paidPlans.has(payment.id)) continue;
    const date = payment.payment_date!;
    const outstanding = new Map<string, number>();
    for (const allocation of payment.allocations) {
      const id = allocation.billId;
      outstanding.set(id, (outstanding.get(id) ?? 0) + cents(allocation.payment));
    }
    for (const [id, total] of outstanding) {
      const match = posted.get(occurrenceKey(id, date));
      if (match) outstanding.set(id, match.settlement === "partial" ? Math.max(0, total - cents(match.amount)) : 0);
    }
    for (const source of payment.sources ?? []) {
      const { reviewTransactionId: transactionId, billId, debtId } = source;
      if (!(source.autoRollover || source.confirmedDifference) || source.type !== "bill_surplus" || !source.pendingBalanceApply
        || !transactionId || claimed.has(transactionId) || !billId || !debtId) continue;
      const capacity = outstanding.get(debtId) ?? 0;
      const amount = Math.min(cents(source.amount), capacity);
      if (!amount) continue;
      claimed.add(transactionId);
      outstanding.set(debtId, capacity - amount);
      reserves.push({ date, amount: amount / 100, transactionId, billId });
    }
  }
  return reserves;
}

export function savedForLaterPayments(reserves: readonly BillSavingsReserve[], date: string): number {
  return reserves.reduce((sum, item) => item.date > date ? sum + cents(item.amount) : sum, 0) / 100;
}

/** The original bill allocation already funded this transfer. Protect its
 * unspent portion only in the source month, without increasing spending. */
export function billSavingsByCategory(
  reserves: readonly BillSavingsReserve[], monthTransactions: readonly ReviewTransactionLike[],
): CategorySnowballReserve[] {
  const totals: CategorySnowballReserve[] = [];
  if (!reserves.length) return totals;
  const byTransaction = new Map(reserves.map(row => [row.transactionId, row]));
  for (const row of monthTransactions) {
    const reserve = byTransaction.get(row.id);
    if (!reserve || row.review_status !== "matched" || row.review_resolution !== "bill") continue;
    const bill = row.review_allocations?.find(a => a.type === "bill" && a.targetId === reserve.billId);
    if (!bill) continue;
    const category = bill.category || row.category || "Other";
    totals.push({ category, billId: reserve.billId, amount: reserve.amount, charged: bill.amount });
    byTransaction.delete(row.id);
  }
  return totals;
}
