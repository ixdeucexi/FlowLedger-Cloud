import {
  resolveForecastAccountReference, transactionForecastAccountRef, type ForecastAccountDescriptor,
} from "./accountForecasts";
import { nextPlannedDebtPayment } from "./billSurplusRouting";
import { localDateInTimeZone } from "./dailyCheckingClose";
import { dateOnlyToLocalDate } from "./dateLabels";
import { isDebtPaymentPaused } from "./debtPaymentPause";
import { isValidExtraPaymentPlan } from "./debtPlanDomain";
import type { Bill, ExtraPayment, Settings, SnowballAllocation, SnowballFundingSource, Transaction } from "./financialProjectionTypes";
import type { PendingPlanMatch } from "./pendingPlanMatches";
import { matchedOccurrenceAllocations, occurrenceKey } from "./reviewCenter";
import { orderDebts, type DatedSnowballMonthPlanResult, type SnowballProjectionResult } from "./snowball";

export interface AutoBillSaving {
  transaction_id: string;
  household_id: string;
  budget_id: string;
  bill_id: string;
  bill_name: string;
  amount: number;
  status: "pending" | "routed" | "available" | "released";
  payment_id: string | null;
  payment_date: string | null;
  debt_id: string | null;
  debt_name: string | null;
  routed_amount: number;
  created_at: string;
  is_actor: boolean;
}

interface PlannerInput {
  saving: AutoBillSaving;
  today: string;
  timeZone?: string;
  pendingPlanMatches?: readonly PendingPlanMatch[];
  settings: Pick<Settings, "debtPayoffEnabled" | "paymentMethod">;
  bills: readonly Bill[];
  transactions: Transaction[];
  extraPayments: readonly ExtraPayment[];
  forecastAccounts: readonly ForecastAccountDescriptor[];
  getRemainingDebtPlanForMonth: (month: number, year: number) => DatedSnowballMonthPlanResult | null;
  previewDebtSnowball: (month: number, year: number, amount: number, credit: number, date: string, editingId?: string) => SnowballProjectionResult;
}

interface SavingsPlan {
  p_payment_date: string | null;
  p_debt_id: string | null;
  p_amount: number;
  p_existing_id: string | null;
  p_existing_amount: number;
  p_existing_sources: SnowballFundingSource[];
  p_existing_allocations: SnowballAllocation[];
  p_allocations: SnowballAllocation[];
}

export const availableBillSaving = (): SavingsPlan => ({
  p_payment_date: null, p_debt_id: null, p_amount: 0, p_existing_id: null,
  p_existing_amount: 0, p_existing_sources: [], p_existing_allocations: [], p_allocations: [],
});

const cents = (amount: number) => Math.round(amount * 100);
const positive = (amount: number) => Number.isSafeInteger(cents(amount)) && amount > 0 && cents(amount) / 100 === amount;

// Even a partial posting protects the whole payment. Its source flags may still
// say pending until the rest of the payment is reconciled.
function stillPlanned(payment: ExtraPayment, transactions: Transaction[]) {
  const date = payment.payment_date;
  if (!date || !dateOnlyToLocalDate(date) || !positive(payment.amount)
    || !payment.sources?.length || !isValidExtraPaymentPlan(payment)
    || payment.sources.some(source => !source.pendingBalanceApply || !positive(source.amount))
    || payment.sources.reduce((sum, source) => sum + cents(source.amount), 0) !== cents(payment.amount)
    || payment.allocations.some(a => !positive(a.payment) || (a.paymentDate && a.paymentDate !== date))
    || new Set(payment.allocations.map(a => a.billId)).size !== payment.allocations.length) return false;
  if (transactions.some(t => t.linked_plan_id === payment.id && !t.pending
    && !t.deleted_at && !t.removed_at && t.amount < 0)) return false;
  const posted = matchedOccurrenceAllocations(transactions, "extra_principal", "snowball");
  return !payment.allocations.some(a => posted.has(occurrenceKey(a.billId, date)));
}

export function canReleaseBillSaving(
  saving: AutoBillSaving, extraPayments: readonly ExtraPayment[], transactions: Transaction[],
): boolean {
  if (!saving.is_actor || saving.status !== "routed" || !saving.payment_id || !saving.debt_id
    || !positive(saving.routed_amount)) return false;
  const payment = extraPayments.find(row => row.id === saving.payment_id);
  if (!payment || payment.payment_date !== saving.payment_date || !stillPlanned(payment, transactions)) return false;
  const sources = payment.sources!.filter(source => source.reviewTransactionId === saving.transaction_id);
  const source = sources[0];
  return sources.length === 1 && source.type === "bill_surplus" && source.autoRollover === true
    && source.billId === saving.bill_id && source.debtId === saving.debt_id && source.amount === saving.routed_amount
    && payment.allocations.some(row => row.billId === saving.debt_id && row.payment >= saving.routed_amount);
}

/** Use the refreshed ledger after settlement. No safety credit is added:
 * the original bill has already released this money in Forecast. */
export function planAutoBillSaving(input: PlannerInput): SavingsPlan {
  const { saving, today, settings, bills, transactions, extraPayments, forecastAccounts } = input;
  const now = dateOnlyToLocalDate(today);
  if (!now || !saving.is_actor || saving.status !== "pending" || !positive(saving.amount)
    || !settings.debtPayoffEnabled || settings.paymentMethod !== "snowball"
    || extraPayments.some(ep => ep.sources?.some(source => source.reviewTransactionId === saving.transaction_id))) {
    return availableBillSaving();
  }

  const charge = transactions.find(t => t.id === saving.transaction_id);
  const bill = bills.find(b => b.id === saving.bill_id);
  if (!charge?.auto_matched || charge.source !== "plaid" || charge.pending || charge.deleted_at || charge.removed_at
    || charge.review_status !== "matched" || charge.review_resolution !== "bill" || charge.linked_bill_id !== saving.bill_id
    || !positive(-charge.amount) || !bill || bill.is_debt) return availableBillSaving();
  // Historically automatic rollovers used a two-month window starting at approval.
  const created = new Date(saving.created_at);
  if (!Number.isFinite(created.getTime())) return availableBillSaving();
  const createdDay = dateOnlyToLocalDate(localDateInTimeZone(created, input.timeZone ?? "UTC"));
  if (!createdDay) return availableBillSaving();
  const payer = transactionForecastAccountRef(charge, forecastAccounts);
  if (!payer) return availableBillSaving();
  return findDifferenceRoute(input, bill, payer, saving.amount, now,
    createdDay.getFullYear() * 12 + createdDay.getMonth() + 1)?.plan ?? availableBillSaving();
}

export interface PaymentDifference {
  billId: string;
  budgeted: number;
  actual: number;
  paidDate: string;
  transactionId?: string;
}

type PlanInputs = Omit<PlannerInput, "saving">;

/** The occurrence has already been closed. The next action is optional and
 * must never repeat that write, fund an open installment or reuse a source. */
export function paymentDifferenceOffer(input: PlanInputs, payment: PaymentDifference, chosenDate?: string) {
  const { bills, transactions, forecastAccounts, settings, extraPayments } = input;
  const { billId, transactionId, actual, budgeted, paidDate } = payment;
  const bill = bills.find(b => b.id === billId);
  const now = dateOnlyToLocalDate(input.today);
  const difference = (cents(budgeted) - cents(actual)) / 100;
  if (!now || !bill || !settings.debtPayoffEnabled || !positive(actual) || !positive(difference)
    || !dateOnlyToLocalDate(paidDate) || paidDate > input.today) return;
  const charge = transactionId ? transactions.find(t => t.id === transactionId) : undefined;
  const allocation = charge?.review_allocations?.[0];
  if (transactionId && (!charge || charge.pending || charge.deleted_at || charge.removed_at
    || charge.source !== "plaid" || charge.date !== paidDate || -charge.amount !== actual
    || (charge.linked_bill_id !== billId && (charge.linked_bill_id != null || charge.match_reason !== "confirmed_bill_match"))
    || (charge.debt_applied_bill_id != null && charge.debt_applied_bill_id !== billId)
    || charge.review_status !== "matched" || charge.review_resolution !== "bill"
    || charge.review_allocations?.length !== 1 || allocation?.type !== "bill"
    || allocation.targetId !== billId || allocation.settlement !== "full"
    || allocation.occurrenceDate !== charge.matched_occurrence_date
    || allocation.amount !== actual || allocation.plannedAmount !== budgeted)) return;
  if (extraPayments.some(p => p.sources?.some(s => transactionId
    ? s.reviewTransactionId === transactionId
    : !s.reviewTransactionId && s.type === "bill_surplus" && s.billId === billId
      && p.year === Number(paidDate.slice(0, 4)) && p.month === Number(paidDate.slice(5, 7)) - 1))) return;
  const payer = charge ? transactionForecastAccountRef(charge, forecastAccounts)
    : resolveForecastAccountReference(bill.funding_account_ref, forecastAccounts);
  if (!payer && (charge || bill.funding_account_ref)) return;
  const route = findDifferenceRoute(input, bill, payer, difference, now,
    now.getFullYear() * 12 + now.getMonth() + 1, chosenDate, true);
  if (!route) return;

  const { plan, preview } = route;
  const target = preview.allocations.find(a => a.billId === plan.p_debt_id);
  if (!target) return;
  const source: SnowballFundingSource = {
    type: "bill_surplus", amount: difference, billId, billName: bill.name,
    ...(transactionId && { reviewTransactionId: transactionId, debtId: target.billId, confirmedDifference: true }),
    ...(payer && { accountRef: payer }),
  };
  return { preview, target: target.billName, sources: [...plan.p_existing_sources, source],
    existingId: plan.p_existing_id ?? undefined };
}

function findDifferenceRoute(
  input: PlanInputs, bill: Bill, payer: string | null, amount: number, now: Date,
  lastMonth: number, chosenDate?: string, requireFull = false,
) {
  const { today, settings, bills, transactions, extraPayments, forecastAccounts } = input;
  const samePayer = (ref?: string | null) => ref == null || (!!payer && resolveForecastAccountReference(ref, forecastAccounts) === payer);
  if (!samePayer(bill.funding_account_ref)
    || (payer && !forecastAccounts.some(a => a.ref === payer && a.type === "checking"))) return;

  const posted = matchedOccurrenceAllocations(transactions, "extra_principal", "snowball");
  const unavailable = new Set(posted.keys());
  for (const link of input.pendingPlanMatches ?? []) {
    if (link.target_type === "bill" && (link.status === "active" || link.status === "ready_review")) {
      unavailable.add(occurrenceKey(link.target_id, link.occurrence_date));
    }
  }
  for (const row of transactions) {
    const id = row.debt_applied_bill_id ?? row.linked_bill_id;
    if (id && row.amount < 0 && !row.removed_at && !row.deleted_at) unavailable.add(occurrenceKey(id, row.matched_occurrence_date ?? row.date));
  }
  const firstMonth = now.getFullYear() * 12 + now.getMonth();
  for (const period of [firstMonth, firstMonth + 1]) {
    if (period > lastMonth) break;
    const month = period % 12, year = Math.floor(period / 12);
    const prefix = `${year}-${String(month + 1).padStart(2, "0")}-`;
    const existing = extraPayments.filter(p => p.month === month && p.year === year);
    const prior = existing[0];
    if (existing.length > 1 || (prior && (!stillPlanned(prior, transactions)
      || !samePayer(prior.funding_account_ref)
      || prior.sources?.some((s: SnowballFundingSource & { fundingAccountRef?: string }) => !samePayer(s.accountRef ?? s.fundingAccountRef))))) continue;
    const plan = input.getRemainingDebtPlanForMonth(month, year);
    if (!plan) continue;
    // Keep a saved extra on its own date. Otherwise join a real, outstanding
    // required payment, never a date invented from a debt's nominal due day.
    const debts = orderDebts(bills.filter(b => b.is_debt && b.include_in_snowball !== false
      && positive(b.balance) && samePayer(b.funding_account_ref)).map(b => ({
      id: b.id, name: b.name, minimum: b.amount, apr: b.interest_rate, dueDay: b.due_day, included: true,
      balance: plan.payments.find(row => row.billId === b.id)?.balanceBefore ?? b.balance,
    })), settings.paymentMethod);
    const dated = plan.allocations.filter(a => a.kind === "required" && !a.pauseRedirect
      && (!a.sourceBillId || a.sourceBillId === a.targetBillId) && a.amount > 0.005);
    const eligibleDate = (id: string, date: string) => {
      const debt = bills.find(b => b.id === id);
      return !!debt && date.startsWith(prefix) && !!dateOnlyToLocalDate(date) && date >= today
        && (!debt.start_date || date >= debt.start_date) && (!debt.end_date || date <= debt.end_date)
        && !isDebtPaymentPaused(debt, date) && !unavailable.has(occurrenceKey(id, date));
    };
    const upcoming = dated.filter(a => eligibleDate(a.targetBillId, a.date));
    if (chosenDate && (prior && prior.payment_date !== chosenDate)) continue;
    const date = chosenDate ?? prior?.payment_date ?? debts.map(debt => nextPlannedDebtPayment(upcoming, debt.id, today)?.date)
      .find(Boolean);
    if (!date || date < today || !date.startsWith(prefix) || !dateOnlyToLocalDate(date)) continue;
    const before = cents(prior?.amount ?? 0);
    const preview = input.previewDebtSnowball(month, year, (before + cents(amount)) / 100, 0, date, prior?.id);
    if (preview.paymentDate !== date || !positive(preview.selectedExtra) || cents(preview.selectedExtra) <= before) continue;

    // A preview can cascade across several creditors. Only fund the first
    // incremental target and leave any excess in checking. Never resize or
    // redistribute money the user has already committed.
    const previous = prior?.allocations ?? [];
    if (previous.some(old => !preview.allocations.some(a => a.billId === old.billId && a.payment >= old.payment))) continue;
    const target = preview.allocations.find(a => a.payment > (previous.find(old => old.billId === a.billId)?.payment ?? 0));
    if (!target || target.paymentDate !== date || !positive(target.payment) || !positive(target.balanceBefore)
      || !debts.some(d => d.id === target.billId) || !eligibleDate(target.billId, date)
      || (!chosenDate && !prior && !upcoming.some(a => a.date === date && a.targetBillId === target.billId))) continue;
    const old = previous.find(a => a.billId === target.billId);
    const oldAmount = cents(old?.payment ?? 0);
    const allocation = old ?? target;
    if (!positive(allocation.balanceBefore) || allocation.billName !== target.billName) continue;
    // A later extra already reserved against today's principal cannot be
    // cannibalized by an earlier one, even if Forecast would cascade it.
    const committed = extraPayments.filter(p => p !== prior && (p.payment_date ?? "") >= today
      && p.sources?.some(s => s.pendingBalanceApply)).reduce((sum, p) =>
        sum + cents(p.allocations.find(a => a.billId === target.billId)?.payment ?? 0), 0);
    const installment = upcoming.find(a => a.date === date && a.targetBillId === target.billId);
    const currentPrincipal = cents(bills.find(b => b.id === target.billId)!.balance) - committed - cents(installment?.amount ?? 0);
    const increment = Math.min(cents(amount), cents(preview.selectedExtra) - before,
      cents(target.payment) - oldAmount, cents(allocation.balanceBefore) - oldAmount, currentPrincipal - oldAmount);
    if (!Number.isSafeInteger(increment) || increment <= 0) continue;
    if (requireFull && (increment !== cents(amount) || cents(preview.selectedExtra) !== before + increment
      || preview.allocations.some(a => a.billId !== target.billId
        && !previous.some(prior => prior.billId === a.billId && cents(prior.payment) === cents(a.payment))))) continue;
    const balanceAfter = cents(allocation.balanceBefore) - oldAmount - increment;
    const updated = { ...allocation, payment: (oldAmount + increment) / 100, balanceAfter: balanceAfter / 100, paidOff: balanceAfter === 0 };
    const planFields: SavingsPlan = {
      p_payment_date: date, p_debt_id: target.billId, p_amount: increment / 100,
      p_existing_id: prior?.id ?? null, p_existing_amount: prior?.amount ?? 0,
      p_existing_sources: prior?.sources ?? [], p_existing_allocations: previous,
      p_allocations: old ? previous.map(a => a === old ? updated : a) : [...previous, updated],
    };
    return { plan: planFields, preview };
  }
}
