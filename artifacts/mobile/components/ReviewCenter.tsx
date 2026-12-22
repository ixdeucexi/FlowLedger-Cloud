import { AccountForecastPicker, accountForecastLabel } from "@/components/AccountForecastPicker";
import { accountMatchEligibility, resolveForecastAccountReference, type ForecastAccountRef } from "@/lib/accountForecasts";
import { usePrivacyAlerts } from "@/hooks/usePrivacyAlerts";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { BucketThumbnail } from "@/components/BucketVisual";
import { useBucketPersonalization } from "@/context/BucketPersonalizationContext";
import { MerchantBadge } from "@/components/MerchantBadge";
import { createTransactionNameResolver } from "@/lib/transactionNames";
import { BucketDetailModal } from "@/components/BucketDetailModal";

import { MatchTypeFilters } from "@/components/MatchTypeFilters";
import { matchTargetKindLabels, reviewTargetsForKind, selectedMatchTargetKind, type MatchTargetSelection } from "@/lib/matchTargetFilters";
import { useAuth } from "@/context/AuthContext";
import Feather from "@expo/vector-icons/Feather";
import * as Haptics from "@/lib/haptics";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocalDay } from "@/hooks/useLocalDay";
import { Modal, ScrollView, StyleSheet } from "react-native";

import { AddBillModal, type AddBillInitialValues } from "@/components/AddBillModal";
import { BillSurplusModal } from "@/components/BillSurplusModal";
import { FloLogo } from "@/components/FloLogo";
import { GoalModal } from "@/components/GoalModal";
import { UnplannedChargeModal } from "@/components/UnplannedChargeModal";
import type { Bill, Goal, ReconcileTransactionInput, Transaction } from "@/context/BudgetContext";
import { useBudget } from "@/context/BudgetContext";
import { useColors } from "@/hooks/useColors";
import { postedBudgetMatchingRows, type BudgetMatchingAccount, type BudgetMatchingPeriod } from "@/lib/budgetMatching";
import { manualActivityMatchCandidates } from "@/lib/billMatching";
import { adjacentBillMatchCandidates } from "@/lib/billMatchCandidates";
import { resolveBillOccurrencePayment } from "@/lib/billOccurrencePayment";
import { nextPlannedDebtPayment, snowballTargetDebtId } from "@/lib/billSurplusRouting";
import { confirmAction } from "@/lib/confirmAction";
import { applyMatchMemory, buildForgottenBillDefaults, buildReviewQueue, earlyIncomeReplacements, forgottenBillSettlement, groupReviewTargets, incomeReviewTargets, matchedIncomeOccurrenceAllocations, matchedOccurrenceAllocations, nextIncomeMonth, occurrenceKey, prioritizeReviewTransaction, prioritizeSavedBillTarget, rankReviewTargets, reviewQueueAfterSkips, scheduledSnowballReviewTargets, type RankedReviewTarget, type ReviewTarget } from "@/lib/reviewCenter";
import { subscriptionLinkKeys } from "@/lib/competitiveGrowth";
import { createForgottenBillAndReconcile } from "@/lib/atomicFinancialMutations";
import { assertFinancialMutationOnline } from "@/lib/networkStatus";
import { PostedApprovalCard } from "@/components/PostedApprovalCard";
import { matchesPendingTarget, postedPendingApproval, prioritizePendingPlanTarget } from "@/lib/pendingPlanMatches";
import { reviewBucketTargets } from "@/lib/reviewBucketTargets";
import { bucketAvailability, bucketEffectiveRouteDate, requestedBucketCloseGoal, spendingBucketSummary } from "@/lib/spendingBuckets";
import { removeBucketRemainderFundingSource, replaceBucketRemainderFundingSource } from "@/lib/snowballFunding";
import { formatForecastDateLabel, lowestForecastDate } from "@/lib/forecastDisplay";

function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function money(value: number) {
  return `$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function displayDate(value: string, includeYear = true) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: includeYear ? "numeric" : undefined });
}

type VarianceChoice = { scope: string; transaction: Transaction; target: RankedReviewTarget; direction: "lower" | "higher" };
type EarlyIncomeChoice = { scope: string; target: RankedReviewTarget; entries: Transaction[] };

function sameReviewTarget(left: RankedReviewTarget, right: RankedReviewTarget) {
  return left.type === right.type && left.id === right.id && left.isDebt === right.isDebt
    && (left.type !== "income" || (left.name === right.name && left.skippedPayday === right.skippedPayday
      && left.partiallyReceived === right.partiallyReceived))
    && left.occurrenceDate === right.occurrenceDate && left.plannedAmount === right.plannedAmount;
}

type RoutedSurplus = {
  transactionId: string;
  billId: string;
  billName: string;
  amount: number;
  month: number;
  year: number;
  paymentDate: string;
};

type CompletedReviewAction = {
  input: ReconcileTransactionInput;
  label: string;
  routedSurplus?: RoutedSurplus;
};

type ReviewSurplusPrompt = {
  transaction: Transaction;
  target: RankedReviewTarget;
};

function isValidDateInMonth(value: string, month: number, year: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [dateYear, dateMonth, dateDay] = value.split("-").map(Number);
  return dateYear === year && dateMonth === month + 1 && dateDay >= 1 && dateDay <= new Date(year, month + 1, 0).getDate();
}

function dateOnlyDistanceDays(left: string, right: string) {
  const [leftYear, leftMonth, leftDay] = left.slice(0, 10).split("-").map(Number);
  const [rightYear, rightMonth, rightDay] = right.slice(0, 10).split("-").map(Number);
  return Math.abs(
    Date.UTC(leftYear, leftMonth - 1, leftDay) -
      Date.UTC(rightYear, rightMonth - 1, rightDay),
  ) / 86_400_000;
}

type ReviewCenterProps = {
  desktop?: boolean;
  matchingPeriod?: BudgetMatchingPeriod;
  matchingAccountFilter?: BudgetMatchingAccount;
  viewMode?: "review" | "buckets";
  focusTransactionId?: string;
  closeBucketId?: string;
  closeBucketScope?: string;
  closeBucketRequest?: string;
  onCloseBucketRequestHandled?: (bucketId: string, scope: string, request: string) => void;
  initialFilter?: "all" | "expense" | "income";
  onManageBuckets?: () => void;
  onBucketOverlayChange?: (active: boolean) => void;
  subscriptionBillLinks?: Record<string, string>;
};

const EMPTY_SUBSCRIPTION_BILL_LINKS: Record<string, string> = {};

type BucketClosePrompt = {
  goal: Goal;
  fromReview?: boolean;
};

export function ReviewCenter({ desktop = false, matchingPeriod, matchingAccountFilter = null, viewMode = "review", closeBucketId, closeBucketScope, closeBucketRequest, onCloseBucketRequestHandled, focusTransactionId, initialFilter = "all", onManageBuckets, onBucketOverlayChange, subscriptionBillLinks = EMPTY_SUBSCRIPTION_BILL_LINKS }: ReviewCenterProps = {}) {
  const { alert: privacyAlert, formError: privacyFormError } = usePrivacyAlerts();

  const c = useColors();
  const bucketPersonalization = useBucketPersonalization();
  const bucketsOnly = viewMode === "buckets";
  const { user } = useAuth();
  const handledCloseRequestRef = useRef<string | null>(null);
  const {
    activeHousehold, startupCoreReady, accountForecastReady, forecastAccounts, resolveTransactionAccountRef, transactions, bills, incomes, goals, decisions, extraPayments, categories, canEditHousehold, settings, pendingPlanMatches, pendingBankTransactions, autoMatchingTransactionIds,
    getMonthlyBills, getBillOccurrencesInMonth, getBillOccurrenceAmount, getOverride, getDailyBalances,
    createSpendingBucketForTransaction, addGoal, updateGoal, deleteGoal, closeSpendingBucket, closeSpendingBucketAndRouteRemainder, reopenSpendingBucket,
    archiveSpendingBucket, restoreArchivedSpendingBucket,
    reconcileTransaction, undoTransactionReconciliation, refreshBankData, retryBudgetLoad,
    getExtraPayment, getRemainingDebtPlanForMonth, previewDebtSnowball, applyDebtSnowballPayment, removeReviewSurplusFunding,
  } = useBudget();
  const transactionName = useMemo(() => createTransactionNameResolver(bills, incomes), [bills, incomes]);
  const bucketScope = `${user?.id ?? "demo"}:${activeHousehold?.householdId ?? "personal"}`;
  const mountedBucketScopeRef = useRef<string | null>(bucketScope);
  const bucketMutationScope = `${bucketScope}:${activeHousehold?.budgetId ?? "personal"}`;
  const bucketAccessRef = useRef({ scope: bucketMutationScope, canEdit: canEditHousehold });
  bucketAccessRef.current = { scope: bucketMutationScope, canEdit: canEditHousehold };
  const canManageCurrentBuckets = () => mountedBucketScopeRef.current === bucketScope
    && bucketAccessRef.current.scope === bucketMutationScope && bucketAccessRef.current.canEdit;
  useEffect(() => {
    mountedBucketScopeRef.current = bucketScope;
    return () => { mountedBucketScopeRef.current = null; };
  }, [bucketScope]);
  useEffect(() => {
    if (!bucketsOnly) void refreshBankData(matchingPeriod ? { savedOnly: true } : undefined);
  }, [bucketsOnly, refreshBankData, matchingPeriod?.month, matchingPeriod?.year]);
  const localDay = useLocalDay();
  const fullQueue = useMemo(
    () => bucketsOnly ? [] : matchingPeriod
      ? postedBudgetMatchingRows(transactions, matchingPeriod, matchingAccountFilter, resolveTransactionAccountRef)
      : buildReviewQueue(transactions, localDay, focusTransactionId),
    [bucketsOnly, focusTransactionId, transactions, localDay, matchingPeriod?.month, matchingPeriod?.year, matchingAccountFilter, resolveTransactionAccountRef],
  );
  const reviewCountsQueue = useMemo(() => autoMatchingTransactionIds?.size
    ? fullQueue.filter(row => !autoMatchingTransactionIds.has(row.id)) : fullQueue, [fullQueue, autoMatchingTransactionIds]);
  const [reviewAccountRef, setReviewAccountRef] = useState<ForecastAccountRef | null>(null);
  const [showOtherAccounts, setShowOtherAccounts] = useState(false);
  useEffect(() => { setReviewAccountRef(null); setShowOtherAccounts(false); }, [bucketMutationScope]);
  const [reviewFilter, setReviewFilter] = useState<"all" | "expense" | "income">(initialFilter);
  const filteredQueue = useMemo(() => prioritizeReviewTransaction(fullQueue.filter(transaction =>
    (!reviewAccountRef || resolveTransactionAccountRef(transaction) === reviewAccountRef)
    && (reviewFilter === "all" || (reviewFilter === "income" ? transaction.amount > 0 : transaction.amount < 0))
  ), focusTransactionId), [focusTransactionId, fullQueue, reviewFilter, reviewAccountRef, resolveTransactionAccountRef]);
  const queue = useMemo(() => filteredQueue.filter(row => !autoMatchingTransactionIds?.has(row.id)),
    [filteredQueue, autoMatchingTransactionIds]);
  const [saving, setSaving] = useState(false);
  const [varianceChoice, setVariance] = useState<VarianceChoice | null>(null);
  const [splitCategory, setSplitCategory] = useState<string | null>(null);
  const [unplannedChargeVisible, setUnplannedChargeVisible] = useState(false);
  const [forgottenBillVisible, setForgottenBillVisible] = useState(false);
  const [spendingBucketVisible, setSpendingBucketVisible] = useState(false);
  const [creatingBucket, setCreatingBucket] = useState(false);
  const standaloneBucketMode = bucketsOnly || creatingBucket;
  const [editingBucket, setEditingBucket] = useState<Goal | null>(null);
  const [selectedBucketId, setSelectedBucketId] = useState<string | null>(null);
  useEffect(() => {
    onBucketOverlayChange?.(Boolean(selectedBucketId));
    return () => onBucketOverlayChange?.(false);
  }, [onBucketOverlayChange, selectedBucketId]);
  const [bucketMessage, setBucketMessage] = useState<string | null>(null);
  const [showArchivedBuckets, setShowArchivedBuckets] = useState(false);
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [lastCompleted, setLastCompleted] = useState<CompletedReviewAction | null>(null);
  const [redoAction, setRedoAction] = useState<CompletedReviewAction | null>(null);
  const [surplusPrompt, setSurplusPrompt] = useState<ReviewSurplusPrompt | null>(null);
  const [surplusPaymentDate, setSurplusPaymentDate] = useState(todayIso());
  const [surplusRouteMode, setSurplusRouteMode] = useState<"next" | "date">("next");
  const [bucketClosePrompt, setBucketClosePrompt] = useState<BucketClosePrompt | null>(null);
  const [bucketPaymentDate, setBucketPaymentDate] = useState(todayIso());
  const [bucketRouteMode, setBucketRouteMode] = useState<"next" | "date">("next");
  const bucketCloseInFlightRef = useRef(false);
  const reviewInFlightRef = useRef(false);
  const [completedThisVisit, setCompletedThisVisit] = useState(0);
  const availableQueue = useMemo(() => reviewQueueAfterSkips(queue, skippedIds), [queue, skippedIds]);
  const current = availableQueue[0] ?? null;
  const targetFilterScope = `${bucketScope}:${activeHousehold?.budgetId ?? "personal"}:${viewMode}:${current?.id ?? ""}`;
  const [changeScope, setChangeScope] = useState<string | null>(null);
  const [targetSelection, setTargetSelection] = useState<MatchTargetSelection>(null);
  const targetKind = selectedMatchTargetKind(targetSelection, targetFilterScope);
  const [bucketManagerSelection, setBucketManagerSelection] = useState<{ scope: string; expanded: boolean } | null>(null);
  const bucketManagerExpanded = bucketsOnly || (bucketManagerSelection?.scope === targetFilterScope ? bucketManagerSelection.expanded : !current);
  useEffect(() => {
    setTargetSelection(null);
    setChangeScope(null);
    setShowOtherAccounts(false);
    setBucketManagerSelection(null);
  }, [targetFilterScope]);
  useEffect(() => {
    setCreatingBucket(false);
    setEditingBucket(null);
    setSelectedBucketId(null);
    setBucketClosePrompt(null);
    setSpendingBucketVisible(false);
    setShowArchivedBuckets(false);
  }, [bucketMutationScope, canEditHousehold, viewMode]);
  const forgottenBillDefaults = useMemo<AddBillInitialValues | undefined>(() => {
    if (!current) return undefined;
    const defaults = buildForgottenBillDefaults(current);
    return { ...defaults, fundingAccountRef: resolveTransactionAccountRef(current), category: categories.includes(defaults.category) ? defaults.category : "Other" };
  }, [categories, current, resolveTransactionAccountRef]);
  const initialTotal = useRef(0);
  useEffect(() => {
    initialTotal.current = Math.max(initialTotal.current, queue.length + completedThisVisit);
  }, [completedThisVisit, queue.length]);

  const targetAccount = (target: ReviewTarget): { ref: ForecastAccountRef | null; assigned: boolean } => {
    if (target.type === "manual") {
      const transaction = transactions.find(row => row.id === target.id);
      return { ref: transaction ? resolveTransactionAccountRef(transaction) : null, assigned: Boolean(transaction?.forecast_account_ref || transaction?.account_id) };
    }
    let raw: string | null | undefined;
    if (target.type === "bill") raw = bills.find(row => row.id === target.id)?.funding_account_ref;
    else if (target.type === "income") raw = incomes.find(row => row.id === target.id)?.deposit_account_ref;
    else if (target.type === "goal") raw = goals.find(row => row.id === target.id)?.funding_account_ref;
    else if (target.type === "decision") raw = decisions.find(row => row.id === target.id)?.funding_account_ref;
    else if (target.type === "snowball") {
      const payment = extraPayments.find(row => row.allocations.some(allocation => allocation.billId === target.id)
        && (row.payment_date ?? `${row.year}-${String(row.month + 1).padStart(2,"0")}-01`) === target.occurrenceDate);
      raw = payment?.funding_account_ref;
    }
    return { ref: resolveForecastAccountReference(raw, forecastAccounts), assigned: Boolean(raw) };
  };
  const reviewBuckets = useMemo(
    () => reviewBucketTargets(current, goals, pendingPlanMatches, pendingBankTransactions, transactions),
    [current, goals, pendingPlanMatches, pendingBankTransactions, transactions],
  );
  const linked = useMemo(() => current ? postedPendingApproval(current, pendingPlanMatches, forecastAccounts) : undefined,
    [current, pendingPlanMatches, forecastAccounts]);
  const approvalScope = JSON.stringify([targetFilterScope, current?.amount, current?.date, current?.plaid_transaction_id,
    current?.plaid_account_id, linked?.id, linked?.updated_at, linked?.target_type, linked?.target_id, linked?.occurrence_date]);
  const incomeScope = current && current.amount > 0
    ? JSON.stringify([approvalScope, reviewAccountRef, reviewFilter, matchingAccountFilter, matchingPeriod?.month, matchingPeriod?.year])
    : null;
  const [nextMonthScope, setNextMonthScope] = useState<string | null>(null);
  const nextMonth = incomeScope !== null && nextMonthScope === incomeScope;
  const [earlyChoice, setEarlyChoice] = useState<EarlyIncomeChoice | null>(null);
  useEffect(() => { setNextMonthScope(null); }, [incomeScope]);
  const changingMatch = Boolean(linked && changeScope === approvalScope);
  const assigned = changingMatch || (linked?.target_type === "bucket" && linked.id !== reviewBuckets.assignment?.id)
    ? undefined : linked;
  const targets = useMemo(() => {
    if (!current) return [];
    const [year, monthNumber] = current.date.split("-").map(Number);
    const month = monthNumber - 1;
    const candidates: ReviewTarget[] = [];
    const billMatches = matchedOccurrenceAllocations(transactions, "bill");
    const incomeMatches = matchedIncomeOccurrenceAllocations(transactions, incomes);
    const snowballMatches = matchedOccurrenceAllocations(transactions, "extra_principal", "snowball");
    if (current.amount < 0) {
      const snowballTargets = new Map<string, ReviewTarget>();
      adjacentBillMatchCandidates(
        current.date,
        getMonthlyBills,
        getBillOccurrencesInMonth,
        getBillOccurrenceAmount,
        (bill, date) => billMatches.get(occurrenceKey(bill.id, date)),
        assigned,
        getOverride,
      ).forEach((candidate) => {
        candidate.occurrenceDates
          .filter((occurrenceDate) => dateOnlyDistanceDays(occurrenceDate, current.date) <= 14
            || (assigned && matchesPendingTarget(assigned, { type: "bill", id: candidate.billId, occurrenceDate })))
          .forEach((occurrenceDate) => {
            const [occurrenceYear, occurrenceMonthNumber] = occurrenceDate
              .split("-")
              .map(Number);
            const occurrenceMonth = occurrenceMonthNumber - 1;
            const bill = getMonthlyBills(occurrenceMonth, occurrenceYear).find(
              (item) => item.id === candidate.billId,
            );
            if (!bill) return;
            const plannedAmount = getBillOccurrenceAmount(bill, occurrenceDate);
            const previous = billMatches.get(
              occurrenceKey(bill.id, occurrenceDate),
            );
            const override = getOverride?.(bill.id, occurrenceMonth, occurrenceYear);
            const remaining = resolveBillOccurrencePayment({
              occurrenceDate, scheduledAmount: plannedAmount, frequency: bill.frequency, match: previous,
              monthlyPaidAmount: override?.paid_amount, monthlyPaidDate: override?.paid_date,
            }).remainingAmount;
            if (remaining <= 0.005) return;
            candidates.push({
              type: "bill",
              id: bill.id,
              name: bill.name,
              category: bill.category || "Other",
              plannedAmount: remaining,
              occurrenceDate,
              isDebt: bill.is_debt,
            });
          });
      });
      extraPayments
        .filter(payment => payment.month === month && payment.year === year)
        .forEach(payment => {
          const occurrenceDate = payment.payment_date ?? `${year}-${String(month + 1).padStart(2, "0")}-01`;
          payment.allocations.forEach(allocation => {
            const previous = snowballMatches.get(occurrenceKey(allocation.billId, occurrenceDate));
            const remaining = !previous
              ? Math.max(0, allocation.payment)
              : previous.settlement === "partial"
                ? Math.max(0, Number(previous.plannedAmount ?? allocation.payment) - Number(previous.amount || 0))
                : 0;
            if (remaining <= 0.005) return;
            snowballTargets.set(occurrenceKey(allocation.billId, occurrenceDate), {
              type: "snowball",
              id: allocation.billId,
              name: `${allocation.billName} snowball`,
              category: "Debt",
              plannedAmount: remaining,
              occurrenceDate,
              isDebt: true,
            });
          });
        });
      scheduledSnowballReviewTargets(
        transactions,
        `${year}-${String(month + 1).padStart(2, "0")}`,
        snowballMatches,
      ).forEach(target => {
        snowballTargets.set(occurrenceKey(target.id, target.occurrenceDate), target);
      });
      candidates.push(...snowballTargets.values());
      // Only the verified payer and replacement may carry a manual entry across months.
      const manualLinks = assigned?.target_type === "manual" ? [assigned] : [];
      const manualTransactionById = new Map(transactions.map(transaction => [transaction.id, transaction]));
      manualActivityMatchCandidates(transactions, current.date, current.id, bills, true, manualLinks)
        .forEach(target => {
          const transaction = manualTransactionById.get(target.billId);
          candidates.push({
            type: "manual",
            id: target.billId,
            name: target.name,
            category: target.category,
            plannedAmount: target.plannedAmount,
            occurrenceDate: target.occurrenceDates[0],
            isDebt: Boolean(transaction?.debt_applied_bill_id || transaction?.linked_bill_id),
          });
        });
      candidates.push(...reviewBuckets.options);
      decisions.filter(decision => decision.status === "planned" || decision.status === "calendar")
        .forEach(decision => {
          const occurrenceDate = decision.calendar_date || (typeof decision.scenario?.date === "string" ? decision.scenario.date : "");
          const plannedAmount = Math.max(0, Math.abs(Number(decision.scenario?.amount) || 0) - Math.abs(Number(decision.actual_amount) || 0));
          if (!occurrenceDate.startsWith(`${year}-${String(month + 1).padStart(2, "0")}`) || plannedAmount <= 0) return;
          candidates.push({ type: "decision", id: decision.id, name: decision.name, category: "Calendar plan", plannedAmount, occurrenceDate: occurrenceDate.slice(0, 10) });
        });
    } else {
      candidates.push(...incomeReviewTargets(incomes, current.date, incomeMatches, nextMonth ? "next" : "nearby", current.amount));
    }
    const source = resolveTransactionAccountRef(current);
    const eligibleCandidates = candidates.filter(target => {
      const account = targetAccount(target);
      return !(account.assigned && !account.ref) && accountMatchEligibility(source, account.ref, showOtherAccounts);
    });
    const learnedRanking = applyMatchMemory(current, rankReviewTargets(current, eligibleCandidates), transactions);
    const savedBillId = subscriptionLinkKeys(current)
      .map(key => subscriptionBillLinks[key])
      .find(Boolean);
    const linkedRanking = prioritizeSavedBillTarget(learnedRanking, savedBillId);
    return assigned ? prioritizePendingPlanTarget(linkedRanking, current.id, [assigned]) : linkedRanking;
  }, [assigned, bills, current, decisions, extraPayments, getBillOccurrenceAmount, getBillOccurrencesInMonth, getMonthlyBills, getOverride, goals, incomes, nextMonth, reviewBuckets, subscriptionBillLinks, transactions, forecastAccounts, resolveTransactionAccountRef, showOtherAccounts]);
  const groupedTargets = useMemo(() => groupReviewTargets(targets), [targets]);
  const filteredTargets = useMemo(() => reviewTargetsForKind(targets, targetKind), [targets, targetKind]);
  const suggestion = targets[0];
  const assignedTargets = assigned ? targets.filter(target => matchesPendingTarget(assigned, target)
    && (target.type !== "manual" || Math.abs(target.plannedAmount - assigned.planned_amount) < 0.005)) : [];
  const assignedTarget = assignedTargets.length === 1 ? assignedTargets[0] : undefined;
  const assignedBucket = assigned?.target_type === "bucket" ? assigned : undefined;
  const assignedSummary = assignedBucket ? reviewBuckets.amounts.get(assignedBucket.target_id) : undefined;
  const assignedGoal = assignedBucket ? goals.find(goal => goal.id === assignedBucket.target_id) : undefined;
  const assignedOverage = assignedSummary && current ? Math.abs(current.amount) - assignedSummary.available : 0;
  const assignedDebt = assigned?.target_type === "bill" && (assignedTarget?.isDebt ?? bills.find(bill => bill.id === assigned.target_id)?.is_debt);
  const approvalNote = () => {
    if (!assignedTarget) {
      if (!assignedBucket) return "This match is unavailable. Check the account and payment date or choose another entry.";
      if (assignedSummary && assignedSummary.held > 0 && assignedOverage > 0.005) {
        return `Other charges are reserved here. Only ${money(assignedSummary.available)} is available. Adjust the budget or choose another match.`;
      }
      if (assignedSummary && assignedGoal?.funding_account_ref && !showOtherAccounts
        && resolveForecastAccountReference(assignedGoal.funding_account_ref, forecastAccounts)) {
        return "This bucket belongs to another account. Turn on Include plans from other accounts to review it.";
      }
      return "This bucket is unavailable. Check your accounts and bucket budget or choose another match.";
    }
    if (assignedSummary && current) {
      return assignedOverage > 0.005
        ? `${money(assignedOverage)} over the bucket budget. Review the difference before matching.`
        : `${money(assignedSummary.available - Math.abs(current.amount))} available after this charge.`;
    }
    if (assignedTarget.type === "manual") {
      return `Replaces the ${money(assignedTarget.plannedAmount)} entry so it counts once.`;
    }
    if (assignedTarget.amountDifference > 0.005) {
      return `Planned ${money(assignedTarget.plannedAmount)}. Choose how to handle the difference next.`;
    }
  };

  // A refresh can replace the charge or settle the installment while the variance sheet is open.
  const reviewScope = JSON.stringify([approvalScope, changingMatch, showOtherAccounts, canEditHousehold, startupCoreReady, accountForecastReady, incomeScope, nextMonth]);
  const replacementEntries = (target: RankedReviewTarget) => {
    const account = current && resolveTransactionAccountRef(current);
    if (!current || !account) return [];
    return earlyIncomeReplacements(transactions, current, target)
      .filter(entry => resolveTransactionAccountRef(entry) === account);
  };
  // A refresh must never turn a replacement into a second paycheck, or offer a stale entry.
  const earlyPrompt = useMemo(() => {
    if (!earlyChoice || earlyChoice.scope !== reviewScope || !targets.some(row => sameReviewTarget(row, earlyChoice.target))) return null;
    const entries = replacementEntries(earlyChoice.target);
    return entries.length === earlyChoice.entries.length && entries.every((entry, index) => {
      const previous = earlyChoice.entries[index];
      return entry.id === previous.id && entry.date === previous.date && entry.amount === previous.amount && entry.note === previous.note;
    }) ? earlyChoice : null;
  }, [earlyChoice, reviewScope, targets, current, transactions, resolveTransactionAccountRef]);
  useEffect(() => { if (earlyChoice && !earlyPrompt) setEarlyChoice(null); }, [earlyChoice, earlyPrompt]);
  const liveReview = useRef({ scope: reviewScope, targets, earlyPrompt });
  liveReview.current = { scope: reviewScope, targets, earlyPrompt };
  const targetStillOpen = (target: RankedReviewTarget) => liveReview.current.scope === reviewScope
    && liveReview.current.targets.some(row => sameReviewTarget(row, target));
  const variance = varianceChoice?.scope === reviewScope && targets.some(row => sameReviewTarget(row, varianceChoice.target))
    ? varianceChoice : null;
  useEffect(() => {
    if (varianceChoice && !variance) {
      setVariance(null);
      setSplitCategory(null);
    }
  }, [varianceChoice, variance]);
  const varianceBucket = variance?.target.type === "goal" ? reviewBuckets.amounts.get(variance.target.id) : undefined;
  const otherHeld = varianceBucket?.held ?? 0;
  const spendingBuckets = useMemo(() => goals
    .filter(goal => goal.goal_type === "planned_expense" && !goal.archived_at)
    .sort((left, right) => Number(Boolean(left.closed_at)) - Number(Boolean(right.closed_at))
      || left.target_date.localeCompare(right.target_date)
      || left.name.localeCompare(right.name)), [goals]);
  const archivedBuckets = useMemo(() => goals
    .filter(goal => goal.goal_type === "planned_expense" && Boolean(goal.archived_at))
    .sort((left, right) => (right.archived_at ?? "").localeCompare(left.archived_at ?? "")), [goals]);
  const routedBucketIds = useMemo(() => new Set(extraPayments.flatMap(payment =>
    (payment.sources ?? [])
      .filter(source => source.type === "bucket_remainder" && Boolean(source.bucketId))
      .map(source => source.bucketId as string)
  )), [extraPayments]);

  const surplusSnowballOffer = useMemo(() => {
    if (!surplusPrompt || !settings.debtPayoffEnabled) return null;
    const [year, monthNumber] = surplusPrompt.transaction.date.split("-").map(Number);
    const month = monthNumber - 1;
    const surplus = Math.max(0, surplusPrompt.target.plannedAmount - Math.abs(surplusPrompt.transaction.amount));
    const existing = getExtraPayment(month, year);
    const previousSource = existing?.sources?.find(source => source.type === "bill_surplus" && source.reviewTransactionId === surplusPrompt.transaction.id)?.amount ?? 0;
    const total = Math.max(0, (existing?.amount ?? 0) - previousSource + surplus);
    const targetPreview = previewDebtSnowball(month, year, total, surplus - previousSource);
    const targetDebtId = snowballTargetDebtId(targetPreview);
    const nextPayment = nextPlannedDebtPayment(
      getRemainingDebtPlanForMonth(month, year)?.allocations ?? [],
      targetDebtId,
      surplusPrompt.transaction.date,
    );
    const selectedPaymentDate = surplusRouteMode === "next" ? nextPayment?.date ?? "" : surplusPaymentDate;
    const dateValid = isValidDateInMonth(selectedPaymentDate, month, year);
    const preview = previewDebtSnowball(month, year, total, surplus - previousSource, dateValid ? selectedPaymentDate : undefined);
    const safetyDate = lowestForecastDate(getDailyBalances, month, year, settings.forecast_horizon_months);
    const snowballReason = dateValid && preview.selectedExtra + 0.005 < total
      ? `Flo says this money is safer kept available. Sending the full ${money(surplus)} to Snowball would take your forecast below the ${money(settings.safety_floor)} safety floor on ${formatForecastDateLabel(safetyDate)}. I'm protecting that date so upcoming bills and your cash cushion stay covered.`
      : !dateValid
        ? `Flo can't place this on a dated Snowball payment yet. I'm keeping ${money(surplus)} available to protect your ${money(settings.safety_floor)} safety floor on ${formatForecastDateLabel(safetyDate)}.`
        : undefined;
    return {
      month,
      year,
      surplus,
      preview,
      targetDebt: preview.months[0]?.targetName ?? preview.allocations[0]?.billName,
      dateValid,
      nextPayment,
      paymentDate: selectedPaymentDate,
      safe: dateValid && preview.selectedExtra + 0.005 >= total,
      snowballReason,
    };
  }, [getDailyBalances, getExtraPayment, getRemainingDebtPlanForMonth, previewDebtSnowball, settings.debtPayoffEnabled, settings.forecast_horizon_months, settings.safety_floor, surplusPaymentDate, surplusPrompt, surplusRouteMode]);

  const bucketSnowballOffer = useMemo(() => {
    if (!bucketClosePrompt || !settings.debtPayoffEnabled) return null;
    const summary = spendingBucketSummary(bucketClosePrompt.goal);
    const remainder = summary.closed ? summary.released : summary.remaining;
    if (remainder <= 0.005) return null;
    const effectiveDate = bucketEffectiveRouteDate(localDay, bucketClosePrompt.goal.target_date);
    const [year, monthNumber] = effectiveDate.split("-").map(Number);
    const month = monthNumber - 1;
    const existing = getExtraPayment(month, year);
    const sources = replaceBucketRemainderFundingSource(existing?.sources, existing?.amount ?? 0, {
      type: "bucket_remainder",
      amount: remainder,
      bucketId: bucketClosePrompt.goal.id,
      bucketName: bucketClosePrompt.goal.name,
      availableDate: effectiveDate,
    });
    const total = Math.round(sources.reduce((sum, source) => sum + Math.max(0, source.amount), 0) * 100) / 100;
    const targetPreview = previewDebtSnowball(month, year, total, remainder, effectiveDate, existing?.id);
    const targetDebtId = snowballTargetDebtId(targetPreview);
    const nextPayment = nextPlannedDebtPayment(
      getRemainingDebtPlanForMonth(month, year)?.allocations ?? [],
      targetDebtId,
      effectiveDate,
    );
    const selectedPaymentDate = bucketRouteMode === "next" ? nextPayment?.date ?? "" : bucketPaymentDate;
    const dateValid = isValidDateInMonth(selectedPaymentDate, month, year) && selectedPaymentDate >= effectiveDate;
    const preview = previewDebtSnowball(month, year, total, remainder, dateValid ? selectedPaymentDate : undefined, existing?.id);
    const safetyDate = lowestForecastDate(getDailyBalances, month, year, settings.forecast_horizon_months);
    const snowballReason = dateValid && preview.selectedExtra + 0.005 < total
      ? `Flo says this money is safer kept available. Sending the full ${money(remainder)} to Snowball would take your forecast below the ${money(settings.safety_floor)} safety floor on ${formatForecastDateLabel(safetyDate)}. I'm protecting that date so upcoming bills and your cash cushion stay covered.`
      : !dateValid
        ? `Flo can't place this on a dated Snowball payment yet. I'm keeping ${money(remainder)} available to protect your ${money(settings.safety_floor)} safety floor on ${formatForecastDateLabel(safetyDate)}.`
        : undefined;
    return {
      month,
      year,
      remainder,
      effectiveDate,
      existingPaymentId: existing?.id,
      sources,
      preview,
      targetDebt: preview.months[0]?.targetName ?? preview.allocations[0]?.billName,
      dateValid,
      nextPayment,
      paymentDate: selectedPaymentDate,
      safe: dateValid && preview.selectedExtra + 0.005 >= total,
      snowballReason,
    };
  }, [bucketClosePrompt, bucketPaymentDate, bucketRouteMode, getDailyBalances, getExtraPayment, getRemainingDebtPlanForMonth, previewDebtSnowball, settings.debtPayoffEnabled, settings.forecast_horizon_months, settings.safety_floor, localDay]);

  const closeBucketKeepAvailable = async (prompt: BucketClosePrompt) => {
    if (saving || bucketCloseInFlightRef.current || !canManageCurrentBuckets()) return false;
    bucketCloseInFlightRef.current = true;
    setSaving(true);
    setBucketMessage(null);
    try {
      const result = await closeSpendingBucket(prompt.goal.id);
      setBucketClosePrompt(null);
      if (prompt.fromReview) {
        setLastCompleted(null);
        setRedoAction(null);
      }
      setBucketMessage(`${prompt.goal.name} closed · ${money(result.released)} kept available`);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return true;
    } catch (error) {
      privacyFormError("Couldn’t close bucket", error instanceof Error ? error.message : "Please try again.");
      return false;
    } finally {
      bucketCloseInFlightRef.current = false;
      setSaving(false);
    }
  };

  const openBucketCloseChoices = (goal: Goal, fromReview = false) => {
    if (saving || bucketCloseInFlightRef.current || !canEditHousehold || goal.closed_at || goal.archived_at) return;
    if ((fromReview ? reviewBuckets.otherHolds : reviewBuckets.allHolds).has(goal.id)) {
      privacyAlert("Bucket still in use", "Review or unassign the other charges in this bucket before closing it.");
      return;
    }
    const { spent } = spendingBucketSummary(goal);
    const released = Math.max(0, Number(goal.target_amount) - spent);
    if (released > 0.005) {
      const effectiveDate = bucketEffectiveRouteDate(todayIso(), goal.target_date);
      const [year, monthNumber] = effectiveDate.split("-").map(Number);
      const month = monthNumber - 1;
      const existing = getExtraPayment(month, year);
      const targetPreview = previewDebtSnowball(month, year, (existing?.amount ?? 0) + released, released, effectiveDate, existing?.id);
      const nextPayment = nextPlannedDebtPayment(
        getRemainingDebtPlanForMonth(month, year)?.allocations ?? [],
        snowballTargetDebtId(targetPreview),
        effectiveDate,
      );
      setBucketPaymentDate(effectiveDate);
      setBucketRouteMode(nextPayment ? "next" : "date");
      setBucketClosePrompt({ goal, fromReview });
      return;
    }
    confirmAction({
      title: `Close ${goal.name}?`,
      message: `${money(spent)} was matched from ${money(goal.target_amount)} planned. There is no money left to release.`,
      confirmText: "Close bucket",
      onConfirm: () => closeBucketKeepAvailable({ goal, fromReview }),
    });
  };

  const openBucketCloseChoicesRef = useRef(openBucketCloseChoices);
  openBucketCloseChoicesRef.current = openBucketCloseChoices;
  useEffect(() => {
    const scope = `${user?.id ?? "demo"}:${activeHousehold?.householdId ?? "personal"}`;
    const request = `${scope}:${closeBucketId}:${closeBucketRequest}`;
    if (saving || bucketCloseInFlightRef.current || !closeBucketRequest || handledCloseRequestRef.current === request) return;
    const goal = requestedBucketCloseGoal({ bucketId: closeBucketId, requestedScope: closeBucketScope, currentScope: scope, ready: startupCoreReady, canEdit: canEditHousehold, goals });
    if (!goal) return;
    handledCloseRequestRef.current = request;
    openBucketCloseChoicesRef.current(goal);
    onCloseBucketRequestHandled?.(goal.id, scope, closeBucketRequest);
  }, [activeHousehold?.householdId, canEditHousehold, closeBucketId, closeBucketRequest, closeBucketScope, goals, onCloseBucketRequestHandled, saving, startupCoreReady, user?.id]);

  const routeBucketRemainderToPayoff = async () => {
    if (!canManageCurrentBuckets() || !bucketClosePrompt || !bucketSnowballOffer?.safe || !bucketSnowballOffer.preview.allocations.length || saving || bucketCloseInFlightRef.current) return;
    bucketCloseInFlightRef.current = true;
    setSaving(true);
    setBucketMessage(null);
    try {
      const summary = spendingBucketSummary(bucketClosePrompt.goal);
      await closeSpendingBucketAndRouteRemainder({
        bucketId: bucketClosePrompt.goal.id,
        expectedSpent: summary.spent,
        expectedRemainder: bucketSnowballOffer.remainder,
        preview: bucketSnowballOffer.preview,
        sources: bucketSnowballOffer.sources,
        existingPaymentId: bucketSnowballOffer.existingPaymentId,
      });
      if (bucketClosePrompt.fromReview) {
        setLastCompleted(null);
        setRedoAction(null);
      }
      setBucketMessage(`${bucketClosePrompt.goal.name} closed · ${money(bucketSnowballOffer.remainder)} sent to ${bucketSnowballOffer.targetDebt}`);
      setBucketClosePrompt(null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      privacyAlert("Couldn’t route bucket remainder", error instanceof Error ? error.message : "Please try again.");
    } finally {
      bucketCloseInFlightRef.current = false;
      setSaving(false);
    }
  };

  const reopenBucket = async (goal: Goal) => {
    if (saving || !canManageCurrentBuckets()) return;
    setSaving(true);
    setBucketMessage(null);
    try {
      const routedPayment = extraPayments.find(payment => payment.sources?.some(source => source.type === "bucket_remainder" && source.bucketId === goal.id));
      const remainingSources = removeBucketRemainderFundingSource(routedPayment?.sources, goal.id);
      const remainingAmount = Math.round(remainingSources.reduce((sum, source) => sum + Math.max(0, source.amount), 0) * 100) / 100;
      const remainingPreview = routedPayment && remainingAmount > 0
        ? previewDebtSnowball(routedPayment.month, routedPayment.year, remainingAmount, 0, routedPayment.payment_date, routedPayment.id)
        : null;
      if (remainingAmount > 0 && (!remainingPreview?.allocations.length || remainingPreview.selectedExtra + 0.005 < remainingAmount)) {
        throw new Error("The remaining Snowball plan could not be recalculated safely. Keep this bucket closed for now.");
      }
      await reopenSpendingBucket(goal.id, remainingPreview?.allocations);
      setBucketMessage(`${goal.name} reopened`);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (error) {
      privacyFormError("Couldn’t reopen bucket", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const archiveBucket = (goal: Goal) => {
    if (!goal.closed_at || saving || !canManageCurrentBuckets()) return;
    confirmAction({
      title: `Archive ${goal.name}?`,
      message: "This removes the completed bucket from your active list. Its matched transactions and history stay saved.",
      confirmText: "Archive bucket",
      onConfirm: async () => {
        if (!canManageCurrentBuckets()) return;
        setSaving(true);
        setBucketMessage(null);
        try {
          await archiveSpendingBucket(goal.id);
          setBucketMessage(`${goal.name} archived`);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (error) {
          privacyFormError("Couldn’t archive bucket", error instanceof Error ? error.message : "Please try again.");
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const restoreBucket = async (goal: Goal) => {
    if (saving || !canManageCurrentBuckets()) return;
    setSaving(true);
    setBucketMessage(null);
    try {
      await restoreArchivedSpendingBucket(goal.id);
      setBucketMessage(`${goal.name} restored to completed buckets`);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (error) {
      privacyFormError("Couldn’t restore bucket", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const deleteBucket = (goal: Goal) => {
    if (saving || !canManageCurrentBuckets()) return;
    confirmAction({
      title: `Delete ${goal.name}?`,
      message: "This removes the bucket from Monthly and your plan. Matched bank transactions stay in Activity.",
      confirmText: "Delete bucket",
      destructive: true,
      onConfirm: async () => {
        if (!canManageCurrentBuckets()) return;
        setSaving(true);
        setBucketMessage(null);
        try {
          await deleteGoal(goal.id);
          setBucketMessage(`${goal.name} deleted`);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (error) {
          privacyFormError("Couldn’t delete bucket", error instanceof Error ? error.message : "Please try again.");
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const completeReview = async (input: ReconcileTransactionInput, notice?: string) => {
    if (!current || saving || reviewInFlightRef.current || !canManageCurrentBuckets() || !startupCoreReady) throw new Error("This transaction is no longer available for review.");
    reviewInFlightRef.current = true;
    const reviewed = current;
    setSaving(true);
    try {
      await reconcileTransaction(input);
      const action = { input, label: notice || transactionName(reviewed) };
      setLastCompleted(action);
      setRedoAction(null);
      setCompletedThisVisit(value => value + 1);
      setEarlyChoice(null);
      setVariance(null);
      setSplitCategory(null);
      setUnplannedChargeVisible(false);
      setForgottenBillVisible(false);
      setSpendingBucketVisible(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return action;
    } finally {
      reviewInFlightRef.current = false;
      setSaving(false);
    }
  };

  const finish = async (input: ReconcileTransactionInput, notice?: string) => {
    try {
      await completeReview(input, notice);
      return true;
    } catch (error) {
      privacyAlert("Couldn’t finish this review", error instanceof Error ? error.message : "Please try again.");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return false;
    }
  };

  const createBucketAndAddTransaction = async (data: Omit<Goal, "id" | "created_at">) => {
    if (!current || saving || reviewInFlightRef.current) throw new Error("This transaction is no longer available for review.");
    reviewInFlightRef.current = true;
    const reviewed = current;
    setSaving(true);
    try {
      const result = await createSpendingBucketForTransaction({
        transactionId: reviewed.id,
        name: data.name,
        targetAmount: data.target_amount,
        targetDate: data.target_date,
      });
      setLastCompleted(null);
      setRedoAction(null);
      setCompletedThisVisit(value => value + 1);
      setVariance(null);
      setSplitCategory(null);
      setSpendingBucketVisible(false);
      setBucketMessage(result.remainingAmount > 0.005
        ? `${data.name} created · ${money(result.remainingAmount)} left for future purchases`
        : `${data.name} created and transaction added`);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } finally {
      reviewInFlightRef.current = false;
      setSaving(false);
    }
  };

  const saveForgottenBill = async (data: Omit<Bill, "id" | "created_at"> | Bill) => {
    if (!current || saving || reviewInFlightRef.current) {
      throw new Error("This bank charge is no longer available.");
    }
    const reviewed = current;
    const billData = data as Omit<Bill, "id" | "created_at">;
    reviewInFlightRef.current = true;
    setSaving(true);
    try {
      assertFinancialMutationOnline();
      const result = await createForgottenBillAndReconcile(
        reviewed.id,
        billData,
      );
      const billId = result.billId;
      const input: ReconcileTransactionInput = {
        transactionId: reviewed.id,
        resolution: "bill",
        targetId: billId,
        occurrenceDate: reviewed.date,
        plannedAmount: billData.amount,
        settlement: forgottenBillSettlement(reviewed.amount, billData.amount),
      };
      await retryBudgetLoad();
      setLastCompleted({
        input,
        label: `${billData.name} added as a bill and paid`,
      });
      setRedoAction(null);
      setCompletedThisVisit((value) => value + 1);
      setVariance(null);
      setSplitCategory(null);
      setUnplannedChargeVisible(false);
      setForgottenBillVisible(false);
      setSpendingBucketVisible(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } finally {
      reviewInFlightRef.current = false;
      setSaving(false);
    }
  };

  const resolveTarget = async (
    target: RankedReviewTarget,
    settlement: ReconcileTransactionInput["settlement"],
    extraCategory?: string,
    earlyIncome?: ReconcileTransactionInput["earlyIncome"],
  ) => {
    if (!current) return;
    const actual = Math.abs(current.amount);
    const difference = Math.abs(actual - target.plannedAmount);
    const isBucket = target.type === "goal" || target.type === "decision";
    const label = target.type === "income" ? `${target.name} received`
      : target.type === "snowball" ? `${target.name} paid`
      : isBucket ? `${target.name} bucket updated`
      : `${target.name} paid`;
    const bucket = target.type === "goal" ? reviewBuckets.amounts.get(target.id) : undefined;
    if (!targetStillOpen(target) || (target.type === "goal" && !bucket)) {
      setVariance(null);
      setSplitCategory(null);
      privacyAlert("Payment or plan changed", "Review the latest amounts before matching.");
      return false;
    }
    const notice = target.type === "manual"
      ? `${target.name} replaced with the posted ${money(actual)} charge`
      : bucket
      ? `${target.name} updated · ${money(Math.max(0, bucket.available - actual))} available`
      : isBucket
      ? settlement === "partial"
        ? `${target.name} bucket updated · ${money(difference)} still set aside`
        : difference > 0.005 && actual < target.plannedAmount
          ? `${target.name} bucket closed · ${money(difference)} released`
          : `${target.name} bucket closed`
      : difference > 0.005
        ? `${label} · ${money(difference)} ${actual > target.plannedAmount ? "over" : "left"}`
        : label;
    return finish({
      transactionId: current.id,
      resolution: target.type,
      targetId: target.id,
      occurrenceDate: target.type === "manual" ? current.date : target.occurrenceDate,
      plannedAmount: target.plannedAmount,
      settlement,
      extraCategory,
      ...(earlyIncome ? { earlyIncome } : {}),
    }, notice);
  };

  const confirmEarlyIncome = (entry?: Transaction) => {
    if (!current || !earlyPrompt || liveReview.current.earlyPrompt !== earlyPrompt || saving || reviewInFlightRef.current
      || !accountForecastReady || !targetStillOpen(earlyPrompt.target) || (entry && !earlyPrompt.entries.includes(entry))) return;
    const { target } = earlyPrompt;
    void resolveTarget(target, "exact", undefined, {
      bankDate: current.date,
      incomeName: target.name,
      skipped: Boolean(target.skippedPayday),
      ...(entry ? { manualId: entry.id, manualDate: entry.date } : {}),
    });
  };

  const closeBucketAfterPartialMatch = async () => {
    if (!variance || variance.direction !== "lower" || variance.target.type !== "goal" || saving) return;
    const choice = variance;
    const goal = goals.find(item => item.id === choice.target.id);
    if (!goal) {
      privacyFormError("Couldn’t close bucket", "This spending bucket is no longer available.");
      return;
    }
    const completed = await resolveTarget(choice.target, "partial");
    if (!completed) return;
    const settledGoal: Goal = {
      ...goal,
      current_amount: Math.min(goal.target_amount, Math.max(0, goal.current_amount) + Math.abs(choice.transaction.amount)),
    };
    openBucketCloseChoices(settledGoal, true);
  };

  const chooseTarget = (target: RankedReviewTarget) => {
    if (!current || saving || reviewInFlightRef.current || !canManageCurrentBuckets() || !startupCoreReady
      || !accountForecastReady || !targetStillOpen(target)) return;
    const actual = Math.abs(current.amount);
    // A manual replacement retires the original entry. It cannot be split or left partially open.
    if (target.type === "manual") {
      void resolveTarget(target, Math.abs(actual - target.plannedAmount) < 0.005 ? "exact" : "full");
      return;
    }
    if (target.type === "goal" && assignedBucket?.target_id === target.id && actual < target.plannedAmount - 0.005) {
      void resolveTarget(target, "partial");
      return;
    }
    if (Math.abs(actual - target.plannedAmount) < 0.005) {
      if (target.type === "income") {
        if (liveReview.current.earlyPrompt || liveReview.current.targets !== targets) return;
        const entries = replacementEntries(target);
        if (target.skippedPayday || entries.length) {
          setEarlyChoice({ scope: reviewScope, target, entries });
          return;
        }
      }
      void resolveTarget(target, "exact");
      return;
    }
    setVariance({ scope: reviewScope, transaction: current, target, direction: actual < target.plannedAmount ? "lower" : "higher" });
    setSplitCategory(null);
  };

  const applyRoutedSurplus = async (routed: RoutedSurplus) => {
    const existing = getExtraPayment(routed.month, routed.year);
    const previousSource = existing?.sources?.find(source => source.reviewTransactionId === routed.transactionId)?.amount ?? 0;
    const otherSources = (existing?.sources ?? (existing ? [{ type: "manual" as const, amount: existing.amount }] : []))
      .filter(source => source.reviewTransactionId !== routed.transactionId);
    const sources = [...otherSources, {
      type: "bill_surplus" as const,
      amount: routed.amount,
      billId: routed.billId,
      billName: routed.billName,
      reviewTransactionId: routed.transactionId,
    }].filter(source => source.amount > 0.005);
    const total = Math.max(0, (existing?.amount ?? 0) - previousSource + routed.amount);
    const preview = previewDebtSnowball(routed.month, routed.year, total, routed.amount - previousSource, routed.paymentDate);
    if (!preview.allocations.length || preview.selectedExtra + 0.005 < total) {
      throw new Error("That leftover is no longer safe to add to the payoff plan.");
    }
    await applyDebtSnowballPayment(preview, sources);
  };

  const undoLast = async () => {
    if (!lastCompleted || saving) return;
    const action = lastCompleted;
    setSaving(true);
    try {
      if (action.routedSurplus) await removeReviewSurplusFunding(action.input.transactionId);
      await undoTransactionReconciliation(action.input.transactionId);
      setLastCompleted(null);
      setRedoAction(action);
      setCompletedThisVisit(value => Math.max(0, value - 1));
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (error) {
      privacyAlert("Couldn’t undo review", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const redoLast = async () => {
    if (!redoAction || saving) return;
    const action = redoAction;
    setSaving(true);
    try {
      await reconcileTransaction(action.input);
      try {
        if (action.routedSurplus) await applyRoutedSurplus(action.routedSurplus);
      } catch (error) {
        await undoTransactionReconciliation(action.input.transactionId);
        throw error;
      }
      setLastCompleted(action);
      setRedoAction(null);
      setCompletedThisVisit(value => value + 1);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      privacyAlert("Couldn’t redo review", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const confirmLowerFullPayment = async () => {
    if (!variance || variance.direction !== "lower" || saving) return;
    const choice = variance;
    const completed = await resolveTarget(choice.target, "full");
    if (!completed || choice.target.type !== "bill") return;
    setSurplusPaymentDate(choice.transaction.date);
    setSurplusRouteMode("next");
    setSurplusPrompt({ transaction: choice.transaction, target: choice.target });
  };

  const keepSurplusAvailable = () => {
    setSurplusPrompt(null);
  };

  const routeSurplusToPayoff = async () => {
    if (!surplusPrompt || !surplusSnowballOffer?.safe || !surplusSnowballOffer.preview.allocations.length || saving) return;
    const routed: RoutedSurplus = {
      transactionId: surplusPrompt.transaction.id,
      billId: surplusPrompt.target.id,
      billName: surplusPrompt.target.name,
      amount: surplusSnowballOffer.surplus,
      month: surplusSnowballOffer.month,
      year: surplusSnowballOffer.year,
      paymentDate: surplusSnowballOffer.paymentDate,
    };
    setSaving(true);
    try {
      await applyRoutedSurplus(routed);
      setLastCompleted(previous => previous?.input.transactionId === routed.transactionId ? { ...previous, routedSurplus: routed, label: `${previous.label} · ${money(routed.amount)} sent to ${surplusSnowballOffer.targetDebt}` } : previous);
      setSurplusPrompt(null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      privacyAlert("Couldn’t route leftover", error instanceof Error ? error.message : "The bill is still matched. You can keep the leftover available or try again.");
    } finally {
      setSaving(false);
    }
  };

  const skipCurrent = () => {
    if (!current || saving) return;
    setSkippedIds(previous => previous.includes(current.id) ? previous : [...previous, current.id]);
    setVariance(null);
    setSplitCategory(null);
    setUnplannedChargeVisible(false);
    setForgottenBillVisible(false);
    setSpendingBucketVisible(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  if (!canEditHousehold && !bucketsOnly) {
    return (
      <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.border }]}>
        <Feather name="eye" size={25} color={c.primary} />
        <Text style={[styles.emptyTitle, { color: c.foreground }]}>Review Center is read-only</Text>
        <Text style={[styles.emptyText, { color: c.mutedForeground }]}>A household editor can match and clear posted bank activity.</Text>
      </View>
    );
  }

  const total = Math.max(initialTotal.current, completedThisVisit + queue.length);
  const position = Math.min(total, completedThisVisit + skippedIds.length + 1);
  const followingMonth = current && current.amount > 0 ? nextIncomeMonth(current.date) : null;
  const nextMonthLabel = followingMonth
    ? new Date(`${followingMonth}-01T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : "";
  const renderTarget = (target: RankedReviewTarget, index: number) => current ? (
    <Pressable accessibilityRole="button"
      accessibilityLabel={`Match ${transactionName(current)} to ${target.name}${target.type === "income" ? ` on ${displayDate(target.occurrenceDate)}${target.skippedPayday ? ", skipped payday" : ""}` : ""}`}
      key={`${target.type}-${target.id}-${target.occurrenceDate}`} disabled={saving} onPress={() => chooseTarget(target)} style={({ pressed }) => [styles.targetRow, { backgroundColor: c.muted, borderColor: index === 0 && target.score >= 48 ? c.success + "66" : c.border, opacity: saving ? 0.55 : pressed ? 0.8 : 1 }]}>
      <View style={[styles.targetIcon, { backgroundColor: (target.type === "income" ? c.success : target.isDebt ? c.warning : c.primary) + "18" }]}>
        <Feather name={target.type === "income" ? "trending-up" : target.type === "bill" ? "file-text" : target.type === "snowball" ? "target" : target.type === "manual" ? "edit-3" : "shopping-bag"} size={17} color={target.type === "income" ? c.success : target.isDebt ? c.warning : c.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <View style={styles.targetHeading}><Text style={[styles.targetName, { color: c.foreground }]} numberOfLines={2}>{target.name}</Text>{!nextMonth && index === 0 && target.score >= 48 ? <Text style={[styles.suggested, { color: c.success }]}>SUGGESTED</Text> : null}</View>
        <Text style={[styles.optionDescription, { color: c.mutedForeground }]}>{targetAccount(target).ref ? `${targetAccount(target).ref !== (current ? resolveTransactionAccountRef(current) : null) ? "Other account: " : ""}${accountForecastLabel(forecastAccounts.find(row => row.ref === targetAccount(target).ref) ?? { name: "Unavailable account" })}` : "Unassigned account"}</Text>
        <Text style={[styles.targetMeta, { color: c.mutedForeground }]}>
          {target.type === "income" ? "Expected income" : target.type === "bill" ? "Bill" : target.type === "snowball" ? "Snowball plan" : target.type === "manual" ? "Manual Activity" : target.type === "decision" ? "Calendar plan" : "Set-aside bucket"}: {money(target.type === "goal" ? reviewBuckets.amounts.get(target.id)?.available ?? 0 : target.plannedAmount)}{target.type === "goal" ? " available" : ""} · {displayDate(target.occurrenceDate)}
        </Text>
        {target.skippedPayday ? <Text style={[styles.targetReason, { color: c.warning }]}>Skipped payday · Tap to review</Text>
          : target.reasons.length ? <Text style={[styles.targetReason, { color: c.success }]}>{target.reasons.slice(0, 2).join(" · ")}</Text> : null}
      </View>
      <Feather name="chevron-right" size={18} color={c.mutedForeground} />
    </Pressable>
  ) : null;
  const surplusMonth = surplusSnowballOffer?.month ?? new Date().getMonth();
  const surplusYear = surplusSnowballOffer?.year ?? new Date().getFullYear();
  const surplusMonthText = String(surplusMonth + 1).padStart(2, "0");
  const surplusMonthLastDay = String(new Date(surplusYear, surplusMonth + 1, 0).getDate()).padStart(2, "0");
  const bucketMonth = bucketSnowballOffer?.month ?? new Date().getMonth();
  const bucketYear = bucketSnowballOffer?.year ?? new Date().getFullYear();
  const bucketMonthText = String(bucketMonth + 1).padStart(2, "0");
  const bucketMonthLastDay = String(new Date(bucketYear, bucketMonth + 1, 0).getDate()).padStart(2, "0");

  const controls = (
    <>
      {!bucketsOnly && !matchingPeriod ? <AccountForecastPicker value={reviewAccountRef} onChange={setReviewAccountRef} includeHousehold label="Review account" /> : null}
      {!bucketsOnly ? <>
      <View style={styles.filterRow}>
        {([
          ["all", "All"],
          ["expense", "Outflows"],
          ["income", "Inflows"],
        ] as const).map(([value, label]) => {
          const selected = reviewFilter === value;
          const count = value === "all"
            ? reviewCountsQueue.length
            : reviewCountsQueue.filter(transaction => value === "income" ? transaction.amount > 0 : transaction.amount < 0).length;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityLabel={`Show ${label.toLowerCase()} transactions`}
              onPress={() => {
                setReviewFilter(value);
                setSkippedIds([]);
              }}
              style={[
                styles.filterButton,
                {
                  backgroundColor: selected ? c.primary : c.card,
                  borderColor: selected ? c.primary : c.border,
                },
              ]}
            >
              <Text style={[styles.filterText, { color: selected ? c.primaryForeground : c.foreground }]}>
                {label} {count}
              </Text>
            </Pressable>
          );
        })}
      </View>

      </> : null}

      {!matchingPeriod && (bucketsOnly || spendingBuckets.length || archivedBuckets.length) ? (
        <View style={[styles.bucketManager, { backgroundColor: c.card, borderColor: c.border }]}>
          {bucketPersonalization.unavailableReason ? <Text accessibilityLiveRegion="polite" style={[styles.optionDescription, { color: c.mutedForeground }]}>{bucketPersonalization.unavailableReason}</Text> : null}
          <View style={styles.bucketManagerHeader}>
            <View style={[styles.heroIcon, { backgroundColor: c.primary + "18" }]}><Feather name="shopping-bag" size={19} color={c.primary} /></View>
            <View style={styles.optionCopy}>
              <Text style={[styles.sectionTitle, styles.bucketManagerTitle, { color: c.foreground }]}>Spending buckets</Text>
              <Text style={[styles.sectionCopy, styles.bucketManagerCopy, { color: c.mutedForeground }]}>{canEditHousehold ? "See your spending plans and how much is left." : "View your household’s spending plans and how much is left."}</Text>
            </View>
            {!bucketsOnly ? <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${bucketManagerExpanded ? "Hide" : "Show"} spending bucket management`}
              accessibilityState={{ expanded: bucketManagerExpanded }}
              aria-expanded={bucketManagerExpanded}
              onPress={() => setBucketManagerSelection({ scope: targetFilterScope, expanded: !bucketManagerExpanded })}
              style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}
            >
              <Feather name={bucketManagerExpanded ? "chevron-up" : "chevron-down"} size={22} color={c.primary} />
            </Pressable> : null}
          </View>
          {bucketMessage ? <Text style={[styles.bucketMessage, { color: c.success, backgroundColor: c.success + "12" }]}>{bucketMessage}</Text> : null}
          {bucketManagerExpanded ? <>
          {bucketsOnly && canEditHousehold ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Create spending bucket" disabled={saving} onPress={() => setCreatingBucket(true)} style={[styles.bucketButton, { minHeight: 44, backgroundColor: c.primary + "12", borderColor: c.primary + "55" }, desktop && { alignSelf: "flex-start", paddingHorizontal: 18, marginTop: 12 }]}>
              <Feather name="plus-circle" size={18} color={c.primary} />
              <Text style={[styles.optionTitle, { color: c.primary }]}>Create bucket</Text>
            </Pressable>
          ) : null}
          {bucketsOnly && !spendingBuckets.length ? (
            <View style={{ paddingVertical: 20, gap: 8 }}>
              <Text style={[styles.optionTitle, { color: c.foreground }]}>{archivedBuckets.length ? "No active spending buckets" : "No spending buckets yet"}</Text>
              <Text style={[styles.sectionCopy, { color: c.mutedForeground }]}>{canEditHousehold ? "Create a bucket for a planned purchase, trip, or event." : "A household editor can create a spending bucket."}</Text>
            </View>
          ) : null}
          {layoutBuckets(desktop && bucketsOnly, spendingBuckets.map((goal, index) => {
            const summary = bucketAvailability(goal, reviewBuckets.allHolds);
            const reserved = summary.held > 0;
            const routed = routedBucketIds.has(goal.id);
            return (
              <View key={goal.id} style={[
                styles.bucketRow,
                desktop && bucketsOnly
                  ? [styles.bucketTile, { borderColor: c.border, backgroundColor: c.primary + "08" }]
                  : index > 0 && { borderTopWidth: 1, borderTopColor: c.border },
              ]}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Open ${goal.name} bucket`} disabled={saving} onPress={() => setSelectedBucketId(goal.id)} style={[styles.optionCopy, { minHeight: 44, justifyContent: "center" }]}>
                  <View style={styles.bucketNameRow}>
                    <BucketThumbnail goalId={goal.id} name={goal.name} size={32} />
                    <Text style={[styles.optionTitle, { color: c.foreground, flex: 1 }]}>{goal.name}</Text>
                    {goal.closed_at ? <Text style={[styles.closedBadge, { color: c.success, backgroundColor: c.success + "18" }]}>CLOSED</Text> : null}
                    <Feather name="chevron-right" size={18} color={c.mutedForeground} />
                  </View>
                  <Text style={[styles.optionDescription, { color: c.mutedForeground }]}>Planned {money(summary.planned)} · Spent {money(summary.spent)} · {summary.closed ? `Released ${money(summary.released)}` : `${money(summary.available)} available`}</Text>
                  {reserved ? <Text style={[styles.optionDescription, { color: c.warning }]}>{money(summary.held)} pending or awaiting review. Review these charges before closing or deleting this bucket.</Text> : null}
                </Pressable>
                <View style={styles.bucketActions}><Pressable accessibilityRole="button" accessibilityLabel={`Personalize ${goal.name} bucket`} accessibilityHint={bucketPersonalization.unavailableReason ?? undefined} disabled={saving || !bucketPersonalization.available} onPress={() => bucketPersonalization.open(goal.id)} style={[styles.bucketActionButton, { borderColor: c.border, opacity: bucketPersonalization.available ? 1 : 0.5 }]}><Feather name="image" size={13} color={c.primary} /><Text style={[styles.bucketActionText, { color: c.primary }]}>Personalize</Text></Pressable></View>
                {canEditHousehold ? <View style={styles.bucketActions}>
                  {!routed ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${goal.name} bucket`}
                      disabled={saving}
                      onPress={() => setEditingBucket(goal)}
                      style={({ pressed }) => [styles.bucketActionButton, { borderColor: c.border, opacity: saving ? 0.5 : pressed ? 0.72 : 1 }]}
                    >
                      <Feather name="edit-3" size={13} color={c.primary} />
                      <Text style={[styles.bucketActionText, { color: c.primary }]}>Edit</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${goal.closed_at ? "Reopen" : "Close"} ${goal.name} bucket`}
                    disabled={saving || reserved}
                    onPress={() => goal.closed_at ? void reopenBucket(goal) : openBucketCloseChoices(goal)}
                    style={({ pressed }) => [styles.bucketActionButton, { borderColor: goal.closed_at ? c.success + "66" : c.warning + "66", opacity: saving || reserved ? 0.5 : pressed ? 0.72 : 1 }]}
                  >
                    <Feather name={goal.closed_at ? "rotate-ccw" : "check-circle"} size={13} color={goal.closed_at ? c.success : c.warning} />
                    <Text style={[styles.bucketActionText, { color: goal.closed_at ? c.success : c.warning }]}>{goal.closed_at ? "Reopen" : "Close"}</Text>
                  </Pressable>
                  {goal.closed_at && !routed ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Archive ${goal.name} bucket`}
                      disabled={saving}
                      onPress={() => archiveBucket(goal)}
                      style={({ pressed }) => [styles.bucketActionButton, { borderColor: c.border, opacity: saving ? 0.5 : pressed ? 0.72 : 1 }]}
                    >
                      <Feather name="archive" size={13} color={c.mutedForeground} />
                      <Text style={[styles.bucketActionText, { color: c.mutedForeground }]}>Archive</Text>
                    </Pressable>
                  ) : null}
                  {!routed ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${goal.name} bucket`}
                      disabled={saving || reserved}
                      onPress={() => deleteBucket(goal)}
                      style={({ pressed }) => [styles.bucketActionButton, { borderColor: c.destructive + "66", opacity: saving || reserved ? 0.5 : pressed ? 0.72 : 1 }]}
                    >
                      <Feather name="trash-2" size={13} color={c.destructive} />
                      <Text style={[styles.bucketActionText, { color: c.destructive }]}>Delete</Text>
                    </Pressable>
                  ) : null}
                </View> : null}
              </View>
            );
          }))}
          {archivedBuckets.length ? (
            <View style={[styles.archivedSection, { borderTopColor: c.border }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${showArchivedBuckets ? "Hide" : "Show"} archived spending buckets`}
                onPress={() => setShowArchivedBuckets(previous => !previous)}
                style={styles.archivedToggle}
              >
                <Feather name="archive" size={14} color={c.mutedForeground} />
                <Text style={[styles.archivedToggleText, { color: c.mutedForeground }]}>Archived buckets ({archivedBuckets.length})</Text>
                <Feather name={showArchivedBuckets ? "chevron-up" : "chevron-down"} size={16} color={c.mutedForeground} />
              </Pressable>
              {showArchivedBuckets ? archivedBuckets.map(goal => (
                <View key={goal.id} style={[styles.archivedRow, { borderTopColor: c.border }]}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Open ${goal.name} bucket`} disabled={saving} onPress={() => setSelectedBucketId(goal.id)} style={[styles.optionCopy, { minHeight: 44, justifyContent: "center" }]}>
                    <View style={styles.bucketNameRow}><BucketThumbnail goalId={goal.id} name={goal.name} size={30} /><Text style={[styles.optionTitle, { color: c.foreground, flex: 1 }]}>{goal.name}</Text><Feather name="chevron-right" size={18} color={c.mutedForeground} /></View>
                    <Text style={[styles.optionDescription, { color: c.mutedForeground }]}>Completed bucket · history preserved</Text>
                  </Pressable>
                  <View style={styles.bucketActions}><Pressable accessibilityRole="button" accessibilityLabel={`Personalize ${goal.name} bucket`} accessibilityHint={bucketPersonalization.unavailableReason ?? undefined} disabled={saving || !bucketPersonalization.available} onPress={() => bucketPersonalization.open(goal.id)} style={[styles.bucketActionButton, { borderColor: c.border, opacity: bucketPersonalization.available ? 1 : 0.5 }]}><Feather name="image" size={13} color={c.primary} /><Text style={[styles.bucketActionText, { color: c.primary }]}>Personalize</Text></Pressable></View>
                  {canEditHousehold ? <View style={styles.bucketActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Restore ${goal.name} bucket`}
                      disabled={saving}
                      onPress={() => void restoreBucket(goal)}
                      style={({ pressed }) => [styles.bucketActionButton, { borderColor: c.primary + "66", opacity: saving ? 0.5 : pressed ? 0.72 : 1 }]}
                    >
                      <Feather name="rotate-ccw" size={13} color={c.primary} />
                      <Text style={[styles.bucketActionText, { color: c.primary }]}>Restore</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${goal.name} bucket`}
                      disabled={saving}
                      onPress={() => deleteBucket(goal)}
                      style={({ pressed }) => [styles.bucketActionButton, { borderColor: c.destructive + "66", opacity: saving ? 0.5 : pressed ? 0.72 : 1 }]}
                    >
                      <Feather name="trash-2" size={13} color={c.destructive} />
                      <Text style={[styles.bucketActionText, { color: c.destructive }]}>Delete</Text>
                    </Pressable>
                  </View> : null}
                </View>
              )) : null}
            </View>
          ) : null}
          </> : null}
        </View>
      ) : null}

    </>
  );

  const reviewPanel = (
    <>
      {!bucketsOnly ? <>
      {lastCompleted ? (
        <View style={[styles.undoCard, { backgroundColor: c.success + "12", borderColor: c.success + "44" }]}>
          <Feather name="check-circle" size={18} color={c.success} />
          <Text style={[styles.undoText, { color: c.foreground }]} numberOfLines={1}>{lastCompleted.label}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Undo last transaction review" disabled={saving} onPress={() => void undoLast()} hitSlop={8}><Text style={[styles.undoButton, { color: c.primary }]}>Undo</Text></Pressable>
        </View>
      ) : null}

      {redoAction ? (
        <View style={[styles.undoCard, { backgroundColor: c.primary + "12", borderColor: c.primary + "44" }]}>
          <Feather name="rotate-ccw" size={18} color={c.primary} />
          <Text style={[styles.undoText, { color: c.foreground }]} numberOfLines={1}>{redoAction.label} undone</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Redo last transaction review" disabled={saving} onPress={() => void redoLast()} hitSlop={8}><Text style={[styles.undoButton, { color: c.primary }]}>Redo</Text></Pressable>
        </View>
      ) : null}

      {!current && queue.length > 0 ? (
        <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.warning + "44" }]}>
          <Feather name="clock" size={30} color={c.warning} />
          <Text style={[styles.emptyTitle, { color: c.foreground }]}>Skipped for now</Text>
          <Text style={[styles.emptyText, { color: c.mutedForeground }]}>Nothing was changed.</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Review skipped transactions" onPress={() => setSkippedIds([])} style={[styles.primaryButton, styles.reviewSkippedButton, { backgroundColor: c.primary }]}>
            <Text style={[styles.primaryButtonText, { color: c.primaryForeground }]}>Review skipped items</Text>
          </Pressable>
        </View>
      ) : !current && filteredQueue.length > queue.length ? (
        <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.border }]}>
          <Feather name="refresh-cw" size={24} color={c.primary} />
          <Text accessibilityLiveRegion="polite" style={[styles.emptyTitle, { color: c.foreground }]}>Matching…</Text>
          <Text style={[styles.emptyText, { color: c.mutedForeground }]}>Checking your saved pending payment.</Text>
        </View>
      ) : !current ? (
        <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.success + "44" }]}>
          <Feather name="check-circle" size={32} color={c.success} />
          <Text style={[styles.emptyTitle, { color: c.foreground }]}>You’re caught up</Text>
          <Text style={[styles.emptyText, { color: c.mutedForeground }]}>New posted activity will appear here.</Text>
        </View>
      ) : (
        <View style={[styles.reviewCard, { backgroundColor: c.card, borderColor: c.border }, desktop && { marginTop: 0 }]}>
          <View style={styles.progressRow}>
            <Text style={[styles.progressText, { color: c.primary }]}>{position} of {total}</Text>
            <Text style={[styles.progressText, { color: c.mutedForeground }]}>{queue.length} left{skippedIds.length ? ` · ${skippedIds.length} skipped` : ""}</Text>
          </View>
          <View style={[styles.progressTrack, { backgroundColor: c.muted }]}><View style={[styles.progressFill, { backgroundColor: c.primary, width: `${total ? Math.max(5, ((completedThisVisit + skippedIds.length) / total) * 100) : 100}%` }]} /></View>

          <View style={styles.transactionRow}>
            <MerchantBadge
              transaction name={transactionName(current)} category={current.category} size={44}
              logoRef={assigned?.target_type === "bill" ? bills.find(bill => bill.id === assigned.target_id)?.merchant_logo_ref : null}
              kind={current.amount < 0 ? "expense" : "income"}
              fallbackIcon={current.amount < 0 ? "arrow-up-right" : "arrow-down-left"}
              fallbackColor={current.amount < 0 ? c.destructive : c.success}
              fallbackBackground={(current.amount < 0 ? c.destructive : c.success) + "16"}
            />
            <View style={styles.transactionCopy}>
              <Text style={[styles.transactionName, { color: c.foreground }]}>{transactionName(current)}</Text>
              <Text style={[styles.transactionMeta, { color: c.mutedForeground }]}>{displayDate(current.date)} · Posted</Text>
              <Text style={[styles.transactionMeta, { color: c.primary }]}>{accountForecastLabel(forecastAccounts.find(row => row.ref === resolveTransactionAccountRef(current)) ?? { name: "Account unavailable" })}</Text>
            </View>
            <Text style={[styles.transactionAmount, { color: current.amount < 0 ? c.destructive : c.success }]}>{current.amount < 0 ? "−" : "+"}{money(current.amount)}</Text>
          </View>

          {!resolveTransactionAccountRef(current) ? <Text style={[styles.sectionCopy, { color: c.warning }]}>This bank account needs to be refreshed before matching.</Text> : null}
          {!assignedTarget ? (
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: showOtherAccounts }} aria-checked={showOtherAccounts} onPress={() => setShowOtherAccounts(value => !value)} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12 }}>
              <Feather name={showOtherAccounts ? "check-square" : "square"} size={20} color={c.primary} />
              <Text style={{ flex: 1, color: c.foreground }}>Include plans from other accounts</Text>
            </Pressable>
          ) : null}
          {linked && (!startupCoreReady || !accountForecastReady) ? (
            <Text style={[styles.sectionCopy, { color: c.mutedForeground }]}>Checking the saved match…</Text>
          ) : assigned ? (
            <PostedApprovalCard
              title={assignedTarget?.name ?? assignedGoal?.name ?? assigned.target_name}
              type={assignedDebt ? "debt" : assigned.target_type}
              bucketId={assignedBucket?.target_id}
              dateLabel={assignedBucket ? undefined : displayDate(assigned.occurrence_date)}
              pendingAmount={assigned.pending_amount}
              postedAmount={Math.abs(current.amount)}
              note={approvalNote()}
              available={Boolean(assignedTarget)}
              approving={saving}
              canEdit={canEditHousehold}
              onApprove={() => { if (assignedTarget) chooseTarget(assignedTarget); }}
              onChange={() => {
                setTargetSelection(null);
                setChangeScope(approvalScope);
              }}
            />
          ) : changingMatch ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Back to pending match" disabled={saving}
              onPress={() => { setTargetSelection(null); setChangeScope(null); }}
              style={[styles.secondaryButton, { borderColor: c.border }]}>
              <Text style={[styles.secondaryButtonText, { color: c.foreground }]}>Back to pending match</Text>
            </Pressable>
          ) : nextMonth || earlyPrompt ? null : <>
            {suggestion && suggestion.score >= 78 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Use Flo suggestion ${suggestion.name}`}
                disabled={saving}
                onPress={() => chooseTarget(suggestion)}
                style={({ pressed }) => [
                  styles.floSuggestion,
                  {
                    backgroundColor: c.success + "14",
                    borderColor: c.success + "55",
                    opacity: saving ? 0.55 : pressed ? 0.78 : 1,
                  },
                ]}
              >
                <FloLogo size={34} />
                <View style={styles.optionCopy}>
                  <Text style={[styles.optionDescription, { color: c.success }]}>Suggested</Text>
                  <Text style={[styles.optionTitle, { color: c.foreground }]}>Flo suggests {suggestion.name}</Text>
                  <Text style={[styles.optionDescription, { color: c.success }]}>
                    {suggestion.reasons.slice(0, 2).join(" · ")}
                  </Text>
                </View>
                <Text style={[styles.useSuggestionText, { color: c.success }]}>Use</Text>
              </Pressable>
            ) : null}
          </>}

          {!assigned ? <>
          {current.amount < 0 ? (
            <MatchTypeFilters
              selected={targetKind}
              disabled={saving}
              includeCalendarPlans={targets.some(target => target.type === "decision")}
              onChange={kind => setTargetSelection({ scope: targetFilterScope, kind })}
            />
          ) : null}

          {current.amount > 0 ? <>
            <Text style={[styles.sectionTitle, { color: c.foreground }]}>Expected income</Text>
            <Text style={[styles.sectionCopy, { color: c.mutedForeground }]}>
              {nextMonth ? `Choose a payday in ${nextMonthLabel}.` : `Paid early? Choose Next month for ${nextMonthLabel}.`}
            </Text>
            <View style={[styles.paydaySwitch, { backgroundColor: c.muted }]}>
              {([false, true] as const).map(next => (
                <Pressable
                  key={next ? "next" : "nearby"}
                  accessibilityRole="button"
                  accessibilityLabel={next ? `Next month · ${nextMonthLabel}` : "Nearby"}
                  accessibilityState={{ selected: next === nextMonth, disabled: saving }}
                  aria-pressed={next === nextMonth}
                  disabled={saving}
                  onPress={() => { setEarlyChoice(null); setNextMonthScope(next ? incomeScope : null); }}
                  style={({ pressed }) => [styles.paydayOption, {
                    backgroundColor: next === nextMonth ? c.primary + "20" : "transparent",
                    borderColor: next === nextMonth ? c.primary : "transparent",
                    opacity: saving ? 0.55 : pressed ? 0.8 : 1,
                  }]}
                >
                  <Text style={[styles.filterText, { textAlign: "center", color: next === nextMonth ? c.foreground : c.mutedForeground }]}>
                    {next ? "Next month" : "Nearby"}
                  </Text>
                </Pressable>
              ))}
            </View>
            {earlyPrompt ? (
              <EarlyIncomeConfirmation
                choice={earlyPrompt}
                deposit={current}
                saving={saving}
                onConfirm={confirmEarlyIncome}
                onCancel={() => setEarlyChoice(null)}
              />
            ) : groupedTargets.income.length ? groupedTargets.income.map(renderTarget) : (
              <Text accessibilityLiveRegion="polite" style={[styles.sectionCopy, { color: c.mutedForeground }]}>
                {nextMonth ? `No matching paydays in ${nextMonthLabel}.` : "No nearby paydays found."}
              </Text>
            )}
          </> : <>
            <Text style={[styles.sectionTitle, { color: c.foreground }]}>{targetKind ? matchTargetKindLabels[targetKind] : changingMatch ? "Choose a different match" : suggestion && suggestion.score >= 78 ? "Choose a type for other entries" : "Choose a match type"}</Text>
            <Text style={[styles.sectionCopy, { color: c.mutedForeground }]}>
              {!targetKind
                ? changingMatch ? "Choose the entry this payment covered. Your original match stays in place until you confirm a new one."
                : suggestion && suggestion.score >= 78
                  ? "Use the suggestion above, or choose Bill, Debt, Manual transaction, or Buckets to see other entries. Nothing is matched until you choose an entry."
                  : "Choose Bill, Debt, Manual transaction, or Buckets to see matching entries. Nothing is matched until you choose an entry."
                : !filteredTargets.length
                  ? `No eligible ${matchTargetKindLabels[targetKind].toLowerCase()} found. Choose another filter.`
                  : targetKind === "manual"
                    ? "Replace the manual entry with this posted bank charge so it is counted once."
                    : targetKind === "bucket"
                      ? "Choose an open spending bucket. The bank charge replaces that planned amount, so it is counted once."
                      : "Choose the entry this payment covered."}
            </Text>
            {filteredTargets.map(renderTarget)}
            {targetKind === "bucket" ? <>
              <Pressable accessibilityRole="button" accessibilityLabel="Create bucket and add transaction" disabled={saving} onPress={() => setSpendingBucketVisible(true)} style={({ pressed }) => [styles.bucketButton, { borderColor: c.primary + "66", backgroundColor: c.primary + "10", opacity: saving ? 0.55 : pressed ? 0.76 : 1 }]}>
                <Feather name="plus-circle" size={18} color={c.primary} />
                <View style={styles.optionCopy}>
                  <Text style={[styles.optionTitle, { color: c.foreground }]}>Create bucket and add transaction</Text>
                  <Text style={[styles.optionDescription, { color: c.mutedForeground }]}>Use the purchase amount, or enter more for future purchases.</Text>
                </View>
                <Feather name="chevron-right" size={17} color={c.primary} />
              </Pressable>
              {onManageBuckets && (spendingBuckets.length > 0 || archivedBuckets.length > 0) ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Manage spending buckets"
                  onPress={() => {
                    setBucketManagerSelection({ scope: targetFilterScope, expanded: true });
                    onManageBuckets();
                  }}
                  style={({ pressed }) => [styles.manageBucketsButton, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <Feather name="settings" size={14} color={c.primary} />
                  <Text style={[styles.manageBucketsText, { color: c.primary }]}>Manage buckets</Text>
                </Pressable>
              ) : null}

            </> : null}
          </>}

          {!earlyPrompt ? <>
          <View style={[styles.divider, { borderTopColor: c.border }]} />
          <Text style={[styles.sectionTitle, { color: c.foreground }]}>Other options</Text>
          <Text style={[styles.sectionCopy, { color: c.mutedForeground }]}>Finish it another way or skip it.</Text>
          {current.amount < 0 ? <>
            <Pressable accessibilityRole="button" accessibilityLabel="Open forgotten expense options" disabled={saving} onPress={() => setUnplannedChargeVisible(true)} style={({ pressed }) => [styles.optionButton, { borderColor: c.border, backgroundColor: "transparent", opacity: saving ? 0.55 : pressed ? 0.75 : 1 }]}>
              <Feather name="shopping-bag" size={17} color={c.primary} />
              <View style={styles.optionCopy}>
                <Text style={[styles.optionTitle, { color: c.foreground }]}>Forgotten or one-time expense</Text>
                <Text style={[styles.optionDescription, { color: c.mutedForeground }]}>Categorize it or create a bill.</Text>
              </View>
              <Feather name="chevron-right" size={17} color={c.mutedForeground} />
            </Pressable>
          </> : (
            <Pressable accessibilityRole="button" accessibilityLabel="Save as unplanned income" disabled={saving} onPress={() => void finish({ transactionId: current.id, resolution: "category", targetId: "Income" }, `${transactionName(current)} saved as unplanned income`)} style={({ pressed }) => [styles.optionButton, { borderColor: c.border, opacity: saving ? 0.55 : pressed ? 0.75 : 1 }]}>
              <Feather name="plus-circle" size={17} color={c.success} />
              <View style={styles.optionCopy}>
                <Text style={[styles.optionTitle, { color: c.foreground }]}>Unplanned income</Text>
                <Text style={[styles.optionDescription, { color: c.mutedForeground }]}>Record it without a planned match.</Text>
              </View>
              <Feather name="chevron-right" size={17} color={c.mutedForeground} />
            </Pressable>
          )}
          <Pressable accessibilityRole="button" accessibilityLabel="Mark as a transfer between tracked accounts" disabled={saving} onPress={() => void finish({ transactionId: current.id, resolution: "transfer" }, `${transactionName(current)} marked as transfer`)} style={({ pressed }) => [styles.optionButton, { borderColor: c.border, marginTop: 10, opacity: saving ? 0.55 : pressed ? 0.75 : 1 }]}>
            <Feather name="repeat" size={17} color={c.primary} />
            <View style={styles.optionCopy}>
              <Text style={[styles.optionTitle, { color: c.foreground }]}>Transfer between my accounts</Text>
              <Text style={[styles.optionDescription, { color: c.mutedForeground }]}>Not counted as income or spending.</Text>
            </View>
            <Feather name="chevron-right" size={17} color={c.mutedForeground} />
          </Pressable>
          </> : null}
          </> : null}
          {!earlyPrompt ? <Pressable accessibilityRole="button" accessibilityLabel="Skip this transaction for now" disabled={saving} onPress={skipCurrent} style={({ pressed }) => [styles.skipButton, { opacity: saving ? 0.55 : pressed ? 0.7 : 1 }]}>
            <Feather name="clock" size={16} color={c.mutedForeground} /><Text style={[styles.skipText, { color: c.mutedForeground }]}>Skip for now</Text>
          </Pressable> : null}
        </View>
      )}

      </> : null}

    </>
  );

  return (
    <>
      {desktop && !bucketsOnly ? (
        <View style={styles.desktopGrid}>
          <View style={[styles.desktopControls, { backgroundColor: c.card, borderColor: c.border }]}>
            {controls}
          </View>
          <View style={styles.desktopQueue}>{reviewPanel}</View>
        </View>
      ) : <>{controls}{reviewPanel}</>}

      <UnplannedChargeModal
        visible={unplannedChargeVisible && !!current}
        transaction={current}
        categories={categories}
        saving={saving}
        onClose={() => setUnplannedChargeVisible(false)}
        onSaveOneTime={category => {
          if (!current) return;
          void finish({ transactionId: current.id, resolution: "category", targetId: category }, `${transactionName(current)} saved as a one-time charge`);
        }}
        onCreateBill={() => {
          setUnplannedChargeVisible(false);
          setForgottenBillVisible(true);
        }}
      />

      <AddBillModal
        visible={forgottenBillVisible && !!current}
        onClose={() => setForgottenBillVisible(false)}
        onSave={saveForgottenBill}
        initialValues={forgottenBillDefaults}
        title="Add forgotten bill"
        saveLabel="Save bill and match payment"
      />

      {selectedBucketId ? <BucketDetailModal
        key={`${bucketMutationScope}:${selectedBucketId}`}
        bucketId={selectedBucketId}
        suspended={Boolean(bucketClosePrompt)}
        busy={saving}
        routed={routedBucketIds.has(selectedBucketId)}
        onClose={() => setSelectedBucketId(null)}
        onCloseBucket={openBucketCloseChoices}
        onConfirmCloseBucket={goal => closeBucketKeepAvailable({ goal, fromReview: false })}
        onReopenBucket={reopenBucket}
      /> : null}

      <GoalModal
        visible={canEditHousehold && ((spendingBucketVisible && !!current) || Boolean(editingBucket) || creatingBucket)}
        onClose={() => { setSpendingBucketVisible(false); setEditingBucket(null); setCreatingBucket(false); }}
        onSave={async data => {
          if (!canManageCurrentBuckets()) throw new Error("Your household or editing access changed. Open the bucket again.");
          if ("id" in data) await updateGoal(data as Goal);
          else if (standaloneBucketMode) await addGoal(data as Omit<Goal, "id" | "created_at">);
          else await createBucketAndAddTransaction(data as Omit<Goal, "id" | "created_at">);
          setSpendingBucketVisible(false);
          setEditingBucket(null);
          setCreatingBucket(false);
        }}
        onDelete={deleteGoal}
        editGoal={editingBucket}
        initialMode="budget"
        initialName={current ? `${transactionName(current)} spending` : ""}
        initialTargetAmount={current ? Math.abs(current.amount) : undefined}
        initialTargetDate={current?.date}
        title={editingBucket ? undefined : standaloneBucketMode ? "Create spending bucket" : "Create bucket and add transaction"}
        saveLabel={editingBucket ? undefined : standaloneBucketMode ? "Create bucket" : "Create bucket and add transaction"}
        lockedMode="budget"
        minimumTargetAmount={editingBucket || !current ? undefined : Math.abs(current.amount)}
        minimumTargetDate={editingBucket ? undefined : current?.date}
        hint={editingBucket || standaloneBucketMode ? undefined : "This purchase has already posted. It will be added to the new bucket now; any amount left stays available for future purchases."}
        skipAffordabilityCheck={!editingBucket && !standaloneBucketMode}
      />

      <BillSurplusModal
        visible={Boolean(surplusPrompt)}
        billName={surplusPrompt?.target.name ?? "this bill"}
        itemType={surplusPrompt?.target.isDebt ? "debt" : "bill"}
        budgeted={surplusPrompt?.target.plannedAmount ?? 0}
        actual={Math.abs(surplusPrompt?.transaction.amount ?? 0)}
        targetDebt={surplusSnowballOffer?.targetDebt}
        snowballSafe={Boolean(surplusSnowballOffer?.safe)}
        snowballReason={surplusSnowballOffer?.snowballReason}
        snowballEnabled={settings.debtPayoffEnabled}
        safetyFloor={settings.safety_floor}
        forecastHorizonMonths={settings.forecast_horizon_months}
        paymentDate={surplusPaymentDate}
        paymentDateValid={Boolean(surplusSnowballOffer?.dateValid)}
        paymentDateMin={`${surplusYear}-${surplusMonthText}-01`}
        paymentDateMax={`${surplusYear}-${surplusMonthText}-${surplusMonthLastDay}`}
        routeMode={surplusRouteMode}
        nextPaymentDate={surplusSnowballOffer?.nextPayment?.date}
        nextPaymentAmount={surplusSnowballOffer?.nextPayment?.amount}
        saving={saving}
        onRouteModeChange={setSurplusRouteMode}
        onPaymentDateChange={setSurplusPaymentDate}
        onKeep={keepSurplusAvailable}
        onSnowball={() => void routeSurplusToPayoff()}
        onClose={keepSurplusAvailable}
      />

      <BillSurplusModal
        visible={canEditHousehold && Boolean(bucketClosePrompt)}
        billName={bucketClosePrompt?.goal.name ?? "this bucket"}
        itemType="bucket"
        budgeted={bucketClosePrompt?.goal.target_amount ?? 0}
        actual={bucketClosePrompt ? spendingBucketSummary(bucketClosePrompt.goal).spent : 0}
        targetDebt={bucketSnowballOffer?.targetDebt}
        snowballSafe={Boolean(bucketSnowballOffer?.safe)}
        snowballReason={bucketSnowballOffer?.snowballReason}
        snowballEnabled={settings.debtPayoffEnabled}
        safetyFloor={settings.safety_floor}
        forecastHorizonMonths={settings.forecast_horizon_months}
        paymentDate={bucketPaymentDate}
        paymentDateValid={Boolean(bucketSnowballOffer?.dateValid)}
        paymentDateMin={bucketSnowballOffer?.effectiveDate ?? `${bucketYear}-${bucketMonthText}-01`}
        paymentDateMax={`${bucketYear}-${bucketMonthText}-${bucketMonthLastDay}`}
        routeMode={bucketRouteMode}
        nextPaymentDate={bucketSnowballOffer?.nextPayment?.date}
        nextPaymentAmount={bucketSnowballOffer?.nextPayment?.amount}
        saving={saving}
        onRouteModeChange={setBucketRouteMode}
        onPaymentDateChange={setBucketPaymentDate}
        onKeep={() => bucketClosePrompt ? void closeBucketKeepAvailable(bucketClosePrompt) : undefined}
        onSnowball={() => void routeBucketRemainderToPayoff()}
        onClose={() => setBucketClosePrompt(null)}
      />

      <Modal visible={!!variance} transparent animationType="fade" onRequestClose={() => { setVariance(null); setSplitCategory(null); }}>
        <Pressable style={styles.overlay} onPress={() => { setVariance(null); setSplitCategory(null); }}>
          <Pressable style={[styles.modalCard, { backgroundColor: c.card, borderColor: c.border }]} onPress={() => {}}>
            {variance ? <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator>
              <View style={styles.floModalLogo}><FloLogo size={74} /></View>
              <Text style={[styles.modalEyebrow, { color: c.primary }]}>FLO CAN HELP</Text>
              <Text style={[styles.modalTitle, { color: c.foreground }]}>
                {variance.direction === "lower"
                  ? variance.target.type === "goal" || variance.target.type === "decision"
                    ? `How should this purchase use ${variance.target.name}?`
                    : `Was ${money(variance.transaction.amount)} the full ${variance.target.type === "income" ? "deposit" : "payment"} for ${variance.target.name}?`
                  : `${variance.target.name} was ${money(Math.abs(variance.transaction.amount) - variance.target.plannedAmount)} above the planned amount`}
              </Text>
              {variance.direction === "lower" && (variance.target.type === "goal" || variance.target.type === "decision") ? (
                <Text style={[styles.modalDescription, { color: c.mutedForeground }]}>{otherHeld ? `${money(otherHeld)} stays reserved for other charges.` : "Keep the rest set aside or close the bucket."}</Text>
              ) : null}
              <View style={[styles.amountBox, { backgroundColor: c.muted }]}>
                <View style={styles.amountLine}><Text style={[styles.amountLabel, { color: c.mutedForeground }]}>{variance.target.type === "goal" || variance.target.type === "decision" ? "Bucket remaining" : "Plan amount"}</Text><Text style={[styles.amountValue, { color: c.foreground }]}>{money(varianceBucket?.available ?? variance.target.plannedAmount)}</Text></View>
                <View style={styles.amountLine}><Text style={[styles.amountLabel, { color: c.mutedForeground }]}>{variance.target.type === "goal" || variance.target.type === "decision" ? "This purchase" : "Bank amount"}</Text><Text style={[styles.amountValue, { color: c.foreground }]}>{money(variance.transaction.amount)}</Text></View>
                <View style={styles.amountLine}><Text style={[styles.amountLabel, { color: variance.direction === "higher" ? c.warning : c.success }]}>{variance.direction === "higher" ? "Above planned amount" : variance.target.type === "goal" || variance.target.type === "decision" ? "Left in bucket" : "Money left"}</Text><Text style={[styles.amountValue, { color: variance.direction === "higher" ? c.warning : c.success }]}>{money(Math.abs(Math.abs(variance.transaction.amount) - (varianceBucket?.available ?? variance.target.plannedAmount)))}</Text></View>
              </View>

              {variance.direction === "lower" ? variance.target.type === "goal" || variance.target.type === "decision" ? <>
                <Pressable disabled={saving} onPress={() => void resolveTarget(variance.target, "partial")} style={[styles.primaryButton, { backgroundColor: c.primary }]}><Text style={[styles.primaryButtonText, { color: c.primaryForeground }]}>Add {money(variance.transaction.amount)} to bucket</Text></Pressable>
                {!otherHeld ? <Pressable disabled={saving} onPress={() => variance.target.type === "goal" ? void closeBucketAfterPartialMatch() : void resolveTarget(variance.target, "full")} style={[styles.secondaryButton, { borderColor: c.border }]}><Text style={[styles.secondaryButtonText, { color: c.foreground }]}>Close bucket · release {money(variance.target.plannedAmount - Math.abs(variance.transaction.amount))}</Text></Pressable> : null}
              </> : <>
                <Pressable disabled={saving} onPress={() => variance.target.type === "bill" ? void confirmLowerFullPayment() : void resolveTarget(variance.target, "full")} style={[styles.primaryButton, { backgroundColor: c.primary }]}><Text style={[styles.primaryButtonText, { color: c.primaryForeground }]}>Yes, this was the full amount</Text></Pressable>
                <Pressable disabled={saving} onPress={() => void resolveTarget(variance.target, "partial")} style={[styles.secondaryButton, { borderColor: c.border }]}><Text style={[styles.secondaryButtonText, { color: c.foreground }]}>No, keep the rest open</Text></Pressable>
              </> : splitCategory ? <>
                <Text style={[styles.splitPrompt, { color: c.foreground }]}>Categorize the extra {money(Math.abs(variance.transaction.amount) - variance.target.plannedAmount)}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
                  {categories.filter(category => category !== "Income").slice(0, 12).map(category => (
                    <Pressable key={category} onPress={() => setSplitCategory(category)} style={[styles.categoryPill, { backgroundColor: splitCategory === category ? c.primary + "20" : c.muted, borderColor: splitCategory === category ? c.primary : c.border }]}><Text style={[styles.categoryText, { color: splitCategory === category ? c.primary : c.foreground }]}>{category}</Text></Pressable>
                  ))}
                </ScrollView>
                <Pressable disabled={!splitCategory || saving} onPress={() => void resolveTarget(variance.target, "split", splitCategory)} style={[styles.primaryButton, { backgroundColor: c.primary, opacity: splitCategory && !saving ? 1 : 0.45 }]}><Text style={[styles.primaryButtonText, { color: c.primaryForeground }]}>Confirm split and mark paid</Text></Pressable>
              </> : <>
                <Pressable disabled={saving} onPress={() => void resolveTarget(variance.target, "full")} style={[styles.primaryButton, { backgroundColor: c.primary }]}><Text style={[styles.primaryButtonText, { color: c.primaryForeground }]}>Mark paid and use available money</Text></Pressable>
                {variance.target.type !== "income" ? <Pressable disabled={saving} onPress={() => setSplitCategory(categories.find(category => category !== "Income") ?? "Other")} style={[styles.secondaryButton, { borderColor: c.border }]}><Text style={[styles.secondaryButtonText, { color: c.foreground }]}>Split the extra into a category</Text></Pressable> : null}
                {variance.target.isDebt ? <Pressable disabled={saving} onPress={() => void resolveTarget(variance.target, "extra_principal")} style={[styles.secondaryButton, { borderColor: c.warning + "66" }]}><Text style={[styles.secondaryButtonText, { color: c.warning }]}>Apply extra to principal</Text></Pressable> : null}
              </>}
              <Pressable disabled={saving} onPress={() => {
                if (variance.direction === "lower" && (variance.target.type === "goal" || variance.target.type === "decision")) skipCurrent();
                else { setVariance(null); setSplitCategory(null); }
              }} style={styles.cancelButton}><Text style={[styles.cancelText, { color: c.mutedForeground }]}>{variance.direction === "lower" && (variance.target.type === "goal" || variance.target.type === "decision") ? "Skip this transaction for now" : "Not this item"}</Text></Pressable>
            </ScrollView> : null}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

function EarlyIncomeConfirmation({ choice, deposit, saving, onConfirm, onCancel }: {
  choice: EarlyIncomeChoice;
  deposit: Transaction;
  saving: boolean;
  onConfirm: (entry?: Transaction) => void;
  onCancel: () => void;
}) {
  const c = useColors();
  const keepLabel = choice.entries.length === 0 ? "Match deposit"
    : choice.entries.length === 1 ? "Keep both deposits" : "Keep all deposits";
  return (
    <View style={[styles.earlyPrompt, { backgroundColor: c.success + "0C", borderColor: c.success + "55" }]}>
      <Text accessibilityLiveRegion="polite" style={[styles.sectionTitle, { color: c.foreground }]}>
        {choice.target.name} · {money(deposit.amount)}
      </Text>
      <Text style={[styles.sectionCopy, { color: c.mutedForeground }]}>
        {choice.target.skippedPayday
          ? `The ${displayDate(choice.target.occurrenceDate)} payday was skipped. `
          : `Payday is ${displayDate(choice.target.occurrenceDate)}. `}
        Your deposit stays on {displayDate(deposit.date)}.
      </Text>
      {choice.entries.length > 0 ? <>
        <Text style={[styles.optionTitle, { color: c.foreground }]}>Is this the same paycheck?</Text>
        <Text style={[styles.sectionCopy, { color: c.mutedForeground }]}>
          {choice.entries.length === 1
            ? `You entered ${money(deposit.amount)} for ${choice.target.name} on ${displayDate(choice.entries[0].date)}. Replace that entry to count it once.`
            : `You have ${choice.entries.length} matching entries. Replace one to avoid counting the deposit twice.`}
        </Text>
        {choice.entries.map((entry, i) => {
          const shortDate = displayDate(entry.date, false);
          const duplicate = choice.entries.some(other => other !== entry && other.date === entry.date);
          const label = `Replace ${shortDate} entry${duplicate ? ` (#${i + 1})` : ""}`;
          return (
            <Pressable key={entry.id} accessibilityRole="button" accessibilityLabel={label}
              disabled={saving} onPress={() => onConfirm(entry)}
              style={({ pressed }) => [styles.primaryButton, { backgroundColor: c.primary, opacity: saving ? 0.55 : pressed ? 0.8 : 1 }]}>
              <Text style={[styles.primaryButtonText, { color: c.primaryForeground }]}>{label}</Text>
            </Pressable>
          );
        })}
      </> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={keepLabel} disabled={saving} onPress={() => onConfirm()}
        style={({ pressed }) => [choice.entries.length ? styles.secondaryButton : styles.primaryButton, {
          borderColor: c.border, backgroundColor: choice.entries.length ? c.card : c.primary,
          opacity: saving ? 0.55 : pressed ? 0.8 : 1,
        }]}>
        <Text style={[styles.primaryButtonText, { color: choice.entries.length ? c.foreground : c.primaryForeground }]}>
          {keepLabel}
        </Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Cancel" disabled={saving} onPress={onCancel} style={styles.cancelButton}>
        <Text style={[styles.cancelText, { color: c.foreground }]}>Cancel</Text>
      </Pressable>
    </View>
  );
}

function layoutBuckets(desktop: boolean, rows: React.ReactNode) {
  return desktop ? <View style={styles.bucketGrid}>{rows}</View> : rows;
}

const styles = StyleSheet.create({
  desktopGrid: { flexDirection: "row", gap: 18, alignItems: "flex-start", flexWrap: "wrap" },
  desktopControls: { flexGrow: 1, flexBasis: 322, maxWidth: 430, padding: 15, borderWidth: 1, borderRadius: 16 },
  desktopQueue: { flexGrow: 3, flexBasis: 380, minWidth: 0 },
  bucketGrid: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 15 },
  bucketTile: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 16, flexBasis: 322, flexGrow: 1, minWidth: 0 },
  heroIcon: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  filterRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  filterButton: { flex: 1, minHeight: 40, borderWidth: 1, borderRadius: 13, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  filterText: { fontSize: 12, fontFamily: "Inter_800ExtraBold" },
  paydaySwitch: { flexDirection: "row", gap: 4, padding: 4, borderRadius: 15, marginBottom: 10 },
  paydayOption: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 6, paddingVertical: 6 },
  earlyPrompt: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4, borderWidth: 1, borderRadius: 15 },
  bucketManager: { marginTop: 12, borderWidth: 1, borderRadius: 20, padding: 14 },
  bucketManagerHeader: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  bucketManagerTitle: { marginTop: 0 },
  bucketManagerCopy: { marginBottom: 0 },
  bucketMessage: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginTop: 10, fontSize: 12, fontFamily: "Inter_700Bold" },
  bucketRow: { paddingVertical: 12, gap: 10 },
  bucketNameRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  closedBadge: { fontSize: 10, fontFamily: "Inter_800ExtraBold", letterSpacing: 0.6, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 3 },
  bucketActions: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  bucketActionButton: { minHeight: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  bucketActionText: { fontSize: 12, fontFamily: "Inter_800ExtraBold" },
  archivedSection: { borderTopWidth: 1, marginTop: 4, paddingTop: 6 },
  archivedToggle: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 },
  archivedToggleText: { flex: 1, fontSize: 12, fontFamily: "Inter_700Bold" },
  archivedRow: { minHeight: 58, borderTopWidth: 1, paddingVertical: 12, flexDirection: "column", alignItems: "stretch", gap: 10 },
  undoCard: { marginTop: 10, borderWidth: 1, borderRadius: 14, padding: 12, flexDirection: "row", alignItems: "center", gap: 9 },
  undoText: { flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold" }, undoButton: { fontSize: 14, fontFamily: "Inter_800ExtraBold" },
  emptyCard: { marginTop: 12, borderWidth: 1, borderRadius: 20, padding: 24, alignItems: "center", gap: 8 },
  emptyTitle: { fontSize: 19, fontFamily: "Inter_800ExtraBold", textAlign: "center" },
  emptyText: { fontSize: 14, lineHeight: 21, fontFamily: "Inter_400Regular", textAlign: "center" },
  reviewCard: { marginTop: 12, borderWidth: 1, borderRadius: 20, padding: 16 },
  progressRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  progressText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  progressTrack: { height: 5, borderRadius: 3, overflow: "hidden", marginTop: 7 }, progressFill: { height: 5, borderRadius: 3 },
  transactionRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 11, paddingVertical: 18 },
  transactionCopy: { flexGrow: 1, flexBasis: 160, minWidth: 0 },
  transactionName: { fontSize: 17, fontFamily: "Inter_800ExtraBold" }, transactionMeta: { fontSize: 12, fontFamily: "Inter_500Medium", marginTop: 4 },
  transactionAmount: { flexShrink: 0, maxWidth: "100%", marginLeft: "auto", fontSize: 17, fontFamily: "Inter_800ExtraBold" },
  floSuggestion: { minHeight: 62, borderWidth: 1, borderRadius: 15, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 },
  useSuggestionText: { fontSize: 13, fontFamily: "Inter_800ExtraBold" },
  sectionTitle: { fontSize: 16, fontFamily: "Inter_800ExtraBold", marginTop: 4 },
  subsectionTitle: { fontSize: 15, fontFamily: "Inter_800ExtraBold", marginTop: 14 },
  sectionCopy: { fontSize: 13, lineHeight: 19, fontFamily: "Inter_400Regular", marginTop: 4, marginBottom: 10 },
  targetRow: { borderWidth: 1, borderRadius: 14, padding: 11, flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 },
  targetIcon: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  targetHeading: { flexDirection: "row", alignItems: "center", gap: 7 }, targetName: { flex: 1, fontSize: 14, lineHeight: 19, fontFamily: "Inter_700Bold" },
  suggested: { fontSize: 11, fontFamily: "Inter_800ExtraBold", letterSpacing: 0.7 },
  targetMeta: { fontSize: 12, lineHeight: 17, fontFamily: "Inter_500Medium", marginTop: 3 }, targetReason: { fontSize: 12, lineHeight: 17, fontFamily: "Inter_700Bold", marginTop: 3 },
  divider: { borderTopWidth: 1, marginVertical: 12 }, categoryRow: { gap: 8, paddingVertical: 4 },
  optionButton: { minHeight: 58, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, flexDirection: "row", alignItems: "center", gap: 10 },
  bucketButton: { minHeight: 64, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 },
  manageBucketsButton: { alignSelf: "flex-start", minHeight: 38, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4, marginBottom: 4 },
  manageBucketsText: { fontSize: 13, fontFamily: "Inter_700Bold" },
  optionCopy: { flex: 1 }, optionTitle: { fontSize: 14, fontFamily: "Inter_800ExtraBold" }, optionDescription: { fontSize: 12, lineHeight: 18, fontFamily: "Inter_400Regular", marginTop: 2 },
  categoryPill: { minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  categoryText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  skipButton: { minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 4 },
  skipText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.72)", alignItems: "center", justifyContent: "center", padding: 20 },
  modalCard: { width: "100%", maxWidth: 500, maxHeight: "88%", borderWidth: 1, borderRadius: 24, padding: 20, alignItems: "stretch" },
  floModalLogo: { alignItems: "center" },
  modalEyebrow: { fontSize: 11, fontFamily: "Inter_800ExtraBold", letterSpacing: 1, textAlign: "center", marginTop: 9 },
  modalTitle: { fontSize: 22, lineHeight: 29, fontFamily: "Inter_700Bold", textAlign: "center", marginTop: 8 },
  modalDescription: { fontSize: 13, lineHeight: 19, fontFamily: "Inter_400Regular", textAlign: "center", marginTop: 8 },
  amountBox: { borderRadius: 16, padding: 14, marginTop: 16, marginBottom: 12, gap: 9 },
  amountLine: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }, amountLabel: { flexGrow: 1, flexBasis: 120, minWidth: 0, fontSize: 13, fontFamily: "Inter_500Medium" }, amountValue: { flexShrink: 0, maxWidth: "100%", marginLeft: "auto", fontSize: 14, fontFamily: "Inter_800ExtraBold" },
  primaryButton: { minHeight: 52, borderRadius: 15, alignItems: "center", justifyContent: "center", paddingHorizontal: 14, marginTop: 8 },
  reviewSkippedButton: { width: "100%", marginTop: 8 },
  primaryButtonText: { fontSize: 13, fontFamily: "Inter_800ExtraBold", textAlign: "center" },
  secondaryButton: { minHeight: 48, borderRadius: 15, borderWidth: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 14, marginTop: 8 },
  secondaryButtonText: { fontSize: 13, fontFamily: "Inter_700Bold", textAlign: "center" },
  splitPrompt: { fontSize: 13, fontFamily: "Inter_700Bold", marginTop: 6, marginBottom: 5 },
  cancelButton: { minHeight: 42, alignItems: "center", justifyContent: "center", marginTop: 4 }, cancelText: { fontSize: 12, fontFamily: "Inter_700Bold" },
});
