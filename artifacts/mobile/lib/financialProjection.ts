import { plannedTransferMonthProjection } from "./plannedAccountTransfers";
import {
  monthlyDebtAmount,
  orderDebts,
  projectDatedSnowballMonth,
  remainingDatedDebtAllocations,
  type DatedDebtSettlement,
  type DatedSnowballDebtInput,
  type DatedSnowballAdditionalPayment,
  type DatedSnowballMonthPlanResult,
} from "./snowball";
import {
  requiredDebtPlanTotal,
  snowballRolloverPlanTotal,
} from "./debtPaymentPlan";
import {
  advanceDebtProjectionWithCommitments,
  applyDebtSourceCommitments,
  authoritativeDebtPaidAmountForMonth,
  automaticDebtRolloverForMonth,
  debtPlanPaymentBreakdown,
  effectiveDebtOccurrenceAmount,
  exactDebtPlanTotal,
  isValidExtraPaymentPlan,
  remainingDebtAllocationsAfterReviewedPayments,
  resolveDebtOccurrenceSettlement,
  summarizeDebtOccurrenceSettlements,
  type DebtMonthSettlement,
} from "./debtPlanDomain";
import {
  anchorForecastToBankBalance,
  forecastBalances,
  suppressDebtBillPlanDuplicates,
  type FinancialEvent,
} from "./forecast";
import {
  applyResolvedBillDateMovesToOccurrenceDays,
  getBillOccurrenceDays,
  getEffectiveIncomeAmount,
  getIncomeOccurrenceDays,
  getLatestRecordedIncomeAmount,
  isBillActiveForMonth,
  isIncomeActiveForMonth,
  resolveFinalizedBillOccurrenceDays,
  resolveBillDateMoves,
} from "./schedule";
import {
  connectedCheckingObservedAnchor,
  historicalMonthOpeningBalance,
  operatingAccountAnchor,
  type AccountSnapshot,
} from "./accounts";
import { localDateInTimeZone } from "./dailyCheckingClose";
import { scenarioDates } from "./decisions";
import { occurrenceKey } from "./reviewCenter";
import { resolveBillOccurrencePayment } from "./billOccurrencePayment";
import { bucketAvailability, bucketHolds, spendingBucketSummary } from "./spendingBuckets";
import { isBillEligibleForUpcomingPlan } from "./billEligibility";
import { activeDebtPaymentPause, isDebtPaymentPaused } from "./debtPaymentPause";
import { buildTransactionLedger, createDepositoryTransactionAccountKindClassifier, remainingPlannedAmount } from "./ledgerEngine";
import { debtSourceCommitmentsForDebts } from "./pendingPlanMatches";
import { pendingManualReplacementIds } from "./pendingManualReplacement";
import { resolveForecastAccountReference, buildForecastAccountCatalog, eventForecastAccountRef, createEventForecastAccountResolver, pairedTransferEvents, transactionForecastAccountRef } from "./accountForecasts";
import {
  buildMatchedFinancialAllocationIndexes,
  debtOverrideAfterReviewedPostingCash,
  financialProjectionMonthCacheKey,
  getOrComputeRevisionValue,
  indexRecordsByMonth,
  parsedMonthSerial,
  projectionMonthIndex,
} from "./financialProjectionCache";
import type {
  Bill,
  MonthlyOverride,
  ReviewAllocation,
  Account,
  IncomeItem,
  Goal,
  ExtraPayment,
  CashFlow,
  GoalExpense,
  DailyBalance,
} from "./financialProjectionTypes";

import type {
  FinancialProjectionSnapshot,
  FinancialProjectionOptions,
} from "./financialProjectionTypes";

export function billBaseAmountForMonth(
  bill: Bill,
  override?: MonthlyOverride,
): number {
  const savedAmount = Number.isFinite(bill.amount)
    ? Math.max(0, bill.amount)
    : 0;
  const customAmount = override?.custom_amount;
  if (customAmount === undefined || !Number.isFinite(customAmount))
    return savedAmount;
  // Debt bills should never disappear because of a stale/blank $0 override.
  // Positive overrides still allow one-month debt payment changes from Monthly.
  if (bill.is_debt && customAmount <= 0.005) return savedAmount;
  return Math.max(0, customAmount);
}

// A lower full payment replaces the estimate for that occurrence. Any
// independently planned debt extra above the estimate is still scheduled.
function closedOccurrenceAmount(actual: number, estimate: number, savedPlan?: number): number {
  const extra = Math.max(0, Math.round((savedPlan ?? 0) * 100) - Math.round(estimate * 100));
  return (Math.round(actual * 100) + extra) / 100;
}

export function toAccountSnapshot(account: Account): AccountSnapshot {
  return {
    id: account.id,
    name: account.name,
    type: account.account_type,
    currentBalance: account.current_balance,
    balanceAsOf: account.balance_as_of,
    lastReconciledAt: account.last_reconciled_at,
    active: account.is_active,
  };
}

export function parseGoalTargetDate(
  targetDate: string,
): { year: number; month: number; day: number } | null {
  const datePart = targetDate.split("T")[0];
  const [year, month, day] = datePart.split("-").map(Number);
  if (
    ![year, month, day].every(Number.isFinite) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  )
    return null;
  return { year, month: month - 1, day };
}

export function getGoalRemainingAmount(
  goal: Pick<Goal, "target_amount" | "current_amount" | "closed_at">,
): number {
  return spendingBucketSummary(goal).remaining;
}

export const hasPendingSnowballBalanceApply = (
  payment: Pick<ExtraPayment, "sources">,
) => (payment.sources ?? []).some((source) => source.pendingBalanceApply);

export const remainingSnowballAllocationAmount = (
  plannedAmount: number,
  match: ReviewAllocation | undefined,
) => {
  if (!match) return Math.max(0, Number(plannedAmount) || 0);
  if (match.settlement !== "partial") return 0;
  return Math.max(
    0,
    Number(match.plannedAmount ?? plannedAmount) - Number(match.amount || 0),
  );
};

export function incomeToMonthly(
  amount: number,
  frequency: IncomeItem["frequency"],
): number {
  if (frequency === "biweekly") return (amount * 26) / 12;
  if (frequency === "weekly") return (amount * 52) / 12;
  return amount;
}

export function safeLocalDateInTimeZone(date: Date, timeZone: string): string {
  try {
    return localDateInTimeZone(date, timeZone);
  } catch {
    return localDateInTimeZone(date, "UTC");
  }
}

function oncePerProjection<T extends object>(compute: () => T) {
  let value: T | undefined;
  return () => value ??= compute();
}

/** Canonical read-only projection, extracted unchanged from BudgetContext. */
export function createFinancialProjection(
  snapshot: FinancialProjectionSnapshot,
  options: FinancialProjectionOptions,
) {
  const {
    settings,
    bills,
    overrides,
    billDateMoves,
    transactions,
    deletedTransactions,
    incomes,
    goals,
    extraPayments,
    decisions,
    accounts,
    connectedBankAccounts,
    transactionAccountIdentities,
    pendingBankTransactions,
    pendingPlanMatches,
  } = snapshot;
  // The household anchor is posted cash. Active bank holds have not left
  // that balance yet, so keep their planned dollars. Once a linked charge
  // posts, it replaces the same part of the bucket until review settles it.
  const postedHolds = bucketHolds(pendingPlanMatches, [], transactions);
  const bucketReserve = (goal: Goal) => postedHolds.has(goal.id)
    ? bucketAvailability(goal, postedHolds).available
    : getGoalRemainingAmount(goal);
  const forecastAccounts = buildForecastAccountCatalog({ accounts, bankAccounts: transactionAccountIdentities, timeZone: options.timeZone });
  const resolveEventAccount = createEventForecastAccountResolver(snapshot, forecastAccounts);
  const accountTypes = new Map(forecastAccounts.map(row => [row.ref, row.type]));
  const allTransactions = deletedTransactions.length ? transactions.concat(deletedTransactions) : transactions;
  let transactionById: Map<string, typeof transactions[number]> | undefined;
  const getTransaction = (id: string) => {
    transactionById ??= new Map(allTransactions.map(row => [row.id, row]));
    return transactionById.get(id);
  };
  const classifyCashAccount = createDepositoryTransactionAccountKindClassifier(transactionAccountIdentities);
  const operating = (event: FinancialEvent) => {
    const row = event.sourceType === "transaction" ? getTransaction(event.sourceId) : undefined;
    if (row?.source === "plaid") return classifyCashAccount(row) === "checking";
    const ref = resolveEventAccount(event);
    return !ref || accountTypes.get(ref) !== "savings";
  };
  const savingsAccountRefs = new Set(forecastAccounts.filter(row => row.type === "savings").map(row => row.ref));
  const plannedTransferProjection = (month: number, year: number, carryNotBefore?: string) => plannedTransferMonthProjection({
    transfers: snapshot.plannedAccountTransfers ?? [], occurrences: snapshot.plannedTransferOccurrences ?? [],
    accounts: forecastAccounts, resolveAccount: ref => resolveForecastAccountReference(ref, forecastAccounts), month, year, carryNotBefore });
  const hasAccountRouting = Boolean(snapshot.plannedAccountTransfers?.some(row=>row.status === "active" && !row.deleted_at) || snapshot.plannedTransferOccurrences?.some(row=>!row.skipped && row.from_reflected !== row.to_reflected)) || [...bills, ...goals, ...extraPayments, ...decisions].some(row => Boolean(row.funding_account_ref))
    || incomes.some(row => Boolean(row.deposit_account_ref))
    || decisions.some(row => Boolean(row.deposit_account_ref))
    || transactions.some(row => row.forecast_account_ref || savingsAccountRefs.size > 0
      && savingsAccountRefs.has(transactionForecastAccountRef(row, forecastAccounts)!));
  const unanchoredCashEvents = new Map<string, FinancialEvent[]>();
  const now = new Date(options.now.getTime());
  const householdTimeZone = options.timeZone;
  if (!Number.isFinite(now.getTime()))
    throw new Error("A valid projection clock is required");
  // Capture the clock immediately, but only format it for a dated read.
  const getProjectionClock = oncePerProjection(() => {
    const projectionAsOfDate = safeLocalDateInTimeZone(now, householdTimeZone);
    const asOfIndex = parsedMonthSerial(projectionAsOfDate);
    if (asOfIndex === null) throw new Error("A valid projection clock is required");
    return { projectionAsOfDate, asOfIndex, debtPlanAsOfMonth: projectionAsOfDate.slice(0, 7) };
  });
  const getBalanceAnchors = oncePerProjection(() => {
    // Ignore malformed saved dates, consistently with dashboard preparation.
    const startingIndex = parsedMonthSerial(settings.starting_balance_date);
    const startingBalanceDate = startingIndex === null ? undefined : settings.starting_balance_date;
    const datedAnchor = (anchor: ReturnType<typeof operatingAccountAnchor>) => {
      const index = parsedMonthSerial(anchor?.date);
      return anchor && index !== null ? { ...anchor, index } : null;
    };
    const connectedBankAnchor = datedAnchor(connectedCheckingObservedAnchor(connectedBankAccounts, householdTimeZone));
    const bankAnchor = connectedBankAnchor ?? datedAnchor(operatingAccountAnchor(accounts.map(toAccountSnapshot)));
    return { startingIndex, startingBalanceDate, connectedBankAnchor, bankAnchor };
  });
  // ─── Overrides ────────────────────────────────────────────────────────────────
  const matchedAllocationIndexes = (() =>
    buildMatchedFinancialAllocationIndexes(transactions, incomes))();
  const debtIds = new Set(bills.filter(bill => bill.is_debt).map(bill => bill.id));
  const overridesByBillMonth = (() => {
    const index = new Map<string, MonthlyOverride>();
    overrides.forEach((override) => {
      index.set(
        `${override.bill_id}:${override.year}-${override.month}`,
        debtIds.has(override.bill_id)
          ? debtOverrideAfterReviewedPostingCash(override,
            matchedAllocationIndexes.reviewedBillCashByPostingMonth.get(
              `${override.bill_id}:${override.year}-${String(override.month + 1).padStart(2, "0")}`,
            ))
          : override,
      );
    });
    return index;
  })();

  const getOverride = (billId: string, month: number, year: number) =>
    overridesByBillMonth.get(`${billId}:${year}-${month}`);

  const reviewedBillSettlements =
    matchedAllocationIndexes.reviewedBillSettlements;

  const reviewedBillOccurrences =
    matchedAllocationIndexes.reviewedBillOccurrences;

  const debtSourceCommitments = pendingPlanMatches.length
    ? debtSourceCommitmentsForDebts(pendingPlanMatches, pendingBankTransactions, transactions, bills)
    : [];

  const debtSourceCommitmentsByOccurrence = (() =>
    new Map(
      debtSourceCommitments.map((commitment) => [
        `${commitment.sourceBillId}:${commitment.date}`,
        commitment,
      ]),
    ))();

  const getDebtSourceCommitment = (billId: string, occurrenceDate: string) =>
    debtSourceCommitmentsByOccurrence.get(`${billId}:${occurrenceDate}`);
  const monthHasSavedDebtPause = (month: number, year: number) => {
    const prefix = `${year}-${String(month + 1).padStart(2, "0")}`;
    const end = `${prefix}-${String(new Date(year, month + 1, 0).getDate()).padStart(2, "0")}`;
    return bills.some(bill => bill.is_debt && bill.debt_payment_pauses?.some(pause => pause.start_date <= end && pause.resume_date > `${prefix}-01`));
  };

  const getAmount = (bill: Bill, month: number, year: number): number => {
    const o = overridesByBillMonth.get(`${bill.id}:${year}-${month}`);
    if (bill.is_debt && o?.planned_debt_amount !== undefined) {
      return effectiveDebtOccurrenceAmount(0, 0, o.planned_debt_amount);
    }
    const base = billBaseAmountForMonth(bill, o);
    if (!bill.is_debt) return base;
    let settledAmount: number | undefined;
    if (bill.frequency === "monthly" && getBillOccurrencesInMonth(bill, month, year).length === 1) {
      const settlementKey = `${bill.id}:${year}-${String(month + 1).padStart(2, "0")}`;
      const reviewedSettlement = reviewedBillSettlements.get(settlementKey);
      if (reviewedSettlement?.status === "settled")
        settledAmount = reviewedSettlement.actualAmount;
      else if (
        !reviewedSettlement &&
        o?.actual_amount !== undefined &&
        o.paid_date
      )
        settledAmount = o.actual_amount;
    }
    return monthlyDebtAmount(
      base,
      Number(bill.snowball_minimum_boost ?? 0),
      settledAmount,
    );
  };

  const getPaidAmount = (billId: string, month: number, year: number): number => {
    const paid = overridesByBillMonth.get(`${billId}:${year}-${month}`)?.paid_amount ?? 0;
    if (!paid || debtIds.has(billId)) return paid;
    // Older Mark paid taps wrote the estimate to the override even when
    // the only bank match for this month was still partial.
    const reviewed = reviewedBillSettlements.get(`${billId}:${year}-${String(month + 1).padStart(2, "0")}`);
    if (reviewed?.status === "partial" && reviewed.occurrenceCount === 1 && paid > reviewed.actualAmount) {
      const bill = bills.find(item => item.id === billId);
      if (bill && getBillOccurrencesInMonth(bill, month, year).length === 1) return reviewed.actualAmount;
    }
    return paid;
  };

  const getCustomDueDay = (
    billId: string,
    month: number,
    year: number,
  ): number | undefined =>
    overridesByBillMonth.get(`${billId}:${year}-${month}`)?.custom_due_day;

  // Resolution depends on this snapshot's edits and the bill's active range
  // and recurrence. A scenario may pass a different bill with the same ID.
  const resolvedMoves = new WeakMap<Bill, ReturnType<typeof resolveBillDateMoves>>();
  const movesForBill = (bill: Bill) => {
    let moves = resolvedMoves.get(bill);
    if (!moves) {
      moves = resolveBillDateMoves(bill.id, billDateMoves, bill);
      resolvedMoves.set(bill, moves);
    }
    return moves;
  };

  const getBillOccurrencesInMonth = (
    bill: Bill,
    month: number,
    year: number,
  ): number[] => {
    // A saved due day changes the day within the series. It cannot start a
    // new cycle outside the active dates or in a quarterly gap. Explicit
    // occurrence moves are applied afterwards and can cross month boundaries.
    const customDay = getCustomDueDay(bill.id, month, year);
    const useCustomDay = customDay !== undefined && Number.isInteger(customDay) && customDay > 0 &&
      (bill.frequency === "monthly" || bill.frequency === "quarterly" ||
        (bill.frequency === "yearly" && getBillOccurrenceDays(bill, month, year).length > 0));
    const occ = getBillOccurrenceDays(useCustomDay ? { ...bill, due_day: customDay } : bill, month, year);
    return applyResolvedBillDateMovesToOccurrenceDays(month, year, occ, movesForBill(bill));
  };

  const getBillOccurrenceAmount = (bill: Bill, occurrenceDate: string): number => {
    const cleanDate = occurrenceDate.slice(0, 10);
    const key = occurrenceKey(bill.id, cleanDate);
    const reviewed = reviewedBillOccurrences.get(key);
    const month = Number(cleanDate.slice(5, 7)) - 1;
    const year = Number(cleanDate.slice(0, 4));
    const estimate = matchedAllocationIndexes.closedBillEstimates.get(key);
    if (reviewed && estimate !== undefined) {
      if (!bill.is_debt) return reviewed.actualAmount;
      const override = getOverride(bill.id, month, year);
      const savedPlan = exactDebtPlanTotal({
        plannedDebtAmount: override?.planned_debt_amount,
        customAmount: override?.custom_amount,
        occurrenceCount: 1,
      });
      return closedOccurrenceAmount(reviewed.actualAmount, estimate, savedPlan);
    }
    const exception = movesForBill(bill)
      .filter(move => !move.is_skipped
        && (move.from_date === cleanDate || move.to_date === cleanDate))
      .sort((left, right) => String(right.updated_at ?? right.created_at).localeCompare(String(left.updated_at ?? left.created_at)))[0];
    if (exception?.custom_amount === undefined) return getAmount(bill, month, year);

    // An earlier date-specific estimate must not reopen a confirmed manual
    // payment. A partial payment leaves actual_amount unset. Keep the
    // original edit intact so Unpay can restore the estimate.
    const override = getOverride(bill.id, month, year);
    if (!bill.is_debt && bill.frequency !== "weekly" && bill.frequency !== "biweekly"
      && override?.paid_date === cleanDate && override.actual_amount !== undefined
      && override.paid_amount === override.actual_amount
      && billBaseAmountForMonth(bill, override) === override.actual_amount
      && !reviewed
      && getBillOccurrencesInMonth(bill, month, year).length === 1) {
      return override.actual_amount;
    }
    return Math.max(0, exception.custom_amount);
  };

  const getBillMonthlyTotal = (
    bill: Bill,
    month: number,
    year: number,
  ): number => {
    const occurrences = getBillOccurrencesInMonth(bill, month, year);
    if (occurrences.length === 0) return 0;
    return occurrences.reduce((total, day) => total + getBillOccurrenceAmount(
      bill,
      `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    ), 0);
  };

  const getBillEffectiveMonthlyTotal = (
    bill: Bill,
    month: number,
    year: number,
  ): number => {
    const override = overridesByBillMonth.get(`${bill.id}:${year}-${month}`);
    const prefix = `${year}-${String(month + 1).padStart(2, "0")}`;
    if (matchedAllocationIndexes.reviewedBillIdsByMonth.get(prefix)?.has(bill.id)) {
      // An override can record only the posted portion of a reviewed bill.
      return getBillMonthlyTotal(bill, month, year);
    }
    return override?.actual_amount !== undefined
      ? Math.max(0, override.actual_amount)
      : getBillMonthlyTotal(bill, month, year);
  };

  const monthlyBillsCache = (() => new Map<string, Bill[]>())();

  const getMonthlyBills = (month: number, year: number): Bill[] => {
    const key = `${year}-${month}`;
    const cached = monthlyBillsCache.get(key);
    if (cached) return cached;
    const result = bills.filter(
      (b) =>
        (b.is_recurring || b.is_debt) &&
        (b.frequency !== "yearly" || getBillOccurrencesInMonth(b, month, year).length > 0) &&
        (isBillActiveForMonth(b, month, year) ||
          getBillOccurrencesInMonth(b, month, year).length > 0),
    );
    monthlyBillsCache.set(key, result);
    return result;
  };

  const debtMonthSettlementsCache = (() =>
    new Map<string, Map<string, DebtMonthSettlement>>())();

  const getDebtMonthSettlements = (month: number, year: number) => {
    const cacheKey = `${year}-${month}`;
    const cached = debtMonthSettlementsCache.get(cacheKey);
    if (cached) return cached;
    const result = new Map<string, DebtMonthSettlement>();
    getMonthlyBills(month, year)
      .filter((bill) => bill.is_debt)
      .forEach((bill) => {
        const override = overridesByBillMonth.get(
          `${bill.id}:${year}-${month}`,
        );
        const occurrenceDates = getBillOccurrencesInMonth(
          bill,
          month,
          year,
        ).map(
          (day) =>
            `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        );
        const reviewedForMonth = occurrenceDates.map((date) =>
          reviewedBillOccurrences.get(occurrenceKey(bill.id, date)),
        );
        const hasReviewedOccurrence = reviewedForMonth.some(Boolean);
        const rawSnapshotTotal = override?.required_debt_amount;
        const snapshotTotal =
          rawSnapshotTotal !== undefined && Number.isFinite(rawSnapshotTotal)
            ? Math.max(0, rawSnapshotTotal)
            : undefined;
        const snapshotParts = occurrenceDates.map((_, index) => {
          // A monthly legacy snapshot cannot identify an unreviewed sibling
          // once a separately reviewed, moved-in cycle is also in this month.
          // Keep each dated review authoritative and the sibling's own minimum.
          if (snapshotTotal === undefined || occurrenceDates.length === 0
            || (bill.frequency === "monthly" && hasReviewedOccurrence && occurrenceDates.length > 1))
            return undefined;
          const allocatedBefore =
            Math.round((snapshotTotal / occurrenceDates.length) * index * 100) /
            100;
          const allocatedThrough =
            index === occurrenceDates.length - 1
              ? snapshotTotal
              : Math.round(
                  (snapshotTotal / occurrenceDates.length) * (index + 1) * 100,
                ) / 100;
          return Math.max(0, allocatedThrough - allocatedBefore);
        });
        const fallbackPaidByDate = new Map<string, number>();
        if (!hasReviewedOccurrence && occurrenceDates.length > 0) {
          let paidRemaining = Math.max(
            0,
            Number(override?.actual_amount ?? override?.paid_amount) || 0,
          );
          const paidDate = override?.paid_date?.slice(0, 10);
          const orderedDates = [
            ...(paidDate && occurrenceDates.includes(paidDate)
              ? [paidDate]
              : []),
            ...occurrenceDates.filter((date) => date !== paidDate),
          ];
          orderedDates.forEach((date) => {
            const index = occurrenceDates.indexOf(date);
            const required =
              snapshotParts[index] ?? Math.max(0, Number(bill.amount) || 0);
            const applied = Math.min(required, paidRemaining);
            fallbackPaidByDate.set(date, applied);
            paidRemaining = Math.max(0, paidRemaining - applied);
          });
          if (paidRemaining > 0.005) {
            const extraDate =
              paidDate && occurrenceDates.includes(paidDate)
                ? paidDate
                : orderedDates[orderedDates.length - 1];
            if (extraDate) {
              fallbackPaidByDate.set(
                extraDate,
                (fallbackPaidByDate.get(extraDate) ?? 0) + paidRemaining,
              );
            }
          }
        }
        const occurrenceSettlements = occurrenceDates.map((date, index) =>
          resolveDebtOccurrenceSettlement({
            occurrenceDate: date,
            configuredObligation: bill.amount,
            reviewed: reviewedForMonth[index],
            paidAmount: fallbackPaidByDate.get(date) ?? 0,
            requiredAmountSnapshot: snapshotParts[index],
          }),
        );
        result.set(
          bill.id,
          summarizeDebtOccurrenceSettlements(
            occurrenceSettlements,
            override?.planned_debt_amount,
          ),
        );
      });
    debtMonthSettlementsCache.set(cacheKey, result);
    return result;
  };

  const getExtraPayment = (month: number, year: number) =>
    extraPayments.find(
      (ep) =>
        ep.month === month && ep.year === year && isValidExtraPaymentPlan(ep),
    );

  const debtSourceCommitmentsByMonth = (() =>
    indexRecordsByMonth(debtSourceCommitments))();

  const extraPaymentsByMonth = (() =>
    new Map(
      extraPayments
        .filter(isValidExtraPaymentPlan)
        .map(
          (payment) => [`${payment.year}-${payment.month}`, payment] as const,
        ),
    ))();

  interface DebtPlanProjectionCacheEntry {
    result: DatedSnowballMonthPlanResult;
    endingBalances: Map<string, number>;
    rolledPayment: number;
  }

  // This revision always builds contiguous months from its household-local
  // as-of month. Only the payoff preview has a 240-month display limit.
  const debtPlanProjectionCache: DebtPlanProjectionCacheEntry[] = [];

  const getDebtPlanForMonth = (
    month: number,
    year: number,
  ): DatedSnowballMonthPlanResult | null => {
    const requestedIndex = projectionMonthIndex(month, year);
    if (!settings.debtPayoffEnabled || requestedIndex === null) return null;
    const { asOfIndex } = getProjectionClock();
    if (requestedIndex < asOfIndex) return null;
    const requestedOffset = requestedIndex - asOfIndex;
    const cachedRequested = debtPlanProjectionCache[requestedOffset];
    if (cachedRequested) return cachedRequested.result;
    const debtBills = bills.filter((bill) => bill.is_debt);
    if (!debtBills.length) return null;
    const debtBillsById = new Map(debtBills.map((bill) => [bill.id, bill]));
    const predecessor = debtPlanProjectionCache.at(-1);
    let balances = new Map(
      predecessor?.endingBalances ??
        debtBills.map((bill) => [
          bill.id,
          Math.max(0, Number(bill.balance) || 0),
        ] as const),
    );
    // Persisted boosts are the already-freed snowball pool. Keep that money in
    // the forecast, but feed it to the allocator as rollover so it never becomes
    // part of a creditor's required minimum.
    let rolledPayment = predecessor?.rolledPayment ?? snowballRolloverPlanTotal(debtBills);
    for (let offset = debtPlanProjectionCache.length; offset <= requestedOffset; offset++) {
      const cursorMonth = (asOfIndex + offset) % 12;
      const cursorYear = Math.floor((asOfIndex + offset) / 12);
      const monthSettlements = getDebtMonthSettlements(cursorMonth, cursorYear);
      const cursorPrefix = `${cursorYear}-${String(cursorMonth + 1).padStart(2, "0")}`;
      const authoritativePaidByDebtId = new Map(
        debtBills.map((bill) => [
          bill.id,
          authoritativeDebtPaidAmountForMonth(
            monthSettlements.get(bill.id)?.paidAmount ?? 0,
            debtSourceCommitments,
            bill.id,
            cursorPrefix,
          ),
        ]),
      );
      const exactPlanDebtIds = new Set<string>();
      const pauseRedirects: DatedSnowballAdditionalPayment[] = [];
      const targetedExtraPaidByDebtId = new Map<string, number>();
      const debtsForMonth: DatedSnowballDebtInput[] = debtBills
        .filter((bill) => isBillActiveForMonth(bill, cursorMonth, cursorYear))
        .map((bill) => {
          const occurrenceCount = getBillOccurrencesInMonth(
            bill,
            cursorMonth,
            cursorYear,
          ).length;
          const currentRequiredAmount = requiredDebtPlanTotal(
            bill,
            occurrenceCount,
          );
          const override = overridesByBillMonth.get(
            `${bill.id}:${cursorYear}-${cursorMonth}`,
          );
          let exactPlannedAmount = exactDebtPlanTotal({
            plannedDebtAmount: override?.planned_debt_amount,
            customAmount: override?.custom_amount,
            occurrenceCount,
          });
          const settlement = monthSettlements.get(bill.id);
          if (exactPlannedAmount !== undefined) {
            exactPlanDebtIds.add(bill.id);
            // Closing below the estimate releases that difference. Otherwise
            // a saved $90 plan and $86 settlement manufacture a $4 extra.
            // Keep other installments and any separately planned extra intact.
            const perDate = occurrenceCount ? exactPlannedAmount / occurrenceCount : 0;
            for (const occurrence of settlement?.occurrences ?? []) {
              const estimate = matchedAllocationIndexes.closedBillEstimates.get(
                occurrenceKey(bill.id, occurrence.occurrenceDate),
              );
              if (estimate === undefined) continue;
              const confirmed = closedOccurrenceAmount(occurrence.paidAmount, estimate, perDate);
              const released = Math.max(0, perDate - confirmed);
              exactPlannedAmount = Math.round((exactPlannedAmount - released) * 100) / 100;
            }
          }
          const requiredObligation =
            settlement?.configuredObligation ?? currentRequiredAmount;
          const payment = debtPlanPaymentBreakdown(
            requiredObligation,
            exactPlannedAmount,
          );
          const paidTowardExtra = Math.max(
            0,
            (authoritativePaidByDebtId.get(bill.id) ?? 0) - requiredObligation,
          );
          targetedExtraPaidByDebtId.set(bill.id, Math.min(payment.plannedExtraPayment, paidTowardExtra));
          let requiredCashRemaining =
            settlement?.status === "settled" ? 0 : payment.requiredPayment;
          const requiredPaymentsByDate = settlement?.occurrences?.length
            ? new Map(
                settlement.occurrences.map((occurrence) => {
                  const amount = Math.min(
                    occurrence.configuredObligation,
                    requiredCashRemaining,
                  );
                  requiredCashRemaining = Math.max(
                    0,
                    requiredCashRemaining - amount,
                  );
                  return [occurrence.occurrenceDate, amount] as const;
                }),
              )
            : undefined;
          const pausedOccurrences = (settlement?.occurrences ?? []).filter(occurrence =>
            isDebtPaymentPaused(bill, occurrence.occurrenceDate));
          let plannedExtraPaymentsByDate: Map<string, number> | undefined;
          if (pausedOccurrences.length) {
            plannedExtraPaymentsByDate = new Map();
            for (const occurrence of settlement?.occurrences ?? []) {
              const date = occurrence.occurrenceDate;
              const pause = activeDebtPaymentPause(bill, date);
              const scheduled = getBillOccurrenceAmount(bill, date);
              const occurrencePayment = debtPlanPaymentBreakdown(occurrence.configuredObligation, scheduled);
              const commitment = getDebtSourceCommitment(bill.id, date);
              const protectedAmount = occurrence.paidAmount + (commitment?.amount ?? 0);
              if (!pause) {
                requiredPaymentsByDate?.set(date, occurrencePayment.requiredPayment);
                plannedExtraPaymentsByDate.set(date, Math.max(0, occurrencePayment.plannedExtraPayment
                  - Math.max(0, protectedAmount - occurrence.configuredObligation)));
                continue;
              }
              requiredPaymentsByDate?.set(date, 0);
              // Finalized/reviewed cash is historical. A pending source payment
              // stays with its creditor, and only the still-mutable remainder
              // can fund a temporary redirect on the actual moved cash date.
              const finalized = override?.actual_amount !== undefined
                && !reviewedBillOccurrences.has(occurrenceKey(bill.id, date));
              const mutableCash = finalized
                || (balances.get(bill.id) ?? 0) <= 0.005
                ? 0 : Math.round(Math.max(0, scheduled - protectedAmount) * 100) / 100;
              if (pause.redirect_payment && mutableCash > 0.005) pauseRedirects.push({
                id: `debt-pause-redirect:${pause.id}:${bill.id}:${date}`,
                date, amount: mutableCash, kind: "rollover", cascade: true, phase: "after_pools",
                pauseRedirect: { pauseId: pause.id, fromBillId: bill.id, occurrenceDate: date },
              });
            }
          }
          return {
            id: bill.id,
            name: bill.name,
            balance:
              balances.get(bill.id) ?? Math.max(0, Number(bill.balance) || 0),
            // `minimum` is always the original lender requirement. Current
            // Forecast edits are split into required cash and targeted extra.
            minimum: currentRequiredAmount,
            requiredPayment:
              settlement?.status === "settled" ? 0 : payment.requiredPayment,
            requiredPaymentsByDate,
            plannedExtraPaymentsByDate,
            retainPaymentRow: pausedOccurrences.length > 0,
            plannedExtraPayment: Math.max(
              0,
              payment.plannedExtraPayment - paidTowardExtra,
            ),
            apr: Number(bill.interest_rate) || 0,
            dueDay: bill.due_day,
            included: bill.include_in_snowball !== false,
          };
        });
      const paymentDatesByDebtId = new Map(
        debtsForMonth.map((debt) => {
          const bill = debtBillsById.get(debt.id);
          const dates = bill
            ? getBillOccurrencesInMonth(bill, cursorMonth, cursorYear).map(
                (day) =>
                  `${cursorYear}-${String(cursorMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
              )
            : [];
          return [debt.id, dates] as const;
        }),
      );
      const monthHasPause = monthHasSavedDebtPause(cursorMonth, cursorYear);
      if (monthHasPause) {
        debtsForMonth.forEach(debt => {
          const required = new Map(debt.requiredPaymentsByDate);
          for (const occurrence of monthSettlements.get(debt.id)?.occurrences ?? []) {
            required.set(occurrence.occurrenceDate, Math.max(0,
              (required.get(occurrence.occurrenceDate) ?? 0) - occurrence.paidAmount));
          }
          const committed = (debtSourceCommitmentsByMonth.get(cursorPrefix) ?? []).filter(commitment =>
            commitment.sourceBillId === debt.id);
          committed.forEach(commitment => required.set(commitment.date, commitment.amount));
          debt.requiredPaymentsByDate = required;
          debt.committedPaymentsByDate = new Map(committed.map(commitment => [commitment.date, commitment.amount]));
          debt.sourceSettlementsApplied = true;
        });
      }
      const savedExtra = extraPaymentsByMonth.get(
        `${cursorYear}-${cursorMonth}`,
      );
      const orderedAutomaticDebts = orderDebts(
        debtsForMonth.filter((debt) => debt.included && debt.balance > 0.009),
        settings.paymentMethod,
      );
      const firstAutomaticDebt = orderedAutomaticDebts[0];
      const automaticDate = (firstAutomaticDebt ? paymentDatesByDebtId.get(firstAutomaticDebt.id)?.[0] : undefined)
        ?? `${cursorPrefix}-${String(Math.max(1, Math.min(new Date(cursorYear, cursorMonth + 1, 0).getDate(), firstAutomaticDebt?.dueDay ?? 1))).padStart(2, "0")}`;
      const automaticTarget = orderedAutomaticDebts.find(debt => !isDebtPaymentPaused(debtBillsById.get(debt.id), automaticDate));
      // A reviewed, pending, or posted-review payment above the lender minimum
      // has already consumed that much of this month's automatic rollover.
      const rolloverAlreadyPaid = automaticTarget
        ? Math.max(
            0,
            (authoritativePaidByDebtId.get(automaticTarget.id) ?? 0) -
              (monthSettlements.get(automaticTarget.id)?.configuredObligation ??
                automaticTarget.minimum),
          )
        : 0;
      const rolledPaymentForMonth = automaticDebtRolloverForMonth(
        rolledPayment,
        automaticTarget?.id,
        exactPlanDebtIds,
        rolloverAlreadyPaid,
      );
      const pauseRedirectCreditsByDebtId = new Map(debtsForMonth.map(debt => [debt.id, Math.max(0,
        (authoritativePaidByDebtId.get(debt.id) ?? 0)
          - (monthSettlements.get(debt.id)?.configuredObligation ?? debt.minimum)
          - (targetedExtraPaidByDebtId.get(debt.id) ?? 0)
          - (debt.id === automaticTarget?.id && !exactPlanDebtIds.has(debt.id)
            ? Math.min(rolledPayment, rolloverAlreadyPaid) : 0),
      )]));
      const result = projectDatedSnowballMonth({
        debts: debtsForMonth,
        method: settings.paymentMethod,
        month: cursorMonth,
        year: cursorYear,
        paymentDatesByDebtId,
        startingBalances: balances,
        rolledPayment: rolledPaymentForMonth,
        canReceiveExtra: (debtId, date) => !isDebtPaymentPaused(debtBillsById.get(debtId), date),
        additionalPayments: pauseRedirects,
        pauseRedirectCreditsByDebtId,
        extraPayment: savedExtra
          ? {
              amount: savedExtra.amount,
              date:
                savedExtra.payment_date ??
                `${cursorYear}-${String(cursorMonth + 1).padStart(2, "0")}-01`,
            }
          : undefined,
      });
      const allocationsAfterReviewedPayments =
        remainingDebtAllocationsAfterReviewedPayments(
          result.allocations,
          monthSettlements,
        );
      const advancePlan = {
        ...result,
        allocations: allocationsAfterReviewedPayments,
        plannedPayment: allocationsAfterReviewedPayments.reduce(
          (sum, allocation) => sum + allocation.amount,
          0,
        ),
      };
      const projected = advanceDebtProjectionWithCommitments(
        advancePlan,
        debtsForMonth,
        rolledPayment,
        debtSourceCommitmentsByMonth.get(cursorPrefix) ?? [],
        result.allocations,
      );
      balances = projected.balances;
      rolledPayment = projected.rolledPayment;
      debtPlanProjectionCache.push({
        result,
        endingBalances: new Map(balances),
        rolledPayment,
      });
    }
    return debtPlanProjectionCache[requestedOffset].result;
  };

  /** Read the first zero closing balance in the saved plan, including already
   * reviewed and committed cash. A debt's stored boost funds a shared pool,
   * so it is never evidence that this particular debt receives that extra.
   * Keep this on-demand list projection bounded, independent of the planner. */
  const getDebtPayoffMonths = (): ReadonlyMap<string, { month: number; year: number }> => {
    const payoffs = new Map<string, { month: number; year: number }>();
    if (!settings.debtPayoffEnabled) return payoffs;
    const outstanding = new Set(bills.filter(bill => bill.is_debt && bill.balance > 0.009).map(bill => bill.id));
    const { asOfIndex } = getProjectionClock();
    for (let offset = 0; offset < 24 && outstanding.size; offset++) {
      const month = (asOfIndex + offset) % 12;
      const year = Math.floor((asOfIndex + offset) / 12);
      if (!getDebtPlanForMonth(month, year)) break;
      // The original plan can still show the full installment after partial
      // settlement. Use the same ending principal that opens the next month.
      for (const [id, balance] of debtPlanProjectionCache[offset].endingBalances) {
        if (balance <= 0.009 && outstanding.delete(id)) payoffs.set(id, { month, year });
      }
    }
    return payoffs;
  };

  const remainingDebtPlanCache = (() =>
    new Map<string, DatedSnowballMonthPlanResult | null>())();

  const getRemainingDebtPlanForMonth = (
    month: number,
    year: number,
  ): DatedSnowballMonthPlanResult | null => {
    const cacheKey = financialProjectionMonthCacheKey(
      getProjectionClock().debtPlanAsOfMonth,
      month,
      year,
    );
    if (remainingDebtPlanCache.has(cacheKey)) {
      return remainingDebtPlanCache.get(cacheKey) ?? null;
    }
    const plan = getDebtPlanForMonth(month, year);
    if (!plan) {
      remainingDebtPlanCache.set(cacheKey, null);
      return null;
    }
    const billMatches = matchedAllocationIndexes.bill;
    const snowballMatches = matchedAllocationIndexes.snowball;
    const debtSettlements = getDebtMonthSettlements(month, year);
    const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
    const reviewedBillIds =
      matchedAllocationIndexes.reviewedBillIdsByMonth.get(monthPrefix) ??
      new Set<string>();
    const overridePaidRemaining = new Map(
      Array.from(debtSettlements)
        .filter(
          ([billId, settlement]) =>
            !reviewedBillIds.has(billId) && settlement.paidAmount > 0.005,
        )
        .map(([billId, settlement]) => [billId, settlement.paidAmount]),
    );
    const settlements: DatedDebtSettlement[] = [];
    const seen = new Set<string>();
    plan.allocations.forEach((allocation) => {
      if (allocation.pauseRedirect || allocation.sourceSettlementsApplied) return;
      const sourceType = allocation.kind === "extra" ? "extra" : "bill";
      const billId =
        allocation.kind === "extra"
          ? allocation.targetBillId
          : allocation.sourceBillId;
      if (!billId) return;
      const key = `${sourceType}:${billId}:${allocation.date}`;
      if (seen.has(key)) return;
      seen.add(key);
      const match =
        sourceType === "extra"
          ? snowballMatches.get(occurrenceKey(billId, allocation.date))
          : billMatches.get(occurrenceKey(billId, allocation.date));
      if (match && Number(match.amount) > 0.005) {
        settlements.push({
          sourceType,
          billId,
          date: allocation.date,
          amount: Number(match.amount),
        });
      } else if (sourceType === "bill") {
        const fallbackPaid = overridePaidRemaining.get(billId) ?? 0;
        if (fallbackPaid <= 0.005) return;
        const applied = Math.min(
          fallbackPaid,
          Math.max(allocation.sourceAmount, allocation.amount),
        );
        settlements.push({
          sourceType,
          billId,
          date: allocation.date,
          amount: applied,
        });
        overridePaidRemaining.set(billId, Math.max(0, fallbackPaid - applied));
      }
    });
    const allocationsAfterSettlements = remainingDatedDebtAllocations(
      plan.allocations,
      settlements,
    );
    const sourceCommitments =
      debtSourceCommitmentsByMonth.get(monthPrefix) ?? [];
    const allocations = applyDebtSourceCommitments(
      allocationsAfterSettlements,
      sourceCommitments,
    );
    const result = {
      ...plan,
      allocations,
      plannedPayment: allocations.reduce(
        (sum, allocation) => sum + allocation.amount,
        0,
      ),
    };
    remainingDebtPlanCache.set(cacheKey, result);
    return result;
  };

  const getMonthlyIncome = (month?: number, year?: number) =>
    incomes
      .filter(i => operating({id:i.id,sourceType:"income",sourceId:i.id,date:"",kind:"scheduled_income",amount:i.amount,status:"scheduled"}))
      .filter((i) =>
        month !== undefined && year !== undefined
          ? isIncomeActiveForMonth(i, month, year)
          : true,
      )
      .reduce((s, i) => {
        if (month !== undefined && year !== undefined) {
          const amt = getEffectiveIncomeAmount(i, month, year);
          return s + getIncomeOccurrenceDays(i, month, year).length * amt;
        }
        return (
          s + incomeToMonthly(getLatestRecordedIncomeAmount(i), i.frequency)
        );
      }, 0);

  const getIncomeOccurrencesInMonth = (month: number, year: number) =>
    incomes
      .filter((i) => isIncomeActiveForMonth(i, month, year))
      .map((i) => ({
        income: i,
        days: getIncomeOccurrenceDays(i, month, year),
        effectiveAmount: getEffectiveIncomeAmount(i, month, year),
      }))
      .filter((x) => x.days.length > 0);

  // ─── Cash Flow ────────────────────────────────────────────────────────────────
  const suppressedTransactionIds = pendingManualReplacementIds(
    transactions, pendingPlanMatches, transactionAccountIdentities, bills,
  );
  const transactionLedger = buildTransactionLedger(
    allTransactions, transactions, transactionAccountIdentities, { suppressedTransactionIds },
  );

  const cashAccountLedger = transactionAccountIdentities.some(row => row.account_type === "depository" && row.account_subtype === "savings")
    ? buildTransactionLedger(allTransactions, transactions, transactionAccountIdentities,
      { includeSavings: true, suppressedTransactionIds })
    : transactionLedger;
  const forecastTransactionsByMonth = transactionLedger.cashTransactionsByMonth;

  const visibleCheckingTransactionsByDate =
    transactionLedger.visibleCheckingTransactionsByDate;

  const visibleTransactionIds = (() =>
    new Set(
      transactionLedger.visibleTransactions.map(
        (transaction) => transaction.id,
      ),
    ))();

  const buildCashFlow = (month: number, year: number): CashFlow => {
    const { projectionAsOfDate } = getProjectionClock();
    const billMatches = matchedAllocationIndexes.bill;
    const incomeMatches = matchedAllocationIndexes.income;
    const snowballMatches = matchedAllocationIndexes.snowball;
    const monthlyIncome = incomes
      .filter((i) => isIncomeActiveForMonth(i, month, year))
      .reduce((sum, income) => {
        const amount = getEffectiveIncomeAmount(income, month, year);
        return (
          sum +
          getIncomeOccurrenceDays(income, month, year).reduce(
            (occurrenceSum, day) => {
              const date = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
              const match = incomeMatches.get(occurrenceKey(income.id, date));
              const remaining = remainingPlannedAmount(amount, match);
              return occurrenceSum + remaining;
            },
            0,
          )
        );
      }, 0);
    const activeBills = getMonthlyBills(month, year).filter(
      isBillEligibleForUpcomingPlan,
    );
    const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
    const reviewedBillIds = matchedAllocationIndexes.reviewedBillIdsByMonth.get(monthPrefix);
    const debtPlan = getRemainingDebtPlanForMonth(month, year);
    let manualPaid = 0;
    const totalBillsDue = activeBills.reduce((sum, bill) => {
      const override = getOverride(bill.id, month, year);
      if (bill.is_debt && debtPlan) {
        // The canonical debt plan already removes settlements from its future
        // allocations; an override has no transaction row to carry its cash.
        if (!reviewedBillIds?.has(bill.id))
          manualPaid += getDebtMonthSettlements(month, year).get(bill.id)?.paidAmount ?? 0;
        return sum;
      }
      const occurrences = getBillOccurrencesInMonth(bill, month, year);
      if (occurrences.length > 0 && override?.actual_amount !== undefined && !reviewedBillIds?.has(bill.id)) {
        // Monthly finalization replaces the bill's obligation with its actual
        // cash expense, including under/overpayments and a finalized zero.
        manualPaid += Math.max(0, override.actual_amount);
        return sum;
      }
      return (
        sum +
        occurrences.reduce((occurrenceSum, day) => {
          const date = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const match = billMatches.get(occurrenceKey(bill.id, date));
          const payment = resolveBillOccurrencePayment({
            occurrenceDate: date,
            scheduledAmount: getBillOccurrenceAmount(bill, date),
            frequency: bill.frequency,
            match,
            monthlyPaidAmount: override?.paid_amount,
            monthlyPaidDate: override?.paid_date,
          });
          if (!match) manualPaid += payment.paidAmount;
          const pausedCommitment = bill.is_debt && isDebtPaymentPaused(bill, date)
            ? getDebtSourceCommitment(bill.id, date) : undefined;
          const remaining = bill.is_debt && isDebtPaymentPaused(bill, date)
            ? pausedCommitment?.state === "pending" ? pausedCommitment.amount : 0
            : payment.remainingAmount;
          return occurrenceSum + remaining;
        }, 0)
      );
    }, debtPlan?.plannedPayment ?? 0);
    const totalPaid =
      (matchedAllocationIndexes.paidBillAmountByMonth.get(monthPrefix) ?? 0) + manualPaid;
    const monthTxs = forecastTransactionsByMonth.get(monthPrefix) ?? [];
    const netTransactions = monthTxs.reduce((s, t) => s + t.amount, 0);
    const snowballPayment = extraPayments.find(
      (ep) => ep.month === month && ep.year === year,
    );
    const snowballPaymentDate =
      snowballPayment?.payment_date ??
      `${year}-${String(month + 1).padStart(2, "0")}-01`;
    const snowballExtra = debtPlan
      ? 0
      : (snowballPayment?.allocations.reduce(
          (sum, allocation) =>
            sum +
            ((hasPendingSnowballBalanceApply(snowballPayment) || snowballPaymentDate > projectionAsOfDate)
              && isDebtPaymentPaused(bills.find(bill => bill.id === allocation.billId), snowballPaymentDate) ? 0 : remainingSnowballAllocationAmount(
              allocation.payment,
              snowballMatches.get(
                occurrenceKey(allocation.billId, snowballPaymentDate),
              ),
            )),
          0,
        ) ?? 0);
    const monthEnd = `${monthPrefix}-${String(new Date(year, month + 1, 0).getDate()).padStart(2, "0")}`;
    const plannedDecisionNet = decisions
      .filter((d) => d.status === "planned" || d.status === "calendar")
      .reduce((sum, d) => {
        const occurrences = scenarioDates(d.scenario, monthEnd).filter((date) =>
          date.startsWith(monthPrefix),
        ).length;
        const signedAmount =
          d.scenario.type === "income_change"
            ? Math.abs(d.scenario.amount)
            : -Math.abs(d.scenario.amount);
        return sum + occurrences * signedAmount;
      }, 0);
    const goalAllocations = goals.reduce((sum, goal) => {
      if (goal.goal_type !== "planned_expense" || goal.archived_at || !goal.target_date) return sum;
      const target = parseGoalTargetDate(goal.target_date);
      return target?.year === year && target.month === month
        ? sum + bucketReserve(goal)
        : sum;
    }, 0);
    if (hasAccountRouting) {
      const events = getUnanchoredCashEvents(month, year).filter(operating);
      return {
        monthlyIncome: events.filter(row => row.kind === "scheduled_income").reduce((sum,row)=>sum+Math.max(0,row.amount),0),
        totalBillsDue: events.filter(row => row.kind === "bill" || row.kind === "debt_payment").reduce((sum,row)=>sum+Math.max(0,-row.amount),0),
        totalPaid,
        netTransactions: events.filter(row => row.sourceType === "transaction").reduce((sum,row)=>sum+row.amount,0),
        goalAllocations: events.filter(row => row.kind === "goal").reduce((sum,row)=>sum+Math.max(0,-row.amount),0),
        remaining: events.reduce((sum,row)=>sum+row.amount,0),
      };
    }
    return {
      monthlyIncome,
      totalBillsDue,
      totalPaid,
      netTransactions,
      goalAllocations,
      remaining:
        monthlyIncome -
        totalBillsDue -
        manualPaid -
        goalAllocations -
        snowballExtra +
        netTransactions +
        plannedDecisionNet,
    };
  };

  const cashFlowComputationCache = (() => new Map<string, CashFlow>())();

  const getCashFlow = (month: number, year: number): CashFlow =>
    getOrComputeRevisionValue(
      cashFlowComputationCache,
      financialProjectionMonthCacheKey(
        getProjectionClock().projectionAsOfDate,
        month,
        year,
      ),
      () => buildCashFlow(month, year),
    );

  // ─── Daily Balances ───────────────────────────────────────────────────────────
  const balanceComputationCache = (() => ({
    monthNet: new Map<string, number>(),
    carryover: new Map<string, number>(),
    bankAnchoredCarryover: new Set<string>(),
    daily: new Map<string, DailyBalance[]>(),
  }))();

  const buildDailyBalances = (month: number, year: number, rawOnly = false, reservationAsOfDate?: string): DailyBalance[] => {
    const toIndex = projectionMonthIndex(month, year);
    if (toIndex === null) return [];
    const { projectionAsOfDate, asOfIndex } = getProjectionClock();
    const { startingIndex, startingBalanceDate, connectedBankAnchor, bankAnchor } = getBalanceAnchors();
    const requestedDebtPlan = getRemainingDebtPlanForMonth(month, year);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const computeMonthNet = (
      m: number,
      y: number,
      startExclusive?: string,
    ): number => {
      const key = financialProjectionMonthCacheKey(projectionAsOfDate, m, y);
      const cached = startExclusive
        ? undefined
        : balanceComputationCache.monthNet.get(key);
      if (cached !== undefined) return cached;
      const monthPrefix = `${y}-${String(m + 1).padStart(2, "0")}`;
      const planStartDate = startingBalanceDate;
      const includeDate = (date: string) =>
        (!planStartDate ||
          !planStartDate.startsWith(monthPrefix) ||
          date >= planStartDate) &&
        (!startExclusive || date > startExclusive);
      if (hasAccountRouting) {
        const net = getUnanchoredCashEvents(m, y).filter(event => includeDate(event.date) && operating(event)).reduce((sum,event)=>sum+event.amount,0);
        if (!startExclusive) balanceComputationCache.monthNet.set(key, net);
        return net;
      }
      const billMatches = matchedAllocationIndexes.bill;
      const incomeMatches = matchedAllocationIndexes.income;
      const snowballMatches = matchedAllocationIndexes.snowball;
      const inc = incomes.reduce((sum, income) => {
        const amount = getEffectiveIncomeAmount(income, m, y);
        return (
          sum +
          getIncomeOccurrenceDays(income, m, y).reduce((occurrenceSum, day) => {
            const date = `${monthPrefix}-${String(day).padStart(2, "0")}`;
            if (!includeDate(date)) return occurrenceSum;
            const match = incomeMatches.get(occurrenceKey(income.id, date));
            return occurrenceSum + remainingPlannedAmount(amount, match);
          }, 0)
        );
      }, 0);
      const debtPlan = getRemainingDebtPlanForMonth(m, y);
      const bil = bills
        .filter(
          (b) =>
            (b.is_recurring || b.is_debt) && isBillEligibleForUpcomingPlan(b),
        )
        .reduce((s, b) => {
          const occ = getBillOccurrencesInMonth(b, m, y);
          if (occ.length === 0) return s;
          const hasReviewedOccurrence =
            matchedAllocationIndexes.reviewedBillIdsByMonth
              .get(monthPrefix)
              ?.has(b.id) ?? false;
          const override = overridesByBillMonth.get(`${b.id}:${y}-${m}`);
          if (b.is_debt && debtPlan) {
            const historicalPaid = !hasReviewedOccurrence
              ? (getDebtMonthSettlements(m, y).get(b.id)?.occurrences ?? [])
                .filter(occurrence => (monthHasSavedDebtPause(m, y) || isDebtPaymentPaused(b, occurrence.occurrenceDate))
                  && includeDate(override?.paid_date?.slice(0, 10) ?? occurrence.occurrenceDate))
                .reduce((sum, occurrence) => sum + occurrence.paidAmount, 0)
              : 0;
            return s + historicalPaid;
          }
          const total = hasReviewedOccurrence
            ? getBillMonthlyTotal(b, m, y)
            : getBillEffectiveMonthlyTotal(b, m, y);
          if (total <= 0.005) return s;
          const dates = occ.map(
            (day) => `${monthPrefix}-${String(day).padStart(2, "0")}`,
          );
          return (
            s +
            dates.filter(includeDate).reduce((occurrenceSum, date) => {
              const match = billMatches.get(occurrenceKey(b.id, date));
              const paused = b.is_debt && isDebtPaymentPaused(b, date);
              const commitment = paused ? getDebtSourceCommitment(b.id, date) : undefined;
              const occurrencePayment = resolveBillOccurrencePayment({
                occurrenceDate: date, scheduledAmount: getBillOccurrenceAmount(b, date), frequency: b.frequency,
                match, monthlyPaidAmount: override?.paid_amount, monthlyPaidDate: override?.paid_date,
              });
              return (
                occurrenceSum +
                (override?.actual_amount !== undefined && !hasReviewedOccurrence
                  ? remainingPlannedAmount(total / dates.length, match)
                  : paused ? (commitment?.state === "pending" ? commitment.amount : 0)
                    + (!match ? occurrencePayment.paidAmount : 0) : occurrencePayment.remainingAmount)
              );
            }, 0)
          );
        }, 0);
      const tx = (forecastTransactionsByMonth.get(monthPrefix) ?? [])
        .filter((t) => includeDate(t.date))
        .reduce((s, t) => s + t.amount, 0);
      const goalDeductions = goals.reduce((s, g) => {
        if (g.goal_type !== "planned_expense" || g.archived_at) return s;
        if (!g.target_date) return s;
        const targetDate = parseGoalTargetDate(g.target_date);
        const date = targetDate
          ? `${targetDate.year}-${String(targetDate.month + 1).padStart(2, "0")}-${String(targetDate.day).padStart(2, "0")}`
          : "";
        if (
          targetDate?.year === y &&
          targetDate.month === m &&
          includeDate(date)
        )
          return s + bucketReserve(g);
        return s;
      }, 0);
      const snowball = debtPlan
        ? debtPlan.allocations
            .filter((allocation) => includeDate(allocation.date))
            .reduce((sum, allocation) => sum + allocation.amount, 0)
        : (() => {
            const monthlyExtra = extraPayments.find(
              (ep) => ep.month === m && ep.year === y,
            );
            const monthlyExtraDate =
              monthlyExtra?.payment_date ?? `${monthPrefix}-01`;
            return monthlyExtra && includeDate(monthlyExtraDate)
              ? monthlyExtra.allocations.reduce(
                  (sum, allocation) =>
                    sum +
                    ((hasPendingSnowballBalanceApply(monthlyExtra) || monthlyExtraDate > projectionAsOfDate)
                      && isDebtPaymentPaused(bills.find(bill => bill.id === allocation.billId), monthlyExtraDate) ? 0 : remainingSnowballAllocationAmount(
                      allocation.payment,
                      snowballMatches.get(
                        occurrenceKey(allocation.billId, monthlyExtraDate),
                      ),
                    )),
                  0,
                )
              : 0;
          })();
      const monthEnd = `${y}-${String(m + 1).padStart(2, "0")}-${String(new Date(y, m + 1, 0).getDate()).padStart(2, "0")}`;
      const decisionNet = decisions
        .filter((d) => d.status === "planned" || d.status === "calendar")
        .reduce((sum, d) => {
          const count = scenarioDates(d.scenario, monthEnd).filter(
            (date) => date.startsWith(monthPrefix) && includeDate(date),
          ).length;
          const signed =
            d.scenario.type === "income_change"
              ? d.scenario.amount
              : -Math.abs(d.scenario.amount);
          return sum + count * signed;
        }, 0);
      const net = inc + tx - bil - goalDeductions - snowball + decisionNet;
      if (!startExclusive) balanceComputationCache.monthNet.set(key, net);
      return net;
    };
    const computeCarryover = (toMonth: number, toYear: number): number => {
      const key = financialProjectionMonthCacheKey(
        projectionAsOfDate,
        toMonth,
        toYear,
      );
      const cached = balanceComputationCache.carryover.get(key);
      if (cached !== undefined) return cached;
      const previousMonth = toMonth === 0 ? 11 : toMonth - 1;
      const previousYear = toMonth === 0 ? toYear - 1 : toYear;
      const previousKey = financialProjectionMonthCacheKey(
        projectionAsOfDate,
        previousMonth,
        previousYear,
      );
      // Cache each month's opening before adding its activity. The requested
      // month contributes only in the daily calculation below.
      const carryForward = (fromIndex: number, opening: number, bankAnchored: boolean) => {
        let running = opening;
        for (let index = fromIndex; index <= toIndex; index++) {
          const m = index % 12;
          const y = Math.floor(index / 12);
          const openingKey = financialProjectionMonthCacheKey(projectionAsOfDate, m, y);
          balanceComputationCache.carryover.set(openingKey, running);
          if (bankAnchored) balanceComputationCache.bankAnchoredCarryover.add(openingKey);
          if (index < toIndex) running += computeMonthNet(m, y);
        }
        return running;
      };
      if (bankAnchor) {
        const [bankYear, bankMonth] = bankAnchor.date.split("-").map(Number);
        const bankMonthIndex = bankMonth - 1;
        if (
          toYear > bankYear ||
          (toYear === bankYear && toMonth > bankMonthIndex)
        ) {
          const previousOpening =
            balanceComputationCache.carryover.get(previousKey);
          if (
            previousOpening !== undefined &&
            balanceComputationCache.bankAnchoredCarryover.has(previousKey)
          ) {
            const running =
              previousOpening + computeMonthNet(previousMonth, previousYear);
            balanceComputationCache.carryover.set(key, running);
            balanceComputationCache.bankAnchoredCarryover.add(key);
            return running;
          }
          // The observed month owns anchoring and unpaid reserves. Seed from
          // its exact closing balance, not a date-exclusive approximation.
          const closing = buildDailyBalances(bankMonthIndex, bankYear).at(-1)?.balance ?? bankAnchor.balance;
          return carryForward(bankAnchor.index + 1, closing, true);
        }
      }
      const previousOpening =
        balanceComputationCache.carryover.get(previousKey);
      if (previousOpening !== undefined) {
        const running =
          previousOpening + computeMonthNet(previousMonth, previousYear);
        balanceComputationCache.carryover.set(key, running);
        return running;
      }
      const anchorIndex = startingIndex ?? asOfIndex - 1;
      return toIndex < anchorIndex ? 0 : carryForward(anchorIndex, settings.starting_balance, false);
    };
    const carryover = rawOnly ? 0 : computeCarryover(month, year);
    const financialEvents: FinancialEvent[] = [];
    const billMatches = matchedAllocationIndexes.bill;
    const incomeMatches = matchedAllocationIndexes.income;
    const snowballMatches = matchedAllocationIndexes.snowball;
    const incomeByDay: Record<number, number> = {};
    incomes.forEach((i) => {
      const occ = getIncomeOccurrenceDays(i, month, year);
      const amt = getEffectiveIncomeAmount(i, month, year);
      occ.forEach((d) => {
        const date = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const match = incomeMatches.get(occurrenceKey(i.id, date));
        const scheduledAmount = remainingPlannedAmount(amt, match);
        if (scheduledAmount <= 0.005) return;
        incomeByDay[d] = (incomeByDay[d] ?? 0) + scheduledAmount;
        financialEvents.push({
          id: `income:${i.id}:${year}-${month + 1}-${d}`,
          sourceType: "income",
          sourceId: i.id,
          date,
          kind: "scheduled_income",
          amount: scheduledAmount,
          status: "scheduled",
          name: i.name,
          configuredOccurrenceAmount: amt,
          settledOccurrenceAmount: Math.abs(Number(match?.amount) || 0),
        });
      });
    });
    const monthTxs =
      forecastTransactionsByMonth.get(
        `${year}-${String(month + 1).padStart(2, "0")}`,
      ) ?? [];
    monthTxs.forEach((t) => {
      if (t.transfer_group_id) return;
      const isBankActivity =
        t.source === "plaid" ||
        t.source === "statement" ||
        Boolean(t.import_hash);
      financialEvents.push({
        id: `transaction:${t.id}`,
        sourceType: "transaction",
        sourceId: t.id,
        date: t.date,
        kind: t.amount >= 0 ? "transaction_income" : "transaction_expense",
        amount: t.amount,
        status:
          !isBankActivity && t.amount > 0 && t.date >= projectionAsOfDate
            ? "scheduled"
            : "actual",
        name: t.note || t.category,
      });
    });
    const billsByDay: Record<number, number> = {};
    const debtPlan = requestedDebtPlan;
    bills
      .filter(
        (b) =>
          (b.is_recurring || b.is_debt) && isBillEligibleForUpcomingPlan(b),
      )
      .forEach((b) => {
        let occ = getBillOccurrencesInMonth(b, month, year);
        if (occ.length === 0) return;
        const o = getOverride(b.id, month, year);
        const hasReviewedOccurrence =
          matchedAllocationIndexes.reviewedBillIdsByMonth
            .get(`${year}-${String(month + 1).padStart(2, "0")}`)
            ?.has(b.id) ?? false;
        if (b.is_debt && debtPlan) {
          if (!hasReviewedOccurrence) {
            (getDebtMonthSettlements(month, year).get(b.id)?.occurrences ?? []).forEach(occurrence => {
              if (!(monthHasSavedDebtPause(month, year) || isDebtPaymentPaused(b, occurrence.occurrenceDate)) || occurrence.paidAmount <= 0.005) return;
              const date = o?.paid_date?.slice(0, 10) ?? occurrence.occurrenceDate;
              const day = Number(date.slice(8, 10));
              if (!date.startsWith(`${year}-${String(month + 1).padStart(2, "0")}`)) return;
              billsByDay[day] = (billsByDay[day] ?? 0) + occurrence.paidAmount;
              financialEvents.push({
                id: `debt-pause-paid:${b.id}:${occurrence.occurrenceDate}`,
                sourceType: "extra_payment", sourceId: b.id, date,
                kind: "debt_payment", amount: -occurrence.paidAmount,
                status: "finalized", name: `${b.name} debt payment`,
                debtTargetBillId: b.id, debtPlanSource: "canonical", debtPlanAllocationKind: "required",
              });
            });
          }
          return;
        }
        const total = hasReviewedOccurrence
          ? getBillMonthlyTotal(b, month, year)
          : getBillEffectiveMonthlyTotal(b, month, year);
        if (total <= 0.005) return;
        if (o?.actual_amount !== undefined && !hasReviewedOccurrence) {
          const finalizedOccurrences = resolveFinalizedBillOccurrenceDays(
            occ,
            o.paid_date,
            month,
            year,
          );
          const finalizedAmount =
            finalizedOccurrences.length > 0
              ? total / finalizedOccurrences.length
              : 0;
          finalizedOccurrences.forEach((d) => {
            const date = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            const match = billMatches.get(occurrenceKey(b.id, date));
            const remaining = remainingPlannedAmount(finalizedAmount, match);
            if (remaining <= 0.005) return;
            billsByDay[d] = (billsByDay[d] ?? 0) + remaining;
            financialEvents.push({
              id: `bill:${b.id}:${year}-${month + 1}-${d}`,
              sourceType: "bill",
              sourceId: b.id,
              date,
              kind: "bill",
              amount: -remaining,
              status: match ? "planned" : "finalized",
              name: b.name,
              configuredOccurrenceAmount: finalizedAmount,
              settledOccurrenceAmount: Math.abs(Number(match?.amount) || 0),
              ...(b.is_debt ? { debtTargetBillId: b.id } : {}),
            });
          });
          return;
        }
        occ.forEach((d) => {
          const date = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
          const match = billMatches.get(occurrenceKey(b.id, date));
          const payment = resolveBillOccurrencePayment({
            occurrenceDate: date,
            scheduledAmount: getBillOccurrenceAmount(b, date),
            frequency: b.frequency,
            match,
            monthlyPaidAmount: o?.paid_amount,
            monthlyPaidDate: o?.paid_date,
          });
          const paused = b.is_debt && isDebtPaymentPaused(b, date);
          const pausedCommitment = paused ? getDebtSourceCommitment(b.id, date) : undefined;
          if (paused && !match && payment.paidAmount > 0.005) {
            billsByDay[d] = (billsByDay[d] ?? 0) + payment.paidAmount;
            financialEvents.push({
              id: `debt-pause-paid:${b.id}:${date}`,
              sourceType: "extra_payment", sourceId: b.id, date, kind: "debt_payment",
              amount: -payment.paidAmount, status: "finalized", name: `${b.name} debt payment`,
              debtTargetBillId: b.id, debtPlanSource: "canonical", debtPlanAllocationKind: "required",
            });
          }
          const remaining = paused
            ? pausedCommitment?.state === "pending" ? pausedCommitment.amount : 0
            : payment.remainingAmount;
          if (remaining <= 0.005) return;
          billsByDay[d] = (billsByDay[d] ?? 0) + remaining;
          financialEvents.push({
            id: `bill:${b.id}:${year}-${month + 1}-${d}`,
            sourceType: paused ? "extra_payment" : "bill",
            sourceId: b.id,
            date,
            kind: paused ? "debt_payment" : "bill",
            amount: -remaining,
            status: pausedCommitment?.state === "pending" ? "pending" : "planned",
            name: b.name,
            configuredOccurrenceAmount: getBillOccurrenceAmount(b, date),
            settledOccurrenceAmount: payment.paidAmount,
            ...(b.is_debt ? { debtTargetBillId: b.id } : {}),
            ...(paused ? { debtPlanSource: "canonical" as const, debtPlanAllocationKind: "required" as const } : {}),
          });
        });
      });
    const debtExtrasByDay: Record<number, number> = {};
    if (debtPlan) {
      const savedExtra = getExtraPayment(month, year);
      debtPlan.allocations.forEach((allocation) => {
        const day = Number(allocation.date.split("-")[2]);
        if (
          !Number.isFinite(day) ||
          day < 1 ||
          day > daysInMonth ||
          allocation.amount <= 0.005
        )
          return;
        debtExtrasByDay[day] = (debtExtrasByDay[day] ?? 0) + allocation.amount;
        const canonicalSourceId =
          allocation.pauseRedirect ? (allocation.externalPaymentId ?? allocation.id)
            : allocation.sourceBillId ?? allocation.targetBillId;
        const sourceCommitment =
          allocation.pauseRedirect || allocation.kind === "extra"
            ? undefined
            : getDebtSourceCommitment(canonicalSourceId, allocation.date);
        financialEvents.push({
          id: allocation.id,
          sourceType: "extra_payment",
          sourceId:
            allocation.kind === "extra"
              ? (savedExtra?.id ?? allocation.targetBillId)
              : canonicalSourceId,
          date: allocation.date,
          kind: "debt_payment",
          amount: -allocation.amount,
          status:
            sourceCommitment?.state === "pending"
              ? "pending"
              : allocation.date > projectionAsOfDate
                ? "scheduled"
                : "planned",
          name: `${allocation.targetBillName} debt payment`,
          debtPlanSource:
            allocation.kind === "extra" ? "saved_extra" : "canonical",
          debtPlanAllocationKind: allocation.kind,
          debtTargetBillId: allocation.targetBillId,
          ...((allocation.kind === "rollover" || allocation.pauseRedirect) ? { fundingAccountRef: bills.find(bill => bill.id === (allocation.pauseRedirect?.fromBillId ?? allocation.sourceBillId))?.funding_account_ref ?? undefined }
            : allocation.kind === "extra" && savedExtra?.funding_account_ref ? { fundingAccountRef: savedExtra.funding_account_ref } : {}),
          ...(allocation.pauseRedirect ? { debtPauseRedirect: allocation.pauseRedirect } : {}),
        });
      });
    } else
      extraPayments
        .filter((ep) => ep.month === month && ep.year === year)
        .forEach((ep) => {
          const paymentDate =
            ep.payment_date ??
            `${year}-${String(month + 1).padStart(2, "0")}-01`;
          const day = Number(paymentDate.split("-")[2]);
          if (!Number.isFinite(day) || day < 1 || day > daysInMonth) return;
          const pending =
            hasPendingSnowballBalanceApply(ep) ||
            paymentDate > projectionAsOfDate;
          const remainingAllocations = ep.allocations
            .map((allocation) => ({
              ...allocation,
              remaining: remainingSnowballAllocationAmount(
                allocation.payment,
                snowballMatches.get(
                  occurrenceKey(allocation.billId, paymentDate),
                ),
              ),
            }))
            .filter((allocation) => allocation.remaining > 0.005
              && !(pending && isDebtPaymentPaused(bills.find(bill => bill.id === allocation.billId), paymentDate)));
          const remainingAmount = remainingAllocations.reduce(
            (sum, allocation) => sum + allocation.remaining,
            0,
          );
          if (remainingAmount <= 0.005) return;
          const targetNames = Array.from(
            new Set(
              remainingAllocations
                .map(
                  (allocation) =>
                    allocation.billName ||
                    bills.find((bill) => bill.id === allocation.billId)?.name,
                )
                .filter(Boolean),
            ),
          ).join(", ");
          debtExtrasByDay[day] = (debtExtrasByDay[day] ?? 0) + remainingAmount;
          financialEvents.push({
            id: `extra:${ep.id}:${year}-${month + 1}-${day}`,
            sourceType: "extra_payment",
            sourceId: ep.id,
            date: paymentDate,
            kind: "debt_payment",
            amount: -remainingAmount,
            status: pending ? "scheduled" : "applied",
            name: targetNames
              ? `${targetNames} debt payment`
              : "Snowball debt payment",
          });
        });
    const goalsByDay: Record<number, GoalExpense[]> = {};
    goals.forEach((g) => {
      if (g.goal_type !== "planned_expense" || g.archived_at) return;
      if (!g.target_date) return;
      const targetDate = parseGoalTargetDate(g.target_date);
      if (!targetDate || targetDate.year !== year || targetDate.month !== month)
        return;
      const day = targetDate.day;
      if (!goalsByDay[day]) goalsByDay[day] = [];
      const remaining = bucketReserve(g);
      if (remaining > 0) {
        goalsByDay[day].push({ id: g.id, name: g.name, amount: remaining });
        financialEvents.push({
          id: `goal:${g.id}:${year}-${month + 1}-${day}`,
          sourceType: "goal",
          sourceId: g.id,
          date: `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
          kind: "goal",
          amount: -remaining,
          status: "planned",
          name: g.name,
        });
      }
    });
    const plannedDecisionByDay: Record<number, number> = {};
    const rangeEnd = `${year}-${String(month + 1).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;
    decisions
      .filter((d) => d.status === "planned" || d.status === "calendar")
      .forEach((decision) => {
        if (decision.scenario.type === "savings_contribution") {
          const from = resolveEventAccount({ id:decision.id,sourceType:"decision",sourceId:decision.id,date:"",kind:"transaction_expense",amount:-1,status:"planned" });
          const to = resolveEventAccount({ id:decision.id,sourceType:"decision",sourceId:decision.id,date:"",kind:"transaction_income",amount:1,status:"planned" });
          if (from && to && from === to) return;
        }
        scenarioDates(decision.scenario, rangeEnd)
          .filter((date) =>
            date.startsWith(`${year}-${String(month + 1).padStart(2, "0")}`),
          )
          .forEach((date) => {
            const day = Number(date.slice(8, 10));
            const signed =
              decision.scenario.type === "income_change"
                ? decision.scenario.amount
                : -Math.abs(decision.scenario.amount);
            plannedDecisionByDay[day] =
              (plannedDecisionByDay[day] ?? 0) + signed;
            financialEvents.push({
              id: `decision:${decision.id}:${date}`,
              sourceType: "decision",
              sourceId: decision.id,
              date,
              kind: signed >= 0 ? "scheduled_income" : "transaction_expense",
              amount: signed,
              status: "planned",
              name: decision.name,
            });
          });
      });
    const currentMonthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
    let openingBalance = carryover;
    // Keep original dates for calendar/history while unresolved obligations
    // reserve cash on the bank observation date in the balance projection.
    const fullMonthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
    const existingTransactionIds = new Set(financialEvents.filter(row => row.sourceType === "transaction").map(row => row.sourceId));
    for (const transaction of cashAccountLedger.cashTransactionsByMonth.get(fullMonthPrefix) ?? []) {
      if (existingTransactionIds.has(transaction.id) || transaction.transfer_group_id) continue;
      financialEvents.push({ id: `transaction:${transaction.id}`, sourceType: "transaction", sourceId: transaction.id, date: transaction.date,
        kind: transaction.amount >= 0 ? "transaction_income" : "transaction_expense", amount: transaction.amount, status: "actual", name: transaction.note || transaction.category });
    }
    financialEvents.push(...pairedTransferEvents(snapshot, forecastAccounts, fullMonthPrefix));
    for (const decision of decisions.filter(row => (row.status === "planned" || row.status === "calendar") && row.scenario.type === "savings_contribution")) {
      const from = eventForecastAccountRef({ id:decision.id,sourceType:"decision",sourceId:decision.id,date:"",kind:"transaction_expense",amount:-1,status:"planned" },snapshot,forecastAccounts);
      const to = eventForecastAccountRef({ id:decision.id,sourceType:"decision",sourceId:decision.id,date:"",kind:"transaction_income",amount:1,status:"planned" },snapshot,forecastAccounts);
      if (!from || !to || from === to) continue;
      scenarioDates(decision.scenario, rangeEnd).filter(date => date.startsWith(fullMonthPrefix)).forEach(date => financialEvents.push({
        id:`decision-deposit:${decision.id}:${date}`,sourceType:"decision",sourceId:decision.id,date,kind:"transaction_income",amount:Math.abs(decision.scenario.amount),
        status:"planned",name:decision.name,accountRef:to,transfer:true }));
    }
    financialEvents.push(...plannedTransferProjection(month, year, reservationAsOfDate ?? bankAnchor?.date).events);
    const allDisplayEvents = suppressDebtBillPlanDuplicates(financialEvents);
    const displayEvents = hasAccountRouting || cashAccountLedger !== transactionLedger ? allDisplayEvents.filter(operating) : allDisplayEvents;
    let balanceEvents = [...allDisplayEvents];
    if ((reservationAsOfDate ?? bankAnchor?.date)?.startsWith(currentMonthPrefix)) {
      // A fresh bank observation still contains cash owed on older annual
      // bills. Find their actual occurrence months, including moved dates,
      // even when the next anniversary is beyond the forecast horizon.
      bills.filter(bill => bill.frequency === "yearly" && isBillEligibleForUpcomingPlan(bill) && bill.is_recurring)
        .forEach(bill => {
          const anchor = bill.next_payment_date ?? bill.start_date;
          if (!anchor || !/^\d{4}-\d{2}-\d{2}$/.test(anchor.slice(0, 10))) return;
          const firstYear = Number(anchor.slice(0, 4));
          const annualMonth = Number(anchor.slice(5, 7)) - 1;
          const months = new Map<string, { month: number; year: number }>();
          for (let annualYear = firstYear; annualYear <= year; annualYear += 1) {
            months.set(`${annualYear}-${annualMonth}`, { month: annualMonth, year: annualYear });
          }
          movesForBill(bill).forEach(move => {
            const moveYear = Number(move.to_date.slice(0, 4));
            const moveMonth = Number(move.to_date.slice(5, 7)) - 1;
            months.set(`${moveYear}-${moveMonth}`, { month: moveMonth, year: moveYear });
          });
          months.forEach(({ month: occurrenceMonth, year: occurrenceYear }) => {
            const prefix = `${occurrenceYear}-${String(occurrenceMonth + 1).padStart(2, "0")}`;
            if (prefix >= currentMonthPrefix) return;
            const override = getOverride(bill.id, occurrenceMonth, occurrenceYear);
            const hasReviewedOccurrence = matchedAllocationIndexes.reviewedBillIdsByMonth.get(prefix)?.has(bill.id) ?? false;
            if (override?.actual_amount !== undefined && !hasReviewedOccurrence) return;
            getBillOccurrencesInMonth(bill, occurrenceMonth, occurrenceYear).forEach(day => {
              const date = `${prefix}-${String(day).padStart(2, "0")}`;
              const payment = resolveBillOccurrencePayment({
                occurrenceDate: date,
                scheduledAmount: getBillOccurrenceAmount(bill, date),
                frequency: bill.frequency,
                match: billMatches.get(occurrenceKey(bill.id, date)),
                monthlyPaidAmount: override?.paid_amount,
                monthlyPaidDate: override?.paid_date,
              });
              if (payment.remainingAmount <= 0.005) return;
              balanceEvents.push({
                id: `bill:${bill.id}:${occurrenceYear}-${occurrenceMonth + 1}-${day}`,
                sourceType: "bill", sourceId: bill.id, date, kind: "bill",
                amount: -payment.remainingAmount, status: "planned", name: bill.name,
                configuredOccurrenceAmount: getBillOccurrenceAmount(bill, date),
                settledOccurrenceAmount: payment.paidAmount,
              });
            });
          });
        });
      // The bank balance still contains money reserved in older open buckets.
      // Restore that commitment once in the observed month without inventing
      // a second calendar occurrence or changing the original target date.
      goals.forEach((goal) => {
        if (goal.goal_type !== "planned_expense" || goal.archived_at || !goal.target_date) return;
        const target = parseGoalTargetDate(goal.target_date);
        if (!target) return;
        const targetDate = `${target.year}-${String(target.month + 1).padStart(2, "0")}-${String(target.day).padStart(2, "0")}`;
        const remaining = bucketReserve(goal);
        if (targetDate >= `${currentMonthPrefix}-01` || remaining <= 0) return;
        balanceEvents.push({
          id: `goal:${goal.id}:${target.year}-${target.month + 1}-${target.day}`,
          sourceType: "goal",
          sourceId: goal.id,
          date: targetDate,
          kind: "goal",
          amount: -remaining,
          status: "planned",
          name: goal.name,
        });
      });
    }
    unanchoredCashEvents.set(reservationAsOfDate ? `${currentMonthPrefix}:${reservationAsOfDate}` : currentMonthPrefix, balanceEvents.map(event => ({ ...event })));
    if (rawOnly) return [];
    if (hasAccountRouting || cashAccountLedger !== transactionLedger) balanceEvents = balanceEvents.filter(operating);
    if (connectedBankAnchor?.date.startsWith(currentMonthPrefix)) {
      const settledTransactionEventIds = new Set(
        monthTxs
          .filter(
            (transaction) =>
              transaction.source === "plaid" ||
              transaction.source === "statement" ||
              Boolean(transaction.import_hash),
          )
          .map((transaction) => `transaction:${transaction.id}`),
      );
      const anchored = anchorForecastToBankBalance(
        balanceEvents,
        connectedBankAnchor.balance,
        connectedBankAnchor.date,
        settledTransactionEventIds,
        historicalMonthOpeningBalance(
          openingBalance,
          startingBalanceDate,
          `${currentMonthPrefix}-01`,
        ),
      );
      openingBalance = anchored.openingBalance;
      balanceEvents = anchored.events;
    } else if (bankAnchor?.date.startsWith(currentMonthPrefix)) {
      const anchored = anchorForecastToBankBalance(
        balanceEvents,
        bankAnchor.balance,
        bankAnchor.date,
        new Set(balanceEvents.filter(event => event.status === "actual" || event.status === "finalized" || event.status === "applied").map(event => event.id)),
        historicalMonthOpeningBalance(openingBalance, startingBalanceDate, `${currentMonthPrefix}-01`),
      );
      openingBalance = anchored.openingBalance;
      balanceEvents = anchored.events;
    }
    const forecast = forecastBalances({
      openingBalance,
      startDate: `${year}-${String(month + 1).padStart(2, "0")}-01`,
      endDate: `${year}-${String(month + 1).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`,
      events: balanceEvents,
    });

    const visibleEventsByDate = new Map<string, FinancialEvent[]>();
    displayEvents.forEach((event) => {
      if (
        event.sourceType === "transaction" &&
        !visibleTransactionIds.has(event.sourceId)
      )
        return;
      const bucket = visibleEventsByDate.get(event.date);
      if (bucket) bucket.push(event);
      else visibleEventsByDate.set(event.date, [event]);
    });
    const result: DailyBalance[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const dayDate = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const dayTxs = visibleCheckingTransactionsByDate.get(dayDate) ?? [];
      const scheduledIncome = incomeByDay[day] ?? 0;
      const txIncome = dayTxs
        .filter((t) => t.amount > 0)
        .reduce((s, t) => s + t.amount, 0);
      const incomeToday = scheduledIncome + txIncome;
      const decisionNet = plannedDecisionByDay[day] ?? 0;
      const expenseToday =
        dayTxs
          .filter((t) => t.amount < 0)
          .reduce((s, t) => s + Math.abs(t.amount), 0) +
        (debtExtrasByDay[day] ?? 0) +
        Math.max(0, -decisionNet);
      const billsToday = billsByDay[day] ?? 0;
      const dayGoals = goalsByDay[day] ?? [];
      const forecastDay = forecast.days[day - 1];
      const visibleEvents = visibleEventsByDate.get(forecastDay.date) ?? [];
      const projectedInflow = forecastDay.events.reduce(
        (sum, event) => sum + Math.max(0, event.amount),
        0,
      );
      const projectedOutflow = forecastDay.events.reduce(
        (sum, event) => sum + Math.max(0, -event.amount),
        0,
      );
      result.push({
        day,
        income: hasAccountRouting ? forecastDay.events.filter(event => !event.transfer).reduce((sum,event)=>sum+Math.max(0,event.amount),0) : incomeToday,
        scheduledIncome: hasAccountRouting ? forecastDay.events.filter(event => event.kind === "scheduled_income").reduce((sum,event)=>sum+event.amount,0) : scheduledIncome,
        expense: hasAccountRouting ? forecastDay.events.filter(event => !event.transfer && (event.kind === "transaction_expense" || event.kind === "debt_payment")).reduce((sum,event)=>sum+Math.max(0,-event.amount),0) : expenseToday,
        bills: hasAccountRouting ? forecastDay.events.filter(event => event.kind === "bill").reduce((sum,event)=>sum+Math.max(0,-event.amount),0) : billsToday,
        goalExpenses: hasAccountRouting ? dayGoals.filter(goal => displayEvents.some(event => event.sourceType === "goal" && event.sourceId === goal.id)) : dayGoals,
        net: forecastDay.net,
        balance: forecastDay.balance,
        balanceSource: "projected",
        balanceDate: forecastDay.date,
        projectedInflow,
        projectedOutflow,
        events: visibleEvents,
        projectionEvents: forecastDay.events.map((event) => ({ ...event })),
      });
    }
    return result;
  };

  const getUnanchoredCashEvents = (month: number, year: number, reservationAsOfDate?: string): FinancialEvent[] => {
    const prefix = `${year}-${String(month + 1).padStart(2,"0")}`;
    const key = reservationAsOfDate ? `${prefix}:${reservationAsOfDate}` : prefix;
    if (!unanchoredCashEvents.has(key)) buildDailyBalances(month, year, true, reservationAsOfDate);
    return (unanchoredCashEvents.get(key) ?? []).map(event => ({ ...event }));
  };
  const getDailyBalances = (month: number, year: number): DailyBalance[] =>
    getOrComputeRevisionValue(
      balanceComputationCache.daily,
      financialProjectionMonthCacheKey(
        getProjectionClock().projectionAsOfDate,
        month,
        year,
      ),
      () => buildDailyBalances(month, year),
    );
  return {
    getOverride,
    getAmount,
    getPaidAmount,
    getCustomDueDay,
    getBillOccurrencesInMonth,
    getBillOccurrenceAmount,
    getBillMonthlyTotal,
    getBillEffectiveMonthlyTotal,
    getMonthlyBills,
    getDebtMonthSettlements,
    getDebtSourceCommitment,
    getExtraPayment,
    getDebtPlanForMonth,
    getDebtPayoffMonths,
    getRemainingDebtPlanForMonth,
    getMonthlyIncome,
    getIncomeOccurrencesInMonth,
    getCashFlow,
    getDailyBalances,
    getUnanchoredCashEvents,
    getPlannedTransferIssues: (month: number, year: number) => plannedTransferProjection(month, year).issues,
    transactionLedger,
    matchedAllocationIndexes,
    debtSourceCommitments,
  };
}
export type FinancialProjection = ReturnType<typeof createFinancialProjection>;
