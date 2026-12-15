import { resolveBillOccurrencePayment } from "./billOccurrencePayment";
import { addDateOnlyDays } from "./dateLabels";
import type { FinancialProjection } from "./financialProjection";
import { buildMatchedFinancialAllocationIndexes } from "./financialProjectionCache";
import type { Bill, Transaction } from "./financialProjectionTypes";
import { occurrenceKey } from "./reviewCenter";
import { resolveFinalizedBillOccurrenceDays } from "./schedule";

type BillDate = { day: number; month: number; year: number; iso: string };
type ScheduleInput = Pick<FinancialProjection,
  "getMonthlyBills" | "getBillOccurrencesInMonth" | "getBillOccurrenceAmount" | "getPaidAmount" | "getOverride"
> & {
  bills: Bill[];
  transactions: Transaction[];
  today: string;
  nextOccurrence: (bill: Bill, getDays: FinancialProjection["getBillOccurrencesInMonth"]) => BillDate | null;
};

export function isoDate(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** All desktop bill views share Forecast's settlement for each scheduled date. */
export function buildDesktopBillSchedule(input: ScheduleInput) {
  const { today, bills, transactions } = input;
  const { bill: matches, reviewedBillIdsByMonth } = buildMatchedFinancialAllocationIndexes(transactions);
  const billRows = (bill: Bill, month: number, year: number) => {
    const scheduled = input.getBillOccurrencesInMonth(bill, month, year);
    if (!scheduled.length) return [];
    const override = input.getOverride(bill.id, month, year);
    const monthPrefix = isoDate(year, month, 1).slice(0, 7);
    // Forecast treats a manually finalized month as a replacement obligation.
    // A reviewed payment anywhere in the same bill month takes precedence.
    const actual = reviewedBillIdsByMonth.get(monthPrefix)?.has(bill.id)
      ? undefined : override?.actual_amount;
    const days = actual === undefined ? scheduled
      : resolveFinalizedBillOccurrenceDays(scheduled, override?.paid_date, month, year);
    // Forecast divides a whole-month finalization across its dates. Allocate
    // indivisible cents to the earliest dates so displayed amounts sum exactly.
    const totalCents = actual === undefined ? undefined : Math.round(Math.max(0, actual) * 100);
    return days.map((day, index) => {
      const iso = isoDate(year, month, day);
      const finalized = totalCents === undefined ? undefined
        : (Math.floor(totalCents / days.length) + (index < totalCents % days.length ? 1 : 0)) / 100;
      const payment = finalized === undefined ? resolveBillOccurrencePayment({
        occurrenceDate: iso,
        scheduledAmount: input.getBillOccurrenceAmount(bill, iso),
        frequency: bill.frequency,
        match: matches.get(occurrenceKey(bill.id, iso)),
        monthlyPaidAmount: input.getPaidAmount(bill.id, month, year),
        monthlyPaidDate: override?.paid_date,
      }) : {
        scheduledAmount: finalized, paidAmount: finalized, remainingAmount: 0,
        isPaid: true, isPartial: false,
      };
      const status = payment.isPaid ? "Paid" : iso < today ? "Overdue" : "Upcoming";
      return { bill, year, month, day, iso, status, ...payment };
    }).filter(row => row.scheduledAmount > 0.005);
  };
  type Row = ReturnType<typeof billRows>[number];
  const byDate = (a: Row, b: Row) => a.iso.localeCompare(b.iso);
  const rowsForMonth = (month: number, year: number) =>
    input.getMonthlyBills(month, year)
      .filter(bill => !bill.is_debt)
      .flatMap(bill => billRows(bill, month, year))
      .sort(byDate);

  const [year, monthNumber] = today.split("-").map(Number);
  const currentRows = rowsForMonth(monthNumber - 1, year);
  const through = addDateOnlyDays(today, 7);
  const tableRows = [...currentRows];
  // Include every occurrence in the near-term window, even if today's was
  // prepaid and a second weekly payment lands in the following month.
  if (through.slice(0, 7) !== today.slice(0, 7)) {
    const [endYear, endMonth] = through.split("-").map(Number);
    tableRows.push(...rowsForMonth(endMonth - 1, endYear).filter(row => row.iso <= through));
  }
  const represented = new Set(tableRows.filter(row => row.iso >= today).map(row => row.bill.id));
  for (const bill of bills) {
    if (bill.is_debt || represented.has(bill.id)) continue;
    // Search the effective dates so an early finalization cannot also appear
    // as an upcoming payment on its old due date.
    const next = input.nextOccurrence(bill, (candidate, month, year) =>
      billRows(candidate, month, year).map(row => row.day));
    if (next) {
      const row = billRows(bill, next.month, next.year).find(item => item.iso === next.iso);
      if (row) tableRows.push(row);
    }
  }
  tableRows.sort(byDate);
  const upcomingRows = tableRows.filter(row => row.iso >= today);
  const dueNextSeven = upcomingRows.filter(row => row.iso <= through && row.remainingAmount > 0);
  return { currentRows, tableRows, upcomingRows, dueNextSeven, rowsForMonth };
}

export type DesktopBillRow = ReturnType<typeof buildDesktopBillSchedule>["currentRows"][number];

export function billCalendarEntries(rows: DesktopBillRow[]) {
  const entries = new Map<number, { amount: number; paid: boolean }>();
  for (const row of rows) {
    const existing = entries.get(row.day) ?? { amount: 0, paid: true };
    entries.set(row.day, {
      amount: existing.amount + row.scheduledAmount,
      paid: existing.paid && row.isPaid,
    });
  }
  return entries;
}
