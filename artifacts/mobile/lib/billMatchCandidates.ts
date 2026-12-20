import type { PendingPlanMatch } from "./pendingPlanMatches";
import type { BillMatchCandidate } from "./billMatching";
import { resolveBillOccurrencePayment, type BillOccurrenceMatchLike } from "./billOccurrencePayment";

type MatchableBill = {
  id: string;
  name: string;
  category: string;
  amount: number;
  frequency?: string;
};

function utcDay(date: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.slice(0, 10));
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year
    || parsed.getUTCMonth() !== month - 1
    || parsed.getUTCDate() !== day
  ) return null;
  return Math.floor(parsed.getTime() / 86_400_000);
}

/** Builds one candidate per bill from the month before, posting month, and
 * month after. The amount follows the occurrence nearest the bank posting. */
export function adjacentBillMatchCandidates<T extends MatchableBill>(
  transactionDate: string,
  getMonthlyBills: (month: number, year: number) => T[],
  getOccurrenceDays: (bill: T, month: number, year: number) => number[],
  getOccurrenceAmount: (bill: T, occurrenceDate: string) => number,
  getMatchedOccurrence?: (bill: T, occurrenceDate: string) => BillOccurrenceMatchLike | undefined,
  approval?: PendingPlanMatch | null,
  getOverride?: (billId: string, month: number, year: number) => { paid_amount?: number; paid_date?: string } | undefined,
): BillMatchCandidate[] {
  const [referenceYear, referenceMonth] = transactionDate.slice(0, 10).split("-").map(Number);
  if (!Number.isFinite(referenceYear) || !Number.isFinite(referenceMonth)) return [];
  const referenceDay = utcDay(transactionDate);
  if (referenceDay === null) return [];
  const byBill = new Map<string, {
    bill: T;
    occurrences: Array<{ date: string; plannedAmount: number }>;
  }>();

  // The posting may be weeks later than the installment the user chose.
  // Only extend the window for that exact, still-outstanding bill and date.
  const pinned = approval?.status === "ready_review" && approval.target_type === "bill"
    && utcDay(approval.occurrence_date) !== null ? approval : undefined;
  const offsets = new Set([-1, 0, 1]);
  if (pinned) {
    const [year, month] = pinned.occurrence_date.split("-").map(Number);
    offsets.add((year - referenceYear) * 12 + month - referenceMonth);
  }
  for (const offset of offsets) {
    const cursor = new Date(Date.UTC(referenceYear, referenceMonth - 1 + offset, 1));
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth();
    getMonthlyBills(month, year).forEach((bill) => {
      if (Math.abs(offset) > 1 && bill.id !== pinned?.target_id) return;
      const days = getOccurrenceDays(bill, month, year);
      if (!days.length) return;
      const paid = getOverride?.(bill.id, month, year);
      const current = byBill.get(bill.id) ?? { bill, occurrences: [] };
      days.forEach((day) => {
        const date = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        if (pinned?.target_id === bill.id && date !== pinned.occurrence_date) return;
        const plannedAmount = resolveBillOccurrencePayment({
          occurrenceDate: date,
          scheduledAmount: getOccurrenceAmount(bill, date),
          frequency: bill.frequency ?? "monthly",
          match: getMatchedOccurrence?.(bill, date),
          monthlyPaidAmount: paid?.paid_amount,
          monthlyPaidDate: paid?.paid_date,
        }).remainingAmount;
        if (plannedAmount > 0.005) current.occurrences.push({ date, plannedAmount });
      });
      byBill.set(bill.id, current);
    });
  }

  return Array.from(byBill.values()).flatMap(({ bill, occurrences }) => {
    const nearest = occurrences
      .map(occurrence => ({
        ...occurrence,
        distance: Math.abs(utcDay(occurrence.date)! - referenceDay),
      }))
      .sort((left, right) => left.distance - right.distance || left.date.localeCompare(right.date))[0];
    if (!nearest || (nearest.distance > 14 && bill.id !== pinned?.target_id)) return [];
    return [{
      billId: bill.id,
      name: bill.name,
      category: bill.category,
      plannedAmount: nearest.plannedAmount,
      occurrenceDates: occurrences.map(occurrence => occurrence.date),
    }];
  });
}
