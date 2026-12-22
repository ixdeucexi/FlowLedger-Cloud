import { isScheduledSnowballPlanTransaction, snowballPaymentName } from "./debtPaymentPlan";
import type { Transaction } from "./financialProjectionTypes";
import { remainingPlannedAmount } from "./ledgerEngine";
import { getEffectiveIncomeAmount, isValidDateInMonth, getIncomeMatchOccurrenceDates, getIncomeOccurrenceDays, resolveIncomeMatchOccurrenceDate, type ScheduledIncome } from "./schedule";

export interface ReviewAllocationLike {
  type: "bill" | "income" | "planned_expense" | "category" | "transfer" | "extra_principal";
  amount: number;
  targetId?: string | null;
  source?: "goal" | "decision" | "transaction";
  name?: string;
  category?: string | null;
  occurrenceDate?: string;
  plannedAmount?: number;
  earlyIncome?: boolean;
  settlement?: "exact" | "full" | "partial" | "split" | "extra_principal" | "regular";
}

export interface ReviewTransactionLike {
  id: string;
  amount: number;
  date: string;
  note: string;
  category: string;
  merchant_name?: string;
  source?: string;
  plaid_account_id?: string;
  review_status?: string;
  review_resolution?: string;
  review_allocations?: ReviewAllocationLike[];
  user_edited_at?: string;
  match_reason?: string;
  pending?: boolean;
  removed_at?: string;
  linked_bill_id?: string | null;
  linked_income_id?: string | null;
  debt_applied_bill_id?: string | null;
}

export interface PlannedExpenseAllocationGroup {
  key: string;
  targetId: string;
  source: "goal" | "decision" | "transaction";
  name: string;
  occurrenceDate: string;
  plannedAmount: number;
  spentAmount: number;
  settlement: ReviewAllocationLike["settlement"];
  transactionIds: string[];
}

export interface ForgottenBillDefaults {
  name: string;
  amount: number;
  category: string;
  dueDay: number;
  nextPaymentDate: string;
  startDate: string;
  isRecurring: true;
  frequency: "monthly";
}

export type ReviewTargetType = "bill" | "income" | "goal" | "decision" | "snowball" | "manual";

export interface ReviewTarget {
  type: ReviewTargetType;
  id: string;
  name: string;
  category: string;
  plannedAmount: number;
  occurrenceDate: string;
  isDebt?: boolean;
  skippedPayday?: boolean;
  partiallyReceived?: boolean;
}

export interface ReviewIncomeLike extends ScheduledIncome {
  id: string;
  name: string;
}

export interface RankedReviewTarget extends ReviewTarget {
  score: number;
  daysApart: number;
  amountDifference: number;
  reasons: string[];
}

function parseIsoDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (![year, month, day].every(Number.isFinite)) return null;
  return Date.UTC(year, month - 1, day);
}

const GENERIC_BANK_TOKENS = new Set([
  "bank", "card", "debit", "electronic", "online", "payment", "pmt", "posted", "purchase", "transaction", "withdrawal",
]);

function normalizedTokens(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(token => token.length > 2 && !GENERIC_BANK_TOKENS.has(token));
}

export function buildForgottenBillDefaults(transaction: Pick<ReviewTransactionLike, "amount" | "date" | "note" | "merchant_name" | "category">): ForgottenBillDefaults {
  const parsedDay = Number(transaction.date.slice(8, 10));
  return {
    name: transaction.merchant_name?.trim() || transaction.note?.trim() || transaction.category || "New bill",
    amount: Math.abs(transaction.amount),
    category: transaction.category && transaction.category !== "Income" ? transaction.category : "Other",
    dueDay: Number.isFinite(parsedDay) && parsedDay > 0 ? parsedDay : 1,
    nextPaymentDate: transaction.date,
    startDate: transaction.date,
    isRecurring: true,
    frequency: "monthly",
  };
}

export function forgottenBillSettlement(actualAmount: number, plannedAmount: number): "exact" | "full" {
  return Math.abs(Math.abs(actualAmount) - Math.abs(plannedAmount)) < 0.005 ? "exact" : "full";
}

function previousMonthEnd(todayIso: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayIso)) return null;
  const year = Number(todayIso.slice(0, 4));
  const month = Number(todayIso.slice(5, 7));
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null;
  return new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10);
}

export function buildReviewQueue<T extends ReviewTransactionLike>(
  transactions: T[],
  todayIso: string,
  focusTransactionId?: string,
): T[] {
  const monthPrefix = todayIso.slice(0, 7);
  const rolloverDate = previousMonthEnd(todayIso);
  const queue = transactions
    .filter(transaction => isReviewQueueCandidate(
      transaction,
      monthPrefix,
      rolloverDate,
      focusTransactionId,
    ))
    .sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id));
  return prioritizeReviewTransaction(queue, focusTransactionId);
}

function isReviewQueueCandidate(
  transaction: ReviewTransactionLike,
  monthPrefix: string,
  rolloverDate: string | null,
  focusTransactionId?: string,
): boolean {
  return !transaction.removed_at
    && transaction.pending !== true
    && transaction.source === "plaid"
    && (
      transaction.id === focusTransactionId
      || transaction.date.startsWith(monthPrefix)
      || transaction.date === rolloverDate
    )
    && transaction.review_status === "needs_review";
}

/** Count-only Dashboard selector. It preserves buildReviewQueue membership
 * exactly without sorting a large current-month review list. */
export function countReviewQueue(
  transactions: ReviewTransactionLike[],
  todayIso: string,
  focusTransactionId?: string,
  matchingIds?: ReadonlySet<string>,
): number {
  const monthPrefix = todayIso.slice(0, 7);
  const rolloverDate = previousMonthEnd(todayIso);
  let count = 0;
  transactions.forEach(transaction => {
    if (matchingIds?.size && matchingIds.has(transaction.id)) return;
    if (isReviewQueueCandidate(
      transaction,
      monthPrefix,
      rolloverDate,
      focusTransactionId,
    )) count += 1;
  });
  return count;
}

export function reviewQueueAfterSkips<T extends Pick<ReviewTransactionLike, "id">>(queue: T[], skippedIds: string[]): T[] {
  if (skippedIds.length === 0) return queue;
  const skipped = new Set(skippedIds);
  return queue.filter(transaction => !skipped.has(transaction.id));
}

export function prioritizeReviewTransaction<T extends Pick<ReviewTransactionLike, "id">>(queue: T[], transactionId?: string): T[] {
  if (!transactionId || queue[0]?.id === transactionId) return queue;
  const focusedIndex = queue.findIndex(transaction => transaction.id === transactionId);
  if (focusedIndex < 0) return queue;
  return [queue[focusedIndex], ...queue.slice(0, focusedIndex), ...queue.slice(focusedIndex + 1)];
}

export function rankReviewTargets(transaction: Pick<ReviewTransactionLike, "amount" | "date" | "note" | "merchant_name" | "category">, targets: ReviewTarget[]): RankedReviewTarget[] {
  const actual = Math.abs(transaction.amount);
  const txDate = parseIsoDate(transaction.date);
  const descriptionTokens = new Set(normalizedTokens(transaction.merchant_name || transaction.note || transaction.category || ""));

  return targets.map(target => {
    const amountDifference = Math.abs(actual - target.plannedAmount);
    const amountRatio = target.plannedAmount > 0 ? amountDifference / target.plannedAmount : 1;
    const targetDate = parseIsoDate(target.occurrenceDate);
    const daysApart = txDate !== null && targetDate !== null ? Math.round(Math.abs(txDate - targetDate) / 86_400_000) : 99;
    const targetTokens = normalizedTokens(`${target.name} ${target.category}`);
    const tokenMatches = targetTokens.filter(token => descriptionTokens.has(token)).length;
    const reasons: string[] = [];
    let score = 0;

    if (amountDifference < 0.005) { score += 56; reasons.push("Exact amount"); }
    else if (amountRatio <= 0.05) { score += 45; reasons.push("Amount is very close"); }
    else if (amountRatio <= 0.2) { score += 28; reasons.push("Amount is close"); }
    else if (amountRatio <= 0.5) score += 10;

    if (daysApart === 0) { score += 30; reasons.push("Same date"); }
    else if (daysApart <= 2) { score += 24; reasons.push(`${daysApart} day${daysApart === 1 ? "" : "s"} from plan`); }
    else if (daysApart <= 7) { score += 14; reasons.push(`${daysApart} days from plan`); }
    else if (daysApart <= 14) score += 5;

    if (tokenMatches >= 2) { score += 30; reasons.push("Name strongly matches"); }
    else if (tokenMatches === 1) { score += 14; reasons.push("Name matches"); }
    if ((transaction.amount > 0) === (target.type === "income")) score += 4;

    return { ...target, score, daysApart, amountDifference, reasons };
  }).sort((left, right) => right.score - left.score || left.daysApart - right.daysApart || left.amountDifference - right.amountDifference);
}

/** Calendar month after the bank posting, independent of today and local timezone. */
export function nextIncomeMonth(transactionDate: string): string | null {
  const [year, month] = transactionDate.slice(0, 7).split("-").map(Number);
  if (month < 1 || month > 12 || !isValidDateInMonth(transactionDate.slice(0, 10), month - 1, year)) return null;
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
}

export function incomeReviewTargets(
  incomes: ReviewIncomeLike[],
  transactionDate: string,
  matches: Map<string, ReviewAllocationLike>,
  view: "nearby" | "next" = "nearby",
  depositAmount?: number,
): ReviewTarget[] {
  const following = nextIncomeMonth(transactionDate);
  if (!following) return [];
  const prefix = view === "next" ? following : transactionDate.slice(0, 7);
  const [year, monthNumber] = prefix.split("-").map(Number);
  const month = monthNumber - 1;
  const targets: ReviewTarget[] = [];

  for (const income of incomes) {
    const activeDays = getIncomeOccurrenceDays(income, month, year);
    // Only explicit next-month lookup can surface a skipped date, and only
    // if it is still a real payday under the current recurring schedule.
    const days = view === "next" && income.excluded_dates?.length
      ? getIncomeOccurrenceDays({ ...income, excluded_dates: [] }, month, year)
      : activeDays;
    const dates = new Set(days.map(day => `${prefix}-${String(day).padStart(2, "0")}`));
    if (view === "nearby") {
      for (const date of getIncomeMatchOccurrenceDates(income, transactionDate)) dates.add(date);
    }
    for (const occurrenceDate of dates) {
      const [payYear, payMonth, day] = occurrenceDate.split("-").map(Number);
      const previous = matches.get(occurrenceKey(income.id, occurrenceDate));
      const amount = getEffectiveIncomeAmount(income, payMonth - 1, payYear);
      const remaining = Math.round(remainingPlannedAmount(amount, previous) * 100) / 100;
      if (!Number.isFinite(remaining) || remaining <= 0) continue;
      const skipped = view === "next" && !activeDays.includes(day);
      if (skipped && (previous || remaining !== depositAmount)) continue;
      targets.push({
        type: "income", id: income.id, name: income.name, category: "Income",
        plannedAmount: remaining, occurrenceDate,
        ...(skipped ? { skippedPayday: true } : {}),
        ...(previous ? { partiallyReceived: true } : {}),
      });
    }
  }
  return targets;
}

/** Candidate only. Review also checks the resolved bank account and asks the
 * editor to explicitly confirm the exact manual entry before replacing it. */
export function earlyIncomeReplacements(
  transactions: readonly Transaction[],
  bank: Transaction,
  target: ReviewTarget,
): Transaction[] {
  if (target.type !== "income" || target.partiallyReceived || bank.amount <= 0
    || bank.amount !== target.plannedAmount || !target.name.trim()
    || target.occurrenceDate.slice(0, 7) !== nextIncomeMonth(bank.date)) return [];
  return transactions.filter(row =>
    row.id !== bank.id && row.amount === bank.amount && row.date >= bank.date
    && row.date.slice(0, 7) === bank.date.slice(0, 7)
    && row.household_id === bank.household_id && row.budget_id === bank.budget_id
    && (row.source == null || row.source === "manual") && row.category === "Income"
    && row.note?.trim().toLowerCase() === target.name.trim().toLowerCase()
    && Boolean(row.forecast_account_ref || row.account_id)
    && !row.pending && !row.removed_at && !row.deleted_at && !row.transfer_group_id && !row.import_hash
    && !row.plaid_account_id && !row.plaid_transaction_id && !row.linked_bill_id && !row.linked_income_id
    && !row.linked_plan_id && !row.linked_plan_type && !row.debt_applied_bill_id && !row.debt_applied_amount
    && row.review_status === "legacy_reviewed" && !row.review_resolution
    && !row.reviewed_at && !row.reviewed_by && !row.review_allocations?.length
  );
}

function normalizedMerchant(value: string) {
  return normalizedTokens(value).join(" ");
}

function allocationMatchesTarget(allocation: ReviewAllocationLike, target: ReviewTarget) {
  if (!allocation.targetId || allocation.targetId !== target.id) return false;
  if (target.type === "bill") return allocation.type === "bill";
  if (target.type === "income") return allocation.type === "income";
  if (target.type === "snowball") return allocation.type === "extra_principal";
  if (target.type === "manual") {
    return allocation.type === "planned_expense" && allocation.source === "transaction";
  }
  if (target.type === "goal" || target.type === "decision") {
    return allocation.type === "planned_expense" && allocation.source === target.type;
  }
  return false;
}

export function applyMatchMemory(
  current: Pick<ReviewTransactionLike, "id" | "note" | "merchant_name" | "category">,
  rankedTargets: RankedReviewTarget[],
  history: ReviewTransactionLike[],
): RankedReviewTarget[] {
  const currentMerchant = normalizedMerchant(current.merchant_name || current.note || current.category || "");
  if (!currentMerchant) return rankedTargets;

  return rankedTargets.map(target => {
    const count = history.filter(transaction => {
      if (transaction.id === current.id || transaction.review_status !== "matched") return false;
      const merchant = normalizedMerchant(transaction.merchant_name || transaction.note || transaction.category || "");
      return merchant === currentMerchant
        && (transaction.review_allocations ?? []).some(allocation => allocationMatchesTarget(allocation, target));
    }).length;
    if (!count) return target;
    return {
      ...target,
      score: target.score + 38 + Math.min(12, (count - 1) * 4),
      reasons: [`Matched here ${count === 1 ? "before" : `${count} times`}`, ...target.reasons],
    };
  }).sort((left, right) => right.score - left.score || left.daysApart - right.daysApart || left.amountDifference - right.amountDifference);
}

/** Put a household's explicit subscription-to-bill choice ahead of guesses. */
export function prioritizeSavedBillTarget(
  rankedTargets: RankedReviewTarget[],
  billId?: string | null,
): RankedReviewTarget[] {
  if (!billId) return rankedTargets;
  const preferred = rankedTargets.filter(target => target.type === "bill" && target.id === billId);
  if (!preferred.length) return rankedTargets;
  const other = rankedTargets.filter(target => target.type !== "bill" || target.id !== billId);
  return [
    ...preferred.map(target => ({
      ...target,
      score: Math.max(target.score, 1_000),
      reasons: ["Linked from Subscriptions", ...target.reasons.filter(reason => reason !== "Linked from Subscriptions")],
    })),
    ...other,
  ];
}

export function allocationTotal(allocations: ReviewAllocationLike[] | undefined): number {
  return Math.round((allocations ?? []).reduce((sum, allocation) => sum + Math.max(0, Number(allocation.amount) || 0), 0) * 100) / 100;
}

export function allocationAmount(transaction: ReviewTransactionLike, type: ReviewAllocationLike["type"]): number {
  return Math.round((transaction.review_allocations ?? [])
    .filter(allocation => allocation.type === type)
    .reduce((sum, allocation) => sum + Math.max(0, allocation.amount), 0) * 100) / 100;
}

export function reviewSettlementSummary(transaction: Pick<ReviewTransactionLike, "amount" | "review_allocations">): { amount: number; paid: number; remaining: number } {
  const paid = Math.round(Math.abs(Number(transaction.amount) || 0) * 100) / 100;
  const allocations = (transaction.review_allocations ?? []).filter(allocation => allocation.type !== "transfer");
  if (allocations.length === 0) return { amount: paid, paid, remaining: 0 };

  const amount = Math.round(allocations.reduce((sum, allocation) => {
    const planned = allocation.plannedAmount ?? allocation.amount;
    return sum + Math.max(0, Number(planned) || 0);
  }, 0) * 100) / 100;
  const remaining = Math.round(allocations.reduce((sum, allocation) => {
    if (allocation.settlement !== "partial") return sum;
    return sum + Math.max(0, Number(allocation.plannedAmount ?? allocation.amount) - Number(allocation.amount || 0));
  }, 0) * 100) / 100;

  return { amount: amount || paid, paid, remaining };
}

export function occurrenceKey(targetId: string, occurrenceDate: string): string {
  return `${targetId}:${occurrenceDate.slice(0, 10)}`;
}

/** Resolve only the lookup copy; saved allocation dates remain an audit of the original review. */
export function resolvedMatchedIncomeAllocation(
  allocation: ReviewAllocationLike,
  transactionDate: string,
  incomesById: ReadonlyMap<string, ReviewIncomeLike>,
): ReviewAllocationLike {
  if (allocation.type !== "income" || !allocation.targetId || !allocation.occurrenceDate) return allocation;
  // An explicitly confirmed early payday can be absent from the active
  // schedule. Never remap it to a different week when rebuilding Forecast.
  if (allocation.earlyIncome) return allocation;
  const income = incomesById.get(allocation.targetId);
  if (!income) return allocation;
  const occurrenceDate = resolveIncomeMatchOccurrenceDate(income, transactionDate, allocation.occurrenceDate);
  return occurrenceDate && occurrenceDate !== allocation.occurrenceDate
    ? { ...allocation, occurrenceDate }
    : allocation;
}

/** Remaining amount for a reviewed card, counted once per current occurrence. */
export function reviewTransactionRemaining(
  transaction: Pick<ReviewTransactionLike, "amount" | "date" | "review_allocations">,
  billMatches: ReadonlyMap<string, ReviewAllocationLike>,
  incomeMatches: ReadonlyMap<string, ReviewAllocationLike>,
  incomesById: ReadonlyMap<string, ReviewIncomeLike>,
): number {
  const partialAllocations = (transaction.review_allocations ?? [])
    .filter(allocation => allocation.settlement === "partial");
  if (partialAllocations.length === 0) return reviewSettlementSummary(transaction).remaining;

  const counted = new Set<string>();
  const remaining = partialAllocations.reduce((sum, storedAllocation) => {
    const allocation = resolvedMatchedIncomeAllocation(storedAllocation, transaction.date, incomesById);
    if (!allocation.targetId || !allocation.occurrenceDate) {
      return sum + Math.max(0, Number(allocation.plannedAmount ?? allocation.amount) - Number(allocation.amount));
    }
    const key = occurrenceKey(allocation.targetId, allocation.occurrenceDate);
    const aggregate = allocation.type === "bill"
      ? billMatches.get(key)
      : allocation.type === "income"
        ? incomeMatches.get(key)
        : undefined;
    if (!aggregate) {
      return sum + Math.max(0, Number(allocation.plannedAmount ?? allocation.amount) - Number(allocation.amount));
    }
    const countedKey = `${allocation.type}:${key}`;
    if (counted.has(countedKey)) return sum;
    counted.add(countedKey);
    return sum + Math.max(0, Number(aggregate.plannedAmount ?? allocation.plannedAmount ?? aggregate.amount) - Number(aggregate.amount));
  }, 0);
  return Math.round(remaining * 100) / 100;
}

export function groupPlannedExpenseAllocations(
  transactions: ReviewTransactionLike[],
): PlannedExpenseAllocationGroup[] {
  const groups = new Map<string, PlannedExpenseAllocationGroup>();

  transactions.forEach(transaction => {
    if (transaction.review_status !== "matched") return;
    (transaction.review_allocations ?? []).forEach(allocation => {
      const source = allocation.source
        ?? (transaction.review_resolution === "goal" || transaction.review_resolution === "decision"
          ? transaction.review_resolution
          : undefined);
      if (allocation.type !== "planned_expense" || !allocation.targetId || !source) return;
      const occurrenceDate = allocation.occurrenceDate?.slice(0, 10) || transaction.date.slice(0, 10);
      const key = `${source}:${allocation.targetId}:${occurrenceDate}`;
      const existing = groups.get(key);
      const spentAmount = Math.max(0, Number(allocation.amount) || 0);
      const plannedAmount = Math.max(0, Number(allocation.plannedAmount ?? allocation.amount) || 0);

      if (!existing) {
        groups.set(key, {
          key,
          targetId: allocation.targetId,
          source,
          name: allocation.name || transaction.note || "Planned spending",
          occurrenceDate,
          plannedAmount,
          spentAmount,
          settlement: allocation.settlement,
          transactionIds: [transaction.id],
        });
        return;
      }

      existing.plannedAmount = Math.max(existing.plannedAmount, plannedAmount);
      existing.spentAmount = Math.round((existing.spentAmount + spentAmount) * 100) / 100;
      if (allocation.settlement && allocation.settlement !== "partial") existing.settlement = allocation.settlement;
      if (!existing.transactionIds.includes(transaction.id)) existing.transactionIds.push(transaction.id);
    });
  });

  return Array.from(groups.values()).sort((left, right) =>
    left.occurrenceDate.localeCompare(right.occurrenceDate) || left.name.localeCompare(right.name));
}

export function matchedOccurrenceKeys(
  transactions: ReviewTransactionLike[],
  type: "bill" | "income",
): Set<string> {
  const keys = new Set<string>();
  transactions.forEach(transaction => {
    if (transaction.review_status !== "matched") return;
    (transaction.review_allocations ?? []).forEach(allocation => {
      if (allocation.type !== type || !allocation.targetId || !allocation.occurrenceDate) return;
      keys.add(occurrenceKey(allocation.targetId, allocation.occurrenceDate));
    });
  });
  return keys;
}

export function matchedOccurrenceAllocations(
  transactions: ReviewTransactionLike[],
  type: "bill" | "income" | "extra_principal",
  resolution?: string,
  incomes?: ReviewIncomeLike[],
): Map<string, ReviewAllocationLike> {
  const matches = new Map<string, ReviewAllocationLike>();
  const incomesById = new Map(incomes?.map(income => [income.id, income]));
  transactions.forEach(transaction => {
    if (transaction.review_status !== "matched") return;
    if (resolution && transaction.review_resolution !== resolution) return;
    (transaction.review_allocations ?? []).forEach(storedAllocation => {
      const allocation = type === "income"
        ? resolvedMatchedIncomeAllocation(storedAllocation, transaction.date, incomesById)
        : storedAllocation;
      if (allocation.type !== type || !allocation.targetId || !allocation.occurrenceDate) return;
      const key = occurrenceKey(allocation.targetId, allocation.occurrenceDate);
      const existing = matches.get(key);
      const allocationAmount = Math.max(0, Number(allocation.amount) || 0);
      const allocationPlanned = Math.max(
        allocationAmount,
        Number(allocation.plannedAmount ?? allocation.amount) || 0,
      );
      const allocationClosed = allocation.settlement === "exact" || allocation.settlement === "full";
      if (!existing) {
        matches.set(key, {
          ...allocation,
          amount: allocationAmount,
          // Exact and user-confirmed full payments define the completed
          // occurrence at the amount actually paid. The old planned value may
          // include a snowball target that was never lender-required.
          plannedAmount: allocationClosed ? allocationAmount : allocationPlanned,
        });
        return;
      }
      const amount = Math.round((Number(existing.amount || 0) + allocationAmount) * 100) / 100;
      const historicalPlannedAmount = Math.max(
        Number(existing.plannedAmount || 0),
        allocationPlanned,
      );
      const existingClosed = existing.settlement === "exact" || existing.settlement === "full";
      const explicitlyClosed = existingClosed || allocationClosed;
      const closedSettlement = allocationClosed ? allocation.settlement : existing.settlement;
      matches.set(key, {
        ...allocation,
        amount,
        plannedAmount: explicitlyClosed ? amount : historicalPlannedAmount,
        settlement: explicitlyClosed
          ? closedSettlement
          : historicalPlannedAmount > 0 && amount + 0.005 < historicalPlannedAmount
            ? "partial"
            : allocation.settlement,
      });
    });
  });
  return matches;
}

export function matchedIncomeOccurrenceAllocations(
  transactions: ReviewTransactionLike[],
  incomes: ReviewIncomeLike[],
): Map<string, ReviewAllocationLike> {
  return matchedOccurrenceAllocations(transactions, "income", undefined, incomes);
}

export function groupReviewTargets(targets: RankedReviewTarget[]) {
  return {
    setAside: targets.filter(target => target.type === "goal" || target.type === "decision"),
    bills: targets.filter(target => target.type === "bill" || target.type === "snowball"),
    manual: targets.filter(target => target.type === "manual"),
    income: targets.filter(target => target.type === "income"),
  };
}

export function scheduledSnowballReviewTargets(
  transactions: ReviewTransactionLike[],
  monthPrefix: string,
  _matches: Map<string, ReviewAllocationLike>,
): ReviewTarget[] {
  const targets = new Map<string, ReviewTarget>();

  transactions.forEach(transaction => {
    if (
      transaction.removed_at
      || transaction.pending
      || transaction.amount >= 0
      || !transaction.date.startsWith(monthPrefix)
      || !isScheduledSnowballPlanTransaction(transaction)
    ) return;

    const debtId = transaction.debt_applied_bill_id ?? transaction.linked_bill_id;
    if (!debtId) return;

    const occurrenceDate = transaction.date.slice(0, 10);
    // Scheduled plan rows store their current unmatched remainder. Prior
    // reconciliations are still useful for summaries, but subtracting them
    // here would count a partial payment twice.
    const remaining = Math.abs(Number(transaction.amount) || 0);
    if (remaining <= 0.005) return;

    const name = snowballPaymentName(transaction, "Debt");
    targets.set(occurrenceKey(debtId, occurrenceDate), {
      type: "snowball",
      id: debtId,
      name: `${name} snowball`,
      category: "Debt",
      plannedAmount: remaining,
      occurrenceDate,
      isDebt: true,
    });
  });

  return Array.from(targets.values());
}

export type ReviewedBillMonthSettlement = {
  status: "partial" | "settled";
  actualAmount: number;
  /** Lender-required amount captured when the occurrence was reviewed. */
  requiredAmount: number;
  /** Number of distinct reviewed occurrences represented by this month. */
  occurrenceCount: number;
};

export type ReviewedBillOccurrenceSettlement = {
  billId: string;
  occurrenceDate: string;
  status: "partial" | "settled";
  actualAmount: number;
  requiredAmount: number;
};

/**
 * Preserves the decision made for each due date. Monthly totals alone cannot
 * describe a weekly bill whose first occurrence closed at a lower confirmed
 * amount while later occurrences still use the current lender minimum.
 */
export function reviewedBillOccurrenceSettlements(
  transactions: ReviewTransactionLike[],
): Map<string, ReviewedBillOccurrenceSettlement> {
  const occurrences = new Map<string, {
    billId: string;
    occurrenceDate: string;
    actualAmount: number;
    plannedAmount: number;
    explicitlyClosed: boolean;
  }>();

  transactions.forEach(transaction => {
    if (transaction.review_status !== "matched") return;
    (transaction.review_allocations ?? []).forEach(allocation => {
      if (allocation.type !== "bill" || !allocation.targetId || !allocation.occurrenceDate) return;
      const occurrenceDate = allocation.occurrenceDate.slice(0, 10);
      const key = occurrenceKey(allocation.targetId, occurrenceDate);
      const existing = occurrences.get(key);
      occurrences.set(key, {
        billId: allocation.targetId,
        occurrenceDate,
        actualAmount: Math.round(((existing?.actualAmount ?? 0) + Math.max(0, Number(allocation.amount) || 0)) * 100) / 100,
        plannedAmount: Math.max(
          existing?.plannedAmount ?? 0,
          Math.max(0, Number(allocation.plannedAmount ?? allocation.amount) || 0),
        ),
        explicitlyClosed: Boolean(existing?.explicitlyClosed
          || allocation.settlement === "exact"
          || allocation.settlement === "full"),
      });
    });
  });

  return new Map(Array.from(occurrences, ([key, occurrence]) => {
    const requiredAmount = occurrence.explicitlyClosed
      ? occurrence.actualAmount
      : Math.max(occurrence.actualAmount, occurrence.plannedAmount);
    return [key, {
      billId: occurrence.billId,
      occurrenceDate: occurrence.occurrenceDate,
      status: occurrence.explicitlyClosed || occurrence.actualAmount + 0.005 >= requiredAmount
        ? "settled" as const
        : "partial" as const,
      actualAmount: occurrence.actualAmount,
      requiredAmount: Math.round(requiredAmount * 100) / 100,
    }];
  }));
}

export function reviewedBillMonthSettlements(
  transactions: ReviewTransactionLike[],
): Map<string, ReviewedBillMonthSettlement> {
  return reviewedBillMonthSettlementsFromOccurrences(
    reviewedBillOccurrenceSettlements(transactions),
  );
}

export function reviewedBillMonthSettlementsFromOccurrences(
  occurrences: ReadonlyMap<string, ReviewedBillOccurrenceSettlement>,
): Map<string, ReviewedBillMonthSettlement> {
  const settlements = new Map<string, ReviewedBillMonthSettlement>();
  occurrences.forEach(occurrence => {
    const key = `${occurrence.billId}:${occurrence.occurrenceDate.slice(0, 7)}`;
    const existing = settlements.get(key);
    settlements.set(key, {
      status: existing?.status === "partial" || occurrence.status === "partial" ? "partial" : "settled",
      actualAmount: Math.round(((existing?.actualAmount ?? 0) + occurrence.actualAmount) * 100) / 100,
      requiredAmount: Math.round(((existing?.requiredAmount ?? 0) + occurrence.requiredAmount) * 100) / 100,
      occurrenceCount: (existing?.occurrenceCount ?? 0) + 1,
    });
  });

  return settlements;
}

export function reviewedBillMonthSettlement(
  transactions: ReviewTransactionLike[],
  billId: string,
  monthPrefix: string,
): { status: "none" | ReviewedBillMonthSettlement["status"]; actualAmount: number } {
  return reviewedBillMonthSettlements(transactions).get(`${billId}:${monthPrefix}`)
    ?? { status: "none", actualAmount: 0 };
}

export function allocationLabel(transaction: ReviewTransactionLike): string | null {
  if (transaction.user_edited_at && transaction.note.trim()) return transaction.note.trim();
  const allocations = transaction.review_allocations ?? [];
  if (allocations.length === 0) return null;
  return allocations.map(allocation => {
    const label = allocation.name || allocation.category || (allocation.type === "transfer" ? "Transfer" : "Reviewed");
    return allocations.length > 1 ? `${label} $${allocation.amount.toFixed(2)}` : label;
  }).join(" + ");
}

export type TransactionDisplayNameInput = Pick<ReviewTransactionLike, "note" | "category" | "merchant_name" | "user_edited_at" | "match_reason" | "review_resolution" | "review_allocations">;

export function transactionDisplayName(transaction: TransactionDisplayNameInput, plannedLabel?: string): string {
  const note = transaction.note.trim();
  if (transaction.user_edited_at && note) return note;
  if (plannedLabel) return plannedLabel;
  if (transaction.match_reason === "confirmed_bucket_replacement" && note) return note;
  if (transaction.review_resolution === "manual" || transaction.match_reason === "confirmed_manual_match" || transaction.match_reason === "confirmed_manual_transaction_match") {
    // An explicitly matched manual transaction retains its saved name in its
    // transaction allocation. Goal allocation names identify the whole bucket.
    const savedName = transaction.review_allocations?.find(allocation => allocation?.type === "planned_expense" && allocation.source === "transaction" && typeof allocation.name === "string" && allocation.name.trim())?.name?.trim();
    if (savedName) return savedName;
  }
  return transaction.merchant_name?.trim() || note || transaction.category || "Transaction";
}

export function transactionCategoryParts(transaction: ReviewTransactionLike): { category: string; amount: number; label: string }[] {
  if (transaction.amount >= 0 || transaction.review_status === "transfer" || transaction.review_status === "needs_review") return [];
  if (transaction.user_edited_at && transaction.review_resolution === "category") {
    const category = transaction.category || "Other";
    return [{ category, amount: transaction.amount, label: transaction.note.trim() || category }];
  }
  const allocations = transaction.review_allocations ?? [];
  if (allocations.length === 0) {
    return [{ category: transaction.category || "Other", amount: transaction.amount, label: transaction.note || transaction.category || "Transaction" }];
  }
  return allocations.flatMap(allocation => {
    if (allocation.type === "income" || allocation.type === "transfer") return [];
    const category = allocation.type === "extra_principal" ? "Debt" : allocation.category || transaction.category || "Other";
    return [{ category, amount: -Math.abs(allocation.amount), label: allocation.name || allocation.category || transaction.note || category }];
  });
}

export function reviewAllocationsAreBalanced(transaction: Pick<ReviewTransactionLike, "amount" | "review_allocations">): boolean {
  return Math.abs(allocationTotal(transaction.review_allocations) - Math.abs(transaction.amount)) < 0.005;
}
