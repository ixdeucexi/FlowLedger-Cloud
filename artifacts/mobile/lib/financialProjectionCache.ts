import {
  occurrenceKey,
  resolvedMatchedIncomeAllocation,
  reviewedBillMonthSettlementsFromOccurrences,
  type ReviewAllocationLike,
  type ReviewIncomeLike,
  type ReviewTransactionLike,
  type ReviewedBillMonthSettlement,
  type ReviewedBillOccurrenceSettlement,
} from "./reviewCenter";
import type { MonthlyOverride } from "./financialProjectionTypes";

export interface FinancialDateRecord {
  date: string;
}

export interface FinancialProjectionIndexes<
  TTransaction extends FinancialDateRecord,
  TForecastTransaction extends FinancialDateRecord,
  TVisibleTransaction extends FinancialDateRecord,
  TCommitment extends FinancialDateRecord,
> {
  transactionsByMonth: Map<string, TTransaction[]>;
  forecastTransactionsByMonth: Map<string, TForecastTransaction[]>;
  visibleTransactionsByDate: Map<string, TVisibleTransaction[]>;
  commitmentsByMonth: Map<string, TCommitment[]>;
}

function pushIndexed<K, T>(index: Map<K, T[]>, key: K, value: T) {
  const bucket = index.get(key);
  if (bucket) bucket.push(value);
  else index.set(key, [value]);
}

export function indexRecordsByMonth<T extends FinancialDateRecord>(
  records: readonly T[],
): Map<string, T[]> {
  const index = new Map<string, T[]>();
  records.forEach(record => pushIndexed(index, record.date.slice(0, 7), record));
  return index;
}

export function indexRecordsByDate<T extends FinancialDateRecord>(
  records: readonly T[],
): Map<string, T[]> {
  const index = new Map<string, T[]>();
  records.forEach(record => pushIndexed(index, record.date.slice(0, 10), record));
  return index;
}

export function buildFinancialProjectionIndexes<
  TTransaction extends FinancialDateRecord,
  TForecastTransaction extends FinancialDateRecord,
  TVisibleTransaction extends FinancialDateRecord,
  TCommitment extends FinancialDateRecord,
>(input: {
  transactions: readonly TTransaction[];
  forecastTransactions: readonly TForecastTransaction[];
  visibleTransactions: readonly TVisibleTransaction[];
  commitments: readonly TCommitment[];
}): FinancialProjectionIndexes<
  TTransaction,
  TForecastTransaction,
  TVisibleTransaction,
  TCommitment
> {
  return {
    transactionsByMonth: indexRecordsByMonth(input.transactions),
    forecastTransactionsByMonth: indexRecordsByMonth(input.forecastTransactions),
    visibleTransactionsByDate: indexRecordsByDate(input.visibleTransactions),
    commitmentsByMonth: indexRecordsByMonth(input.commitments),
  };
}

export interface MatchedFinancialAllocationIndexes {
  bill: Map<string, ReviewAllocationLike>;
  income: Map<string, ReviewAllocationLike>;
  snowball: Map<string, ReviewAllocationLike>;
  reviewedBillIdsByMonth: Map<string, Set<string>>;
  paidBillAmountByMonth: Map<string, number>;
  reviewedBillOccurrences: Map<string, ReviewedBillOccurrenceSettlement>;
  closedBillEstimates: Map<string, number>;
  reviewedBillSettlements: Map<string, ReviewedBillMonthSettlement>;
  reviewedBillCashByPostingMonth: Map<string, ReviewedBillPostingMonthCash>;
}

export interface ReviewedBillPostingMonthCash {
  amount: number;
  latestDate: string;
  crossMonthAmount: number;
  /** Values written by the legacy underpaid-full-payment review path. */
  paymentDerivedCustomAmounts: Set<number>;
}

/** A posting-month paid total must not settle a different, still-open cycle. */
export function debtOverrideAfterReviewedPostingCash(
  override: MonthlyOverride,
  coverage: ReviewedBillPostingMonthCash | undefined,
): MonthlyOverride {
  if (!coverage || coverage.crossMonthAmount <= 0.005
    || !Number.isFinite(override.paid_amount)
    || override.paid_date?.slice(0, 10) !== coverage.latestDate
    || Math.abs(override.paid_amount - coverage.amount) > 0.005
    || override.actual_amount !== undefined
      && (!Number.isFinite(override.actual_amount)
        || Math.abs(override.actual_amount - coverage.amount) > 0.005)) return override;
  const custom = override.custom_amount;
  return {
    ...override,
    paid_amount: 0,
    actual_amount: undefined,
    paid_date: undefined,
    // Preserve independent Forecast edits. Only undo the precise custom value
    // that the reviewed, underpaid full settlement can have written itself.
    custom_amount: custom !== undefined
      && coverage.paymentDerivedCustomAmounts.has(Math.round(custom * 100) / 100)
      ? undefined : custom,
  };
}

/**
 * Builds every allocation lookup in one immutable-ledger pass while preserving
 * the canonical matchedOccurrenceAllocations merge and settlement semantics.
 */
export function buildMatchedFinancialAllocationIndexes(
  transactions: ReviewTransactionLike[],
  incomes: ReviewIncomeLike[] = [],
): MatchedFinancialAllocationIndexes {
  const bill = new Map<string, ReviewAllocationLike>();
  const income = new Map<string, ReviewAllocationLike>();
  const snowball = new Map<string, ReviewAllocationLike>();
  const incomesById = new Map(incomes.map(income => [income.id, income]));
  const reviewedBillIdsByMonth = new Map<string, Set<string>>();
  const paidBillAmountByMonth = new Map<string, number>();
  const reviewedBillCashByPostingMonth = new Map<string, ReviewedBillPostingMonthCash>();
  const reviewedOccurrenceAggregates = new Map<string, {
    billId: string;
    occurrenceDate: string;
    actualAmount: number;
    plannedAmount: number;
    explicitlyClosed: boolean;
  }>();

  const merge = (
    matches: Map<string, ReviewAllocationLike>,
    allocation: ReviewAllocationLike,
  ) => {
    if (!allocation.targetId || !allocation.occurrenceDate) return;
    const key = occurrenceKey(allocation.targetId, allocation.occurrenceDate);
    const existing = matches.get(key);
    const amount = Math.max(0, Number(allocation.amount) || 0);
    const planned = Math.max(
      amount,
      Number(allocation.plannedAmount ?? allocation.amount) || 0,
    );
    const allocationClosed = allocation.settlement === "exact"
      || allocation.settlement === "full";
    if (!existing) {
      matches.set(key, {
        ...allocation,
        amount,
        plannedAmount: allocationClosed ? amount : planned,
      });
      return;
    }
    const combinedAmount = Math.round(
      (Number(existing.amount || 0) + amount) * 100,
    ) / 100;
    const historicalPlanned = Math.max(
      Number(existing.plannedAmount || 0),
      planned,
    );
    const existingClosed = existing.settlement === "exact"
      || existing.settlement === "full";
    const explicitlyClosed = existingClosed || allocationClosed;
    matches.set(key, {
      ...allocation,
      amount: combinedAmount,
      plannedAmount: explicitlyClosed ? combinedAmount : historicalPlanned,
      settlement: explicitlyClosed
        ? (allocationClosed ? allocation.settlement : existing.settlement)
        : historicalPlanned > 0 && combinedAmount + 0.005 < historicalPlanned
          ? "partial"
          : allocation.settlement,
    });
  };

  transactions.forEach(transaction => {
    if (transaction.review_status !== "matched") return;
    const postedCash = !transaction.pending && !transaction.removed_at
      && !("deleted_at" in transaction && transaction.deleted_at)
      && transaction.amount < 0 && /^\d{4}-\d{2}-\d{2}$/.test(transaction.date);
    (transaction.review_allocations ?? []).forEach(allocation => {
      if (allocation.type === "bill") {
        merge(bill, allocation);
        if (allocation.targetId && allocation.occurrenceDate) {
          const occurrenceDate = allocation.occurrenceDate.slice(0, 10);
          const amount = Math.round(Math.max(0, Number(allocation.amount) || 0) * 100) / 100;
          if (postedCash && amount > 0.005 && amount <= -transaction.amount + 0.005) {
            const postingMonth = transaction.date.slice(0, 7);
            const key = `${allocation.targetId}:${postingMonth}`;
            const coverage = reviewedBillCashByPostingMonth.get(key) ?? {
              amount: 0, latestDate: transaction.date, crossMonthAmount: 0,
              paymentDerivedCustomAmounts: new Set<number>(),
            };
            coverage.amount = Math.round((coverage.amount + amount) * 100) / 100;
            if (transaction.date > coverage.latestDate) coverage.latestDate = transaction.date;
            if (occurrenceDate.slice(0, 7) !== postingMonth) {
              coverage.crossMonthAmount = Math.round((coverage.crossMonthAmount + amount) * 100) / 100;
              if (allocation.settlement === "full" && amount + 0.005 < Number(allocation.plannedAmount))
                coverage.paymentDerivedCustomAmounts.add(amount);
            }
            reviewedBillCashByPostingMonth.set(key, coverage);
          }
          const key = occurrenceKey(allocation.targetId, occurrenceDate);
          const existing = reviewedOccurrenceAggregates.get(key);
          reviewedOccurrenceAggregates.set(key, {
            billId: allocation.targetId,
            occurrenceDate,
            actualAmount: Math.round((
              (existing?.actualAmount ?? 0)
              + Math.max(0, Number(allocation.amount) || 0)
            ) * 100) / 100,
            plannedAmount: Math.max(
              existing?.plannedAmount ?? 0,
              Math.max(
                0,
                Number(allocation.plannedAmount ?? allocation.amount) || 0,
              ),
            ),
            explicitlyClosed: Boolean(
              existing?.explicitlyClosed
              || allocation.settlement === "exact"
              || allocation.settlement === "full"
            ),
          });
        }
      }
      else if (allocation.type === "income") {
        merge(income, resolvedMatchedIncomeAllocation(allocation, transaction.date, incomesById));
      }
      else if (
        allocation.type === "extra_principal"
        && transaction.review_resolution === "snowball"
      ) merge(snowball, allocation);
    });
  });

  bill.forEach(match => {
    if (!match.targetId || !match.occurrenceDate) return;
    const monthPrefix = match.occurrenceDate.slice(0, 7);
    const ids = reviewedBillIdsByMonth.get(monthPrefix) ?? new Set<string>();
    ids.add(match.targetId);
    reviewedBillIdsByMonth.set(monthPrefix, ids);
    paidBillAmountByMonth.set(monthPrefix,
      (paidBillAmountByMonth.get(monthPrefix) ?? 0)
      + Math.max(0, Number(match.amount) || 0));
  });

  const reviewedBillOccurrences = new Map<string, ReviewedBillOccurrenceSettlement>();
  // Keep the original estimate separate from the settled amount. A saved
  // debt plan can include intentional extras above this estimate.
  const closedBillEstimates = new Map<string, number>();
  reviewedOccurrenceAggregates.forEach((occurrence, key) => {
    if (occurrence.explicitlyClosed && occurrence.plannedAmount > occurrence.actualAmount + 0.005) {
      closedBillEstimates.set(key, occurrence.plannedAmount);
    }
    const requiredAmount = occurrence.explicitlyClosed
      ? occurrence.actualAmount
      : Math.max(occurrence.actualAmount, occurrence.plannedAmount);
    reviewedBillOccurrences.set(key, {
      billId: occurrence.billId,
      occurrenceDate: occurrence.occurrenceDate,
      status: occurrence.explicitlyClosed
        || occurrence.actualAmount + 0.005 >= requiredAmount
        ? "settled"
        : "partial",
      actualAmount: occurrence.actualAmount,
      requiredAmount: Math.round(requiredAmount * 100) / 100,
    });
  });
  const reviewedBillSettlements =
    reviewedBillMonthSettlementsFromOccurrences(reviewedBillOccurrences);

  return {
    bill,
    income,
    snowball,
    reviewedBillIdsByMonth,
    paidBillAmountByMonth,
    reviewedBillOccurrences,
    closedBillEstimates,
    reviewedBillSettlements,
    reviewedBillCashByPostingMonth,
  };
}

/**
 * Read-through cache for one immutable input revision. The caller owns cache
 * replacement when source inputs change, so cache hits never need to rebuild a
 * dependency merely to discover whether the value is still valid.
 */
export function getOrComputeRevisionValue<K, V>(
  cache: Map<K, V>,
  key: K,
  compute: () => V,
): V {
  if (cache.has(key)) return cache.get(key) as V;
  const value = compute();
  cache.set(key, value);
  return value;
}

export function startCancellableStageQueue<THandle>(input: {
  stages: readonly (() => void)[];
  schedule: (work: () => void, delay: number) => THandle;
  cancelScheduled: (handle: THandle) => void;
  shouldYield?: () => boolean;
  initialDelay?: number;
  yieldDelay?: number;
  onError: (error: unknown) => void;
}): () => void {
  let cancelled = false;
  let stageIndex = 0;
  let pending: THandle | null = null;
  const scheduleNext = (delay: number) => {
    pending = input.schedule(runStage, delay);
  };
  const runStage = () => {
    pending = null;
    if (cancelled) return;
    if (input.shouldYield?.()) {
      scheduleNext(input.yieldDelay ?? 16);
      return;
    }
    try {
      input.stages[stageIndex]?.();
      stageIndex += 1;
      if (stageIndex < input.stages.length && !cancelled) scheduleNext(0);
    } catch (error) {
      if (!cancelled) input.onError(error);
    }
  };
  scheduleNext(input.initialDelay ?? 0);
  return () => {
    if (cancelled) return;
    cancelled = true;
    if (pending !== null) input.cancelScheduled(pending);
    pending = null;
  };
}

export function authoritativeFreshnessTimestamp(input: {
  currentTimestamp: string | null;
  revisionBeforeRefresh: string;
  revisionAfterRefresh: string;
  authoritativeTimestamp: string;
}): string | null {
  return input.revisionBeforeRefresh === input.revisionAfterRefresh
    ? input.currentTimestamp
    : input.authoritativeTimestamp;
}

/** A month projection cache is also scoped to the household-local as-of month. */
export function financialProjectionMonthCacheKey(
  asOfMonth: string,
  month: number,
  year: number,
): string {
  return `${asOfMonth}:${year}-${month}`;
}

export interface FinancialProjectionMonth {
  month: number;
  year: number;
}

const LAST_CALENDAR_YEAR = 2200;

export function isForecastCalendarMonth(month: number, year: number): boolean {
  return Number.isInteger(month) && month >= 0 && month < 12 &&
    Number.isInteger(year) && year >= 2000 && year <= LAST_CALENDAR_YEAR;
}

// The engine also reads older bill history and up to a full payoff preview
// (20 years) beyond the last calendar year.
export function projectionMonthIndex(month: number, year: number): number | null {
  if (!Number.isInteger(month) || month < 0 || month > 11 ||
      !Number.isInteger(year) || year < 1900 || year > LAST_CALENDAR_YEAR + 20) return null;
  return year * 12 + month;
}

export function parsedMonthSerial(date: string | null | undefined): number | null {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(date ?? "");
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  if (match[3] && (Number(match[3]) < 1 || Number(match[3]) > new Date(year, month + 1, 0).getDate())) return null;
  return projectionMonthIndex(month, year);
}

/**
 * Returns the canonical month prefix that must be warmed before a target
 * projection can be read without replaying years of carryover in one task.
 * An observed balance may replace older history only when it is from a month
 * strictly before today; a same-month observation still needs the canonical
 * opening/reconciliation history.
 */
export function financialProjectionPreparationMonths(input: {
  asOfDate: string;
  startingBalanceDate?: string | null;
  observedAnchorDate?: string | null;
  targetMonth: number;
  targetYear: number;
}): FinancialProjectionMonth[] {
  const asOfSerial = parsedMonthSerial(input.asOfDate);
  const targetSerial = projectionMonthIndex(input.targetMonth, input.targetYear);
  if (targetSerial === null) return [];
  if (asOfSerial === null) {
    return [{ month: input.targetMonth, year: input.targetYear }];
  }

  const observedSerial = parsedMonthSerial(input.observedAnchorDate);
  const configuredStartSerial = parsedMonthSerial(input.startingBalanceDate);
  let startSerial = configuredStartSerial ?? asOfSerial - 1;
  if (observedSerial !== null && observedSerial < asOfSerial) {
    startSerial = observedSerial + 1;
  }
  // Always prepare the current month even if a future plan start was entered.
  startSerial = Math.min(startSerial, asOfSerial);
  if (startSerial > targetSerial) startSerial = targetSerial;

  const months: FinancialProjectionMonth[] = [];
  for (let serial = startSerial; serial <= targetSerial; serial += 1) {
    months.push({
      month: ((serial % 12) + 12) % 12,
      year: Math.floor(serial / 12),
    });
  }
  return months;
}

function structuralFinancialEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    for (let index = 0; index < left.length; index += 1) {
      if (!structuralFinancialEqual(left[index], right[index])) return false;
    }
    return true;
  }
  if (!left || !right || typeof left !== "object" || typeof right !== "object") {
    return false;
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  let leftKeyCount = 0;
  let rightKeyCount = 0;
  for (const key in leftRecord) {
    if (!Object.prototype.hasOwnProperty.call(leftRecord, key)) continue;
    if (leftRecord[key] === undefined) continue;
    leftKeyCount += 1;
    if (
      !Object.prototype.hasOwnProperty.call(rightRecord, key)
      || !structuralFinancialEqual(leftRecord[key], rightRecord[key])
    ) return false;
  }
  for (const key in rightRecord) {
    if (
      Object.prototype.hasOwnProperty.call(rightRecord, key)
      && rightRecord[key] !== undefined
    ) rightKeyCount += 1;
  }
  return leftKeyCount === rightKeyCount;
}

function financialRowIdentity(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  for (const key of ["id", "plaid_transaction_id", "plaid_account_id"] as const) {
    if (typeof record[key] === "string" && record[key]) return `${key}:${record[key]}`;
  }
  return null;
}

/**
 * Reuses an immutable financial source when cache and live normalization carry
 * identical rows. This prevents the background authoritative refresh from
 * invalidating every provider index immediately after warm-cache reveal.
 */
export function reuseStructurallyEqualFinancialValue<T>(current: T, next: T): T {
  if (Object.is(current, next)) return current;
  if (Array.isArray(current) && Array.isArray(next) && current.length === next.length) {
    // The warm-cache path normally preserves order. Compare that path directly
    // without allocating two ledger-sized JSON strings or key arrays.
    let sameOrder = true;
    for (let index = 0; index < current.length; index += 1) {
      if (!structuralFinancialEqual(current[index], next[index])) {
        sameOrder = false;
        break;
      }
    }
    if (sameOrder) return current;
    const currentByIdentity = new Map<string, unknown>();
    let identityComparable = current.length > 0;
    current.forEach(value => {
      const identity = financialRowIdentity(value);
      if (!identity || currentByIdentity.has(identity)) identityComparable = false;
      else currentByIdentity.set(identity, value);
    });
    if (identityComparable) {
      const nextIdentities = new Set<string>();
      let validIdentitySet = true;
      let changed = false;
      const sharedRows = next.map((value, index) => {
        const identity = financialRowIdentity(value);
        if (
          !identity
          || nextIdentities.has(identity)
          || !currentByIdentity.has(identity)
        ) {
          validIdentitySet = false;
          return value;
        }
        nextIdentities.add(identity);
        const prior = currentByIdentity.get(identity);
        if (!structuralFinancialEqual(prior, value)) {
          changed = true;
          return value;
        }
        // Preserve the next array's ordering contract. Reordering is a real
        // collection change even though unchanged row objects remain shared.
        if (prior !== current[index]) changed = true;
        return prior;
      });
      if (validIdentitySet && nextIdentities.size === currentByIdentity.size) {
        return (changed ? sharedRows : current) as T;
      }
    }
  }
  return structuralFinancialEqual(current, next) ? current : next;
}
