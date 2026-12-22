import { moneyPrivacySearchSensitive } from "@/lib/moneyPrivacy";
import { MakeBillSavingsAvailable } from "@/components/MakeBillSavingsAvailable";
import { billSavingsNotice } from "@/lib/notificationCenter";
import { usePrivacyAlerts } from "@/hooks/usePrivacyAlerts";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyTextInput as TextInput, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { createTransactionNameResolver } from "@/lib/transactionNames";
import { AccountForecastPicker, accountForecastLabel } from "@/components/AccountForecastPicker";
import { accountMatchEligibility, resolveForecastAccountReference, transactionForecastAccountRef, type ForecastAccountRef } from "@/lib/accountForecasts";
import { pendingManualReplacementIds } from "@/lib/pendingManualReplacement";
import { MatchTypeFilters } from "@/components/MatchTypeFilters";
import { FloLogo } from "@/components/FloLogo";
import { activityTargetsForKind, matchTargetKindLabels, selectedMatchTargetKind, type MatchTargetKind, type MatchTargetSelection } from "@/lib/matchTargetFilters";
import { pendingMatchesForKind, strongestPendingMatch, pendingMatchKindLabels, type PendingMatchKind } from "@/lib/pendingMatchChooser";
import { parseMoneyInput } from "@/lib/moneyFormInput";

import Feather from "@expo/vector-icons/Feather";
import { PostedApprovalCard } from "@/components/PostedApprovalCard";
import { PendingBucketPicker } from "@/components/PendingBucketPicker";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Modal, Platform, ScrollView, SectionList, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PlannedTransferModal } from "@/components/PlannedTransferModal";
import { PlannedTransferManagerModal } from "@/components/PlannedTransferManager";
import { AddTransactionModal } from "@/components/AddTransactionModal";
import {
  AddBillModal,
  type AddBillInitialValues,
} from "@/components/AddBillModal";
import { BillSurplusModal } from "@/components/BillSurplusModal";
import {
  DebtPaymentAppliedModal,
  type DebtPaymentAppliedDetail,
} from "@/components/DebtPaymentAppliedModal";
import { DesktopActivityPage } from "@/components/desktop/DesktopActivityPage";
import { MerchantBadge } from "@/components/MerchantBadge";
import { MobileBrandHeader } from "@/components/MobileBrandHeader";
import { CommandPlusButton } from "@/components/CommandPlusButton";
import { DashboardSummaryCard } from "@/components/DashboardSummaryCard";
import { DataFreshnessLabel } from "@/components/DataFreshnessLabel";
import { EmptyState } from "@/components/EmptyState";
import { FullPaymentPromptModal } from "@/components/FullPaymentPromptModal";
import { GoalModal } from "@/components/GoalModal";
import { PremiumBackdrop } from "@/components/PremiumBackdrop";
import { PlanViewSelector } from "@/components/PlanViewSelector";
import { SnowballPreviewModal } from "@/components/SnowballPreviewModal";
import { UnplannedChargeModal } from "@/components/UnplannedChargeModal";
import colors from "@/constants/colors";
import { useAuth } from "@/context/AuthContext";
import type {
  Bill,
  ExtraPayment,
  PendingBankTransaction,
  SnowballFundingSource,
  Transaction,
} from "@/context/BudgetContext";
import { useBudget } from "@/context/BudgetContext";
import { useMembership } from "@/context/MembershipContext";
import { mixColor } from "@/lib/appearance";
import { calendarHighlightText } from "@/lib/calendarAppearance";
import { useColors } from "@/hooks/useColors";
import { useLocalDay } from "@/hooks/useLocalDay";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import { nextPlannedDebtPayment, snowballTargetDebtId } from "@/lib/billSurplusRouting";
import { isBillEligibleForUpcomingPlan } from "@/lib/billEligibility";
import { connectedCheckingObservedAnchor } from "@/lib/accounts";
import { adjacentBillMatchCandidates } from "@/lib/billMatchCandidates";
import {
  DESKTOP_MODAL_HANDLE,
  DESKTOP_MODAL_MATCH,
  DESKTOP_MODAL_OVERLAY,
  DESKTOP_MODAL_REGULAR,
} from "@/lib/desktopModal";
import { debtPaymentStatusLabel, formatForecastDateLabel, lowestForecastDate } from "@/lib/forecastDisplay";
import {
  canMatchExpenseToBill,
  confirmedBillMatchId,
  confirmedBillMatchOccurrenceDate,
  isCashFlowTransaction,
  isCheckingBalanceTransaction,
  isConfirmedBillMatch,
  isMatchedPaymentLowerThanPlanned,
  manualActivityMatchCandidates,
  rankBillMatches,
} from "@/lib/billMatching";
import {
  activityAmountOutsidePlannedBill,
  summarizeActivityMonth,
} from "@/lib/monthlySummary";
import { isValidDateInMonth } from "@/lib/schedule";
import { selectDepositoryTransactions } from "@/lib/ledgerEngine";
import type { SnowballProjectionResult } from "@/lib/snowball";
import {
  hasBucketRemainderFunding,
  latestBucketRemainderAvailableDate,
  resizeSnowballFundingSources,
} from "@/lib/snowballFunding";
import {
  isEligibleSpendingBucketMatch,
  spendingBucketMatch,
  bucketAvailability,
  bucketReservations,
  sumBucketHolds,
} from "@/lib/spendingBuckets";
import {
  buildForgottenBillDefaults,
  buildReviewQueue,
  forgottenBillSettlement,
  matchedIncomeOccurrenceAllocations,
  matchedOccurrenceAllocations,
  occurrenceKey,
  transactionDisplayName,
} from "@/lib/reviewCenter";
import {
  activePendingPlanMatches,
  pendingMatchStatusLabel,
  postedPendingApproval,
  matchesPendingTarget,
  unmatchedPendingTransactions,
} from "@/lib/pendingPlanMatches";
import {
  pendingChargeTransactionDraft,
  pendingDraftStaysInChargeMonth,
} from "@/lib/pendingTransactionDraft";
import { transactionDebt } from "@/lib/transactionDebt";
import { isInferredPendingBankHold } from "@/lib/plaidActivity";
import {
  readInterfacePreferences,
  updateInterfacePreferences,
} from "@/lib/interfacePreferences";
import {
  ACTIVITY_DATE_RANGE_OPTIONS,
  activityRunningBalancesFromDatedAnchor,
  activityTransactionUsesCheckingLedger,
  dateOnly,
  dateIsInActivityRange,
  isActivityRangeId,
  resolveActivityDateRange,
  summarizeActivityRange,
  summarizeActivitySnapshot,
  type ActivityRangeId,
} from "@/lib/activityRange";
import { exportActivityCsv } from "@/lib/activityCsv";
import { BudgetMatchingPanel } from "@/components/BudgetMatchingPanel";
import { ReviewCenter } from "@/components/ReviewCenter";
import { budgetMatchingMonth, pendingBucketCandidate, pendingBudgetMatchingRows, postedBudgetMatchingRows, type BudgetMatchingPeriod, type BudgetMatchingTab } from "@/lib/budgetMatching";


// ── Types ─────────────────────────────────────────────────────────────────────

type ActivitySource =
  | "transaction"
  | "bank_transaction"
  | "bill_payment"
  | "income"
  | "extra_payment"
  | "transfer";
type TypeFilter = "all" | "expense" | "income";
type SourceFilter = "all" | ActivitySource;
type SortOrder = "asc" | "desc";
const MODAL_HANDOFF_DELAY_MS = 350;
type MatchedPaymentPrompt = {
  transaction: Transaction;
  bill: Bill;
  budgeted: number;
  actual: number;
  occurrenceDate: string;
  month: number;
  year: number;
};

interface ActivityItem {
  id: string;
  date: string;
  amount: number;
  label: string;
  category: string;
  source: ActivitySource;
  editable: boolean;
  rawTx?: Transaction;
  extraPayment?: ExtraPayment;
  detail?: string; // human-readable explanation shown in detail sheet
  pending?: boolean;
  rawPending?: PendingBankTransaction;
  accountRef?: ForecastAccountRef | null;
  accountUnavailable?: boolean;
  pendingMatchLabel?: string;
  awaitingApproval?: boolean;
  autoMatching?: boolean;
  autoMatched?: boolean;
  logoRef?: string | null;
  debtName?: string;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const PENDING_YELLOW = "#ffda44";
const PENDING_MATCH_HELP =
  "FlowLedger automatically approves exact matches when posted payments sync. Changes need your review.";

const MONTH_NAMES_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function formatActivityMoney(value: number) {
  return Math.abs(value).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function ActivityRowMoney({
  amountLabel,
  balanceLabel,
  amountColor,
  mutedColor,
}: {
  amountLabel: string;
  balanceLabel?: string;
  amountColor: string;
  mutedColor: string;
}) {
  const [width, setWidth] = useState(0);
  const labelUnits = (label: string) => Array.from(label)
    .reduce((units, character) => units + (character === "." || character === "," ? 0.34 : 0.68), 0);
  const amountUnits = labelUnits(amountLabel);
  const balanceUnits = balanceLabel ? labelUnits(balanceLabel) : 0;
  // A stable natural width keeps ordinary amounts compact. The row caps this
  // column on smaller screens; text then fits that measured width in full.
  const naturalWidth = Math.ceil(Math.max(72, amountUnits * 15, balanceUnits * 10)) + 2;
  const amountSize = width > 0 ? Math.max(10, Math.min(15, Math.floor((width - 1) / amountUnits))) : 15;
  const balanceSize = width > 0 && balanceUnits > 0 ? Math.max(8, Math.min(10, Math.floor((width - 1) / balanceUnits))) : 10;

  return (
    <View
      style={[styles.txRight, { width: naturalWidth }]}
      onLayout={event => {
        const nextWidth = Math.floor(event.nativeEvent.layout.width);
        setWidth(current => current === nextWidth ? current : nextWidth);
      }}
    >
      <Text style={[styles.txAmount, { color: amountColor, fontSize: amountSize }]}>{amountLabel}</Text>
      {balanceLabel ? <Text style={[styles.txBalance, { color: mutedColor, fontSize: balanceSize }]}>{balanceLabel}</Text> : null}
    </View>
  );
}

function isAutoMatched(tx?: Transaction | null): boolean {
  return tx?.auto_matched === true
    && tx.source === "plaid"
    && tx.review_status === "matched"
    && !tx.pending && !tx.deleted_at && !tx.removed_at
    && tx.amount < 0
    && (tx.review_resolution === "bill" || tx.review_resolution === "manual" || tx.review_resolution === "goal");
}

function activityItemCountsInCashFlow(
  item: ActivityItem,
  _connectedAccounts: Parameters<typeof isCheckingBalanceTransaction>[1],
) {
  if (item.source === "transfer") return false;
  if (item.rawTx && !isCashFlowTransaction(item.rawTx)) return false;
  return true;
}

const SOURCE_META: Record<
  ActivitySource,
  {
    label: string;
    icon: React.ComponentProps<typeof Feather>["name"];
    color: string;
    description: string;
  }
> = {
  transaction: {
    label: "Manual",
    icon: "edit-3",
    color: "#6366f1",
    description: "Manually recorded transaction",
  },
  bank_transaction: {
    label: "Bank",
    icon: "credit-card",
    color: "#0f9b8e",
    description: "Imported securely from your connected bank",
  },
  bill_payment: {
    label: "Bill",
    icon: "file-text",
    color: "#f0b429",
    description: "Bill marked as paid in Monthly view",
  },
  income: {
    label: "Income",
    icon: "trending-up",
    color: "#22c55e",
    description: "Scheduled income occurrence",
  },
  extra_payment: {
    label: "Debt plan",
    icon: "zap",
    color: "#3b82f6",
    description: "Planned extra payment toward debt",
  },
  transfer: {
    label: "Transfer",
    icon: "repeat",
    color: "#64748b",
    description: "Reviewed movement between your accounts",
  },
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function activityBadgeKind(item: ActivityItem) {
  if (item.source === "transfer") return "transfer";
  if (item.source === "extra_payment" || item.debtName || item.category === "Debt") return "debt";
  if (item.source === "bill_payment") return "bill";
  return item.source === "income" || item.amount >= 0 ? "income" : "expense";
}

function formatDate(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return `${MONTH_NAMES_LONG[m - 1]} ${d}, ${y}`;
}

function formatDateLong(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return `${MONTH_NAMES_LONG[m - 1]} ${d}, ${y}`;
}

function activityMonthLabel(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  return `${MONTH_NAMES_LONG[month - 1]} ${year}`;
}

function todayIsoDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function nextDebtNameAfterPayment(
  debts: Bill[],
  debt: Bill,
  balanceAfter?: number,
) {
  if (balanceAfter === undefined || balanceAfter > 0.005) return undefined;
  return debts
    .filter(
      (item) =>
        item.is_debt && item.id !== debt.id && Number(item.balance) > 0.005,
    )
    .sort(
      (left, right) =>
        Number(left.balance) - Number(right.balance) ||
        left.name.localeCompare(right.name),
    )[0]?.name;
}

function groupByMonth(
  items: ActivityItem[],
): { title: string; data: ActivityItem[] }[] {
  const map = new Map<string, ActivityItem[]>();
  for (const item of items) {
    const [y, m] = item.date.split("-");
    const key = `${MONTH_NAMES_LONG[parseInt(m, 10) - 1]} ${y}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(item);
  }
  return Array.from(map.entries()).map(([title, data]) => ({ title, data }));
}

// ── Screen ────────────────────────────────────────────────────────────────────

type ActivityScreenProps = {
  presentation?: "activity" | "matching";
  matchingPeriod?: BudgetMatchingPeriod;
};

export function ActivityScreen({ presentation = "activity", matchingPeriod }: ActivityScreenProps = {}) {
  const matchingOnly = presentation === "matching";
  const { alert: privacyAlert, formError: privacyFormError } = usePrivacyAlerts();

  const c = useColors();
  const mint = c.isDark ? "#46d7be" : c.primary;
  const pendingAccent = c.isDark ? PENDING_YELLOW : "#735200";
  const pendingSurface = mixColor(c.background, PENDING_YELLOW, c.isDark ? 0.17 : 0.23);
  const onPrimary = calendarHighlightText(c.primary);
  const isDesktop = useDesktopExperience();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const routeParams = useLocalSearchParams<{
    editDebtPaymentId?: string;
    editDebtPaymentAt?: string;
    pendingId?: string;
    pendingAt?: string;
    activityId?: string;
    activityAt?: string;
    activityDate?: string;
    search?: string;
    category?: string;
    range?: string;
    add?: string;
  }>();
  const params: typeof routeParams = matchingOnly ? {} : routeParams;
  const { isFeatureLocked, bypassFeature } = useMembership();
  const {
    transactions,
    pendingBankTransactions,
    pendingPlanMatches,
    autoMatchingTransactionIds,
    autoBillSavings,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    deleteTransfer,
    bills,
    incomes,
    goals,
    overrides,
    extraPayments,
    categories,
    settings,
    accounts,
    connectedBankAccounts,
    transactionAccountIdentities,
    forecastAccounts,
    accountForecastReady,
    startupCoreReady,
    plannedTransfersReady,
    resolveTransactionAccountRef,
    canEditHousehold,
    householdTimeZone,
    getIncomeOccurrencesInMonth,
    getMonthlyBills,
    getBillOccurrencesInMonth,
    getBillOccurrenceAmount,
    getOverride,
    getBillEffectiveMonthlyTotal,
    getDailyBalances,
    getPaidAmount,
    finalizeBillPayment,
    setCustomAmount,
    getRemainingDebtPlanForMonth,
    matchTransactionToBill,
    unmatchTransactionFromBill,
    matchPendingTransactionToBucket,
    matchPendingTransactionToBill,
    matchPendingTransactionToManual,
    createTransactionForPendingCharge,
    removePendingPlanMatch,
    reconcileTransaction,
    undoTransactionReconciliation,
    removeReviewSurplusFunding,
    getExtraPayment,
    previewDebtSnowball,
    applyDebtSnowballPayment,
    removeDebtSnowballPayment,
    createSpendingBucketForTransaction,
    addBill,
    deleteBillMistake,
    activeHousehold,
    demoMode,
  } = useBudget();

  const [editModalVisible, setEditModalVisible] = useState(false);
  const [plannedTransferOpen, setPlannedTransferOpen] = useState(false);
  const [transferPlansOpen, setTransferPlansOpen] = useState(false);
  const [editTx, setEditTx] = useState<Transaction | null>(null);
  const [debtPaymentNotice, setDebtPaymentNotice] =
    useState<DebtPaymentAppliedDetail | null>(null);
  const [detailItem, setDetailItem] = useState<ActivityItem | null>(null);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [accountFilter, setAccountFilter] = useState<ForecastAccountRef | "unassigned" | null>(null);
  const forecastAccountByRef = useMemo(() => new Map(forecastAccounts.map(account => [account.ref, account])), [forecastAccounts]);
  const accountLabel = useCallback((ref: ForecastAccountRef | null | undefined) => {
    const account = ref ? forecastAccountByRef.get(ref) : undefined;
    return account ? accountForecastLabel(account) : ref ? "Account unavailable" : "Unassigned";
  }, [forecastAccountByRef]);
  const activityAccountLabel = useCallback((item: ActivityItem) => item.accountUnavailable ? "Account unavailable" : accountLabel(item.accountRef), [accountLabel]);
  const [showAutoMatches, setShowAutoMatches] = useState(false);
  const [matchingExpanded, setMatchingExpanded] = useState<boolean | null>(null);
  const [matchingTab, setMatchingTab] = useState<BudgetMatchingTab>("pending");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
  const [rangeFilter, setRangeFilter] = useState<ActivityRangeId>("this_month");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [search, setSearch] = useState("");
  const activityPreferenceReadyRef = useRef(false);
  const [filterModalVisible, setFilterModalVisible] = useState(false);

  useEffect(() => {
    if (matchingOnly || !user || !activeHousehold || demoMode) return;
    activityPreferenceReadyRef.current = false;
    let active = true;
    void readInterfacePreferences(user.id, activeHousehold.householdId).then(
      (preferences) => {
        if (!active) return;
        const saved = preferences.activity;
        if (saved) {
          if (isActivityRangeId(saved.range)) setRangeFilter(saved.range);
          else if (saved.range && /^\d{4}-\d{2}$/.test(saved.range)) {
            setRangeFilter("custom");
            const [year, month] = saved.range.split("-").map(Number);
            setCustomStartDate(`${saved.range}-01`);
            setCustomEndDate(
              `${saved.range}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`,
            );
          }
          if (saved.startDate) setCustomStartDate(saved.startDate);
          if (saved.endDate) setCustomEndDate(saved.endDate);
          if (saved.search) setSearch(saved.search);
          if (saved.category) setCategoryFilter(saved.category);
          if (
            saved.type === "all" ||
            saved.type === "expense" ||
            saved.type === "income"
          )
            setTypeFilter(saved.type);
          if (
            saved.account === "all" ||
            Object.hasOwn(SOURCE_META, saved.account ?? "")
          )
            setSourceFilter(saved.account as SourceFilter);
          if (saved.sort === "asc" || saved.sort === "desc")
            setSortOrder(saved.sort);
        }
        if (
          params.activityDate &&
          /^\d{4}-\d{2}-\d{2}$/.test(params.activityDate)
        ) {
          setRangeFilter("custom");
          setCustomStartDate(params.activityDate);
          setCustomEndDate(params.activityDate);
        } else if (params.range && isActivityRangeId(params.range)) {
          setRangeFilter(params.range);
        }
        if (params.search) setSearch(params.search);
        if (params.category) setCategoryFilter(params.category);
        activityPreferenceReadyRef.current = true;
      },
    );
    return () => {
      active = false;
    };
  }, [
    activeHousehold?.householdId,
    matchingOnly,
    params.activityAt,
    params.activityDate,
    params.category,
    params.range,
    params.search,
    user?.id,
  ]);

  const addRequestRef = useRef("");
  useEffect(() => {
    const requested = Array.isArray(params.add) ? params.add[0] : params.add;
    if (requested !== "1") { addRequestRef.current = ""; return; }
    if (!activeHousehold || !startupCoreReady || !accountForecastReady || !canEditHousehold) return;
    const token = `${user?.id}:${activeHousehold.householdId}:${activeHousehold.budgetId}:${requested}`;
    if (addRequestRef.current === token) return;
    addRequestRef.current = token;
    setEditTx(null);
    setEditModalVisible(true);
    router.setParams({ add: "" } as never);
  }, [params.add, router, user?.id, activeHousehold?.householdId, activeHousehold?.budgetId, startupCoreReady, accountForecastReady, canEditHousehold]);

  useEffect(() => {
    if (matchingOnly || !user || !activeHousehold || !activityPreferenceReadyRef.current)
      return;
    const timer = setTimeout(() => {
      void updateInterfacePreferences(user.id, activeHousehold.householdId, {
        activity: {
          range: rangeFilter,
          startDate: customStartDate,
          endDate: customEndDate,
          search,
          account: sourceFilter,
          category: categoryFilter,
          type: typeFilter,
          sort: sortOrder,
        },
      });
    }, 180);
    return () => clearTimeout(timer);
  }, [
    activeHousehold?.householdId,
    categoryFilter,
    customEndDate,
    customStartDate,
    matchingOnly,
    rangeFilter,
    search,
    sortOrder,
    sourceFilter,
    typeFilter,
    user?.id,
  ]);
  const [weeklySummaryVisible, setWeeklySummaryVisible] = useState(false);
  const [openedMatch, setMatchTxState] = useState<Transaction | null>(null);
  // Re-read an open bank charge after sync. Never approve the amount in a stale row.
  const matchTx = useMemo(() => {
    if (openedMatch?.source !== "plaid") return openedMatch;
    return transactions.find(row => row.id === openedMatch.id && row.source === "plaid"
      && row.plaid_transaction_id === openedMatch.plaid_transaction_id
      && row.plaid_account_id === openedMatch.plaid_account_id
      && !row.pending && !row.deleted_at && !row.removed_at && row.amount < 0
      && (!openedMatch.auto_matched || isAutoMatched(row))
      && (openedMatch.review_status !== "needs_review" || row.review_status === "needs_review")) ?? null;
  }, [openedMatch, transactions]);
  const [changingMatch, setChangingMatch] = useState(false);
  const approvingMatch = useRef(false);
  const savedMatch = useMemo(() => postedPendingApproval(matchTx, pendingPlanMatches, forecastAccounts),
    [matchTx, pendingPlanMatches, forecastAccounts]);
  const matchingAutomatically = !!matchTx && !!autoMatchingTransactionIds?.has(matchTx.id);
  const approval = changingMatch ? undefined : savedMatch;
  useEffect(() => { setChangingMatch(false); }, [matchTx?.amount, matchTx?.date, savedMatch?.id, savedMatch?.updated_at]);
  const [showOtherMatchAccounts, setShowOtherMatchAccounts] = useState(false);
  const [showOtherPendingAccounts, setShowOtherPendingAccounts] = useState(false);
  const [matchTargetSelection, setMatchTargetSelection] = useState<MatchTargetSelection>(null);
  const setMatchTx = useCallback((transaction: Transaction | null) => {
    setChangingMatch(false);
    setMatchTargetSelection(null);
    setShowOtherMatchAccounts(false);
    setMatchTxState(transaction);
  }, []);
  const matchTargetScope = `${user?.id ?? "demo"}:${activeHousehold?.householdId ?? "personal"}:${matchTx?.id ?? ""}`;
  const matchTargetKind = selectedMatchTargetKind(matchTargetSelection, matchTargetScope);
  useEffect(() => { setMatchTargetSelection(null); }, [matchTargetScope]);
  const [unplannedChargeTx, setUnplannedChargeTx] =
    useState<Transaction | null>(null);
  const [forgottenBillVisible, setForgottenBillVisible] = useState(false);
  const [pendingMatchKind, setPendingMatchKind] = useState<PendingMatchKind | null>(null);
  const [pendingMatchTx, setPendingMatchTxState] =
    useState<PendingBankTransaction | null>(null);
  const [choosingBucket, setChoosingBucket] = useState(false);
  const setPendingMatchTx = useCallback((pending: PendingBankTransaction | null, chooseBucket = false) => {
    setChoosingBucket(Boolean(pending) && chooseBucket);
    setPendingMatchKind(null);
    setShowOtherPendingAccounts(false);
    setPendingMatchTxState(pending && !isInferredPendingBankHold(pending) ? pending : null);
  }, []);
  const [pendingTransactionSource, setPendingTransactionSource] =
    useState<PendingBankTransaction | null>(null);
  const [savingMatch, setSavingMatch] = useState(false);
  const [fullPaymentPrompt, setFullPaymentPrompt] =
    useState<MatchedPaymentPrompt | null>(null);
  const [queuedFullPaymentPrompt, setQueuedFullPaymentPrompt] =
    useState<MatchedPaymentPrompt | null>(null);
  const [surplusPrompt, setSurplusPrompt] =
    useState<MatchedPaymentPrompt | null>(null);
  const [queuedSurplusPrompt, setQueuedSurplusPrompt] =
    useState<MatchedPaymentPrompt | null>(null);
  const [surplusPaymentDate, setSurplusPaymentDate] = useState(todayIsoDate());
  const [surplusRouteMode, setSurplusRouteMode] = useState<"next" | "date">(
    "next",
  );
  const [editExtraPayment, setEditExtraPayment] = useState<ExtraPayment | null>(
    null,
  );
  const [editExtraAmount, setEditExtraAmount] = useState("");
  const [editExtraDate, setEditExtraDate] = useState("");
  const [editExtraPreview, setEditExtraPreview] =
    useState<SnowballProjectionResult | null>(null);
  const [savingExtraPayment, setSavingExtraPayment] = useState(false);
  const [postedBucketDraft, setPostedBucketDraft] = useState<{
    transactionId: string;
    name: string;
    amount: number;
    date: string;
  } | null>(null);
  const assigningBucket = useRef(false);
  const assignmentScope = useMemo(() => ({ user: user?.id, household: activeHousehold?.householdId, budget: activeHousehold?.budgetId, demoMode, canEditHousehold }),
    [user?.id, activeHousehold?.householdId, activeHousehold?.budgetId, demoMode, canEditHousehold]);
  const liveAssignmentScope = useRef<typeof assignmentScope | null>(null);
  useEffect(() => {
    liveAssignmentScope.current = assignmentScope;
    return () => { liveAssignmentScope.current = null; };
  }, [assignmentScope]);
  const bucketHandoff = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handledExtraPaymentRouteRef = useRef("");
  const handledPendingRouteRef = useRef("");
  const handledActivityRouteRef = useRef("");
  const fullPaymentConfirmingRef = useRef("");
  useEffect(() => {
    setAccountFilter(null);
    setMatchTx(null);
    setPendingMatchTx(null);
    setPendingTransactionSource(null);
    setPostedBucketDraft(null);
    setDetailItem(null);
    setEditTx(null);
    setEditModalVisible(false);
    setPlannedTransferOpen(false);
    setTransferPlansOpen(false);
    return () => {
      if (bucketHandoff.current !== null) clearTimeout(bucketHandoff.current);
      bucketHandoff.current = null;
    };
  }, [user?.id, activeHousehold?.householdId, activeHousehold?.budgetId, demoMode, setMatchTx, setPendingMatchTx]);
  useEffect(() => {
    if (!matchingOnly) return;
    setShowAutoMatches(false);
    setMatchTx(null);
    setPendingMatchTx(null);
    setPendingTransactionSource(null);
    setEditModalVisible(false);
    setDetailItem(null);
  }, [accountFilter, matchingOnly, matchingPeriod?.month, matchingPeriod?.year, matchingTab, setMatchTx, setPendingMatchTx]);
  useBackDismiss(!!detailItem, () => setDetailItem(null));
  useBackDismiss(filterModalVisible, () => setFilterModalVisible(false));
  useBackDismiss(weeklySummaryVisible, () => setWeeklySummaryVisible(false));
  useBackDismiss(!!matchTx, () => setMatchTx(null));
  useBackDismiss(!!pendingMatchTx, () => { if (!assigningBucket.current) setPendingMatchTx(null); });

  useEffect(() => {
    if (matchTx || fullPaymentPrompt || !queuedFullPaymentPrompt) return;
    const timer = setTimeout(() => {
      setFullPaymentPrompt(queuedFullPaymentPrompt);
      setQueuedFullPaymentPrompt(null);
    }, MODAL_HANDOFF_DELAY_MS);
    return () => clearTimeout(timer);
  }, [fullPaymentPrompt, matchTx, queuedFullPaymentPrompt]);

  useEffect(() => {
    if (fullPaymentPrompt || surplusPrompt || !queuedSurplusPrompt) return;
    const timer = setTimeout(() => {
      setSurplusPrompt(queuedSurplusPrompt);
      setQueuedSurplusPrompt(null);
    }, MODAL_HANDOFF_DELAY_MS);
    return () => clearTimeout(timer);
  }, [fullPaymentPrompt, queuedSurplusPrompt, surplusPrompt]);

  useEffect(() => {
    if (!pendingTransactionSource || pendingMatchTx || editModalVisible) return;
    const timer = setTimeout(() => {
      setEditTx(null);
      setEditModalVisible(true);
    }, MODAL_HANDOFF_DELAY_MS);
    return () => clearTimeout(timer);
  }, [editModalVisible, pendingMatchTx, pendingTransactionSource]);

  const webTopPad = Platform.OS === "web" ? 4 : 0;
  const activityTopInset =
    Platform.OS === "android" ? Math.max(insets.top, 28) : insets.top;
  const listBottomPadding = insets.bottom + (Platform.OS === "web" ? 128 : 118);
  const localDay = useLocalDay();
  const activeDateRange = useMemo(
    () =>
      resolveActivityDateRange(
        rangeFilter,
        new Date(`${localDay}T12:00:00`),
        customStartDate,
        customEndDate,
      ),
    [customEndDate, customStartDate, rangeFilter, localDay],
  );
  const matchingMonth = matchingPeriod?.month ?? Number(localDay.slice(5, 7)) - 1;
  const matchingYear = matchingPeriod?.year ?? Number(localDay.slice(0, 4));
  const matchingReady = startupCoreReady && accountForecastReady && Boolean(activeHousehold);
  const inlinePendingRows = useMemo(() => matchingOnly && matchingReady
    ? pendingBudgetMatchingRows(pendingBankTransactions, { month: matchingMonth, year: matchingYear }, accountFilter,
      row => transactionForecastAccountRef({ source: "plaid", plaid_account_id: row.plaid_account_id }, forecastAccounts)) : [],
  [accountFilter, forecastAccounts, matchingMonth, matchingOnly, matchingReady, matchingYear, pendingBankTransactions]);
  const inlinePostedQueue = useMemo(() => matchingOnly && matchingReady
    ? postedBudgetMatchingRows(transactions, { month: matchingMonth, year: matchingYear }, accountFilter, resolveTransactionAccountRef) : [],
  [accountFilter, matchingMonth, matchingOnly, matchingReady, matchingYear, resolveTransactionAccountRef, transactions]);
  const inlinePostedRows = useMemo(() => inlinePostedQueue.filter(row => !autoMatchingTransactionIds?.has(row.id)),
    [inlinePostedQueue, autoMatchingTransactionIds]);
  // Zero Budget replaces the ordinary Activity feed. Keep completed matches
  // reachable here without adding them to the count of payments needing review.
  const inlineAutoMatches = useMemo(() => {
    if (!matchingOnly || !matchingReady || isFeatureLocked("transaction_matching")) return [];
    const month = budgetMatchingMonth({ month: matchingMonth, year: matchingYear });
    if (!month) return [];
    return transactions.filter(row => {
      if (!isAutoMatched(row) || !row.date.startsWith(`${month}-`)) return false;
      if (accountFilter === null) return true;
      const ref = resolveTransactionAccountRef(row);
      return accountFilter === "unassigned" ? ref === null : ref === accountFilter;
    }).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  }, [accountFilter, isFeatureLocked, matchingMonth, matchingOnly, matchingReady, matchingYear, resolveTransactionAccountRef, transactions]);
  const inlineLiveMatches = useMemo(() => activePendingPlanMatches(pendingPlanMatches, pendingBankTransactions), [pendingPlanMatches, pendingBankTransactions]);
  const canAssignBucket = matchingReady && canEditHousehold && !isFeatureLocked("transaction_matching");
  function pendingBucketFor(id: string) {
    const charge = pendingBankTransactions.find(row => row.plaid_transaction_id === id);
    const match = inlineLiveMatches.find(item => item.pending_plaid_transaction_id === id);
    if (!charge || !transactionForecastAccountRef({ source: "plaid", plaid_account_id: charge.plaid_account_id }, forecastAccounts)) return null;
    return pendingBucketCandidate(charge, canAssignBucket, match);
  }
  function openPendingBucket(id: string) {
    if (savingMatch || bucketHandoff.current !== null) return;
    const charge = pendingBankTransactions.find(row => row.plaid_transaction_id === id);
    if (!charge || !pendingBucketFor(id)) {
      privacyAlert("Charge unavailable", "Check the latest pending payment in Activity.");
      return;
    }
    if (pendingMatchTx) {
      setChoosingBucket(true);
      return;
    }
    if (!detailItem) {
      setPendingMatchTx(charge, true);
      return;
    }
    setDetailItem(null);
    bucketHandoff.current = setTimeout(() => {
      bucketHandoff.current = null;
      if (liveAssignmentScope.current === assignmentScope) setPendingMatchTx(charge, true);
    }, MODAL_HANDOFF_DELAY_MS);
  }
  function renderPendingBucketAction(pending?: PendingBankTransaction | null) {
    if (!pending) return null;
    const candidate = pendingBucketFor(pending.plaid_transaction_id);
    if (!candidate) return null;
    const { name, assignment } = candidate;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={assignment ? `Change bucket for ${name}` : `Assign to bucket for ${name}`}
        accessibilityHint="Choose an existing spending bucket"
        disabled={savingMatch}
        onPress={() => openPendingBucket(candidate.pendingId)}
        style={({ pressed }) => [
          styles.pendingCreateTransactionButton,
          {
            borderColor: c.primary + "66",
            backgroundColor: c.primary + "12",
            opacity: savingMatch ? 0.55 : pressed ? 0.8 : 1,
          },
        ]}
      >
        <View style={[styles.matchIcon, { backgroundColor: c.primary + "22" }]}>
          <Feather name="archive" size={18} color={c.primary} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.matchRowTitle, { color: c.foreground }]}>{assignment ? "Change bucket" : "Assign to bucket"}</Text>
          <Text style={[styles.matchRowMeta, { color: c.mutedForeground }]}>
            {assignment ? `Assigned to ${assignment.target_name}` : "Choose an existing spending bucket."}
          </Text>
        </View>
        <Feather name="chevron-right" size={17} color={c.mutedForeground} />
      </Pressable>
    );
  }
  const currentActivityMonth = localDay.slice(0, 7);
  const monthFilter =
    activeDateRange.startDate?.slice(0, 7) ?? currentActivityMonth;
  // BudgetContext already loads the complete, account-aware transaction ledger
  // with keyset paging. Re-querying its first 100 rows here delayed Activity,
  // duplicated network/JSON work, and made totals look artificially partial.
  const activityTransactions = useMemo(() => {
    if (matchingOnly) return [];
    return selectDepositoryTransactions(
      transactions,
      transactionAccountIdentities,
    ).included;
  }, [matchingOnly, transactionAccountIdentities, transactions]);


  const historyHasMore = false;

  // ── Build unified activity feed ───────────────────────────────────────────
  const allActivity = useMemo((): ActivityItem[] => {
    if (matchingOnly) return [];
    const items: ActivityItem[] = [];
    const today = new Date(`${localDay}T12:00:00`);
    const currentMonth = today.getMonth();
    const currentYear = today.getFullYear();
    const snowballMatches = matchedOccurrenceAllocations(
      activityTransactions,
      "extra_principal",
      "snowball",
    );
    const activityBills = new Map(bills.map(bill => [bill.id, bill]));
    const confirmedBillMatchKeys = new Set(
      activityTransactions
        .filter(isConfirmedBillMatch)
        .flatMap((transaction) => {
          const billId = confirmedBillMatchId(transaction);
          if (!billId) return [];
          const [year, month] = (
            confirmedBillMatchOccurrenceDate(transaction) ?? transaction.date
          )
            .split("-")
            .map(Number);
          return [`${billId}:${year}:${month - 1}`];
        }),
    );

    // Pending Plaid rows are previews only. They stay outside the authoritative
    // transaction list so forecasts, reports, matching, and totals cannot count them.
    const livePendingMatches = activePendingPlanMatches(
      pendingPlanMatches,
      pendingBankTransactions,
    );
    const linkedIds = new Set(livePendingMatches.filter(m => m.status === "ready_review").map(m => m.posted_transaction_id));
    for (const pending of pendingBankTransactions) {
      const pendingMatch = livePendingMatches.find(
        (match) =>
          match.pending_plaid_transaction_id === pending.plaid_transaction_id,
      );
      const accountRef = transactionForecastAccountRef({ source: "plaid", plaid_account_id: pending.plaid_account_id }, forecastAccounts, true);
      items.push({
        accountRef, accountUnavailable: !accountRef,
        id: `pending-${pending.plaid_transaction_id}`,
        date: pending.transaction_date,
        amount: pending.amount,
        label: pending.merchant_name || pending.name,
        category: pending.category || "Other",
        source: "bank_transaction",
        editable: false,
        pending: true,
        rawPending: pending,
        logoRef: pendingMatch?.target_type === "bill"
          ? activityBills.get(pendingMatch.target_id)?.merchant_logo_ref : null,
        pendingMatchLabel: pendingMatch
          ? pendingMatch.target_type === "bucket" ? `Bucket · ${pendingMatch.target_name}` : pendingMatchStatusLabel(pendingMatch)
          : undefined,
        detail: isInferredPendingBankHold(pending)
          ? "Estimated from your bank's balance difference. Transaction details are not available yet. Match the charge when it appears."
          : pendingMatch?.target_type === "bucket"
            ? `Assigned to ${pendingMatch.target_name}. ${PENDING_MATCH_HELP}`
          : pendingMatch
            ? `${pendingMatchStatusLabel(pendingMatch)} for ${pendingMatch.target_name}. ${PENDING_MATCH_HELP}`
            : "Pending at your bank. FlowLedger is showing this as a preview and will not count it until it posts.",
      });
    }

    // 1. Manual and bank transactions. Confirmed matches are presented as
    // the actual bill payment instead of a second, separate expense.
    for (const tx of activityTransactions) {
      const matchedBillId = confirmedBillMatchId(tx);
      const matchedBill = matchedBillId
        ? activityBills.get(matchedBillId)
        : undefined;
      const confirmedMatch = Boolean(matchedBill && isConfirmedBillMatch(tx));
      const matchedIncome = tx.linked_income_id
        ? incomes.find((income) => income.id === tx.linked_income_id)
        : undefined;
      const selectedDebt = transactionDebt(tx, bills);
      const allocationDetail = (tx.review_allocations ?? [])
        .map((allocation) => {
          if (
            allocation.type === "bill" ||
            allocation.type === "income" ||
            allocation.type === "planned_expense"
          )
            return `${allocation.name ?? allocation.type} $${allocation.amount.toFixed(2)}`;
          if (allocation.type === "extra_principal")
            return `Extra principal $${allocation.amount.toFixed(2)}`;
          if (allocation.type === "category")
            return `${allocation.category ?? "Other"} $${allocation.amount.toFixed(2)}`;
          return `Transfer $${allocation.amount.toFixed(2)}`;
        })
        .join(" · ");
      const source: ActivitySource = confirmedMatch
        ? "bill_payment"
        : matchedIncome
          ? "income"
          : tx.review_status === "transfer"
            ? "transfer"
            : tx.source === "plaid"
              ? "bank_transaction"
              : "transaction";
      const accountRef = transactionForecastAccountRef(tx, forecastAccounts, true);
      items.push({
        accountRef, accountUnavailable: !accountRef && Boolean(tx.plaid_account_id || tx.account_id || tx.forecast_account_ref || tx.source === "plaid"),
        id: `tx-${tx.id}`,
        date: tx.date,
        amount: tx.amount,
        label: transactionDisplayName(
          tx,
          confirmedMatch ? matchedBill!.name : matchedIncome?.name,
        ),
        category: confirmedMatch
          ? matchedBill!.category
          : matchedIncome
            ? "Income"
            : tx.category,
        source,
        editable: true,
        rawTx: tx,
        autoMatched: isAutoMatched(tx),
        autoMatching: autoMatchingTransactionIds?.has(tx.id),
        awaitingApproval: !autoMatchingTransactionIds?.has(tx.id) && linkedIds.has(tx.id) && !!postedPendingApproval(tx, livePendingMatches, forecastAccounts),
        logoRef: matchedBill?.merchant_logo_ref ?? (selectedDebt
          ? activityBills.get(selectedDebt.id)?.merchant_logo_ref : null),
        debtName: selectedDebt?.name,
        detail:
          allocationDetail ||
          (tx.note ? `${tx.note} · ${tx.category}` : tx.category),
      });
    }

    // 2. Bill payments — overrides where paid_amount > 0
    for (const override of overrides) {
      const bill = activityBills.get(override.bill_id);
      if (!bill) continue;
      if (
        confirmedBillMatchKeys.has(
          `${override.bill_id}:${override.year}:${override.month}`,
        )
      )
        continue;
      const extraApplied = extraPayments
        .filter(
          (ep) => ep.month === override.month && ep.year === override.year,
        )
        .flatMap((ep) => ep.allocations)
        .filter((allocation) => allocation.billId === override.bill_id)
        .reduce((sum, allocation) => sum + allocation.payment, 0);
      const regularPaid = Math.max(0, override.paid_amount - extraApplied);
      if (regularPaid <= 0) continue;
      const dueDay = override.custom_due_day ?? bill.due_day;
      const daysInMonth = new Date(
        override.year,
        override.month + 1,
        0,
      ).getDate();
      const day = Math.min(dueDay, daysInMonth);
      const date =
        override.paid_date ??
        `${override.year}-${String(override.month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const accountRef = resolveForecastAccountReference(bill.funding_account_ref, forecastAccounts, true);
      items.push({
        accountRef, accountUnavailable: Boolean(bill.funding_account_ref && !accountRef),
        id: `bill-${override.id}`,
        date,
        amount: -regularPaid,
        label: bill.name,
        logoRef: bill.merchant_logo_ref,
        category: bill.category,
        source: "bill_payment",
        editable: false,
        detail: `${regularPaid.toFixed(2)} paid on ${MONTH_NAMES_LONG[override.month]} ${day}, ${override.year}`,
      });
    }

    // 3. Income occurrences — past 24 months plus every occurrence in the current month.
    // Matched deposits replace their planned occurrence instead of being added twice.
    const incomeOccurrenceMatches = matchedIncomeOccurrenceAllocations(activityTransactions, incomes);
    for (let i = 24; i >= 0; i--) {
      const totalMonths = currentYear * 12 + currentMonth - i;
      const m = totalMonths % 12;
      const y = Math.floor(totalMonths / 12);
      const occurrences = getIncomeOccurrencesInMonth(m, y);
      for (const { income, days, effectiveAmount } of occurrences) {
        for (const day of days) {
          const date = `${y}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const match = incomeOccurrenceMatches.get(
            occurrenceKey(income.id, date),
          );
          const remaining = !match
            ? effectiveAmount
            : match.settlement === "partial"
              ? Math.max(
                  0,
                  Number(match.plannedAmount ?? effectiveAmount) -
                    Number(match.amount || 0),
                )
              : 0;
          if (remaining <= 0.005) continue;
          const accountRef = resolveForecastAccountReference(income.deposit_account_ref, forecastAccounts, true);
          items.push({
            accountRef, accountUnavailable: Boolean(income.deposit_account_ref && !accountRef),
            id: `income-${income.id}-${date}`,
            date,
            amount: remaining,
            label: income.name,
            category: "Income",
            source: "income",
            editable: false,
            detail: `${income.frequency.charAt(0).toUpperCase() + income.frequency.slice(1)} income — $${remaining.toFixed(2)} on ${formatDateLong(date)}`,
          });
        }
      }
    }

    // 4. Extra debt payments
    for (const ep of extraPayments) {
      const date =
        ep.payment_date ??
        `${ep.year}-${String(ep.month + 1).padStart(2, "0")}-01`;
      const remainingAllocations = ep.allocations
        .map((allocation) => {
          const match = snowballMatches.get(
            occurrenceKey(allocation.billId, date),
          );
          const remaining = !match
            ? allocation.payment
            : match.settlement === "partial"
              ? Math.max(
                  0,
                  Number(match.plannedAmount ?? allocation.payment) -
                    Number(match.amount || 0),
                )
              : 0;
          return { ...allocation, payment: remaining };
        })
        .filter((allocation) => allocation.payment > 0.005);
      const remainingAmount = remainingAllocations.reduce(
        (sum, allocation) => sum + allocation.payment,
        0,
      );
      if (remainingAmount <= 0.005) continue;
      const names = remainingAllocations.map((a) => a.billName).join(", ");
      const funding = (ep.sources ?? [])
        .map((source) =>
          source.type === "bill_surplus"
            ? `${source.billName ?? "bill"} surplus`
            : source.type === "bucket_remainder"
              ? `${source.bucketName ?? "Spending"} bucket remainder`
              : "manual safe extra",
        )
        .join(", ");
      const status = debtPaymentStatusLabel(
        date,
        (ep.sources ?? []).some((source) => source.pendingBalanceApply),
      );
      const accountRef = resolveForecastAccountReference(ep.funding_account_ref, forecastAccounts, true);
      items.push({
        accountRef, accountUnavailable: Boolean(ep.funding_account_ref && !accountRef),
        id: `extra-${ep.id}`,
        date,
        amount: -remainingAmount,
        label: names || "Extra debt payment",
        category: "Debt",
        source: "extra_payment",
        editable: true,
        extraPayment: ep,
        detail: `$${remainingAmount.toFixed(2)} ${status} ${status === "scheduled" ? "for" : "to"} ${names || "debt accounts"} on ${formatDateLong(date)}${funding ? ` · Funded by ${funding}` : ""}`,
      });
    }

    return items;
  }, [
    matchingOnly,
    localDay,
    activityTransactions,
    autoMatchingTransactionIds,
    pendingBankTransactions,
    pendingPlanMatches,
    overrides,
    bills,
    incomes,
    extraPayments,
    getIncomeOccurrencesInMonth,
    forecastAccounts,
  ]);

  // ── Filter & sort ─────────────────────────────────────────────────────────
  const categoryOptions = useMemo(
    () =>
      Array.from(new Set(allActivity.map((t) => t.category))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [allActivity],
  );

  const activeFilterCount = [
    rangeFilter !== "this_month",
    typeFilter !== "all",
    sourceFilter !== "all",
    accountFilter !== null,
    categoryFilter !== "all",
    sortOrder !== "desc",
  ].filter(Boolean).length;

  const hasActiveFilters = activeFilterCount > 0 || search.trim().length > 0;

  const clearFilterSelections = () => {
    setRangeFilter("this_month");
    setCustomStartDate("");
    setCustomEndDate("");
    setTypeFilter("all");
    setSourceFilter("all");
    setAccountFilter(null);
    setCategoryFilter("all");
    setSortOrder("desc");
  };

  const clearFilters = () => {
    clearFilterSelections();
    setSearch("");
  };

  const filtered = useMemo(() => {
    const today = localDay;
    let list = allActivity.filter(
      (item) =>
        dateIsInActivityRange(item.date, activeDateRange) &&
        (item.pending || item.date <= today),
    );
    if (typeFilter === "expense") list = list.filter((t) => t.amount < 0);
    if (typeFilter === "income") list = list.filter((t) => t.amount > 0);
    if (sourceFilter !== "all")
      list = list.filter((t) => t.source === sourceFilter);
    if (categoryFilter !== "all")
      list = list.filter((t) => t.category === categoryFilter);
    if (accountFilter === "unassigned") list = list.filter(item => !item.accountRef && !item.accountUnavailable);
    else if (accountFilter) list = list.filter(item => item.accountRef === accountFilter);

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (t) =>
          t.label.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          SOURCE_META[t.source].label.toLowerCase().includes(q) ||
          activityAccountLabel(t).toLowerCase().includes(q),
      );
    }
    list.sort((a, b) =>
      sortOrder === "asc"
        ? a.date.localeCompare(b.date)
        : b.date.localeCompare(a.date),
    );
    return list;
  }, [
    localDay,
    allActivity,
    activeDateRange,
    typeFilter,
    sourceFilter,
    accountFilter,
    activityAccountLabel,
    categoryFilter,
    search,
    sortOrder,
  ]);

  const sections = useMemo(() => groupByMonth(filtered), [filtered]);

  const runningBalanceById = useMemo(() => {
    if (matchingOnly) return new Map<string, number>();
    const today = localDay;
    if (historyHasMore || accountFilter === "unassigned") return new Map<string, number>();
    if (accountFilter) {
      const account = forecastAccountByRef.get(accountFilter);
      if (!account || account.currentBalance === null || !account.asOfDate || account.unavailableReason
        || (activeDateRange.startDate && activeDateRange.startDate > account.asOfDate)
        || (activeDateRange.endDate && activeDateRange.endDate < today)) return new Map<string, number>();
      const provisionalIds = pendingManualReplacementIds(activityTransactions, pendingPlanMatches, transactionAccountIdentities, bills);
      const ledger = activityTransactions.filter(transaction => transaction.date <= today && !provisionalIds.has(transaction.id)
        && transactionForecastAccountRef(transaction, forecastAccounts, true) === accountFilter)
        .map(transaction => ({ id: `tx-${transaction.id}`, date: transaction.date, amount: transaction.amount }));
      return activityRunningBalancesFromDatedAnchor({ balance: account.currentBalance, date: account.asOfDate }, ledger);
    }
    const hasConnectedChecking = connectedBankAccounts.some(
      (account) => account.is_active && account.account_subtype === "checking",
    );
    const manualChecking = accounts.filter(
      (account) => account.is_active && account.account_type === "checking",
    );
    const manualObservationDates = Array.from(
      new Set(manualChecking.map((account) => account.balance_as_of)),
    );
    const manualAnchor =
      manualChecking.length > 0 && manualObservationDates.length === 1
        ? {
            balance: manualChecking.reduce(
              (sum, account) => sum + account.current_balance,
              0,
            ),
            date: manualObservationDates[0],
          }
        : null;
    const balanceAnchor = hasConnectedChecking
      ? connectedCheckingObservedAnchor(
          connectedBankAccounts,
          householdTimeZone,
        )
      : manualAnchor;
    if (
      !balanceAnchor ||
      (activeDateRange.startDate &&
        activeDateRange.startDate > balanceAnchor.date) ||
      (activeDateRange.endDate && activeDateRange.endDate < today)
    )
      return new Map<string, number>();
    const provisionalManualIds = pendingManualReplacementIds(activityTransactions, pendingPlanMatches, transactionAccountIdentities, bills);
    const authoritativeCheckingLedger = activityTransactions
      .filter(transaction => !provisionalManualIds.has(transaction.id))
      .filter(
        (transaction) =>
          transaction.date <= today &&
          activityTransactionUsesCheckingLedger(
            transaction,
            accounts,
            isCheckingBalanceTransaction(
              transaction,
              transactionAccountIdentities,
            ),
          ),
      )
      .map((transaction) => ({
        id: `tx-${transaction.id}`,
        date: transaction.date,
        amount: transaction.amount,
      }));
    return activityRunningBalancesFromDatedAnchor(
      balanceAnchor,
      authoritativeCheckingLedger,
    );
  }, [
    matchingOnly,
    localDay,
    accounts,
    activeDateRange.endDate,
    activeDateRange.startDate,
    activityTransactions,
    connectedBankAccounts,
    historyHasMore,
    householdTimeZone,
    transactionAccountIdentities,
    pendingPlanMatches,
    bills,
    accountFilter,
    forecastAccountByRef,
    forecastAccounts,
  ]);

  const exportVisibleActivity = useCallback(() => {
    const exported = exportActivityCsv(
      filtered.map((item) => ({
        date: item.date,
        description: item.label,
        category: item.category,
        account: activityAccountLabel(item),
        amount: item.amount,
        type: SOURCE_META[item.source].label,
        appliedDebt: item.debtName,
        note: item.rawTx?.note,
        runningBalance: runningBalanceById.get(item.id),
      })),
    );
    if (!exported)
      privacyAlert(
        "CSV export",
        "CSV export is available in the website and installed web app.",
      );
  }, [activityAccountLabel, filtered, runningBalanceById]);

  const activityReviewCount = useMemo(
    () => matchingOnly ? 0 : buildReviewQueue(transactions, localDay)
      .filter(row => !autoMatchingTransactionIds?.has(row.id)).length,
    [matchingOnly, transactions, localDay, autoMatchingTransactionIds],
  );
  const unmatchedPendingActivity = useMemo(
    () => matchingOnly ? [] :
      unmatchedPendingTransactions(
        pendingPlanMatches,
        pendingBankTransactions,
      ).filter((transaction) => Number(transaction.amount) < -0.005),
    [matchingOnly, pendingBankTransactions, pendingPlanMatches],
  );
  const pendingActivityCount = unmatchedPendingActivity.length;

  // ── Summary stats ─────────────────────────────────────────────────────────
  const monthSummaryBasis = useMemo(() => {
    if (matchingOnly) return { title: "", income: 0, out: 0, net: 0, weeks: [] as Array<{ startDay: number; endDay: number; total: number; label: string }> };
    const [year, monthNumber] = monthFilter.split("-").map(Number);
    const monthIndex = monthNumber - 1;
    const debtPlan = getRemainingDebtPlanForMonth(monthIndex, year);
    const plannedBillEntries = getMonthlyBills(monthIndex, year)
      .filter(isBillEligibleForUpcomingPlan)
      .filter((bill) => !bill.is_debt || !debtPlan)
      .flatMap((bill) => {
        const occurrenceDays = getBillOccurrencesInMonth(
          bill,
          monthIndex,
          year,
        );
        const monthlyTotal = getBillEffectiveMonthlyTotal(
          bill,
          monthIndex,
          year,
        );
        if (occurrenceDays.length === 0 || monthlyTotal <= 0.005) return [];
        const amountPerOccurrence = monthlyTotal / occurrenceDays.length;
        return occurrenceDays.map((day) => ({
          date: `${monthFilter}-${String(day).padStart(2, "0")}`,
          amount: -amountPerOccurrence,
        }));
      });
    const plannedDebtEntries =
      debtPlan?.allocations.map((allocation) => ({
        date: allocation.date,
        amount: -allocation.amount,
      })) ?? [];
    const paidDebtEntries = debtPlan
      ? getMonthlyBills(monthIndex, year)
          .filter((bill) => bill.is_debt)
          .flatMap((bill) => {
            const paid = getPaidAmount(bill.id, monthIndex, year);
            if (paid <= 0.005) return [];
            const override = overrides.find(
              (item) =>
                item.bill_id === bill.id &&
                item.month === monthIndex &&
                item.year === year,
            );
            const fallbackDay =
              getBillOccurrencesInMonth(bill, monthIndex, year)[0] ??
              bill.due_day;
            return [
              {
                date:
                  override?.paid_date ??
                  `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(fallbackDay).padStart(2, "0")}`,
                amount: -paid,
              },
            ];
          })
      : [];
    const summary = summarizeActivityMonth(
      [
        ...allActivity.map((item) => ({
          date: item.date,
          amount: item.rawTx
            ? activityAmountOutsidePlannedBill(
                item.amount,
                isConfirmedBillMatch(item.rawTx),
                item.rawTx.review_allocations,
              )
            : item.amount,
          pending: item.pending,
          excludeFromCashFlow:
            (item.source === "bill_payment" && !item.rawTx) ||
            item.source === "transfer" ||
            Boolean(item.rawTx && !isCashFlowTransaction(item.rawTx)),
        })),
        ...plannedBillEntries,
        ...plannedDebtEntries,
        ...paidDebtEntries,
      ],
      year,
      monthIndex,
    );
    return {
      title: activityMonthLabel(monthFilter),
      ...summary,
      weeks: summary.weeks.map((week) => ({
        ...week,
        label:
          week.startDay === week.endDay
            ? `${MONTH_NAMES_LONG[monthIndex]} ${week.startDay}`
            : `${MONTH_NAMES_LONG[monthIndex]} ${week.startDay}–${week.endDay}`,
      })),
    };
  }, [
    matchingOnly,
    allActivity,
    getBillEffectiveMonthlyTotal,
    getBillOccurrencesInMonth,
    getMonthlyBills,
    getPaidAmount,
    getRemainingDebtPlanForMonth,
    monthFilter,
    overrides,
    transactionAccountIdentities,
  ]);

  const usesCompletePlannedSummary =
    (rangeFilter === "this_month" || rangeFilter === "last_month") &&
    typeFilter === "all" &&
    sourceFilter === "all" &&
    accountFilter === null &&
    categoryFilter === "all" &&
    search.trim().length === 0;
  const activitySummaryIsPartial =
    historyHasMore && !usesCompletePlannedSummary;
  const feedOrderLabel =
    sortOrder === "asc"
      ? historyHasMore
        ? "oldest loaded first"
        : "oldest first"
      : "newest first";

  const activitySummary = useMemo(() => {
    if (matchingOnly) return { title: "", income: 0, out: 0, net: 0, transactions: 0, latestWeeksOnly: false, weeks: [] as typeof monthSummaryBasis.weeks };
    const cashRows = filtered.map((item) => ({
      date: item.date,
      amount: item.amount,
      pending: item.pending,
      source: activityItemCountsInCashFlow(item, transactionAccountIdentities)
        ? item.source
        : "transfer",
    }));
    const summary = summarizeActivitySnapshot(
      cashRows,
      usesCompletePlannedSummary ? monthSummaryBasis : undefined,
    );
    const weekRows = new Map<string, typeof cashRows>();
    cashRows.forEach((item) => {
      const [year, month, day] = item.date.slice(0, 10).split("-").map(Number);
      const date = new Date(year, month - 1, day, 12);
      date.setDate(date.getDate() - date.getDay());
      const key = dateOnly(date);
      weekRows.set(key, [...(weekRows.get(key) ?? []), item]);
    });
    return {
      title: activeDateRange.label,
      ...summary,
      latestWeeksOnly: !usesCompletePlannedSummary && weekRows.size > 12,
      weeks: usesCompletePlannedSummary
        ? monthSummaryBasis.weeks
        : Array.from(weekRows.entries())
            .sort(([left], [right]) => right.localeCompare(left))
            .slice(0, 12)
            .map(([start, rows]) => {
              const startDate = new Date(`${start}T12:00:00`);
              const endDate = new Date(startDate);
              endDate.setDate(endDate.getDate() + 6);
              const weekSummary = summarizeActivityRange(rows);
              return {
                startDay: startDate.getDate(),
                endDay: endDate.getDate(),
                label: `${startDate.toLocaleDateString(undefined, { month: "short", day: "numeric" })}–${endDate.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
                ...weekSummary,
                total: weekSummary.net,
              };
            }),
    };
  }, [
    matchingOnly,
    activeDateRange.label,
    filtered,
    monthSummaryBasis,
    rangeFilter,
    transactionAccountIdentities,
    usesCompletePlannedSummary,
  ]);

  const reviewAttentionTitle = `${activityReviewCount} ${activityReviewCount === 1 ? "item is" : "items are"} ready to review`;
  const reviewAttentionBody =
    "Confirm posted activity so your plan stays accurate.";
  const pendingAttentionTitle = `${pendingActivityCount} bank ${pendingActivityCount === 1 ? "payment is" : "payments are"} ready to match`;
  const pendingAttentionBody = "Choose a bucket, bill, debt or manual entry.";
  const openFirstUnmatchedPending = () => {
    const pending = unmatchedPendingActivity[0];
    if (!pending) return;
    if (isFeatureLocked("transaction_matching")) {
      privacyAlert(
        "Pending matching is planned for Pro",
        "Pending charges stay visible during Founding Free. Connecting them to bills or manual Activity will arrive with Pro.",
      );
      return;
    }
    setPendingMatchTx(pending);
  };

  const renderAccountFilter = (compact = false) => (
    <View style={compact ? styles.ledgerAccounts : { minWidth: 0, gap: 7 }}>
      <View style={compact && styles.ledgerAccountPicker}>
        <AccountForecastPicker
          label="Account"
          value={accountFilter === "unassigned" ? null : accountFilter}
          onChange={setAccountFilter}
          includeHousehold
          nullLabel="All accounts"
          allowUnassigned={false}
          compact={compact}
          inline={compact}
        />
      </View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel="Show unassigned Activity"
        accessibilityState={{ checked: accountFilter === "unassigned" }}
        aria-checked={accountFilter === "unassigned"}
        onPress={() => setAccountFilter(accountFilter === "unassigned" ? null : "unassigned")}
        style={[styles.unassignedFilter, compact && styles.ledgerUnassignedFilter]}
      >
        <Feather
          name={accountFilter === "unassigned" ? "check-square" : "square"}
          size={compact ? 17 : 15}
          color={accountFilter === "unassigned" ? c.primary : c.mutedForeground}
        />
        <Text style={{ color: c.mutedForeground, fontSize: 12, flexShrink: 1 }}>Unassigned only</Text>
      </Pressable>
    </View>
  );

  const quickChips = [
    {
      key: "all",
      label: "All",
      active: typeFilter === "all" && sourceFilter === "all",
      onPress: () => {
        setTypeFilter("all");
        setSourceFilter("all");
      },
    },
    {
      key: "in",
      label: "Inflows",
      active: typeFilter === "income" && sourceFilter === "all",
      onPress: () => {
        setTypeFilter("income");
        setSourceFilter("all");
      },
    },
    {
      key: "out",
      label: "Outflows",
      active: typeFilter === "expense" && sourceFilter === "all",
      onPress: () => {
        setTypeFilter("expense");
        setSourceFilter("all");
      },
    },
    {
      key: "bills",
      label: "Bills",
      active: sourceFilter === "bill_payment",
      onPress: () => {
        setTypeFilter("all");
        setSourceFilter("bill_payment");
      },
    },
    {
      key: "manual",
      label: "Manual",
      active: sourceFilter === "transaction",
      onPress: () => {
        setTypeFilter("all");
        setSourceFilter("transaction");
      },
    },
    {
      key: "bank",
      label: "Bank",
      active: sourceFilter === "bank_transaction",
      onPress: () => {
        setTypeFilter("all");
        setSourceFilter("bank_transaction");
      },
    },
    {
      key: "debt",
      label: "Debt pay",
      active: sourceFilter === "extra_payment",
      onPress: () => {
        setTypeFilter("all");
        setSourceFilter("extra_payment");
      },
    },
  ];

  const showTransactionDebtNotice = (
    tx: Omit<Transaction, "id"> | Transaction,
  ) => {
    const linkedDebtId = tx.linked_bill_id ?? tx.debt_applied_bill_id;
    if (!linkedDebtId) return;
    const debt = bills.find((item) => item.id === linkedDebtId);
    if (!debt?.is_debt) return;
    const amount = Math.abs(Number(tx.debt_applied_amount ?? tx.amount) || 0);
    if (amount <= 0.005 || Number(tx.amount) > 0) return;
    const scheduled = tx.date > todayIsoDate();
    const balanceBefore = Math.max(0, Number(debt.balance) || 0);
    const balanceAfter = scheduled
      ? undefined
      : Math.max(0, balanceBefore - amount);
    setDebtPaymentNotice({
      debtName: debt.name,
      amount,
      paymentDate: tx.date,
      scheduled,
      balanceBefore,
      balanceAfter,
      rolledToDebtName: nextDebtNameAfterPayment(bills, debt, balanceAfter),
    });
  };

  const handleSave = async (data: Omit<Transaction, "id"> | Transaction) => {
    if (pendingTransactionSource) {
      if ("id" in data) {
        throw new Error("Create a new transaction for this pending charge.");
      }
      if (
        !pendingDraftStaysInChargeMonth(
          pendingTransactionSource.transaction_date,
          data.date,
        )
      ) {
        throw new Error(
          "Keep the transaction date in the same month as the pending charge.",
        );
      }
      const transactionId = await createTransactionForPendingCharge(
        pendingTransactionSource.plaid_transaction_id,
        data,
      );
      setPendingTransactionSource(null);
      setDetailItem(null);
      privacyAlert(
        "Transaction created",
        "This entry reserves the charge. An exact match replaces it automatically on sync so it counts once. Changes need your review.",
      );
      return transactionId;
    }
    if ("id" in data) {
      await updateTransaction(data as Transaction);
    } else {
      const transactionId = await addTransaction(data);
      showTransactionDebtNotice(data);
      return transactionId;
    }
    showTransactionDebtNotice(data);
  };

  const handleDelete = async (id: string) => {
    await deleteTransaction(id);
    setEditModalVisible(false);
    setEditTx(null);
  };

  const handleDeleteTransfer = async (transferGroupId: string) => {
    await deleteTransfer(transferGroupId);
    setEditModalVisible(false);
    setEditTx(null);
  };

  const matchedSourceAccountRef = useMemo(() => accountForecastReady && matchTx ? transactionForecastAccountRef(matchTx, forecastAccounts) : null, [accountForecastReady, matchTx, forecastAccounts]);
  const pendingSourceAccountRef = useMemo(() => accountForecastReady && pendingMatchTx ? transactionForecastAccountRef({ source: "plaid", plaid_account_id: pendingMatchTx.plaid_account_id }, forecastAccounts) : null, [accountForecastReady, pendingMatchTx, forecastAccounts]);
  const matchingTargetAccount = useCallback((kind: "bill" | "manual" | "bucket", id: string) => {
    if (kind === "manual") {
      const row = transactions.find(transaction => transaction.id === id);
      const ref = row ? transactionForecastAccountRef(row, forecastAccounts) : null;
      return { ref, unavailable: !row || (!ref && (row.forecast_account_ref != null || Boolean(row.account_id || row.plaid_account_id || row.source === "plaid"))) };
    }
    const row = kind === "bill" ? bills.find(bill => bill.id === id) : goals.find(goal => goal.id === id);
    const rawRef = row?.funding_account_ref;
    const ref = resolveForecastAccountReference(rawRef, forecastAccounts);
    return { ref, unavailable: !row || (rawRef != null && !ref) };
  }, [bills, forecastAccounts, goals, transactions]);
  const targetMatchesAccount = useCallback((source: ForecastAccountRef | null, kind: "bill" | "manual" | "bucket", id: string, allowOther: boolean) => {
    const target = matchingTargetAccount(kind, id);
    return Boolean(source) && !target.unavailable && accountMatchEligibility(source, target.ref, allowOther);
  }, [matchingTargetAccount]);
  const matchingAccountCopy = useCallback((source: ForecastAccountRef | null, kind: "bill" | "manual" | "bucket", id: string) => {
    const target = matchingTargetAccount(kind, id);
    return target.unavailable ? "Account unavailable" : target.ref && target.ref !== source ? `Other account: ${accountLabel(target.ref)}` : accountLabel(target.ref);
  }, [accountLabel, matchingTargetAccount]);
  const renderMatchingAccountContext = (source: ForecastAccountRef | null, includeOther: boolean, setIncludeOther: (value: boolean) => void) => <View style={{ borderWidth: 1, borderColor: c.border, backgroundColor: c.card, borderRadius: 12, padding: 12, gap: 8, marginBottom: 12 }}>
    <Text style={[styles.matchRowTitle, { color: c.foreground }]}>{source ? accountLabel(source) : "Account unavailable"}</Text>
    <Text style={[styles.matchRowMeta, { color: c.mutedForeground }]}>{source ? includeOther ? "Other accounts are included. The bank payment keeps its original account." : "Showing this account and Unassigned plans." : "This payment’s account could not be verified. Refresh your accounts before matching."}</Text>
    {source ? <Pressable accessibilityRole="checkbox" accessibilityLabel="Show matches from other accounts" accessibilityState={{ checked: includeOther, disabled: savingMatch || !canEditHousehold }} aria-checked={includeOther} disabled={savingMatch || !canEditHousehold} onPress={() => setIncludeOther(!includeOther)} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36 }}><Feather name={includeOther ? "check-square" : "square"} size={18} color={c.primary} /><Text style={{ color: c.foreground, fontSize: 13 }}>Show other accounts</Text></Pressable> : null}
  </View>;

  const billOccurrenceMatches = useMemo(() => matchedOccurrenceAllocations(transactions, "bill"), [transactions]);
  const billMatchOptions = useMemo(() => {
    if (!matchTx) return [];
    const candidates = adjacentBillMatchCandidates(
      matchTx.date,
      getMonthlyBills,
      getBillOccurrencesInMonth,
      getBillOccurrenceAmount,
      (bill, date) => billOccurrenceMatches.get(occurrenceKey(bill.id, date)),
      approval,
      getOverride,
    );
    return rankBillMatches(
      {
        date: matchTx.date,
        amount: matchTx.amount,
        description: matchTx.merchant_name || matchTx.note || matchTx.category,
        category: matchTx.category,
      },
      candidates,
    ).filter(option => targetMatchesAccount(matchedSourceAccountRef, "bill", option.billId, showOtherMatchAccounts));
  }, [
    matchTx,
    approval,
    getMonthlyBills,
    getBillOccurrencesInMonth,
    getBillOccurrenceAmount,
    getOverride,
    billOccurrenceMatches,
    matchedSourceAccountRef,
    showOtherMatchAccounts,
    targetMatchesAccount,
  ]);
  const pendingBillMatchOptions = useMemo(() => {
    if (!pendingMatchTx || isInferredPendingBankHold(pendingMatchTx) || pendingMatchTx.amount >= 0) return [];
    const candidates = adjacentBillMatchCandidates(
      pendingMatchTx.transaction_date,
      getMonthlyBills,
      getBillOccurrencesInMonth,
      getBillOccurrenceAmount,
      (bill, date) => billOccurrenceMatches.get(occurrenceKey(bill.id, date)),
      undefined,
      getOverride,
    );
    return rankBillMatches(
      {
        date: pendingMatchTx.transaction_date,
        amount: pendingMatchTx.amount,
        description:
          pendingMatchTx.merchant_name ||
          pendingMatchTx.name ||
          pendingMatchTx.category,
        category: pendingMatchTx.category,
      },
      candidates,
    ).filter(option => targetMatchesAccount(pendingSourceAccountRef, "bill", option.billId, showOtherPendingAccounts));
  }, [
    pendingMatchTx,
    getMonthlyBills,
    getBillOccurrencesInMonth,
    getBillOccurrenceAmount,
    getOverride,
    billOccurrenceMatches,
    pendingSourceAccountRef,
    showOtherPendingAccounts,
    targetMatchesAccount,
  ]);
  const selectedPendingPlanMatch = useMemo(
    () =>
      pendingMatchTx
        ? activePendingPlanMatches(
            pendingPlanMatches,
            pendingBankTransactions,
          ).find(
            (match) =>
              match.pending_plaid_transaction_id ===
              pendingMatchTx.plaid_transaction_id,
          )
        : undefined,
    [pendingBankTransactions, pendingMatchTx, pendingPlanMatches],
  );
  const manualMatchOptions = useMemo(() => {
    if (!matchTx || matchTx.source !== "plaid" || matchTx.amount >= 0)
      return [];
    const candidates = manualActivityMatchCandidates(
      transactions,
      matchTx.date,
      matchTx.id,
      bills,
      true,
      approval ? [approval] : [],
    );
    return rankBillMatches(
      {
        date: matchTx.date,
        amount: matchTx.amount,
        description: matchTx.merchant_name || matchTx.note || matchTx.category,
        category: matchTx.category,
      },
      candidates,
    ).filter(option => targetMatchesAccount(matchedSourceAccountRef, "manual", option.billId, showOtherMatchAccounts));
  }, [matchTx, transactions, bills, approval, matchedSourceAccountRef, showOtherMatchAccounts, targetMatchesAccount]);
  const pendingManualMatchOptions = useMemo(() => {
    if (!pendingMatchTx || isInferredPendingBankHold(pendingMatchTx) || pendingMatchTx.amount >= 0) return [];
    return rankBillMatches(
      {
        date: pendingMatchTx.transaction_date,
        amount: pendingMatchTx.amount,
        description:
          pendingMatchTx.merchant_name ||
          pendingMatchTx.name ||
          pendingMatchTx.category,
        category: pendingMatchTx.category,
      },
      manualActivityMatchCandidates(
        transactions,
        pendingMatchTx.transaction_date,
        undefined,
        bills,
      ),
    ).filter(option => targetMatchesAccount(pendingSourceAccountRef, "manual", option.billId, showOtherPendingAccounts));
  }, [pendingMatchTx, transactions, bills, pendingSourceAccountRef, showOtherPendingAccounts, targetMatchesAccount]);
  const pendingMatchOptions = useMemo(
    () => pendingMatchesForKind(pendingMatchKind, pendingBillMatchOptions, pendingManualMatchOptions, bills),
    [pendingMatchKind, pendingBillMatchOptions, pendingManualMatchOptions, bills],
  );
  const pendingMatchSuggestion = useMemo(
    () => strongestPendingMatch(pendingBillMatchOptions, pendingManualMatchOptions, bills),
    [pendingBillMatchOptions, pendingManualMatchOptions, bills],
  );
  const bucketCandidate = pendingMatchTx ? pendingBucketFor(pendingMatchTx.plaid_transaction_id) : null;
  const bucketPickerVisible = choosingBucket || selectedPendingPlanMatch?.target_type === "bucket";
  const chargeIsCurrent = Boolean(bucketCandidate && pendingMatchTx &&
    bucketCandidate.amount === Math.abs(pendingMatchTx.amount) &&
    pendingBankTransactions.some(row => row.plaid_transaction_id === bucketCandidate.pendingId
      && row.plaid_account_id === pendingMatchTx.plaid_account_id && row.transaction_date === pendingMatchTx.transaction_date));
  const reservations = useMemo(() => bucketPickerVisible || matchTx
    ? bucketReservations(pendingPlanMatches, pendingBankTransactions, transactions) : [],
    [bucketPickerVisible, matchTx, pendingPlanMatches, pendingBankTransactions, transactions]);
  const postedReservation = matchTx ? reservations.find(row => row.postedId === matchTx.id) : undefined;
  const otherBucketHolds = useMemo(() => sumBucketHolds(reservations, pendingMatchTx?.plaid_transaction_id ?? postedReservation?.id),
    [reservations, pendingMatchTx, postedReservation]);
  const pendingBucketOptions = useMemo(() => {
    if (!bucketPickerVisible || !chargeIsCurrent || !pendingSourceAccountRef) return [];
    return goals.filter(isEligibleSpendingBucketMatch).flatMap(goal => {
      if (!targetMatchesAccount(pendingSourceAccountRef, "bucket", goal.id, showOtherPendingAccounts)) return [];
      const { available, held } = bucketAvailability(goal, otherBucketHolds);
      if (available <= 0.005 && goal.id !== selectedPendingPlanMatch?.target_id) return [];
      return [{ id: goal.id, name: goal.name, available, held, account: matchingAccountCopy(pendingSourceAccountRef, "bucket", goal.id) }];
    });
  }, [goals, bucketPickerVisible, chargeIsCurrent, pendingSourceAccountRef, otherBucketHolds, selectedPendingPlanMatch, showOtherPendingAccounts, targetMatchesAccount, matchingAccountCopy]);
  const bucketMatchOptions = useMemo(() => {
    if (!matchTx || matchTx.amount >= 0) return [];
    const candidates = goals
      .filter(isEligibleSpendingBucketMatch)
      .map(goal => ({ goal, ...bucketAvailability(goal, otherBucketHolds) }))
      .filter(({ held, available }) => held <= 0.005 || Math.abs(matchTx.amount) <= available + 0.005)
      .map(({ goal, available }) => ({
        billId: goal.id,
        name: goal.name,
        category: "Planned spending",
        plannedAmount: available,
        occurrenceDates: [goal.target_date.slice(0, 10)],
      }));
    return rankBillMatches(
      {
        date: matchTx.date,
        amount: matchTx.amount,
        description: matchTx.merchant_name || matchTx.note || matchTx.category,
        category: matchTx.category,
      },
      candidates,
    ).filter(option => targetMatchesAccount(matchedSourceAccountRef, "bucket", option.billId, showOtherMatchAccounts));
  }, [goals, matchTx, matchedSourceAccountRef, showOtherMatchAccounts, targetMatchesAccount, otherBucketHolds]);
  const combinedMatchOptions = useMemo(
    () =>
      [
        ...billMatchOptions.map((option) => ({
          ...option,
          targetType: "bill" as const,
        })),
        ...bucketMatchOptions.map((option) => ({
          ...option,
          targetType: "bucket" as const,
        })),
        ...manualMatchOptions.map((option) => ({
          ...option,
          targetType: "manual" as const,
        })),
      ].sort(
        (left, right) =>
          right.score - left.score ||
          (left.daysApart ?? 999) - (right.daysApart ?? 999),
      ),
    [billMatchOptions, bucketMatchOptions, manualMatchOptions],
  );
  const approvalOptions = approval ? combinedMatchOptions.filter(option =>
    matchesPendingTarget(approval, {
      type: option.targetType === "bucket" ? "goal" : option.targetType,
      id: option.billId,
      occurrenceDate: option.nearestOccurrenceDate ?? undefined,
    })
    && (option.targetType !== "bucket" || postedReservation?.id === approval.pending_plaid_transaction_id)
    && (option.targetType !== "manual" || Math.abs(option.plannedAmount - approval.planned_amount) < 0.005)) : [];
  const approvalOption = approvalOptions.length === 1 ? approvalOptions[0] : undefined;
  const approvalType = approval?.target_type === "bill" && bills.some(bill => bill.id === approval.target_id && bill.is_debt)
    ? "debt" : approval?.target_type;
  const approvalActual = Math.abs(matchTx?.amount ?? 0);
  const approvalDelta = (approvalOption?.plannedAmount ?? 0) - approvalActual;
  const approvalAccount = approval ? matchingTargetAccount(approval.target_type, approval.target_id) : null;
  const approvalOtherAccount = approvalAccount?.ref && approvalAccount.ref !== matchedSourceAccountRef;
  const approvalEnabled = !matchingAutomatically && matchingReady && canEditHousehold && !isFeatureLocked("transaction_matching");
  const approvalScope = JSON.stringify([matchTargetScope, approval?.id, approval?.updated_at, approval?.target_id,
    approval?.occurrence_date, approvalOption?.plannedAmount, matchTx?.amount, matchTx?.date, approvalEnabled, showOtherMatchAccounts]);
  const liveApproval = useRef(approvalScope);
  useEffect(() => { liveApproval.current = approvalScope; }, [approvalScope]);
  const approvalNote = () => {
    if (!approvalOption) {
      if (approvalOtherAccount && !showOtherMatchAccounts) return "This entry is in another account. Show other accounts below to check it.";
      if (approval?.target_type === "bucket" && otherBucketHolds.has(approval.target_id)) {
        return "Other charges are using this bucket. Check the remaining amount or choose another entry.";
      }
      return "The saved entry is no longer available. Check the original plan or choose a different match.";
    }
    if (approvalType === "bucket") {
      return approvalDelta < -0.005
        ? `Apply $${formatActivityMoney(approvalOption.plannedAmount)} to this bucket and record the extra $${formatActivityMoney(approvalDelta)} under ${matchTx?.category || "Other"}.`
        : `$${formatActivityMoney(approvalDelta)} available after this charge.`;
    }
    if (approvalType === "manual") return `Replaces the $${formatActivityMoney(approvalOption.plannedAmount)} entry so it counts once.`;
    if (approvalDelta > 0.005) return `This is a partial payment. $${formatActivityMoney(approvalDelta)} will remain due.`;
    if (approvalDelta < -0.005) return `The plan has $${formatActivityMoney(approvalOption.plannedAmount)} due. Approval records the full posted payment.`;
  };
  const filteredMatchOptions = useMemo(
    () => activityTargetsForKind(combinedMatchOptions, matchTargetKind, bills),
    [combinedMatchOptions, matchTargetKind, bills],
  );
  const matchSuggestion = combinedMatchOptions.find(option => option.score >= 48) ?? null;
  const matchSuggestionKind = matchSuggestion?.targetType === "bill"
    ? bills.find(bill => bill.id === matchSuggestion.billId)?.is_debt ? "debt" : "bill"
    : matchSuggestion?.targetType;
  const transactionName = useMemo(() => createTransactionNameResolver(bills, incomes), [bills, incomes]);
  const matchingLogoRefs = useMemo(() => matchingOnly
    ? new Map(bills.map(bill => [bill.id, bill.merchant_logo_ref]))
    : null, [matchingOnly, bills]);
  const matchedBillIdForModal = matchTx ? confirmedBillMatchId(matchTx) : null;
  const matchedBillForModal = matchedBillIdForModal
    ? bills.find((bill) => bill.id === matchedBillIdForModal)
    : undefined;
  const matchedManualAllocation =
    matchTx?.review_resolution === "manual"
      ? matchTx.review_allocations?.find(
          (allocation) =>
            allocation.type === "planned_expense" &&
            allocation.source === "transaction",
        )
      : undefined;
  const matchedBucketAllocation =
    matchTx?.review_resolution === "goal"
      ? matchTx.review_allocations?.find(
          (allocation) =>
            allocation.type === "planned_expense" &&
            allocation.source === "goal",
        )
      : undefined;
  const autoMatched = isAutoMatched(matchTx);
  const billSaving = autoMatched && matchTx?.review_resolution === "bill"
    ? autoBillSavings?.find(row => row.transaction_id === matchTx.id
      && row.household_id === activeHousehold?.householdId && row.budget_id === activeHousehold?.budgetId)
    : undefined;
  const savingsNotice = billSaving && matchTx ? billSavingsNotice(billSaving, matchTx) : null;
  const protectsRollover = billSaving?.status === "routed" || billSaving?.status === "pending";
  const matchedTargetName =
    matchedBillForModal?.name ||
    matchedManualAllocation?.name ||
    matchedBucketAllocation?.name ||
    (autoMatched
      ? matchTx?.review_allocations?.find(allocation => allocation.type === "bill")?.name || "your pending choice"
      : undefined);
  const matchingBankActivity = matchTx?.source === "plaid";
  const forgottenBillDefaults = useMemo<
    AddBillInitialValues | undefined
  >(() => {
    if (!unplannedChargeTx) return undefined;
    const defaults = buildForgottenBillDefaults(unplannedChargeTx);
    return {
      ...defaults,
      fundingAccountRef: resolveTransactionAccountRef(unplannedChargeTx),
      category: categories.includes(defaults.category)
        ? defaults.category
        : "Other",
    };
  }, [categories, unplannedChargeTx, resolveTransactionAccountRef]);

  const surplusSnowballOffer = useMemo(() => {
    if (!surplusPrompt || !settings.debtPayoffEnabled) return null;
    const surplus = Math.max(0, surplusPrompt.budgeted - surplusPrompt.actual);
    const existing = getExtraPayment(surplusPrompt.month, surplusPrompt.year);
    const previousSource =
      existing?.sources?.find(
        (source) =>
          source.type === "bill_surplus" &&
          source.billId === surplusPrompt.bill.id,
      )?.amount ?? 0;
    const total = Math.max(
      0,
      (existing?.amount ?? 0) - previousSource + surplus,
    );
    const existingOtherExtra = Math.max(0, (existing?.amount ?? 0) - previousSource);
    const targetPreview = previewDebtSnowball(
      surplusPrompt.month,
      surplusPrompt.year,
      total,
      surplus - previousSource,
    );
    const targetDebtId = snowballTargetDebtId(targetPreview);
    const nextPayment = nextPlannedDebtPayment(
      getRemainingDebtPlanForMonth(surplusPrompt.month, surplusPrompt.year)
        ?.allocations ?? [],
      targetDebtId,
      surplusPrompt.transaction.date,
    );
    const selectedPaymentDate =
      surplusRouteMode === "next"
        ? (nextPayment?.date ?? "")
        : surplusPaymentDate;
    const dateValid = isValidDateInMonth(
      selectedPaymentDate,
      surplusPrompt.month,
      surplusPrompt.year,
    );
    const preview = previewDebtSnowball(
      surplusPrompt.month,
      surplusPrompt.year,
      total,
      surplus - previousSource,
      dateValid ? selectedPaymentDate : undefined,
    );
    const safeNewSurplus = Math.max(0, preview.safeMaximum - existingOtherExtra);
    const safetyDate = lowestForecastDate(getDailyBalances, surplusPrompt.month, surplusPrompt.year, settings.forecast_horizon_months);
    return {
      preview,
      targetDebt:
        preview.months[0]?.targetName ?? preview.allocations[0]?.billName,
      dateValid,
      nextPayment,
      paymentDate: selectedPaymentDate,
      safe: dateValid && preview.selectedExtra + 0.005 >= total,
      safeNewSurplus,
      snowballReason: dateValid && preview.selectedExtra + 0.005 < total
        ? `Flo says this money is safer kept available. Sending the full $${surplus.toFixed(2)} to Snowball would take your forecast below the $${settings.safety_floor.toFixed(2)} safety floor on ${formatForecastDateLabel(safetyDate)}. I'm protecting that date so upcoming bills and your cash cushion stay covered.`
        : !dateValid
          ? `Flo can't place this on a dated Snowball payment yet. I'm keeping $${surplus.toFixed(2)} available to protect your $${settings.safety_floor.toFixed(2)} safety floor on ${formatForecastDateLabel(safetyDate)}.`
          : undefined,
    };
  }, [
    getExtraPayment,
    getRemainingDebtPlanForMonth,
    previewDebtSnowball,
    getDailyBalances,
    settings.debtPayoffEnabled,
    settings.forecast_horizon_months,
    settings.safety_floor,
    surplusPaymentDate,
    surplusPrompt,
    surplusRouteMode,
  ]);
  const surplusMonth = surplusPrompt?.month ?? new Date().getMonth();
  const surplusYear = surplusPrompt?.year ?? new Date().getFullYear();
  const surplusMonthText = String(surplusMonth + 1).padStart(2, "0");
  const surplusMonthLastDay = String(
    new Date(surplusYear, surplusMonth + 1, 0).getDate(),
  ).padStart(2, "0");

  const approvePostedMatch = async () => {
    if (!matchTx || !approval || !approvalOption || savingMatch || approvingMatch.current
      || !approvalEnabled || liveAssignmentScope.current !== assignmentScope || liveApproval.current !== approvalScope) return;
    approvingMatch.current = true;
    try {
      if (approval.target_type === "bucket") await handleMatchBucket(approval.target_id);
      else if (approval.target_type === "manual") await handleMatchManual(approval.target_id);
      else await handleMatchBill(approval.target_id, approval.occurrence_date);
    } finally {
      approvingMatch.current = false;
    }
  };

  const handleMatchBill = async (billId: string, approvedDate?: string) => {
    if (!matchTx || savingMatch || !canEditHousehold) return;
    const transaction = matchTx;
    const bill = bills.find((item) => item.id === billId);
    const option = billMatchOptions.find(item => item.billId === billId
      && (approvedDate === undefined || item.nearestOccurrenceDate === approvedDate));
    if (!option || !canEditHousehold) return;
    const [year, monthNumber] = transaction.date.split("-").map(Number);
    const actual = Math.abs(transaction.amount);
    const occurrenceDate = option?.nearestOccurrenceDate ?? transaction.date;
    // The approval card spells out the amount left due. A month-wide override
    // here could close a different installment when the charge posted late.
    const nextFullPaymentPrompt =
      !approvedDate && bill &&
      option &&
      isMatchedPaymentLowerThanPlanned(transaction.amount, option.plannedAmount)
        ? {
            transaction,
            bill,
            budgeted: option.plannedAmount,
            actual,
            occurrenceDate,
            month: monthNumber - 1,
            year,
          }
        : null;
    setSavingMatch(true);
    try {
      await matchTransactionToBill(
        transaction.id,
        billId,
        occurrenceDate,
        option?.plannedAmount,
      );
      setQueuedFullPaymentPrompt(nextFullPaymentPrompt);
      setMatchTx(null);
    } catch (error) {
      privacyAlert(
        "Could not match bill",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setSavingMatch(false);
    }
  };

  const handleAssignPendingBucket = async (goalId: string) => {
    if (savingMatch || assigningBucket.current || !canAssignBucket || !chargeIsCurrent
      || !bucketCandidate || !pendingSourceAccountRef || !bucketPickerVisible
      || liveAssignmentScope.current !== assignmentScope) return;
    const option = pendingBucketOptions.find(item => item.id === goalId);
    if (!option || option.available <= 0.005 || bucketCandidate.assignment?.target_id === goalId) return;
    if (option.held > 0.005 && bucketCandidate.amount > option.available + 0.005) {
      privacyAlert("Other charges are set aside", "Adjust the bucket amount or choose another bucket for this payment.");
      return;
    }
    assigningBucket.current = true;
    setSavingMatch(true);
    try {
      await matchPendingTransactionToBucket(bucketCandidate.pendingId, goalId);
      if (liveAssignmentScope.current !== assignmentScope) return;
      setPendingMatchTx(null);
      privacyAlert("Bucket assigned", bucketCandidate.amount > option.available + 0.005
        ? `This charge exceeds the amount available in ${option.name}. Review the extra amount when it posts.`
        : `Assigned to ${option.name}. ${PENDING_MATCH_HELP}`);
    } catch (error) {
      if (liveAssignmentScope.current === assignmentScope) {
        privacyFormError("Could not assign bucket", error instanceof Error ? error.message : "Please try again.");
      }
    } finally {
      assigningBucket.current = false;
      setSavingMatch(false);
    }
  };

  const handleMatchPendingBill = async (billId: string) => {
    if (!pendingMatchTx || isInferredPendingBankHold(pendingMatchTx) || savingMatch || !canEditHousehold || !pendingSourceAccountRef) return;
    const option = pendingBillMatchOptions.find(
      (item) => item.billId === billId,
    );
    if (!option) return;
    setSavingMatch(true);
    try {
      await matchPendingTransactionToBill(
        pendingMatchTx.plaid_transaction_id,
        billId,
        option.nearestOccurrenceDate ?? pendingMatchTx.transaction_date,
        option.plannedAmount,
      );
      setPendingMatchTx(null);
      setDetailItem(null);
      privacyAlert(
        "Payment pending",
        `${option.name} won’t show as overdue while this payment is pending. ${PENDING_MATCH_HELP}`,
      );
    } catch (error) {
      privacyFormError(
        "Could not match pending payment",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setSavingMatch(false);
    }
  };

  const handleMatchPendingManual = async (transactionId: string) => {
    if (!pendingMatchTx || isInferredPendingBankHold(pendingMatchTx) || savingMatch || !canEditHousehold || !pendingSourceAccountRef) return;
    const option = pendingManualMatchOptions.find(
      (item) => item.billId === transactionId,
    );
    if (!option) return;
    setSavingMatch(true);
    try {
      await matchPendingTransactionToManual(
        pendingMatchTx.plaid_transaction_id,
        transactionId,
      );
      setPendingMatchTx(null);
      setDetailItem(null);
      privacyAlert(
        "Payment pending",
        `${option.name} stays in your plan until the bank payment replaces it. ${PENDING_MATCH_HELP}`,
      );
    } catch (error) {
      privacyFormError(
        "Could not match pending payment",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setSavingMatch(false);
    }
  };

  const openPendingTransactionCreator = () => {
    if (!pendingMatchTx || isInferredPendingBankHold(pendingMatchTx) || savingMatch || !canEditHousehold || !pendingSourceAccountRef) return;
    setPendingTransactionSource(pendingMatchTx);
    setPendingMatchTx(null);
  };

  const pendingTransactionInitialValues = useMemo(() => {
    if (!pendingTransactionSource) return undefined;
    const accountRef = transactionForecastAccountRef({ source: "plaid", plaid_account_id: pendingTransactionSource.plaid_account_id }, forecastAccounts);
    return {
      ...pendingChargeTransactionDraft(pendingTransactionSource, categories),
      forecast_account_ref: accountRef,
      plaid_account_id: pendingTransactionSource.plaid_account_id,
      account_id: accountRef?.startsWith("manual:") ? accountRef.slice(7) : undefined,
    };
  }, [categories, forecastAccounts, pendingTransactionSource]);
  const transactionInitialValues = useMemo(() => pendingTransactionInitialValues ?? { forecast_account_ref: accountFilter && accountFilter !== "unassigned" ? accountFilter : null }, [accountFilter, pendingTransactionInitialValues]);

  const handleRemovePendingMatch = async () => {
    if (!selectedPendingPlanMatch || savingMatch || assigningBucket.current || !canEditHousehold) return;
    if (selectedPendingPlanMatch.target_type === "bucket"
      && (!canAssignBucket || !chargeIsCurrent || liveAssignmentScope.current !== assignmentScope)) return;
    assigningBucket.current = true;
    setSavingMatch(true);
    try {
      await removePendingPlanMatch(selectedPendingPlanMatch.id);
      if (liveAssignmentScope.current === assignmentScope) setPendingMatchTx(null);
    } catch (error) {
      if (liveAssignmentScope.current !== assignmentScope) return;
      privacyAlert(
        "Could not remove pending match",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      assigningBucket.current = false;
      setSavingMatch(false);
    }
  };

  const handleMatchManual = async (transactionId: string) => {
    if (!matchTx || savingMatch || !canEditHousehold) return;
    const option = manualMatchOptions.find(
      (item) => item.billId === transactionId,
    );
    if (!option) return;
    const actual = Math.abs(matchTx.amount);
    setSavingMatch(true);
    try {
      await reconcileTransaction({
        transactionId: matchTx.id,
        resolution: "manual",
        targetId: transactionId,
        // The posted bank date becomes the calendar date once it replaces
        // the manually planned item.
        occurrenceDate: matchTx.date,
        plannedAmount: option.plannedAmount,
        settlement:
          Math.abs(actual - option.plannedAmount) < 0.005 ? "exact" : "full",
      });
      setMatchTx(null);
    } catch (error) {
      privacyAlert(
        "Could not match transaction",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setSavingMatch(false);
    }
  };

  const handleMatchBucket = async (goalId: string) => {
    if (!matchTx || savingMatch || !canEditHousehold) return;
    const option = bucketMatchOptions.find((item) => item.billId === goalId);
    if (!option) return;
    const actual = Math.abs(matchTx.amount);
    const goal = goals.find(item => item.id === goalId);
    if (!goal || !isEligibleSpendingBucketMatch(goal)) return;
    const { remaining, held, available } = bucketAvailability(goal, otherBucketHolds);
    if (held > 0.005 && actual > available + 0.005) {
      privacyAlert("Other charges are set aside", "This charge needs more than the available bucket amount. Adjust the bucket or choose another entry.");
      return;
    }
    // The picker shows spendable funds. Settle against the full remaining
    // balance so using the last free dollar never consumes another hold.
    const match = spendingBucketMatch(actual, remaining);
    setSavingMatch(true);
    try {
      await reconcileTransaction({
        transactionId: matchTx.id,
        resolution: "goal",
        targetId: goalId,
        occurrenceDate: option.nearestOccurrenceDate ?? matchTx.date,
        plannedAmount: remaining,
        settlement: match.settlement,
        extraCategory:
          match.extra > 0.005 ? matchTx.category || "Other" : undefined,
      });
      setMatchTx(null);
    } catch (error) {
      privacyAlert(
        "Could not update bucket",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setSavingMatch(false);
    }
  };

  const saveOneTimeCharge = async (category: string) => {
    if (!unplannedChargeTx || savingMatch) return;
    const transaction = unplannedChargeTx;
    setSavingMatch(true);
    try {
      await reconcileTransaction({
        transactionId: transaction.id,
        resolution: "category",
        targetId: category,
      });
      setUnplannedChargeTx(null);
    } catch (error) {
      privacyAlert(
        "Could not save one-time charge",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setSavingMatch(false);
    }
  };

  const saveForgottenBill = async (
    data: Omit<Bill, "id" | "created_at"> | Bill,
  ) => {
    if (!unplannedChargeTx)
      throw new Error("This bank charge is no longer available.");
    const transaction = unplannedChargeTx;
    const billData = data as Omit<Bill, "id" | "created_at">;
    const billId = await addBill(billData);
    try {
      await reconcileTransaction({
        transactionId: transaction.id,
        resolution: "bill",
        targetId: billId,
        occurrenceDate: transaction.date,
        plannedAmount: billData.amount,
        settlement: forgottenBillSettlement(
          transaction.amount,
          billData.amount,
        ),
      });
      setForgottenBillVisible(false);
      setUnplannedChargeTx(null);
    } catch (error) {
      try {
        await deleteBillMistake(billId);
      } catch {
        // Preserve the reconciliation error; the new bill remains removable from Bills.
      }
      throw error;
    }
  };

  const confirmMatchedFullPayment = async () => {
    if (!fullPaymentPrompt || savingMatch) return;
    const prompt = fullPaymentPrompt;
    const operationKey = `${prompt.transaction.id}:${prompt.bill.id}:${prompt.actual.toFixed(2)}`;
    if (fullPaymentConfirmingRef.current === operationKey) return;
    fullPaymentConfirmingRef.current = operationKey;
    setSavingMatch(true);
    try {
      // The transaction was already reconciled as a partial bill match when
      // this prompt opened. Generic reconciliation intentionally rejects a
      // second review, so finalize the occurrence through the override path
      // instead of trying to review the same bank row again.
      if (prompt.bill.is_debt) {
        throw new Error("Debt payments should be recorded in Activity so the payment and debt balance stay together.");
      }
      await finalizeBillPayment(
        prompt.bill.id,
        prompt.month,
        prompt.year,
        prompt.actual,
        prompt.transaction.date,
      );
      if (prompt.bill.frequency !== "weekly") {
        await setCustomAmount(
          prompt.bill.id,
          prompt.month,
          prompt.year,
          Math.abs(prompt.actual - prompt.bill.amount) < 0.005 ? undefined : prompt.actual,
        );
      }
      // The user just confirmed this was the complete payment. Keep any
      // difference available instead of immediately opening another Snowball
      // overlay; they can choose debt payoff later from the planner.
      setQueuedSurplusPrompt(null);
      setSurplusPrompt(null);
      setFullPaymentPrompt(null);
    } catch (error) {
      privacyAlert(
        "Could not close bill",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      if (fullPaymentConfirmingRef.current === operationKey) fullPaymentConfirmingRef.current = "";
      setSavingMatch(false);
    }
  };

  const keepMatchedSurplusAvailable = async () => {
    if (!surplusPrompt) return;
    try {
      if (!settings.debtPayoffEnabled) {
        setSurplusPrompt(null);
        return;
      }
      const existing = getExtraPayment(surplusPrompt.month, surplusPrompt.year);
      const sources = (existing?.sources ?? []).filter(
        (source) =>
          !(
            source.type === "bill_surplus" &&
            source.billId === surplusPrompt.bill.id
          ),
      );
      if ((existing?.sources?.length ?? 0) !== sources.length) {
        const total = sources.reduce((sum, source) => sum + source.amount, 0);
        if (total > 0.005) {
          await applyDebtSnowballPayment(
            previewDebtSnowball(surplusPrompt.month, surplusPrompt.year, total),
            sources,
          );
        } else {
          await removeDebtSnowballPayment(
            surplusPrompt.month,
            surplusPrompt.year,
          );
        }
      }
      setSurplusPrompt(null);
    } catch (error) {
      privacyAlert(
        "Could not finish bill",
        error instanceof Error ? error.message : "Please try again.",
      );
    }
  };

  const addMatchedSurplusToSnowball = async () => {
    if (
      !surplusPrompt ||
      !surplusSnowballOffer?.safe ||
      !surplusSnowballOffer.preview.allocations.length
    )
      return;
    const surplus = surplusPrompt.budgeted - surplusPrompt.actual;
    const existing = getExtraPayment(surplusPrompt.month, surplusPrompt.year);
    const otherSources = (
      existing?.sources ?? [
        { type: "manual" as const, amount: existing?.amount ?? 0 },
      ]
    ).filter(
      (source) =>
        !(
          source.type === "bill_surplus" &&
          source.billId === surplusPrompt.bill.id
        ),
    );
    const sources = [
      ...otherSources,
      {
        type: "bill_surplus" as const,
        amount: surplus,
        billId: surplusPrompt.bill.id,
        billName: surplusPrompt.bill.name,
        reviewTransactionId: surplusPrompt.transaction.id,
      },
    ].filter((source) => source.amount > 0.005);
    try {
      await applyDebtSnowballPayment(surplusSnowballOffer.preview, sources);
      setSurplusPrompt(null);
    } catch (error) {
      privacyAlert(
        "Could not route extra money",
        error instanceof Error
          ? error.message
          : "The matched payment is safe; please try the snowball again.",
      );
    }
  };

  const handleUnmatchBill = async () => {
    if (!matchTx || savingMatch || !canEditHousehold || protectsRollover) return;
    setSavingMatch(true);
    try {
      if (
        matchTx.review_status === "matched" &&
        (matchTx.review_resolution === "bill" ||
          matchTx.review_resolution === "manual" ||
          matchTx.review_resolution === "goal")
      ) {
        if (matchTx.review_resolution === "bill")
          await removeReviewSurplusFunding(matchTx.id);
        await undoTransactionReconciliation(matchTx.id);
      } else {
        await unmatchTransactionFromBill(matchTx.id);
      }
      setMatchTx(null);
    } catch (error) {
      privacyAlert(
        "Could not undo match",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setSavingMatch(false);
    }
  };

  const openExtraPaymentEditor = useCallback(
    (payment: ExtraPayment) => {
      const paymentDate =
        payment.payment_date ??
        `${payment.year}-${String(payment.month + 1).padStart(2, "0")}-01`;
      setEditExtraPayment(payment);
      setEditExtraAmount(payment.amount.toFixed(2));
      setEditExtraDate(paymentDate);
      setEditExtraPreview(
        previewDebtSnowball(
          payment.month,
          payment.year,
          payment.amount,
          0,
          paymentDate,
          payment.id,
        ),
      );
    },
    [previewDebtSnowball],
  );

  const editExtraDateLimits = useMemo(() => {
    if (!editExtraPayment) return { min: undefined, max: undefined };
    const monthStart = `${editExtraPayment.year}-${String(editExtraPayment.month + 1).padStart(2, "0")}-01`;
    const monthEnd = `${editExtraPayment.year}-${String(editExtraPayment.month + 1).padStart(2, "0")}-${String(new Date(editExtraPayment.year, editExtraPayment.month + 1, 0).getDate()).padStart(2, "0")}`;
    const bucketAvailableDate = latestBucketRemainderAvailableDate(editExtraPayment.sources);
    return {
      min:
        bucketAvailableDate && bucketAvailableDate > monthStart
          ? bucketAvailableDate
          : monthStart,
      max: monthEnd,
      bucketAvailableDate,
    };
  }, [editExtraPayment]);

  const updateExtraPaymentAmount = useCallback(
    (value: string) => {
      setEditExtraAmount(value);
      if (!editExtraPayment) return;
      const amount = parseMoneyInput(value);
      setEditExtraPreview(
        amount !== null && amount > 0
          ? previewDebtSnowball(
              editExtraPayment.month,
              editExtraPayment.year,
              amount,
              0,
              editExtraDate,
              editExtraPayment.id,
            )
          : null,
      );
    },
    [editExtraDate, editExtraPayment, previewDebtSnowball],
  );

  const updateExtraPaymentDate = useCallback(
    (value: string) => {
      setEditExtraDate(value);
      if (!editExtraPayment) return;
      const amount = parseMoneyInput(editExtraAmount);
      setEditExtraPreview(
        amount !== null && amount > 0
          ? previewDebtSnowball(
              editExtraPayment.month,
              editExtraPayment.year,
              amount,
              0,
              value,
              editExtraPayment.id,
            )
          : null,
      );
    },
    [editExtraAmount, editExtraPayment, previewDebtSnowball],
  );

  const saveEditedExtraPayment = useCallback(async () => {
    if (!editExtraPayment || !editExtraPreview || savingExtraPayment) return;
    if (
      (editExtraDateLimits.min && editExtraDate < editExtraDateLimits.min) ||
      (editExtraDateLimits.max && editExtraDate > editExtraDateLimits.max)
    ) {
      privacyAlert(
        "Choose a valid payment date",
        editExtraDateLimits.bucketAvailableDate
          ? `This payment includes bucket money that is not available until ${editExtraDateLimits.bucketAvailableDate}.`
          : "Choose any day within this Snowball payment’s month.",
      );
      return;
    }
    const amount = parseMoneyInput(editExtraAmount);
    if (
      amount === null ||
      amount <= 0 ||
      Math.abs(editExtraPreview.selectedExtra - amount) > 0.005
    ) {
      privacyFormError(
        "Check the payment amount",
        "Use an amount that stays within the safe maximum shown above.",
      );
      return;
    }
    setSavingExtraPayment(true);
    try {
      const resizedSources = resizeSnowballFundingSources(
        editExtraPayment.sources,
        amount,
      ) as SnowballFundingSource[];
      await applyDebtSnowballPayment(editExtraPreview, resizedSources);
      setEditExtraPayment(null);
      setEditExtraPreview(null);
    } catch (error) {
      privacyAlert(
        "Could not update payment",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setSavingExtraPayment(false);
    }
  }, [
    applyDebtSnowballPayment,
    editExtraAmount,
    editExtraDate,
    editExtraDateLimits,
    editExtraPayment,
    editExtraPreview,
    savingExtraPayment,
  ]);

  const removeEditedExtraPayment = useCallback(async () => {
    if (!editExtraPayment || savingExtraPayment) return;
    if (hasBucketRemainderFunding(editExtraPayment.sources)) {
      privacyAlert(
        "Reopen bucket first",
        "Reopen the routed spending bucket before removing this Snowball payment.",
      );
      return;
    }
    setSavingExtraPayment(true);
    try {
      await removeDebtSnowballPayment(
        editExtraPayment.month,
        editExtraPayment.year,
      );
      setEditExtraPayment(null);
      setEditExtraPreview(null);
    } catch (error) {
      privacyAlert(
        "Could not remove payment",
        error instanceof Error ? error.message : "Please try again.",
      );
      throw error;
    } finally {
      setSavingExtraPayment(false);
    }
  }, [editExtraPayment, removeDebtSnowballPayment, savingExtraPayment]);

  useEffect(() => {
    const routeId = Array.isArray(params.editDebtPaymentId)
      ? params.editDebtPaymentId[0]
      : params.editDebtPaymentId;
    if (!routeId) return;
    const routeToken = `${routeId}:${Array.isArray(params.editDebtPaymentAt) ? params.editDebtPaymentAt[0] : (params.editDebtPaymentAt ?? "")}`;
    if (handledExtraPaymentRouteRef.current === routeToken) return;
    const payment = extraPayments.find((item) => item.id === routeId);
    if (!payment) return;
    handledExtraPaymentRouteRef.current = routeToken;
    openExtraPaymentEditor(payment);
  }, [
    extraPayments,
    openExtraPaymentEditor,
    params.editDebtPaymentAt,
    params.editDebtPaymentId,
  ]);

  const openItem = (item: ActivityItem) => {
    if (item.extraPayment) {
      openExtraPaymentEditor(item.extraPayment);
      return;
    }
    if (
      item.rawTx?.source === "plaid" &&
      item.rawTx.amount > 0 &&
      item.rawTx.review_status === "needs_review"
    ) {
      const openIncomeReview = () =>
        router.push({
          pathname: "/(tabs)/more",
          params: {
            section: "review",
            reviewFilter: "income",
            reviewTransactionId: item.rawTx?.id,
          },
        } as any);
      if (isFeatureLocked("transaction_matching")) {
        privacyAlert(
          "Income matching is planned for Pro",
          "Posted deposits stay available in Activity during Founding Free. Matching them to planned paydays will arrive with Pro.",
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Admin bypass",
              onPress: () => {
                bypassFeature("transaction_matching");
                openIncomeReview();
              },
            },
          ],
        );
        return;
      }
      openIncomeReview();
      return;
    }
    if (item.rawTx && canMatchExpenseToBill(item.rawTx)) {
      if (
        item.rawTx.source === "plaid" &&
        isFeatureLocked("transaction_matching")
      ) {
        privacyAlert(
          "Bill matching is locked in this preview",
          "Basic plan preview keeps imported transaction matching locked. This test does not change your real household plan.",
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Admin bypass",
              onPress: () => {
                bypassFeature("transaction_matching");
                setMatchTx(item.rawTx ?? null);
              },
            },
          ],
        );
        return;
      }
      setMatchTx(item.rawTx);
      return;
    }
    if (item.editable && item.rawTx) {
      setEditTx(item.rawTx);
      setEditModalVisible(true);
    } else {
      setDetailItem(item);
    }
  };

  useEffect(() => {
    const pendingId = params.pendingId;
    if (!pendingId) return;
    const requestKey = `${pendingId}:${params.pendingAt ?? ""}`;
    if (handledPendingRouteRef.current === requestKey) return;
    const pendingItem = allActivity.find(
      (item) => item.rawPending?.plaid_transaction_id === pendingId,
    );
    if (pendingItem) {
      handledPendingRouteRef.current = requestKey;
      setDetailItem(pendingItem);
      return;
    }
    // The bank may have posted the charge between tapping a dashboard hold
    // and opening Activity. Only follow its verified replacement.
    const posted = allActivity.find(item => item.awaitingApproval && item.rawTx
      && postedPendingApproval(item.rawTx, pendingPlanMatches, forecastAccounts)?.pending_plaid_transaction_id === pendingId);
    if (posted) {
      handledPendingRouteRef.current = requestKey;
      openItem(posted);
    }
  }, [allActivity, forecastAccounts, pendingPlanMatches, params.pendingAt, params.pendingId]);

  useEffect(() => {
    const activityId = Array.isArray(params.activityId)
      ? params.activityId[0]
      : params.activityId;
    if (!activityId) return;
    const routeToken = `${activityId}:${Array.isArray(params.activityAt) ? params.activityAt[0] : (params.activityAt ?? "")}`;
    if (handledActivityRouteRef.current === routeToken) return;
    const activityItem = allActivity.find(
      (item) => item.rawTx?.id === activityId,
    );
    if (!activityItem) return;
    handledActivityRouteRef.current = routeToken;
    openItem(activityItem);
  }, [allActivity, params.activityAt, params.activityId]);

  // ── Detail sheet for auto-generated entries ───────────────────────────────
  const renderWeeklySummarySheet = () => (
    <Modal
      visible={weeklySummaryVisible}
      transparent
      animationType="fade"
      onRequestClose={() => setWeeklySummaryVisible(false)}
    >
      <Pressable
        style={styles.summaryOverlay}
        onPress={() => setWeeklySummaryVisible(false)}
      >
        <Pressable
          style={[
            styles.summarySheet,
            { backgroundColor: c.card, borderColor: c.border },
          ]}
          accessibilityViewIsModal
          onPress={(event) => event.stopPropagation()}
        >
          <View style={styles.summarySheetHeader}>
            <View>
              <Text
                style={[styles.activityHeroLabel, { color: c.mutedForeground }]}
              >
                Weekly breakdown
              </Text>
              <Text style={[styles.summarySheetTitle, { color: c.foreground }]}>
                {activitySummaryIsPartial
                  ? "Loaded activity"
                  : activitySummary.title}
              </Text>
              {activitySummaryIsPartial ? (
                <Text
                  style={[
                    styles.summarySheetScopeNote,
                    { color: c.mutedForeground },
                  ]}
                >
                  Weekly totals reflect loaded results only.
                </Text>
              ) : null}
              {activitySummary.latestWeeksOnly ? (
                <Text
                  style={[
                    styles.summarySheetScopeNote,
                    { color: c.mutedForeground },
                  ]}
                >
                  Showing the latest 12 weeks.
                </Text>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close weekly summary"
              onPress={() => setWeeklySummaryVisible(false)}
              style={styles.modalCloseButton}
            >
              <Feather name="x" size={22} color={c.mutedForeground} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.summarySheetScroll}
            contentContainerStyle={styles.summarySheetScrollContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={[styles.summaryTotalRow, { borderColor: c.border }]}>
              <View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.68}
                  style={[
                    styles.summaryTinyLabel,
                    { color: c.mutedForeground },
                  ]}
                >
                  Net flow
                </Text>
                <Text
                  style={[
                    styles.summaryLargeNet,
                    {
                      color:
                        activitySummary.net >= 0 ? c.success : c.destructive,
                    },
                  ]}
                >
                  {activitySummary.net >= 0 ? "+" : "−"}$
                  {formatActivityMoney(activitySummary.net)}
                </Text>
              </View>
              <View style={styles.summaryTotalRight}>
                <Text



                  style={[styles.summaryMiniValue, { color: c.success }]}
                >
                  +${formatActivityMoney(activitySummary.income)} in
                </Text>
                <Text



                  style={[styles.summaryMiniValue, { color: c.destructive }]}
                >
                  −${formatActivityMoney(activitySummary.out)} out
                </Text>
              </View>
            </View>

            <View style={styles.summaryWeekList}>
              {activitySummary.weeks.map((week) => (
                <View
                  key={week.label}
                  style={[
                    styles.summaryWeekCard,
                    { backgroundColor: c.background, borderColor: c.border },
                  ]}
                >
                  <View style={styles.summaryWeekMiddle}>
                    <Text
                      style={[styles.summaryWeekLabel, { color: c.foreground }]}
                    >
                      {week.label}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.summaryWeekValue,
                      { color: week.total >= 0 ? c.success : c.destructive },
                    ]}
                  >
                    {week.total >= 0 ? "+" : "−"}$
                    {formatActivityMoney(week.total)}
                  </Text>
                </View>
              ))}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close weekly summary"
              onPress={() => setWeeklySummaryVisible(false)}
              style={({ pressed }) => [
                styles.sheetClose,
                { backgroundColor: c.primary, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <Text
                style={[styles.sheetCloseText, { color: c.primaryForeground }]}
              >
                Done
              </Text>
            </Pressable>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );

  const renderDetailSheet = () => {
    if (!detailItem) return null;
    const meta = SOURCE_META[detailItem.source];
    const isExpense = detailItem.amount < 0;
    const isBalanceHold = Boolean(detailItem.rawPending && isInferredPendingBankHold(detailItem.rawPending));

    return (
      <Modal
        visible={!!detailItem}
        transparent
        animationType={isDesktop ? "fade" : "slide"}
        onRequestClose={() => setDetailItem(null)}
      >
        <Pressable
          style={[styles.sheetOverlay, isDesktop && DESKTOP_MODAL_OVERLAY]}
          onPress={() => setDetailItem(null)}
        >
          <Pressable
            style={[
              styles.sheet,
              { backgroundColor: c.background },
              isDesktop && DESKTOP_MODAL_REGULAR,
            ]}
            accessibilityViewIsModal
            onPress={(event) => event.stopPropagation()}
          >
            {/* Handle */}
            <View
              style={[
                styles.sheetHandle,
                { backgroundColor: c.border },
                isDesktop && DESKTOP_MODAL_HANDLE,
              ]}
            />

            <ScrollView
              showsVerticalScrollIndicator
              contentContainerStyle={styles.sheetScrollContent}
            >
              {/* Icon + title */}
              <View style={styles.sheetHeader}>
                <MerchantBadge
                  transaction={Boolean(detailItem.rawTx || detailItem.rawPending)}
                  name={detailItem.label}
                  category={detailItem.category}
                  logoRef={detailItem.logoRef}
                  kind={activityBadgeKind(detailItem)}
                  size={52}
                  fallbackIcon={meta.icon}
                  fallbackColor={meta.color}
                  fallbackBackground={meta.color + "20"}
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={[styles.sheetName, { color: c.foreground }]}
                  >
                    {detailItem.label}
                  </Text>
                  <View
                    style={[
                      styles.sourcePill,
                      { backgroundColor: meta.color + "18" },
                    ]}
                  >
                    <Text
                      style={[styles.sourcePillText, { color: meta.color }]}
                    >
                      {meta.label}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Amount hero */}
              <View
                style={[
                  styles.sheetAmtBox,
                  { backgroundColor: c.card, borderRadius: colors.radius },
                ]}
              >
                <Text
                  style={[
                    styles.sheetAmt,
                    Math.abs(detailItem.amount) >= 1_000_000 && { fontSize: 26 },
                    { color: isExpense ? c.destructive : c.success },
                  ]}
                >
                  {isExpense ? "−" : "+"}$
                  {Math.abs(detailItem.amount).toFixed(2)}
                </Text>
                <Text
                  style={[styles.sheetAmtLabel, { color: c.mutedForeground }]}
                >
                  {isExpense ? "Expense" : "Income"}
                </Text>
              </View>

              {renderPendingBucketAction(detailItem.rawPending)}

              {/* Detail rows */}
              {[
                {
                  icon: "calendar" as const,
                  label: "Date",
                  value: formatDateLong(detailItem.date),
                },
                {
                  icon: "credit-card" as const,
                  label: "Account",
                  value: activityAccountLabel(detailItem),
                },
                {
                  icon: "tag" as const,
                  label: "Category",
                  value: detailItem.category,
                },
                {
                  icon: "info" as const,
                  label: "Source",
                  value: meta.description,
                },
                ...(detailItem.debtName
                  ? [
                      {
                        icon: "credit-card" as const,
                        label: "Applied toward debt",
                        value: detailItem.debtName,
                      },
                    ]
                  : []),
                ...(detailItem.detail
                  ? [
                      {
                        icon: "file-text" as const,
                        label: "Details",
                        value: detailItem.detail,
                      },
                    ]
                  : []),
              ].map((row) => (
                <View
                  key={row.label}
                  style={[styles.sheetRow, { borderBottomColor: c.border }]}
                >
                  <View
                    style={[styles.sheetRowIcon, { backgroundColor: c.muted }]}
                  >
                    <Feather
                      name={row.icon}
                      size={14}
                      color={c.mutedForeground}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.sheetRowLabel,
                        { color: c.mutedForeground },
                      ]}
                    >
                      {row.label}
                    </Text>
                    <Text
                      style={[styles.sheetRowValue, { color: c.foreground }]}
                      sensitive={row.label === "Details" && detailItem.source === "bill_payment"}
                    >
                      {row.value}
                    </Text>
                  </View>
                </View>
              ))}

              {/* Source note */}
              <View
                style={[
                  styles.sheetNote,
                  { backgroundColor: c.muted, borderRadius: colors.radius },
                ]}
              >
                <Feather name="lock" size={13} color={c.mutedForeground} />
                <Text
                  style={[styles.sheetNoteText, { color: c.mutedForeground }]}
                >
                  {detailItem.source === "bill_payment"
                    ? "Edit this entry by adjusting the paid amount in Monthly view."
                    : isBalanceHold
                      ? "This balance hold is an estimate, not an individual bank charge. Transaction details must arrive before it can be matched."
                      : detailItem.pending
                        ? isExpense
                          ? "You can match this charge now. Your bank payment will count once it posts."
                          : "This is a bank deposit preview. It is not counted until it posts."
                        : detailItem.source === "income"
                          ? "Edit this entry by updating your income in More → Income Sources."
                          : "Edit this entry from the Bills → Debt tab."}
                </Text>
              </View>

              {detailItem.pending && isExpense && !isBalanceHold && !inlineLiveMatches.some(match =>
                match.pending_plaid_transaction_id === detailItem.rawPending?.plaid_transaction_id && match.target_type === "bucket") ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Match pending ${detailItem.label} to a bill or manual Activity entry`}
                  onPress={() => {
                    if (!detailItem.rawPending || isInferredPendingBankHold(detailItem.rawPending)) return;
                    if (isFeatureLocked("transaction_matching")) {
                      privacyAlert(
                        "Pending matching is planned for Pro",
                        "Pending charges stay visible during Founding Free. Connecting them to bills or manual Activity will arrive with Pro.",
                      );
                      return;
                    }
                    const pending = detailItem.rawPending;
                    setDetailItem(null);
                    setTimeout(
                      () => setPendingMatchTx(pending),
                      MODAL_HANDOFF_DELAY_MS,
                    );
                  }}
                  style={({ pressed }) => [
                    styles.pendingMatchButton,
                    {
                      borderColor: colors.brand.blue + "70",
                      backgroundColor: colors.brand.blue + "16",
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Feather name="link-2" size={17} color={colors.brand.blue} />
                  <View style={styles.pendingBucketButtonCopy}>
                    <Text
                      style={[
                        styles.pendingBucketButtonTitle,
                        { color: c.foreground },
                      ]}
                    >
                      Match to bill or manual Activity
                    </Text>
                    <Text
                      style={[
                        styles.pendingBucketButtonBody,
                        { color: c.mutedForeground },
                      ]}
                    >
                      Avoid duplicate Activity and false overdue warnings
                    </Text>
                  </View>
                  <Feather
                    name="chevron-right"
                    size={18}
                    color={colors.brand.blue}
                  />
                </Pressable>
              ) : null}

              <Pressable
                onPress={() => setDetailItem(null)}
                style={({ pressed }) => [
                  styles.sheetClose,
                  { backgroundColor: c.primary, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Text
                  style={[
                    styles.sheetCloseText,
                    { color: c.primaryForeground },
                  ]}
                >
                  Done
                </Text>
              </Pressable>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    );
  };

  const renderTransferPlanActions = () => {
    const unavailable = !activeHousehold || !startupCoreReady || !plannedTransfersReady;
    const cannotPlan = unavailable || !accountForecastReady;
    const accent = isDesktop ? c.primary : mint;
    return (
      <View
        style={isDesktop
          ? styles.desktopTransferActions
          : [styles.transferActions, { backgroundColor: c.card, borderColor: c.border }]}
      >
        {canEditHousehold ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Plan a transfer"
            accessibilityState={{ disabled: cannotPlan }}
            disabled={cannotPlan}
            onPress={() => setPlannedTransferOpen(true)}
            style={({ pressed }) => [
              styles.transferAction,
              isDesktop
                ? [styles.desktopPlanAction, { borderColor: c.primary + "55" }]
                : styles.mobileTransferAction,
              { opacity: cannotPlan ? 0.5 : pressed ? 0.75 : 1 },
            ]}
          >
            <Feather name="repeat" size={16} color={accent} />
            <Text style={[styles.transferLabel, { color: accent }]}>Plan transfer</Text>
          </Pressable>
        ) : null}
        {!isDesktop && canEditHousehold ? (
          <View style={[styles.transferDivider, { backgroundColor: c.border }]} />
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Manage planned transfers"
          accessibilityState={{ disabled: unavailable }}
          disabled={unavailable}
          onPress={() => setTransferPlansOpen(true)}
          style={({ pressed }) => [
            styles.transferAction,
            !isDesktop && styles.mobileTransferAction,
            { opacity: unavailable ? 0.5 : pressed ? 0.75 : 1 },
          ]}
        >
          <Text style={[styles.transferLabel, { color: isDesktop ? c.primary : c.foreground }]}>
            Transfer plans
          </Text>
          <Feather name="chevron-right" size={14} color={accent} />
        </Pressable>
      </View>
    );
  };

  const renderListHeader = () => (
    <>
      <View style={{ paddingTop: activityTopInset + 12 + webTopPad, paddingHorizontal: 16 }}>
        <MobileBrandHeader />
      </View>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <PlanViewSelector textStyle={styles.title} />
          <Text style={[styles.subtitle, { color: c.mutedForeground }]}>
            {activeDateRange.label}
          </Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Export visible activity as CSV"
            onPress={exportVisibleActivity}
            style={({ pressed }) => [
              styles.exportButton,
              {
                backgroundColor: c.card,
                borderColor: c.border,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <Feather name="download" size={18} color={c.foreground} />
          </Pressable>
          <CommandPlusButton
            size={46}
            accessibilityLabel="Add activity"
            onPress={() => {
              setEditTx(null);
              setEditModalVisible(true);
            }}
          />
        </View>
      </View>
      <DataFreshnessLabel inset compact />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${activitySummaryIsPartial ? "Loaded activity" : activitySummary.title} net flow ${activitySummary.net < 0 ? "negative " : ""}${formatActivityMoney(activitySummary.net)} dollars. Inflows ${formatActivityMoney(activitySummary.income)} dollars. Outflows ${formatActivityMoney(activitySummary.out)} dollars.`}
        accessibilityHint="Opens the weekly breakdown"
        onPress={() => setWeeklySummaryVisible(true)}
        style={({ pressed }) => [styles.monthlySummaryCard, { opacity: pressed ? 0.88 : 1 }]}
      >
        <DashboardSummaryCard
          title="NET FLOW"
          subtitle={activitySummaryIsPartial ? "Loaded activity" : undefined}
          amount={`${activitySummary.net > 0 ? "+" : activitySummary.net < 0 ? "−" : ""}$${formatActivityMoney(activitySummary.net)}`}
          badge={activitySummary.net > 0 ? "Positive flow" : activitySummary.net < 0 ? "Outflows higher" : "Balanced"}
          badgeTone={activitySummary.net > 0 ? "positive" : activitySummary.net < 0 ? "attention" : "neutral"}
          badgeIcon={activitySummary.net > 0 ? "trending-up" : activitySummary.net < 0 ? "trending-down" : "minus"}
          metrics={[
            { label: "Inflows", value: `$${formatActivityMoney(activitySummary.income)}`, icon: "arrow-down-left" },
            { label: "Outflows", value: `$${formatActivityMoney(activitySummary.out)}`, icon: "arrow-up-right" },
          ]}
          note={activitySummaryIsPartial ? "Totals reflect loaded activity. Load more to expand this view." : undefined}
          footer={
            <View style={styles.weekSummaryTrigger}>
              <Feather name="bar-chart-2" size={18} color="#abf9eb" />
              <Text style={styles.weekSummaryTitle}>Weekly breakdown</Text>
              <Feather name="chevron-right" size={18} color="#ffffff" />
            </View>
          }
        />
      </Pressable>

      {activityReviewCount > 0 || pendingActivityCount > 0 ? (
        <View style={styles.attentionStack}>
          {activityReviewCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${reviewAttentionTitle}. ${reviewAttentionBody}`}
              accessibilityHint="Opens Review Center"
              onPress={() =>
                router.push({
                  pathname: "/(tabs)/more",
                  params: { section: "review" },
                } as any)
              }
              style={({ pressed }) => [
                styles.attentionCard,
                { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.75 : 1 },
              ]}
            >
              <View
                style={[
                  styles.attentionIcon,
                  { backgroundColor: c.warning + "1F" },
                ]}
              >
                <Feather name="alert-circle" size={18} color={c.warning} />
              </View>
              <View style={styles.attentionCopy}>
                <Text style={[styles.attentionEyebrow, { color: c.warning }]}>
                  REVIEW POSTED ACTIVITY
                </Text>
                <Text style={[styles.attentionTitle, { color: c.foreground }]}>
                  {reviewAttentionTitle}
                </Text>
                <Text
                  style={[styles.attentionBody, { color: c.mutedForeground }]}
                >
                  {reviewAttentionBody}
                </Text>
              </View>
              <Feather name="chevron-right" size={17} color={c.mutedForeground} />
            </Pressable>
          ) : null}

          {pendingActivityCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${pendingAttentionTitle}. ${pendingAttentionBody} ${PENDING_MATCH_HELP}`}
              accessibilityHint="Opens pending match options"
              onPress={openFirstUnmatchedPending}
              style={({ pressed }) => [
                styles.attentionCard,
                {
                  backgroundColor: pendingSurface,
                  borderColor: c.isDark ? PENDING_YELLOW + "CC" : "#a17a00",
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <View style={[styles.attentionIcon, { backgroundColor: PENDING_YELLOW }]}>
                <Feather name="clock" size={20} color={calendarHighlightText(PENDING_YELLOW)} />
              </View>
              <View style={styles.attentionCopy}>
                <Text style={[styles.attentionEyebrow, { color: pendingAccent }]}>
                  MATCH PENDING
                </Text>
                <Text style={[styles.attentionTitle, { color: c.foreground }]}>
                  {pendingAttentionTitle}
                </Text>
                <Text style={[styles.attentionBody, { color: mixColor(c.foreground, pendingSurface, 0.22) }]}>
                  {pendingAttentionBody}
                </Text>
              </View>
              <Feather name="chevron-right" size={19} color={pendingAccent} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {renderTransferPlanActions()}

      <View style={styles.recentActivityHeader}>
        <Text style={[styles.recentActivityTitle, { color: c.foreground }]}>Recent Activity</Text>
        <Text style={[styles.recentActivitySubtitle, { color: c.mutedForeground }]}>
          {filtered.length} {historyHasMore ? "loaded" : "shown"} · {feedOrderLabel}
        </Text>
      </View>
      <View
        style={[styles.quickFilterRow, { backgroundColor: c.card, borderColor: c.border }]}
        accessibilityRole="tablist"
      >
        {quickChips.slice(0, 3).map((chip) => (
          <Pressable
            key={chip.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: chip.active }}
            aria-selected={chip.active}
            accessibilityLabel={`Show ${chip.label.toLowerCase()} activity`}
            onPress={chip.onPress}
            style={({ pressed }) => [
              styles.quickFilterChip,
              {
                backgroundColor: chip.active ? c.primary : "transparent",
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.quickFilterText,
                {
                  color: chip.active ? onPrimary : c.mutedForeground,
                },
              ]}
            >
              {chip.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {renderAccountFilter(true)}
      <View style={[styles.searchWrap, { marginBottom: 8 }]}>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: c.card, borderColor: c.border },
          ]}
        >
          <Feather name="search" size={17} color={c.mutedForeground} />
          <TextInput
            accessibilityLabel="Search activity by name or category"
            style={[styles.searchInput, { color: c.foreground }]}
            placeholder="Name or category"
            placeholderTextColor={c.mutedForeground}
            value={search} sensitive={moneyPrivacySearchSensitive(search)}
            onChangeText={setSearch}
            returnKeyType="search"
          />
          {search.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear activity search"
              onPress={() => setSearch("")}
              style={styles.clearSearchButton}
            >
              <Feather name="x" size={14} color={c.mutedForeground} />
            </Pressable>
          )}
        </View>
        <Pressable
          nativeID="guided-tour-transactions"
          accessibilityRole="button"
          accessibilityLabel="Filter activity"
          accessibilityState={{ selected: activeFilterCount > 0 }}
          onPress={() => setFilterModalVisible(true)}
          style={({ pressed }) => [
            styles.filterIconButton,
            {
              backgroundColor: activeFilterCount > 0 ? c.primary : c.card,
              borderColor: activeFilterCount > 0 ? c.primary : c.border,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Feather
            name="filter"
            size={20}
            color={activeFilterCount > 0 ? onPrimary : c.foreground}
          />
          {activeFilterCount > 0 && (
            <View
              style={[styles.filterCount, { backgroundColor: c.destructive }]}
            >
              <Text style={styles.filterCountText}>{activeFilterCount}</Text>
            </View>
          )}
        </Pressable>
      </View>
    </>
  );

  return (
    <View style={!matchingOnly && [styles.screen, { backgroundColor: c.background }]}>
      {!matchingOnly && !isDesktop ? <PremiumBackdrop variant="green" /> : null}
      {matchingOnly ? (
        <BudgetMatchingPanel
          expanded={matchingExpanded === true}
          onToggle={() => {
            // Offer the populated queue on first open, then remember the chosen tab.
            if (matchingExpanded === null && !inlinePendingRows.length && inlinePostedRows.length) setMatchingTab("posted");
            setMatchingExpanded(!matchingExpanded);
          }}
          pendingCount={inlinePendingRows.length}
          autoMatchedCount={inlineAutoMatches.length}
          accountLabel={accountFilter === "unassigned" ? "Unassigned only" : accountFilter ? accountLabel(accountFilter) : undefined}
          tab={matchingTab}
          onTabChange={setMatchingTab}
          ready={matchingReady}
          canAssignBucket={canAssignBucket}
          canEdit={canEditHousehold}
          accountPicker={matchingExpanded ? <>
            {renderAccountFilter()}
            {inlineAutoMatches.length > 0 ? <View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Auto-matched (${inlineAutoMatches.length})`}
                accessibilityState={{ expanded: showAutoMatches }}
                aria-expanded={showAutoMatches}
                onPress={() => setShowAutoMatches(open => !open)}
                style={[styles.matchRow, { backgroundColor: c.success + "12", borderColor: c.success + "44", marginBottom: 0 }]}
              >
                <Feather name="check-circle" size={19} color={c.success} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.matchRowTitle, { color: c.foreground }]}>Auto-matched ({inlineAutoMatches.length})</Text>
                  <Text style={[styles.matchRowMeta, { color: c.mutedForeground }]}>
                    {canEditHousehold ? "View details or undo a match" : "View details"}
                  </Text>
                </View>
                <Feather name={showAutoMatches ? "chevron-up" : "chevron-down"} size={16} color={c.mutedForeground} />
              </Pressable>
              {showAutoMatches && inlineAutoMatches.map(row => {
                const name = transactionName(row);
                const ref = resolveTransactionAccountRef(row);
                const detail = `−$${formatActivityMoney(row.amount)} · ${formatDate(row.date)} · ${ref ? accountLabel(ref) : "Account unavailable"}`;
                return <Pressable
                  key={row.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Auto-matched payment, ${name}, ${detail}`}
                  onPress={() => setMatchTx(row)}
                  style={[styles.matchRow, { borderColor: c.border, marginTop: 8, marginBottom: 0 }]}
                >
                  <MerchantBadge transaction name={name} logoRef={matchingLogoRefs?.get(confirmedBillMatchId(row) ?? "")} category={row.category} size={30} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.matchRowTitle, { color: c.foreground }]}>{name}</Text>
                    <Text style={[styles.matchRowMeta, { color: c.mutedForeground }]}>{detail}</Text>
                  </View>
                  <Feather name="chevron-right" size={16} color={c.mutedForeground} />
                </Pressable>;
              })}
            </View> : null}
          </> : null}
          pending={matchingExpanded && matchingTab === "pending" ? inlinePendingRows.map(row => {
            const ref = transactionForecastAccountRef({ source: "plaid", plaid_account_id: row.plaid_account_id }, forecastAccounts);
            const match = inlineLiveMatches.find(item => item.pending_plaid_transaction_id === row.plaid_transaction_id);
            return {
              id: row.plaid_transaction_id, name: row.merchant_name || row.name, category: row.category,
              logoRef: match?.target_type === "bill" ? matchingLogoRefs?.get(match.target_id) : null,
              amount: `−$${formatActivityMoney(row.amount)}`, date: formatDate(row.transaction_date),
              account: ref ? accountLabel(ref) : "Account unavailable", unavailable: !ref,
              bucket: match?.target_type === "bucket" && match.status === "active" ? match.target_name : undefined,
              status: match ? pendingMatchStatusLabel(match) : undefined,
            };
          }) : []}
          postedCount={inlinePostedRows.length}
          matchingCount={inlinePostedQueue.length - inlinePostedRows.length}
          onAssignBucket={id => {
            if (!matchingReady || !inlinePendingRows.some(row => row.plaid_transaction_id === id)) return;
            openPendingBucket(id);
          }}
          onOpenPending={id => {
            if (!canEditHousehold || !matchingReady) return;
            const pending = inlinePendingRows.find(row => row.plaid_transaction_id === id);
            if (!pending) return;
            if (isFeatureLocked("transaction_matching")) {
              privacyAlert("Matching unavailable", "This household’s current plan does not include pending matching.");
              return;
            }
            setPendingMatchTx(pending);
          }}
        >
          {matchingTab === "posted" ? <ReviewCenter
            key={`${user?.id}:${activeHousehold?.householdId}:${activeHousehold?.budgetId}:${matchingYear}:${matchingMonth}:${accountFilter ?? "all"}:${canEditHousehold}`}
            matchingPeriod={{ month: matchingMonth, year: matchingYear }}
            matchingAccountFilter={accountFilter}
          /> : null}
        </BudgetMatchingPanel>
      ) : isDesktop ? (
        <DesktopActivityPage
          rows={filtered.map((item) => ({
            id: item.id,
            date: item.date,
            amount: item.amount,
            label: item.label,
            category: item.category,
            badgeKind: activityBadgeKind(item),
            transaction: Boolean(item.rawTx || item.rawPending),
            logoRef: item.logoRef,
            source: item.source,
            editable: item.editable,
            pending: item.pending,
            awaitingApproval: item.awaitingApproval,
            autoMatching: item.autoMatching,
            autoMatched: item.autoMatched,
            detail: item.detail,
            note: item.rawTx?.note,
            debtName: item.debtName,
            runningBalance: runningBalanceById.get(item.id),
            countsInCashFlow: activityItemCountsInCashFlow(
              item,
              transactionAccountIdentities,
            ),
            accountName: activityAccountLabel(item),
          }))}
          accountFilterSlot={renderAccountFilter(true)}
          transferActions={renderTransferPlanActions()}
          includesPlan={usesCompletePlannedSummary}
          attentionActions={<>
            {activityReviewCount > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${reviewAttentionTitle}. ${reviewAttentionBody}`}
                accessibilityHint="Opens Review Center"
                onPress={() => router.push({ pathname: "/(tabs)/more", params: { section: "review" } } as any)}
                style={({ pressed }) => [styles.desktopAttentionAction, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.75 : 1 }]}
              >
                <Feather name="check-square" size={15} color={c.foreground} />
                <Text style={[styles.desktopAttentionLabel, { color: c.foreground }]}>Review posted ({activityReviewCount})</Text>
              </Pressable>
            ) : null}
            {canEditHousehold && pendingActivityCount > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Match pending. ${pendingAttentionTitle}. ${pendingAttentionBody} ${PENDING_MATCH_HELP}`}
                accessibilityHint="Opens pending match options"
                onPress={openFirstUnmatchedPending}
                style={({ pressed }) => [styles.desktopAttentionAction, {
                  backgroundColor: PENDING_YELLOW,
                  borderColor: c.isDark ? PENDING_YELLOW : "#a17a00",
                  opacity: pressed ? 0.8 : 1,
                }]}
              >
                <Feather name="clock" size={16} color={calendarHighlightText(PENDING_YELLOW)} />
                <Text style={[styles.desktopAttentionLabel, { color: calendarHighlightText(PENDING_YELLOW) }]}>Match pending ({pendingActivityCount})</Text>
                <Feather name="arrow-right" size={15} color={calendarHighlightText(PENDING_YELLOW)} />
              </Pressable>
            ) : null}
          </>}
          summary={activitySummary}
          summaryIsPartial={activitySummaryIsPartial}
          dateRangeLabel={activeDateRange.label}
          onDateRangePress={() => setFilterModalVisible(true)}
          search={search}
          onSearchChange={setSearch}
          categoryFilter={categoryFilter}
          onCategoryPress={() => {
            const values = ["all", ...categoryOptions];
            setCategoryFilter(
              values[(values.indexOf(categoryFilter) + 1) % values.length],
            );
          }}
          typeFilter={typeFilter}
          onTypePress={() =>
            setTypeFilter(
              typeFilter === "all"
                ? "income"
                : typeFilter === "income"
                  ? "expense"
                  : "all",
            )
          }
          hasActiveFilters={hasActiveFilters}
          onResetFilters={clearFilters}
          hasMore={historyHasMore}
          loadingMore={false}
          loadError={null}
          onLoadMore={() => undefined}
          onAdd={() => {
            setEditTx(null);
            setEditModalVisible(true);
          }}
          onOpen={(id) => {
            const item = allActivity.find((activity) => activity.id === id);
            if (item) openItem(item);
          }}
        />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[
            styles.list,
            { paddingBottom: listBottomPadding },
          ]}
          scrollIndicatorInsets={{ bottom: listBottomPadding }}
          stickySectionHeadersEnabled
          ListHeaderComponent={renderListHeader()}
          ListEmptyComponent={
            <EmptyState
              icon="repeat"
              title="No Activity"
              message={
                hasActiveFilters
                  ? historyHasMore
                    ? "No matches in loaded activity. Load more or change your filters."
                    : "Nothing matches your filters."
                  : "Mark bills paid or add income sources to see your activity here."
              }
              actionLabel={hasActiveFilters ? "Clear filters" : "Add Activity"}
              onAction={
                hasActiveFilters
                  ? clearFilters
                  : () => {
                      setEditTx(null);
                      setEditModalVisible(true);
                    }
              }
            />
          }
          renderSectionHeader={({ section: { title } }) => (
            <View
              style={[styles.sectionHeader, { backgroundColor: c.background }]}
            >
              <Text style={[styles.sectionTitle, { color: c.foreground }]}>
                {title}
              </Text>
            </View>
          )}
          renderItem={({ item, index, section }) => {
            const isLast = index === section.data.length - 1;
            const isExpense = item.amount < 0;
            const sourceMeta = SOURCE_META[item.source];
            const needsIncomeReview =
              item.rawTx?.source === "plaid" &&
              item.rawTx.amount > 0 &&
              item.rawTx.review_status === "needs_review";
            const statusLabel = item.rawPending && isInferredPendingBankHold(item.rawPending)
              ? "Balance hold"
              : item.pending
              ? item.pendingMatchLabel
                ? "Payment pending"
                : isExpense
                  ? "Match pending"
                  : "Deposit pending"
              : item.autoMatching ? "Matching…"
              : item.awaitingApproval
                ? "Awaiting approval"
              : item.autoMatched
                ? item.debtName ? `Auto-matched · Applied to ${item.debtName}` : "Auto-matched"
              : needsIncomeReview
                ? "Needs review"
                : item.debtName
                  ? `Applied to ${item.debtName}`
                  : null;
            const statusColor =
              item.pending || needsIncomeReview || item.awaitingApproval
                ? c.warning
                : item.autoMatched ? c.success : c.primary;
            const runningBalance = runningBalanceById.get(item.id);
            const balanceLabel = runningBalance == null
              ? undefined
              : `Balance ${runningBalance < 0 ? "−" : ""}$${formatActivityMoney(runningBalance)}`;

            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.label}, ${isExpense ? "outflow" : "inflow"} ${formatActivityMoney(item.amount)} dollars, ${sourceMeta.label}, ${item.category}, ${activityAccountLabel(item)}, ${formatDate(item.date)}${statusLabel ? `, ${statusLabel}` : ""}${balanceLabel ? `, ${balanceLabel} dollars` : ""}`}
                accessibilityHint="Opens activity details"
                onPress={() => openItem(item)}
                style={({ pressed }) => [
                  styles.txRow,
                  {
                    backgroundColor: c.card,
                    borderColor: c.border,
                    opacity: pressed ? 0.85 : 1,
                    borderTopWidth: index === 0 ? 1 : 0,
                    borderTopLeftRadius: index === 0 ? 18 : 0,
                    borderTopRightRadius: index === 0 ? 18 : 0,
                    borderBottomLeftRadius: isLast ? 18 : 0,
                    borderBottomRightRadius: isLast ? 18 : 0,
                    marginBottom: isLast ? 10 : 0,
                  },
                ]}
              >
                <View style={styles.txHeader}>
                  <MerchantBadge
                    transaction={Boolean(item.rawTx || item.rawPending)}
                    name={item.label}
                    category={item.category}
                    logoRef={item.logoRef}
                    kind={activityBadgeKind(item)}
                    size={38}
                    fallbackIcon={sourceMeta.icon}
                    fallbackColor={sourceMeta.color}
                    fallbackBackground={sourceMeta.color + "20"}
                  />
                  <View style={styles.txMid}>
                    <View style={styles.txPrimary}>
                      <Text style={[styles.txNote, { color: c.foreground }]}>{item.label}</Text>
                      <ActivityRowMoney
                        amountLabel={`${isExpense ? "−" : "+"}$${formatActivityMoney(item.amount)}`}
                        balanceLabel={balanceLabel}
                        amountColor={isExpense ? c.destructive : c.success}
                        mutedColor={c.mutedForeground}
                      />
                    </View>
                    <View style={styles.txMetadata}>
                      <Text style={[styles.txMetaLine, { color: c.mutedForeground }]}>
                        {sourceMeta.label} · {item.category}
                      </Text>
                      <Text style={[styles.txMetaLine, { color: c.mutedForeground }]}>
                        {formatDate(item.date)}
                      </Text>
                    </View>
                    <View style={styles.txTags}>
                      <View style={styles.txAccount}>
                        <Feather name="credit-card" size={12} color={c.mutedForeground} />
                        <Text style={[styles.txMetaLine, { color: c.mutedForeground }]}>{activityAccountLabel(item)}</Text>
                      </View>
                      {statusLabel ? (
                        <View style={[styles.txStatus, { backgroundColor: statusColor + "18" }]}>
                          <Text style={[styles.txStatusText, { color: statusColor }]}>{statusLabel}</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                  <Feather
                    name={
                      needsIncomeReview || item.awaitingApproval || item.autoMatched || !item.editable
                        ? "chevron-right"
                        : "edit-2"
                    }
                    size={14}
                    color={c.mutedForeground}
                    style={styles.txActionHint}
                  />
                </View>
              </Pressable>
            );
          }}
        />
      )}

      {/* ── Filter sheet ── */}
      <Modal
        visible={!!pendingMatchTx}
        transparent
        animationType={isDesktop ? "fade" : "slide"}
        onRequestClose={() => { if (!assigningBucket.current) setPendingMatchTx(null); }}
      >
        <Pressable
          style={[styles.matchOverlay, isDesktop && DESKTOP_MODAL_OVERLAY]}
          onPress={() => { if (!assigningBucket.current) setPendingMatchTx(null); }}
        >
          <Pressable
            style={[
              styles.matchSheet,
              { backgroundColor: c.background },
              isDesktop && DESKTOP_MODAL_MATCH,
            ]}
            accessibilityViewIsModal
            onPress={(event) => event.stopPropagation()}
          >
            <View
              style={[
                styles.filterHandle,
                { backgroundColor: c.border },
                isDesktop && DESKTOP_MODAL_HANDLE,
              ]}
            />
            <ScrollView
              key={bucketPickerVisible ? "bucket" : "matches"}
              style={{ flexShrink: 1 }}
              contentContainerStyle={{ paddingBottom: 8 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator
            >
              <View style={styles.matchHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.matchEyebrow, { color: c.warning }]}>
                    PENDING BANK PAYMENT
                  </Text>
                  <Text style={[styles.matchTitle, { color: c.foreground }]}>
                    {pendingMatchTx?.merchant_name || pendingMatchTx?.name || "Pending payment"}
                  </Text>
                  <Text style={[styles.matchAmount, { color: c.destructive }]}>
                    −${Math.abs(pendingMatchTx?.amount ?? 0).toFixed(2)} ·{" "}
                    {pendingMatchTx ? formatDate(pendingMatchTx.transaction_date) : ""}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close pending matching"
                  onPress={() => { if (!assigningBucket.current) setPendingMatchTx(null); }}
                  style={styles.modalCloseButton}
                >
                  <Feather name="x" size={22} color={c.mutedForeground} />
                </Pressable>
              </View>

              {bucketPickerVisible ? (
                chargeIsCurrent && bucketCandidate && pendingSourceAccountRef ? <>
                  {renderMatchingAccountContext(pendingSourceAccountRef, showOtherPendingAccounts, setShowOtherPendingAccounts)}
                  <PendingBucketPicker
                    key={bucketCandidate.pendingId + ":" + (bucketCandidate.assignment?.target_id ?? "")}
                    amount={bucketCandidate.amount}
                    options={pendingBucketOptions}
                    assignment={bucketCandidate.assignment}
                    saving={savingMatch}
                    onAssign={id => void handleAssignPendingBucket(id)}
                    onRemove={() => void handleRemovePendingMatch()}
                  />
                </> : (
                  <Text accessibilityRole="alert" style={[styles.matchIntro, { color: c.warning }]}>
                    This charge or your access changed. Close this screen and check Activity again.
                  </Text>
                )
              ) : selectedPendingPlanMatch ? (
              <View style={styles.matchBody}>
                <View
                  style={[
                    styles.matchedCard,
                    {
                      backgroundColor: colors.brand.blue + "16",
                      borderColor: colors.brand.blue + "55",
                    },
                  ]}
                >
                  <Feather name="clock" size={22} color={colors.brand.blue} />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[styles.matchRowTitle, { color: c.foreground }]}
                    >
                      Payment pending for {selectedPendingPlanMatch.target_name}
                    </Text>
                    <Text
                      style={[
                        styles.matchRowMeta,
                        { color: c.mutedForeground },
                      ]}
                    >
                      {selectedPendingPlanMatch.target_type === "manual"
                        ? "Your entry stays in your plan until the bank payment replaces it. "
                        : "This payment hasn’t posted yet. "}
                      {PENDING_MATCH_HELP}
                    </Text>
                  </View>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove pending match to ${selectedPendingPlanMatch.target_name}`}
                  disabled={savingMatch || !canEditHousehold}
                  onPress={() => void handleRemovePendingMatch()}
                  style={[
                    styles.unmatchButton,
                    {
                      borderColor: c.destructive,
                      opacity: savingMatch ? 0.55 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[styles.unmatchButtonText, { color: c.destructive }]}
                  >
                    {savingMatch ? "Updating…" : "Remove pending match"}
                  </Text>
                </Pressable>
              </View>
              ) : (
              <>
                <Text style={[styles.matchIntro, { color: c.mutedForeground }]}>
                  Choose a bucket, match a planned entry, or create a transaction. {PENDING_MATCH_HELP}
                </Text>
                {renderPendingBucketAction(pendingMatchTx)}
                {renderMatchingAccountContext(pendingSourceAccountRef, showOtherPendingAccounts, setShowOtherPendingAccounts)}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Create transaction for pending charge"
                  accessibilityHint="Opens a prefilled transaction form"
                  disabled={savingMatch || !canEditHousehold || !pendingSourceAccountRef}
                  onPress={openPendingTransactionCreator}
                  style={({ pressed }) => [
                    styles.pendingCreateTransactionButton,
                    {
                      backgroundColor: c.primary + "18",
                      borderColor: c.primary + "66",
                      opacity: savingMatch ? 0.55 : pressed ? 0.82 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.matchIcon,
                      { backgroundColor: c.primary + "22" },
                    ]}
                  >
                    <Feather name="plus" size={19} color={c.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.matchRowTitle, { color: c.foreground }]}>Create transaction</Text>
                    <Text style={[styles.matchRowMeta, { color: c.mutedForeground }]}>Amount, merchant, date, and category are filled in for you</Text>
                  </View>
                  <Feather name="chevron-right" size={17} color={c.mutedForeground} />
                </Pressable>
                {/* Pending suggestion stays outside the type-filtered list. */}
                {pendingMatchSuggestion ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Use suggested ${pendingMatchKindLabels[pendingMatchSuggestion.kind].toLowerCase()} ${pendingMatchSuggestion.name}, $${pendingMatchSuggestion.plannedAmount.toFixed(2)}`}
                    accessibilityHint="Links this pending payment only when you choose it"
                    disabled={savingMatch || !canEditHousehold}
                    onPress={() => void (pendingMatchSuggestion.targetType === "manual"
                      ? handleMatchPendingManual(pendingMatchSuggestion.billId)
                      : handleMatchPendingBill(pendingMatchSuggestion.billId))}
                    style={({ pressed }) => [styles.matchRow, {
                      backgroundColor: c.success + "12",
                      borderColor: c.success + "66",
                      opacity: savingMatch ? 0.55 : pressed ? 0.82 : 1,
                    }]}
                  >
                    <View style={[styles.matchIcon, { backgroundColor: c.success + "18" }]}>
                      <Feather name={pendingMatchSuggestion.targetType === "manual" ? "edit-3" : "file-text"} size={17} color={c.success} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.matchReason, { color: c.success }]}>Suggested</Text>
                      <Text style={[styles.matchRowTitle, { color: c.foreground }]}>{pendingMatchSuggestion.name}</Text>
                      <Text style={[styles.matchRowMeta, { color: c.mutedForeground }]}>
                        {pendingMatchKindLabels[pendingMatchSuggestion.kind]} · ${pendingMatchSuggestion.plannedAmount.toFixed(2)} · {pendingMatchSuggestion.nearestOccurrenceDate ?? "Date unavailable"}
                      </Text>
                      <Text style={[styles.matchRowMeta, { color: c.mutedForeground }]}>{matchingAccountCopy(pendingSourceAccountRef, pendingMatchSuggestion.targetType, pendingMatchSuggestion.billId)}</Text>
                      {pendingMatchSuggestion.reasons.length > 0 ? (
                        <Text style={[styles.matchReason, { color: c.success }]}>{pendingMatchSuggestion.reasons.slice(0, 2).join(" · ")}</Text>
                      ) : null}
                    </View>
                    <Feather name="chevron-right" size={17} color={c.mutedForeground} />
                  </Pressable>
                ) : null}
                <Text style={[styles.matchRowTitle, { color: c.foreground, marginTop: 16, marginBottom: 8 }]}>What does this payment cover?</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                  {(["bill", "debt", "manual"] as const).map(kind => (
                    <Pressable
                      key={kind}
                      accessibilityRole="button"
                      accessibilityLabel={`Match pending payment to ${pendingMatchKindLabels[kind].toLowerCase()}`}
                      accessibilityState={{ selected: pendingMatchKind === kind, disabled: savingMatch }}
                      aria-pressed={pendingMatchKind === kind}
                      disabled={savingMatch || !canEditHousehold}
                      onPress={() => setPendingMatchKind(kind)}
                      style={{ borderWidth: 1, borderRadius: 10, minHeight: 44, justifyContent: "center", paddingHorizontal: 12, paddingVertical: 10, maxWidth: "100%", borderColor: pendingMatchKind === kind ? c.primary : c.border, backgroundColor: pendingMatchKind === kind ? c.primary + "18" : c.card, opacity: savingMatch ? 0.55 : 1 }}
                    >
                      <Text style={{ color: c.foreground, fontFamily: "Inter_600SemiBold", flexShrink: 1 }}>{pendingMatchKindLabels[kind]}</Text>
                    </Pressable>
                  ))}
                </View>
                <View>
                  {pendingMatchOptions.length > 0 ? (
                    pendingMatchOptions.map((option, index) => (
                      <Pressable
                        key={`${option.targetType}-${option.billId}-${option.nearestOccurrenceDate}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Match pending payment to ${pendingMatchKind ? pendingMatchKindLabels[pendingMatchKind].toLowerCase() : "entry"} ${option.name}, $${option.plannedAmount.toFixed(2)}, ${option.nearestOccurrenceDate ?? "date unavailable"}`}
                        disabled={savingMatch || !canEditHousehold}
                        onPress={() =>
                          void (option.targetType === "manual"
                            ? handleMatchPendingManual(option.billId)
                            : handleMatchPendingBill(option.billId))
                        }
                        style={({ pressed }) => [
                          styles.matchRow,
                          {
                            backgroundColor: c.card,
                            borderColor:
                              index === 0 && option.score >= 48
                                ? c.success + "66"
                                : c.border,
                            opacity: savingMatch ? 0.55 : pressed ? 0.82 : 1,
                          },
                        ]}
                      >
                        <View
                          style={[
                            styles.matchIcon,
                            {
                              backgroundColor:
                                (index === 0 && option.score >= 48
                                  ? c.success
                                  : colors.brand.blue) + "18",
                            },
                          ]}
                        >
                          <Feather
                            name={
                              option.targetType === "manual"
                                ? "edit-3"
                                : "file-text"
                            }
                            size={17}
                            color={
                              index === 0 && option.score >= 48
                                ? c.success
                                : colors.brand.blue
                            }
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <View style={styles.matchRowHeading}>
                            <Text
                              style={[
                                styles.matchRowTitle,
                                { color: c.foreground },
                              ]}
                            >
                              {option.name}
                            </Text>
                            {index === 0 && option.score >= 48 ? (
                              <View
                                style={[
                                  styles.suggestedBadge,
                                  { backgroundColor: c.success + "20" },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.suggestedBadgeText,
                                    { color: c.success },
                                  ]}
                                >
                                  Suggested
                                </Text>
                              </View>
                            ) : null}
                          </View>
                          <Text
                            style={[
                              styles.matchRowMeta,
                              { color: c.mutedForeground },
                            ]}
                          >
                            {option.targetType === "manual"
                              ? "Manual transaction"
                              : pendingMatchKind === "debt" ? "Debt payment" : "Planned bill"}{" "}
                            · ${option.plannedAmount.toFixed(2)} · {option.nearestOccurrenceDate} ·{" "}
                            {option.daysApart === 0
                              ? "same day"
                              : option.daysApart === 1
                                ? "1 day away"
                                : `${option.daysApart ?? 0} days away`}
                          </Text>
                          <Text style={[styles.matchRowMeta, { color: c.mutedForeground }]}>{matchingAccountCopy(pendingSourceAccountRef, option.targetType, option.billId)}</Text>
                          {option.reasons.length > 0 ? (
                            <Text
                              style={[styles.matchReason, { color: c.success }]}
                            >
                              {option.reasons.slice(0, 2).join(" · ")}
                            </Text>
                          ) : null}
                        </View>
                        <Feather
                          name="chevron-right"
                          size={17}
                          color={c.mutedForeground}
                        />
                      </Pressable>
                    ))
                  ) : (
                    <View
                      style={[
                        styles.noMatchCard,
                        { backgroundColor: c.card, borderColor: c.border },
                      ]}
                    >
                      <Text
                        style={[styles.matchRowTitle, { color: c.foreground }]}
                      >
                        {pendingMatchKind ? `No eligible ${pendingMatchKindLabels[pendingMatchKind].toLowerCase()} found` : pendingMatchSuggestion ? "Choose a type for other entries" : "Choose a match type"}
                      </Text>
                      <Text
                        style={[
                          styles.matchRowMeta,
                          { color: c.mutedForeground },
                        ]}
                      >
                        {pendingMatchKind ? "Choose another type, create a transaction above, or return after you have an eligible entry to match." : pendingMatchSuggestion ? "Use the suggestion above, or choose Bill, Debt, or Manual transaction to see other entries. Nothing is matched until you choose an entry." : "Choose Bill, Debt, or Manual transaction to see matching entries. Nothing is matched until you choose an entry."}
                      </Text>
                    </View>
                  )}
                </View>
              </>
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={!!matchTx}
        transparent
        animationType={isDesktop ? "fade" : "slide"}
        onRequestClose={() => setMatchTx(null)}
      >
        <Pressable
          style={[styles.matchOverlay, isDesktop && DESKTOP_MODAL_OVERLAY]}
          onPress={() => setMatchTx(null)}
        >
          <Pressable
            style={[
              styles.matchSheet,
              { backgroundColor: c.background },
              isDesktop && DESKTOP_MODAL_MATCH,
            ]}
            accessibilityViewIsModal
            onPress={(event) => event.stopPropagation()}
          >
            <View
              style={[
                styles.filterHandle,
                { backgroundColor: c.border },
                isDesktop && DESKTOP_MODAL_HANDLE,
              ]}
            />
            <View style={styles.matchHeader}>
              <View style={{ flex: 1 }}>
                <Text
                  style={[styles.matchEyebrow, { color: c.mutedForeground }]}
                >
                  {approval ? "POSTED PAYMENT" : matchingBankActivity ? "BANK ACTIVITY" : "MANUAL EXPENSE"}
                </Text>
                <Text
                  style={[styles.matchTitle, { color: c.foreground }]}
                  numberOfLines={2}
                >
                  {matchTx ? transactionName(matchTx) : "Imported transaction"}
                </Text>
                <Text style={[styles.matchAmount, { color: c.destructive }]}>
                  −${Math.abs(matchTx?.amount ?? 0).toFixed(2)} ·{" "}
                  {matchTx ? formatDate(matchTx.date) : ""}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close bill matching"
                onPress={() => setMatchTx(null)}
                style={styles.modalCloseButton}
              >
                <Feather name="x" size={22} color={c.mutedForeground} />
              </Pressable>
            </View>

            {matchingAutomatically ? (
              <Text accessibilityLiveRegion="polite" style={[styles.matchIntro, { color: c.mutedForeground }]}>
                Matching this payment to your pending choice…
              </Text>
            ) : matchedTargetName ? (
              <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={styles.matchBody} showsVerticalScrollIndicator={isDesktop}>
                <View
                  style={[
                    styles.matchedCard,
                    {
                      backgroundColor: c.success + "16",
                      borderColor: c.success + "55",
                    },
                  ]}
                >
                  <Feather name="check-circle" size={22} color={c.success} />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[styles.matchRowTitle, { color: c.foreground }]}
                    >
                      {autoMatched ? "Auto-matched to" : "Matched to"} {matchedTargetName}
                    </Text>
                    <Text
                      style={[
                        styles.matchRowMeta,
                        { color: c.mutedForeground },
                      ]}
                    >
                      {savingsNotice ? savingsNotice.title
                        : billSaving?.status === "pending" ? "Your bill is paid. Checking your snowball plan…"
                        : autoMatched
                        ? canEditHousehold
                          ? "The posted payment matched your pending choice. Undo returns it to review."
                          : "The posted payment matched a pending choice. A household editor can undo it."
                        : "Replaces the planned item."}
                    </Text>
                  </View>
                </View>
                {savingsNotice ? (
                  <Text accessibilityLiveRegion="polite" style={[styles.matchIntro, { color: c.foreground }]}>
                    {savingsNotice.body}
                  </Text>
                ) : null}
                {savingsNotice?.rolloverTransactionId ? (
                  <MakeBillSavingsAvailable transactionId={savingsNotice.rolloverTransactionId} />
                ) : null}
                {!protectsRollover ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Undo match to ${matchedTargetName}`}
                    disabled={savingMatch || !canEditHousehold}
                    onPress={() => void handleUnmatchBill()}
                    style={[
                      styles.unmatchButton,
                      {
                        borderColor: c.destructive,
                        opacity: savingMatch || !canEditHousehold ? 0.55 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.unmatchButtonText, { color: c.destructive }]}
                    >
                      {savingMatch ? "Updating…" : "Undo match"}
                    </Text>
                  </Pressable>
                ) : null}
              </ScrollView>
            ) : approval && matchTx && approvalType ? (
              <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 12 }} showsVerticalScrollIndicator={isDesktop}>
                <PostedApprovalCard
                  title={approvalOption?.name ?? approval.target_name}
                  type={approvalType}
                  bucketId={approvalType === "bucket" ? approval.target_id : undefined}
                  dateLabel={approvalType === "bucket" ? undefined : formatDate(approval.occurrence_date)}
                  pendingAmount={approval.pending_amount}
                  postedAmount={matchTx.amount}
                  note={approvalNote()}
                  actionLabel={approvalType === "bucket" && approvalDelta < -0.005 ? "Approve split" : undefined}
                  available={Boolean(approvalOption)}
                  canEdit={approvalEnabled}
                  approving={savingMatch}
                  onApprove={() => void approvePostedMatch()}
                  onChange={() => { setMatchTargetSelection(null); setChangingMatch(true); }}
                />
                {approvalOtherAccount
                  ? renderMatchingAccountContext(matchedSourceAccountRef, showOtherMatchAccounts, setShowOtherMatchAccounts)
                  : <Text style={[styles.matchIntro, { color: c.mutedForeground }]}>{accountLabel(matchedSourceAccountRef)}</Text>}
              </ScrollView>
            ) : (
              <>
                <ScrollView
                  style={[
                    styles.matchList,
                    isDesktop && styles.desktopMatchList,
                  ]}
                  showsVerticalScrollIndicator={isDesktop}
                >
                  {changingMatch && savedMatch ? (
                    <Pressable accessibilityRole="button" accessibilityLabel="Back to pending match"
                      disabled={savingMatch} onPress={() => { setMatchTargetSelection(null); setChangingMatch(false); }}
                      style={[styles.matchRow, { borderColor: c.border, minHeight: 44 }]}>
                      <Feather name="arrow-left" size={16} color={c.foreground} />
                      <Text style={[styles.matchRowTitle, { color: c.foreground }]}>Back to pending match</Text>
                    </Pressable>
                  ) : null}
                  <Text style={[styles.matchIntro, { color: c.mutedForeground }]}>
                    {matchSuggestion ? "Use Flo’s suggestion, or choose a type to browse other entries." : "Choose a match type, then select the entry this payment covered."}
                  </Text>
                  {renderMatchingAccountContext(matchedSourceAccountRef, showOtherMatchAccounts, setShowOtherMatchAccounts)}
                  {matchSuggestion ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Use suggested ${matchSuggestionKind ? matchTargetKindLabels[matchSuggestionKind].toLowerCase() : "entry"} ${matchSuggestion.name}`}
                      disabled={savingMatch || !canEditHousehold}
                      onPress={() =>
                        void (matchSuggestion.targetType === "manual"
                          ? handleMatchManual(matchSuggestion.billId)
                          : matchSuggestion.targetType === "bucket"
                            ? handleMatchBucket(matchSuggestion.billId)
                            : handleMatchBill(matchSuggestion.billId))
                      }
                      style={({ pressed }) => [styles.matchRow, {
                        backgroundColor: c.success + "12",
                        borderColor: c.success + "66",
                        opacity: savingMatch ? 0.55 : pressed ? 0.82 : 1,
                      }]}
                    >
                      <FloLogo size={38} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.matchReason, { color: c.success }]}>Suggested</Text>
                        <Text style={[styles.matchRowTitle, { color: c.foreground }]}>{matchSuggestion.name}</Text>
                        <Text style={[styles.matchRowMeta, { color: c.mutedForeground }]}>
                          {matchSuggestionKind ? matchTargetKindLabels[matchSuggestionKind] : "Entry"} · ${matchSuggestion.plannedAmount.toFixed(2)} · {matchSuggestion.nearestOccurrenceDate ?? "Date unavailable"}
                        </Text>
                        <Text style={[styles.matchRowMeta, { color: c.mutedForeground }]}>{matchingAccountCopy(matchedSourceAccountRef, matchSuggestion.targetType, matchSuggestion.billId)}</Text>
                        {matchSuggestion.reasons.length > 0 ? (
                          <Text style={[styles.matchReason, { color: c.success }]}>{matchSuggestion.reasons.slice(0, 2).join(" · ")}</Text>
                        ) : null}
                      </View>
                      <Text style={[styles.matchReason, { color: c.success }]}>Use</Text>
                    </Pressable>
                  ) : null}
                  <MatchTypeFilters
                    selected={matchTargetKind}
                    disabled={savingMatch || !canEditHousehold}
                    onChange={(kind: MatchTargetKind) => setMatchTargetSelection({ scope: matchTargetScope, kind })}
                  />
                  {filteredMatchOptions.length > 0 ? (
                    filteredMatchOptions.map((option, index) => (
                      <Pressable
                        key={`${option.targetType}-${option.billId}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Match transaction to ${option.name}, planned $${option.plannedAmount.toFixed(2)}`}
                        disabled={savingMatch || !canEditHousehold}
                        onPress={() =>
                          void (option.targetType === "manual"
                            ? handleMatchManual(option.billId)
                            : option.targetType === "bucket"
                              ? handleMatchBucket(option.billId)
                              : handleMatchBill(option.billId))
                        }
                        style={({ pressed }) => [
                          styles.matchRow,
                          {
                            backgroundColor: c.card,
                            borderColor:
                              index === 0 && option.score >= 48
                                ? c.success + "66"
                                : c.border,
                            opacity: savingMatch ? 0.55 : pressed ? 0.82 : 1,
                          },
                        ]}
                      >
                        <View
                          style={[
                            styles.matchIcon,
                            {
                              backgroundColor:
                                (index === 0 && option.score >= 48
                                  ? c.success
                                  : c.primary) + "18",
                            },
                          ]}
                        >
                          <Feather
                            name={
                              option.targetType === "manual"
                                ? "edit-3"
                                : option.targetType === "bucket"
                                  ? "archive"
                                  : "file-text"
                            }
                            size={17}
                            color={
                              index === 0 && option.score >= 48
                                ? c.success
                                : c.primary
                            }
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <View style={styles.matchRowHeading}>
                            <Text
                              style={[
                                styles.matchRowTitle,
                                { color: c.foreground },
                              ]}
                              numberOfLines={1}
                            >
                              {option.name}
                            </Text>
                            {index === 0 && option.score >= 48 && (
                              <View
                                style={[
                                  styles.suggestedBadge,
                                  { backgroundColor: c.success + "20" },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.suggestedBadgeText,
                                    { color: c.success },
                                  ]}
                                >
                                  Suggested
                                </Text>
                              </View>
                            )}
                          </View>
                          <Text
                            style={[
                              styles.matchRowMeta,
                              { color: c.mutedForeground },
                            ]}
                          >
                            {option.targetType === "manual"
                              ? "Manual Activity"
                              : option.targetType === "bucket"
                                ? "Spending bucket"
                                : matchTargetKind === "debt" ? "Debt payment" : "Bill"}{" "}
                            · ${option.plannedAmount.toFixed(2)}
                            {option.targetType === "bucket"
                              ? " available"
                              : ""} ·{" "}
                            {option.daysApart === 0
                              ? "same day"
                              : option.daysApart === 1
                                ? "1 day away"
                                : option.daysApart !== null
                                  ? `${option.daysApart} days away`
                                  : option.category}
                          </Text>
                          <Text style={[styles.matchRowMeta, { color: c.mutedForeground }]}>{matchingAccountCopy(matchedSourceAccountRef, option.targetType, option.billId)}</Text>
                          {option.reasons.length > 0 && (
                            <Text
                              style={[styles.matchReason, { color: c.success }]}
                            >
                              {option.reasons.slice(0, 2).join(" · ")}
                            </Text>
                          )}
                        </View>
                        <Feather
                          name="chevron-right"
                          size={17}
                          color={c.mutedForeground}
                        />
                      </Pressable>
                    ))
                  ) : (
                    <View
                      style={[
                        styles.noMatchCard,
                        { backgroundColor: c.card, borderColor: c.border },
                      ]}
                    >
                      <Text
                        style={[styles.matchRowTitle, { color: c.foreground }]}
                      >
                        {matchTargetKind ? `No eligible ${matchTargetKindLabels[matchTargetKind].toLowerCase()} found` : matchSuggestion ? "Choose a type for other entries" : "Choose a match type"}
                      </Text>
                      <Text
                        style={[
                          styles.matchRowMeta,
                          { color: c.mutedForeground },
                        ]}
                      >
                        {matchTargetKind ? "Choose another filter, or return after an eligible entry is available." : matchSuggestion ? "Use the suggestion above, or choose Bill, Debt, Manual transaction, or Buckets to see other entries. Nothing is matched until you choose an entry." : "Choose Bill, Debt, Manual transaction, or Buckets to see matching entries. Nothing is matched until you choose an entry."}
                      </Text>
                    </View>
                  )}
                </ScrollView>
              </>
            )}

            {!matchingAutomatically && !approval && matchingBankActivity &&
            !matchedTargetName &&
            matchTx?.amount < 0 &&
            matchTx.review_status === "needs_review" ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Create bucket and add transaction"
                disabled={savingMatch || !canEditHousehold}
                onPress={() => {
                  const transaction = matchTx;
                  if (!transaction) return;
                  setMatchTx(null);
                  setTimeout(
                    () =>
                      setPostedBucketDraft({
                        transactionId: transaction.id,
                        name: transactionName(transaction),
                        amount: Math.abs(transaction.amount),
                        date: transaction.date,
                      }),
                    MODAL_HANDOFF_DELAY_MS,
                  );
                }}
                style={({ pressed }) => [
                  styles.oneTimeButton,
                  {
                    backgroundColor: c.primary + "12",
                    borderColor: c.primary + "55",
                    opacity: savingMatch ? 0.55 : pressed ? 0.78 : 1,
                  },
                ]}
              >
                <View
                  style={[
                    styles.matchIcon,
                    { backgroundColor: c.primary + "18" },
                  ]}
                >
                  <Feather name="archive" size={17} color={c.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.matchRowTitle, { color: c.foreground }]}>
                    Create bucket and add transaction
                  </Text>
                  <Text
                    style={[styles.matchRowMeta, { color: c.mutedForeground }]}
                  >
                    Start with this purchase and optionally leave money for
                    more.
                  </Text>
                </View>
                <Feather name="chevron-right" size={17} color={c.primary} />
              </Pressable>
            ) : null}

            {!matchingAutomatically && !approval && matchingBankActivity && !matchedTargetName ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save this as a one-time charge"
                disabled={savingMatch || !canEditHousehold}
                onPress={() => {
                  const transaction = matchTx;
                  setMatchTx(null);
                  setUnplannedChargeTx(transaction);
                }}
                style={({ pressed }) => [
                  styles.oneTimeButton,
                  {
                    backgroundColor: c.primary + "12",
                    borderColor: c.primary + "55",
                    opacity: savingMatch ? 0.55 : pressed ? 0.78 : 1,
                  },
                ]}
              >
                <View
                  style={[
                    styles.matchIcon,
                    { backgroundColor: c.primary + "18" },
                  ]}
                >
                  <Feather name="shopping-bag" size={17} color={c.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.matchRowTitle, { color: c.foreground }]}>
                    One-time charge
                  </Text>
                  <Text
                    style={[styles.matchRowMeta, { color: c.mutedForeground }]}
                  >
                    Categorize it without creating a bill.
                  </Text>
                </View>
                <Feather name="chevron-right" size={17} color={c.primary} />
              </Pressable>
            ) : null}

            {!matchingAutomatically && !approval && canEditHousehold && !matchingOnly ? <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                matchingBankActivity
                  ? "Edit imported transaction details"
                  : "Edit manual transaction details"
              }
              onPress={() => {
                const transaction = matchTx;
                setMatchTx(null);
                if (transaction) {
                  setEditTx(transaction);
                  setEditModalVisible(true);
                }
              }}
              style={[styles.editImportedButton, { backgroundColor: c.muted }]}
            >
              <Feather name="edit-2" size={14} color={c.mutedForeground} />
              <Text style={[styles.editImportedText, { color: c.foreground }]}>
                {matchingBankActivity
                  ? "Edit imported transaction details"
                  : "Edit manual transaction details"}
              </Text>
            </Pressable> : null}
          </Pressable>
        </Pressable>
      </Modal>

      <UnplannedChargeModal
        visible={Boolean(unplannedChargeTx) && !forgottenBillVisible}
        transaction={unplannedChargeTx}
        categories={categories}
        saving={savingMatch}
        onClose={() => setUnplannedChargeTx(null)}
        onSaveOneTime={(category) => void saveOneTimeCharge(category)}
        onCreateBill={() => setForgottenBillVisible(true)}
      />

      <AddBillModal
        visible={forgottenBillVisible && Boolean(unplannedChargeTx)}
        onClose={() => setForgottenBillVisible(false)}
        onSave={saveForgottenBill}
        initialValues={forgottenBillDefaults}
        title="Add forgotten bill"
        saveLabel="Save bill and match payment"
      />

      <FullPaymentPromptModal
        visible={!!fullPaymentPrompt}
        saving={savingMatch}
        prompt={
          fullPaymentPrompt
            ? {
                billName: fullPaymentPrompt.bill.name,
                budgeted: fullPaymentPrompt.budgeted,
                actual: fullPaymentPrompt.actual,
              }
            : null
        }
        onClose={() => setFullPaymentPrompt(null)}
        onKeepPartial={() => setFullPaymentPrompt(null)}
        onFullPayment={() => void confirmMatchedFullPayment()}
      />

      <BillSurplusModal
        visible={!!surplusPrompt}
        billName={surplusPrompt?.bill.name ?? "Bill"}
        itemType={surplusPrompt?.bill.is_debt ? "debt" : "bill"}
        budgeted={surplusPrompt?.budgeted ?? 0}
        actual={surplusPrompt?.actual ?? 0}
        targetDebt={surplusSnowballOffer?.targetDebt}
        snowballSafe={surplusSnowballOffer?.safe ?? false}
        snowballReason={surplusSnowballOffer?.snowballReason}
        snowballEnabled={settings.debtPayoffEnabled}
        safetyFloor={settings.safety_floor}
        forecastHorizonMonths={settings.forecast_horizon_months}
        paymentDate={surplusPaymentDate}
        paymentDateValid={surplusSnowballOffer?.dateValid ?? false}
        paymentDateMin={`${surplusYear}-${surplusMonthText}-01`}
        paymentDateMax={`${surplusYear}-${surplusMonthText}-${surplusMonthLastDay}`}
        routeMode={surplusRouteMode}
        nextPaymentDate={surplusSnowballOffer?.nextPayment?.date}
        nextPaymentAmount={surplusSnowballOffer?.nextPayment?.amount}
        onRouteModeChange={setSurplusRouteMode}
        onPaymentDateChange={setSurplusPaymentDate}
        onKeep={() => void keepMatchedSurplusAvailable()}
        onSnowball={() => void addMatchedSurplusToSnowball()}
        onClose={() => setSurplusPrompt(null)}
      />

      <Modal
        visible={filterModalVisible}
        transparent
        animationType={isDesktop ? "fade" : "slide"}
        onRequestClose={() => setFilterModalVisible(false)}
      >
        <Pressable
          style={[styles.filterOverlay, isDesktop && DESKTOP_MODAL_OVERLAY]}
          onPress={() => setFilterModalVisible(false)}
        >
          <Pressable
            style={[
              styles.filterSheet,
              { backgroundColor: c.background },
              isDesktop && DESKTOP_MODAL_REGULAR,
            ]}
            accessibilityViewIsModal
            onPress={(event) => event.stopPropagation()}
          >
            <View
              style={[
                styles.filterHandle,
                { backgroundColor: c.border },
                isDesktop && DESKTOP_MODAL_HANDLE,
              ]}
            />
            <View style={styles.filterSheetHeader}>
              <View>
                <Text
                  style={[styles.filterSheetTitle, { color: c.foreground }]}
                >
                  Filter activity
                </Text>
                <Text
                  style={[styles.filterSheetSub, { color: c.mutedForeground }]}
                >
                  Choose any combination
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close filters"
                onPress={() => setFilterModalVisible(false)}
                style={styles.modalCloseButton}
              >
                <Feather name="x" size={21} color={c.mutedForeground} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={isDesktop}
              style={styles.filterSheetScroll}
            >
              <View style={{ marginBottom: 12 }}>{renderAccountFilter()}</View>
              <Text
                style={[
                  styles.filterGroupLabel,
                  { color: c.mutedForeground, marginTop: 2 },
                ]}
              >
                QUICK FILTERS
              </Text>
              <View style={styles.filterOptionGrid}>
                {quickChips.map((chip) => (
                  <Pressable
                    key={chip.key}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: chip.active }}
                    aria-checked={chip.active}
                    accessibilityLabel={`${chip.label} quick filter`}
                    onPress={chip.onPress}
                    style={({ pressed }) => [
                      styles.filterChip,
                      {
                        backgroundColor: chip.active ? c.primary : c.card,
                        borderColor: chip.active ? c.primary : c.border,
                        opacity: pressed ? 0.82 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterText,
                        {
                          color: chip.active
                            ? c.primaryForeground
                            : c.foreground,
                        },
                      ]}
                    >
                      {chip.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text
                style={[styles.filterGroupLabel, { color: c.mutedForeground }]}
              >
                AMOUNT
              </Text>
              <View style={styles.filterOptionGrid}>
                {[
                  { id: "all" as TypeFilter, label: "All amounts" },
                  { id: "expense" as TypeFilter, label: "Expenses" },
                  { id: "income" as TypeFilter, label: "Income" },
                ].map((option) => (
                  <Pressable
                    key={option.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: typeFilter === option.id }}
                    aria-checked={typeFilter === option.id}
                    onPress={() => setTypeFilter(option.id)}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor:
                          typeFilter === option.id ? c.primary : c.card,
                        borderColor:
                          typeFilter === option.id ? c.primary : c.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterText,
                        {
                          color:
                            typeFilter === option.id
                              ? c.primaryForeground
                              : c.foreground,
                        },
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text
                style={[styles.filterGroupLabel, { color: c.mutedForeground }]}
              >
                SOURCE
              </Text>
              <View style={styles.filterOptionGrid}>
                {[
                  { id: "all" as SourceFilter, label: "All sources" },
                  { id: "transaction" as SourceFilter, label: "Manual" },
                  { id: "bill_payment" as SourceFilter, label: "Bills" },
                  { id: "income" as SourceFilter, label: "Scheduled income" },
                  {
                    id: "extra_payment" as SourceFilter,
                    label: "Debt payments",
                  },
                ].map((option) => (
                  <Pressable
                    key={option.id}
                    accessibilityRole="radio"
                    accessibilityState={{
                      checked: sourceFilter === option.id,
                    }}
                    aria-checked={sourceFilter === option.id}
                    onPress={() => setSourceFilter(option.id)}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor:
                          sourceFilter === option.id ? c.primary : c.card,
                        borderColor:
                          sourceFilter === option.id ? c.primary : c.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterText,
                        {
                          color:
                            sourceFilter === option.id
                              ? c.primaryForeground
                              : c.foreground,
                        },
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text
                style={[styles.filterGroupLabel, { color: c.mutedForeground }]}
              >
                DATE RANGE
              </Text>
              <View style={styles.filterOptionGrid}>
                {ACTIVITY_DATE_RANGE_OPTIONS.map((option) => (
                  <Pressable
                    key={option.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: rangeFilter === option.id }}
                    aria-checked={rangeFilter === option.id}
                    onPress={() => setRangeFilter(option.id)}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor:
                          rangeFilter === option.id ? c.primary : c.card,
                        borderColor:
                          rangeFilter === option.id ? c.primary : c.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterText,
                        {
                          color:
                            rangeFilter === option.id
                              ? c.primaryForeground
                              : c.foreground,
                        },
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {rangeFilter === "custom" ? (
                <View style={styles.customDateRow}>
                  <View style={styles.customDateField}>
                    <Text
                      style={[
                        styles.customDateLabel,
                        { color: c.mutedForeground },
                      ]}
                    >
                      Start (YYYY-MM-DD)
                    </Text>
                    <TextInput
                      accessibilityLabel="Custom Activity start date"
                      value={customStartDate}
                      onChangeText={setCustomStartDate}
                      placeholder="2026-01-01"
                      placeholderTextColor={c.mutedForeground}
                      style={[
                        styles.customDateInput,
                        {
                          color: c.foreground,
                          backgroundColor: c.card,
                          borderColor: c.border,
                        },
                      ]}
                    />
                  </View>
                  <View style={styles.customDateField}>
                    <Text
                      style={[
                        styles.customDateLabel,
                        { color: c.mutedForeground },
                      ]}
                    >
                      End (YYYY-MM-DD)
                    </Text>
                    <TextInput
                      accessibilityLabel="Custom Activity end date"
                      value={customEndDate}
                      onChangeText={setCustomEndDate}
                      placeholder="2026-12-31"
                      placeholderTextColor={c.mutedForeground}
                      style={[
                        styles.customDateInput,
                        {
                          color: c.foreground,
                          backgroundColor: c.card,
                          borderColor: c.border,
                        },
                      ]}
                    />
                  </View>
                </View>
              ) : null}

              {categoryOptions.length > 0 && (
                <>
                  <Text
                    style={[
                      styles.filterGroupLabel,
                      { color: c.mutedForeground },
                    ]}
                  >
                    CATEGORY
                  </Text>
                  <View style={styles.filterOptionGrid}>
                    {["all", ...categoryOptions].map((category) => (
                      <Pressable
                        key={category}
                        accessibilityRole="radio"
                        accessibilityState={{
                          checked: categoryFilter === category,
                        }}
                        aria-checked={categoryFilter === category}
                        onPress={() => setCategoryFilter(category)}
                        style={[
                          styles.filterChip,
                          {
                            backgroundColor:
                              categoryFilter === category ? c.primary : c.card,
                            borderColor:
                              categoryFilter === category
                                ? c.primary
                                : c.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterText,
                            {
                              color:
                                categoryFilter === category
                                  ? c.primaryForeground
                                  : c.foreground,
                            },
                          ]}
                        >
                          {category === "all" ? "All categories" : category}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              )}

              <Text
                style={[styles.filterGroupLabel, { color: c.mutedForeground }]}
              >
                SORT
              </Text>
              <View style={styles.filterOptionGrid}>
                {[
                  {
                    id: "desc" as SortOrder,
                    label: "Newest first",
                    icon: "arrow-down" as const,
                  },
                  {
                    id: "asc" as SortOrder,
                    label: "Oldest first",
                    icon: "arrow-up" as const,
                  },
                ].map((option) => (
                  <Pressable
                    key={option.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: sortOrder === option.id }}
                    aria-checked={sortOrder === option.id}
                    onPress={() => setSortOrder(option.id)}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor:
                          sortOrder === option.id ? c.primary : c.card,
                        borderColor:
                          sortOrder === option.id ? c.primary : c.border,
                      },
                    ]}
                  >
                    <Feather
                      name={option.icon}
                      size={13}
                      color={
                        sortOrder === option.id
                          ? c.primaryForeground
                          : c.foreground
                      }
                    />
                    <Text
                      style={[
                        styles.filterText,
                        {
                          color:
                            sortOrder === option.id
                              ? c.primaryForeground
                              : c.foreground,
                        },
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            <View style={styles.filterActions}>
              <Pressable
                onPress={clearFilterSelections}
                style={[
                  styles.filterActionButton,
                  { backgroundColor: c.card, borderColor: c.border },
                ]}
              >
                <Text
                  style={[
                    styles.filterActionText,
                    { color: c.mutedForeground },
                  ]}
                >
                  Clear
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setFilterModalVisible(false)}
                style={[
                  styles.filterActionButton,
                  { backgroundColor: c.primary, borderColor: c.primary },
                ]}
              >
                <Text
                  style={[
                    styles.filterActionText,
                    { color: c.primaryForeground },
                  ]}
                >
                  Show {filtered.length} results
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
      <PlannedTransferModal visible={plannedTransferOpen} onClose={() => setPlannedTransferOpen(false)} initialToAccountRef={accountFilter && accountFilter !== "unassigned" ? accountFilter : null} />
      <PlannedTransferManagerModal visible={transferPlansOpen} onClose={() => setTransferPlansOpen(false)} accountRef={accountFilter && accountFilter !== "unassigned" ? accountFilter : null} />
      {/* ── Edit modal (manual transactions) ── */}
      <AddTransactionModal
        visible={editModalVisible}
        onClose={() => {
          setEditModalVisible(false);
          setEditTx(null);
          setPendingTransactionSource(null);
        }}
        onSave={handleSave}
        onDelete={handleDelete}
        onDeleteTransfer={handleDeleteTransfer}
        editTx={editTx}
        initialValues={transactionInitialValues}
        creationContext={pendingTransactionSource ? "pending_charge" : undefined}
      />
      <DebtPaymentAppliedModal
        visible={!!debtPaymentNotice}
        detail={debtPaymentNotice}
        onClose={() => setDebtPaymentNotice(null)}
      />
      <SnowballPreviewModal
        visible={!!editExtraPayment}
        method="snowball"
        preview={editExtraPreview}
        amount={editExtraAmount}
        existingPayment
        paymentDate={editExtraDate}
        paymentDateMin={editExtraDateLimits.min}
        paymentDateMax={editExtraDateLimits.max}
        paymentDateMinimumReason={
          editExtraDateLimits.bucketAvailableDate
            ? `Includes bucket money available ${editExtraDateLimits.bucketAvailableDate}. Reopen the bucket before removing that source.`
            : undefined
        }
        safetyFloor={settings.safety_floor}
        forecastHorizonMonths={settings.forecast_horizon_months}
        onAmountChange={updateExtraPaymentAmount}
        onPaymentDateChange={updateExtraPaymentDate}
        onClose={() => {
          setEditExtraPayment(null);
          setEditExtraPreview(null);
        }}
        onConfirm={() => {
          void saveEditedExtraPayment();
        }}
        onRemove={removeEditedExtraPayment}
      />
      <GoalModal
        visible={Boolean(postedBucketDraft)}
        onClose={() => setPostedBucketDraft(null)}
        onSave={async (goal) => {
          if ("id" in goal) return;
          if (!postedBucketDraft) throw new Error("Choose a posted transaction first.");
          const result = await createSpendingBucketForTransaction({
            transactionId: postedBucketDraft.transactionId,
            name: goal.name,
            targetAmount: goal.target_amount,
            targetDate: goal.target_date,
          });
          privacyAlert(
            "Bucket created and transaction added",
            result.remainingAmount > 0.005
              ? `$${result.remainingAmount.toFixed(2)} remains in ${goal.name} for future purchases.`
              : `${goal.name} now includes this posted transaction.`,
          );
        }}
        initialMode="budget"
        initialName={postedBucketDraft?.name ?? ""}
        initialTargetAmount={postedBucketDraft?.amount}
        initialTargetDate={postedBucketDraft?.date}
        title="Create bucket and add transaction"
        saveLabel="Create bucket and add transaction"
        lockedMode="budget"
        minimumTargetAmount={postedBucketDraft?.amount}
        minimumTargetDate={postedBucketDraft?.date}
        hint="This purchase has already posted. It will be added to the new bucket now. Any amount left stays available for future purchases."
        skipAffordabilityCheck
      />

      {/* ── Detail sheet (auto-generated entries) ── */}
      {renderWeeklySummarySheet()}
      {renderDetailSheet()}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  headerCopy: { flex: 1, minWidth: 0, paddingRight: 8 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  exportButton: {
    width: 46,
    height: 46,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 25,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.8,
  },
  subtitle: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 3,
    lineHeight: 18,
  },
  attentionStack: {
    marginHorizontal: 16,
    marginBottom: 12,
    gap: 10,
  },
  attentionCard: {
    borderWidth: 1,
    borderRadius: 19,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    gap: 10,
  },
  attentionIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  attentionCopy: { flex: 1, minWidth: 0 },
  attentionEyebrow: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.6,
    marginBottom: 3,
  },
  attentionTitle: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    lineHeight: 19,
  },
  attentionBody: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    lineHeight: 17,
    marginTop: 2,
  },
  desktopAttentionAction: {
    flexDirection: "row", alignItems: "center", gap: 8, minHeight: 38,
    paddingHorizontal: 13, borderRadius: 10, borderWidth: 1,
  },
  desktopAttentionLabel: { fontSize: 13, fontFamily: "Inter_700Bold" },
  desktopTransferActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  desktopPlanAction: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12 },
  transferActions: {
    marginHorizontal: 16,
    marginBottom: 18,
    borderWidth: 1,
    borderRadius: 15,
    flexDirection: "row",
    alignItems: "center",
  },
  transferAction: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  mobileTransferAction: { flex: 1, minWidth: 0, padding: 8 },
  transferLabel: { flexShrink: 1, fontSize: 12, fontFamily: "Inter_600SemiBold" },
  transferDivider: { height: 20, width: 1 },

  activityHeroLabel: {
    fontSize: 9,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  monthlySummaryCard: { marginHorizontal: 16, marginTop: 4, marginBottom: 14, borderRadius: 22 },
  weekSummaryTrigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  weekSummaryTitle: { flex: 1, color: "#ffffff", fontSize: 14, fontFamily: "Inter_600SemiBold" },
  recentActivityHeader: {
    paddingHorizontal: 16,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    columnGap: 8,
    rowGap: 3,
    marginBottom: 11,
  },
  recentActivityTitle: {
    fontSize: 19,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.45,
  },
  recentActivitySubtitle: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    lineHeight: 17,
  },
  quickFilterRow: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 4,
    borderWidth: 1,
    borderRadius: 18,
    gap: 4,
  },
  quickFilterChip: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    paddingHorizontal: 5,
    paddingVertical: 5,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  quickFilterText: { fontSize: 13, fontFamily: "Inter_600SemiBold", textAlign: "center" },
  ledgerAccounts: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    marginHorizontal: 16,
    marginBottom: 10,
    columnGap: 10,
  },
  ledgerAccountPicker: { flexBasis: 144, flexGrow: 1, minWidth: 0 },
  unassignedFilter: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32, alignSelf: "flex-start" },
  ledgerUnassignedFilter: { minHeight: 44, maxWidth: "100%" },

  summaryOverlay: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 16,
    backgroundColor: "rgba(2,6,23,0.72)",
  },
  summarySheet: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "92%",
    alignSelf: "center",
    borderWidth: 1,
    borderRadius: 24,
    padding: 16,
    shadowColor: "#142e36",
    shadowOpacity: 0.14,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  summarySheetHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 14,
  },
  modalCloseButton: {
    width: 44,
    height: 44,
    marginTop: -8,
    marginRight: -8,
    alignItems: "center",
    justifyContent: "center",
  },
  summarySheetScroll: { flexGrow: 0 },
  summarySheetScrollContent: { paddingBottom: 2 },
  summarySheetTitle: {
    fontSize: 24,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: -0.7,
    marginTop: 3,
  },
  summarySheetScopeNote: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    lineHeight: 16,
    marginTop: 3,
  },
  summaryTotalRow: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 14,
    alignItems: "stretch",
    gap: 10,
    marginBottom: 14,
  },
  summaryTinyLabel: {
    fontSize: 10,
    fontFamily: "Inter_800ExtraBold",
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  summaryLargeNet: {
    fontSize: 26,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: -0.8,
    marginTop: 2,
  },
  summaryTotalRight: {
    width: "100%",
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 10,
  },
  summaryMiniValue: {
    flex: 1,
    minWidth: 160,
    fontSize: 13,
    fontFamily: "Inter_800ExtraBold",
  },
  summaryWeekList: { gap: 8 },
  summaryWeekCard: {
    minHeight: 52,
    flexWrap: "wrap",
    borderWidth: 1,
    borderRadius: 15,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  summaryWeekMiddle: { flex: 1, minWidth: 120 },
  summaryWeekLabel: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    lineHeight: 18,
  },
  summaryWeekValue: { fontSize: 15, fontFamily: "Inter_800ExtraBold" },

  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    minHeight: 46,
    minWidth: 0,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    padding: 0,
  },
  clearSearchButton: {
    width: 44,
    height: 44,
    marginVertical: -10,
    marginRight: -12,
    alignItems: "center",
    justifyContent: "center",
  },
  filterIconButton: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  filterCount: {
    position: "absolute",
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  filterCountText: { color: "#fff", fontSize: 10, fontFamily: "Inter_700Bold" },

  filterOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  filterSheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
    maxHeight: "88%",
  },
  filterHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 16,
  },
  filterSheetHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  filterSheetTitle: { fontSize: 20, fontFamily: "Inter_700Bold" },
  filterSheetSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 3,
  },
  filterSheetScroll: { flexGrow: 0 },
  filterGroupLabel: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.7,
    marginTop: 12,
    marginBottom: 8,
  },
  filterOptionGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  customDateRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 10,
  },
  customDateField: { flex: 1, minWidth: 150 },
  customDateLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    marginBottom: 5,
  },
  customDateInput: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  filterChip: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderWidth: 1,
    borderRadius: 10,
  },
  filterText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  filterActions: { flexDirection: "row", gap: 10, marginTop: 18 },
  filterActionButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  filterActionText: { fontSize: 14, fontFamily: "Inter_700Bold" },

  matchOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.62)",
  },
  matchSheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 28,
    maxHeight: "88%",
  },
  matchHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: 14,
  },
  matchEyebrow: {
    fontSize: 9,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 1.1,
    marginBottom: 4,
  },
  matchTitle: {
    fontSize: 20,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: -0.3,
  },
  matchAmount: { fontSize: 13, fontFamily: "Inter_700Bold", marginTop: 5 },
  matchIntro: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    lineHeight: 18,
    marginBottom: 12,
  },
  matchList: { flexGrow: 0, maxHeight: 420 },
  desktopMatchList: { maxHeight: 360 },
  matchBody: { gap: 12 },
  pendingCreateTransactionButton: {
    minHeight: 68,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  matchRow: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    marginBottom: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  matchIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  matchRowHeading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 7 },
  matchRowTitle: { flexShrink: 1, fontSize: 14, fontFamily: "Inter_700Bold" },
  matchRowMeta: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    lineHeight: 16,
    marginTop: 2,
  },
  matchReason: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    marginTop: 3,
    textTransform: "capitalize",
  },
  suggestedBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
  },
  suggestedBadgeText: {
    fontSize: 9,
    fontFamily: "Inter_800ExtraBold",
    textTransform: "uppercase",
  },
  matchedCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
  },
  noMatchCard: { borderWidth: 1, borderRadius: 16, padding: 15 },
  unmatchButton: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  unmatchButtonText: { fontSize: 14, fontFamily: "Inter_700Bold" },
  oneTimeButton: {
    minHeight: 62,
    borderWidth: 1,
    borderRadius: 16,
    padding: 11,
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  editImportedButton: {
    minHeight: 46,
    borderRadius: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    marginTop: 12,
  },
  editImportedText: { fontSize: 13, fontFamily: "Inter_700Bold" },

  list: {},
  sectionHeader: { paddingHorizontal: 16, paddingTop: 11, paddingBottom: 9 },
  sectionTitle: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  txRow: {
    minHeight: 78,
    marginHorizontal: 16,
    paddingHorizontal: 12,
    paddingVertical: 13,
    borderWidth: 1,
  },
  txHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  txMid: { flex: 1, minWidth: 0, gap: 5 },
  txPrimary: { flexDirection: "row", alignItems: "flex-start", flexWrap: "wrap", columnGap: 7, rowGap: 3 },
  txNote: {
    flexGrow: 1, flexBasis: 102, minWidth: 0, maxWidth: "100%",
    fontSize: 15, lineHeight: 20, fontFamily: "Inter_700Bold",
  },
  txMetadata: {
    flexDirection: "row", justifyContent: "space-between",
    flexWrap: "wrap", columnGap: 6, rowGap: 1,
  },
  txMetaLine: { flexShrink: 1, fontSize: 11, fontFamily: "Inter_500Medium", lineHeight: 16 },
  txTags: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 4 },
  txAccount: { flexDirection: "row", alignItems: "center", gap: 5, maxWidth: "100%" },
  txStatus: { maxWidth: "100%", paddingHorizontal: 7, paddingVertical: 3, borderRadius: 7 },
  txStatusText: { fontSize: 10, lineHeight: 14, fontFamily: "Inter_600SemiBold" },
  txRight: {
    maxWidth: "100%",
    minWidth: 0,
    marginLeft: "auto",
    alignItems: "flex-end",
  },
  txAmount: {
    maxWidth: "100%", lineHeight: 20, textAlign: "right",
    fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"],
  },
  txBalance: { maxWidth: "100%", lineHeight: 14, textAlign: "right", fontFamily: "Inter_500Medium", marginTop: 3 },
  txActionHint: { width: 15, flexShrink: 0 },

  // Detail bottom sheet
  sheetOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  sheet: {
    maxHeight: "92%",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingBottom: 36,
    paddingTop: 12,
  },
  sheetScrollContent: { paddingBottom: 2 },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 18,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
    marginBottom: 18,
  },
  sheetName: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    marginBottom: 6,
    lineHeight: 26,
  },
  sourcePill: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  sourcePillText: { fontSize: 11, fontFamily: "Inter_700Bold" },
  sheetAmtBox: { alignItems: "center", paddingVertical: 20, marginBottom: 16 },
  sheetAmt: { maxWidth: "100%", textAlign: "center", fontSize: 40, fontFamily: "Inter_700Bold" },
  sheetAmtLabel: { fontSize: 13, fontFamily: "Inter_500Medium", marginTop: 4 },
  sheetRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sheetRowIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  sheetRowLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    marginBottom: 2,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  sheetRowValue: { fontSize: 14, fontFamily: "Inter_400Regular" },
  sheetNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    marginTop: 16,
    marginBottom: 4,
  },
  sheetNoteText: {
    flex: 1,
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    lineHeight: 17,
  },
  pendingMatchButton: {
    minHeight: 62,
    borderWidth: 1,
    borderRadius: colors.radius,
    paddingHorizontal: 15,
    paddingVertical: 11,
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  pendingBucketButtonCopy: { flex: 1 },
  pendingBucketButtonTitle: { fontSize: 14, fontFamily: "Inter_800ExtraBold" },
  pendingBucketButtonBody: {
    fontSize: 11,
    lineHeight: 15,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
    opacity: 0.82,
  },
  sheetClose: {
    height: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 14,
  },
  sheetCloseText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
});
