import { dashboardMonthlyPlan } from "@/lib/dashboardMonthlyPlan";
import { activeDebtPaymentPause } from "@/lib/debtPaymentPause";
import { localDateInTimeZone } from "@/lib/dailyCheckingClose";
import { useLocalDay } from "@/hooks/useLocalDay";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { BucketThumbnail } from "@/components/BucketVisual";
import { useBucketPersonalization } from "@/context/BucketPersonalizationContext";
import { createTransactionNameResolver } from "@/lib/transactionNames";
import { SPENDING_BUCKETS_ROUTE } from "@/lib/settingsNavigation";
import Feather from "@expo/vector-icons/Feather";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, ScrollView, StyleProp, StyleSheet, ViewStyle } from "react-native";
import Svg, {
  Circle,
  Defs,
  LinearGradient as SvgLinearGradient,
  Stop,
} from "react-native-svg";

import { AddBillModal } from "@/components/AddBillModal";
import { AppText } from "@/components/AppText";
import { AccountBalancesCard } from "@/components/AccountBalancesCard";
import { DashboardSections, DESKTOP_DASHBOARD_WIDGET_IDS } from "@/components/DashboardSections";
import { DashboardFavoriteActions } from "@/components/DashboardFavoriteActions";
import { DashboardLayoutStatus } from "@/components/DashboardLayoutStatus";
import { DashboardCustomizer } from "@/components/DashboardCustomizer";
import { BalanceForecast } from "@/components/LakeDashboard";
import { ForecastLowModal } from "@/components/ForecastLowModal";
import { FlowBackdrop } from "@/components/FlowBackdrop";
import { useThemeMode } from "@/context/ThemeContext";
import { useMoneyPrivacy } from "@/context/MoneyPrivacyContext";
import { MerchantBadge } from "@/components/MerchantBadge";
import { desktopPalette as palette } from "@/components/desktop/DesktopUI";
import { compactDateLabel, dateOnlyToLocalDate } from "@/lib/dateLabels";
import { DashboardSnapshotStage } from "@/components/DashboardSnapshotStage";
import { DataFreshnessLabel } from "@/components/DataFreshnessLabel";
import { DashboardUtilityWidgets } from "@/components/DashboardUtilityWidgets";
import { GoalModal } from "@/components/GoalModal";
import { IncomeModal } from "@/components/IncomeModal";
import { MonthlyDebtCheckInModal } from "@/components/MonthlyDebtCheckInModal";
import { useAuth } from "@/context/AuthContext";
import { useBudget, type Bill, type Goal, type IncomeItem } from "@/context/BudgetContext";
import { useDashboardFinancialSnapshot } from "@/context/DashboardFinancialSnapshotContext";
import { useDashboardForecastLow } from "@/hooks/useDashboardForecastLow";
import { useDashboardLayoutPreferences } from "@/hooks/useDashboardLayoutPreferences";
import { setDashboardAccountsCollapsed } from "@/lib/dashboardCustomization";
import { useSetupReadiness } from "@/hooks/useSetupReadiness";
import {
  isDashboardFinancialSnapshotReadyForScope,
  type DashboardFinancialSnapshot,
} from "@/lib/dashboardFinancialSnapshot";
import { desktopActivityDestination, isDesktopAddAction, type DesktopAddAction } from "@/lib/desktopActions";
import { confirmedBillMatchId } from "@/lib/billMatching";
import { transactionDebt } from "@/lib/transactionDebt";
import { bucketAvailability, bucketHolds } from "@/lib/spendingBuckets";
import { buildFlowGuideRouteParams } from "@/lib/flowledgerGuide";
import { FloPlanReviewOverlay } from "@/components/FloPlanReviewOverlay";
import type { BillEditableBaseline, BillEditableField } from "@/lib/billEditPersistence";

type FeatherName = React.ComponentProps<typeof Feather>["name"];
const ledgerRowProps = { accessibilityRole: "button", dataSet: { ledgerRow: "true" } } as const;
const CATEGORY_COLORS = [
  palette.purple,
  palette.blue,
  palette.green,
  palette.amber,
  palette.red,
];
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

function currency(value: number, digits = 0) {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function displayName(user: ReturnType<typeof useAuth>["user"]) {
  const metadata = user?.user_metadata ?? {};
  const candidate =
    metadata.full_name ?? metadata.name ?? metadata.display_name;
  if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  if (user?.email) return user.email.split("@")[0].replace(/[._-]+/g, " ");
  return "";
}

function greetingForHour(hour: number) {
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function formatActivityDate(date: string) {
  const today = new Date();
  const local = new Date(`${date.slice(0, 10)}T12:00:00`);
  const dateKey = (value: Date) =>
    `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  const todayKey = dateKey(today);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.slice(0, 10) === todayKey) return "Today";
  if (date.slice(0, 10) === dateKey(yesterday)) return "Yesterday";
  return local.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatMonthDay(year: number, month: number, day: number) {
  return new Date(year, month, day).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function SurfaceCard({
  children,
  style,
  onPress,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  if (!onPress) {
    return (
      <View accessibilityLabel={accessibilityLabel} style={[styles.card, style]}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.card, style, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

function ProgressBar({
  percent,
  color = palette.purple,
  height = 6,
}: {
  percent: number;
  color?: string;
  height?: number;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));

  useEffect(() => {
    Animated.timing(progress, {
      toValue: clamped,
      duration: 850,
      delay: 100,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [clamped, progress]);

  return (
    <View style={[styles.progressTrack, { height }]}>
      <Animated.View
        style={[
          styles.progressFill,
          {
            height,
            backgroundColor: color,
            width: progress.interpolate({
              inputRange: [0, 100],
              outputRange: ["0%", "100%"],
            }),
          },
        ]}
      />
    </View>
  );
}

function FlowScoreRing({ score }: { score: number }) {
  const size = 46;
  const strokeWidth = 4;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const animated = useRef(new Animated.Value(0)).current;
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));

  useEffect(() => {
    Animated.timing(animated, {
      toValue: clamped,
      duration: 1100,
      delay: 120,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [animated, clamped]);

  return (
    <View
      style={styles.scoreRingWrap}
      accessibilityLabel={`Flow Score ${Math.round(clamped)} out of 100`}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Defs>
          <SvgLinearGradient id="desktopScoreGradient" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={palette.purple} stopOpacity="1" />
            <Stop offset="0.52" stopColor={palette.blue} stopOpacity="1" />
            <Stop offset="1" stopColor={palette.green} stopOpacity="1" />
          </SvgLinearGradient>
        </Defs>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={palette.border}
          strokeWidth={strokeWidth}
        />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="transparent"
          stroke="url(#desktopScoreGradient)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={animated.interpolate({
            inputRange: [0, 100],
            outputRange: [circumference, 0],
          })}
          rotation="-90"
          originX={size / 2}
          originY={size / 2}
        />
      </Svg>
      <View style={styles.scoreRingCenter}>
        <Text style={styles.scoreValue}>{Math.round(clamped)}</Text>
      </View>
    </View>
  );
}

function SectionHeader({
  title,
  subtitle,
  action,
  onAction,
}: {
  title: string;
  subtitle?: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      </View>
      {action && onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${action} · ${title}`}
          onPress={onAction}
          style={({ pressed }) => [styles.sectionAction, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Text style={styles.sectionActionText}>{action}</Text>
          <Feather name="arrow-right" size={15} color={palette.purpleDark} />
        </Pressable>
      ) : null}
    </View>
  );
}

function MetricCard({
  label,
  value,
  detail,
  warning,
  percent,
  onPress,
}: {
  label: string;
  value: string;
  detail: string;
  warning?: boolean;
  percent?: number;
  onPress: () => void;
}) {
  return (
    <SurfaceCard
      style={styles.metricCard}
      onPress={onPress}
      accessibilityLabel={`${label}: ${value}. ${detail}`}
    >
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, warning && { color: palette.red }]}>{value}</Text>
      <Text style={styles.metricDetail}>{detail}</Text>
      {percent !== undefined ? <ProgressBar percent={percent} /> : null}
    </SurfaceCard>
  );
}

function EmptyState({ icon, text }: { icon: FeatherName; text: string }) {
  return (
    <View style={styles.emptyState}>
      <View style={styles.emptyIcon}>
        <Feather name={icon} size={16} color={palette.muted} />
      </View>
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

export function DesktopDashboard() {
  const { user } = useAuth();
  const { activeHousehold } = useBudget();
  const {
    acknowledgeDashboardSnapshotContentMounted,
    dashboardFinancialSnapshot,
    retryDashboardFinancialSnapshot,
  } = useDashboardFinancialSnapshot();
  const householdId = activeHousehold?.householdId ?? null;
  const budgetId = activeHousehold?.budgetId ?? null;

  if (isDashboardFinancialSnapshotReadyForScope(
    dashboardFinancialSnapshot,
    user?.id,
    householdId,
    budgetId,
  )) {
    return (
      <DesktopDashboardContent
        acknowledgeMounted={acknowledgeDashboardSnapshotContentMounted}
        dashboardSnapshot={dashboardFinancialSnapshot.value}
        snapshotKey={dashboardFinancialSnapshot.key}
      />
    );
  }

  const exactScopeError = dashboardFinancialSnapshot?.status === "error"
    && dashboardFinancialSnapshot.identity.userId === user?.id
    && dashboardFinancialSnapshot.identity.householdId === householdId
    && dashboardFinancialSnapshot.identity.budgetId === budgetId;
  return (
    <DashboardSnapshotStage
      acknowledgeMounted={exactScopeError
        ? acknowledgeDashboardSnapshotContentMounted
        : undefined}
      failed={exactScopeError}
      onRetry={exactScopeError ? retryDashboardFinancialSnapshot : undefined}
      snapshotKey={exactScopeError ? dashboardFinancialSnapshot.key : undefined}
    />
  );
}

function DesktopDashboardContent({
  acknowledgeMounted,
  dashboardSnapshot,
  snapshotKey,
}: {
  acknowledgeMounted: (snapshotKey: string) => () => void;
  dashboardSnapshot: DashboardFinancialSnapshot;
  snapshotKey: string;
}) {
  const router = useRouter();
  const routeParams = useLocalSearchParams<{ action?: string }>();
  const { appearance } = useThemeMode();
  const { hidden: amountsHidden } = useMoneyPrivacy();
  const bucketPersonalization = useBucketPersonalization();
  const { user } = useAuth();
  const {
    addBill,
    canEditHousehold,
    addGoal,
    addIncome,
    bills,
    forecastConfidence,
    pendingBankTransactions, pendingPlanMatches, transactions,
    householdTimeZone,
    incomes,
    setDashboardFilter,
    settings,
    deleteBill,
    deleteBillMistake,
    deleteGoal,
    stopFutureBill,
    updateBill,
    updateGoal,
  } = useBudget();
  const transactionName = useMemo(() => createTransactionNameResolver(bills, incomes), [bills, incomes]);
  const { readiness: setupReadiness } = useSetupReadiness();

  useEffect(
    () => acknowledgeMounted(snapshotKey),
    [acknowledgeMounted, snapshotKey],
  );

  const [savingsOpen, setSavingsOpen] = useState(false);
  const [upcomingSelection, setUpcomingSelection] = useState<"bills" | "debt" | null>(null);
  const [billEditor, setBillEditor] = useState<{ bill: Bill | null; debt: boolean } | null>(null);
  const [goalEditor, setGoalEditor] = useState<Goal | null | undefined>(undefined);
  const [incomeEditorOpen, setIncomeEditorOpen] = useState(false);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [reviewMode, setReviewMode] = useState<"info" | "payday" | null>(null);
  const dashboardPreferences = useDashboardLayoutPreferences();
  const { layout: dashboardLayout, updateLayout: updateDashboardLayout, resetLayout: resetDashboardLayout } = dashboardPreferences;

  const openAddAction = useCallback((action: DesktopAddAction) => {
    if (action === "bill") setBillEditor({ bill: null, debt: false });
    else if (action === "debt") setBillEditor({ bill: null, debt: true });
    else if (action === "goal") setGoalEditor(null);
    else setIncomeEditorOpen(true);
  }, []);

  useEffect(() => {
    const requestedAction = Array.isArray(routeParams.action) ? routeParams.action[0] : routeParams.action;
    if (!isDesktopAddAction(requestedAction)) return;
    openAddAction(requestedAction);
    router.setParams({ action: "" } as never);
  }, [openAddAction, routeParams.action, router]);

  const saveBill = useCallback((
    bill: Omit<Bill, "id" | "created_at"> | Bill,
    dirtyFields?: readonly BillEditableField[],
    baseline?: BillEditableBaseline,
  ) => "id" in bill
    ? updateBill(bill, dirtyFields ?? [], baseline)
    : addBill(bill), [addBill, updateBill]);
  const resumeBill = useCallback(async (id: string) => {
    const bill = bills.find((item) => item.id === id);
    if (!bill) return;
    await updateBill({ ...bill, end_date: undefined }, ["end_date"]);
  }, [bills, updateBill]);
  const saveGoal = useCallback((goal: Omit<Goal, "id" | "created_at"> | Goal) =>
    "id" in goal ? updateGoal(goal) : addGoal(goal), [addGoal, updateGoal]);
  const saveIncome = useCallback((income: Omit<IncomeItem, "id"> | IncomeItem) =>
    addIncome(income as Omit<IncomeItem, "id">), [addIncome]);

  useLocalDay();
  const now = new Date();
  const pauseToday = localDateInTimeZone(now, householdTimeZone);
  const {
    model: dashboardModel,
    reviewCenterCount: reviewCount,
    desktopTodayDecisions: todayDecisions,
    upcoming,
    upcomingBills,
    upcomingDebt,
    recentActivity,
  } = dashboardSnapshot;
  const date = dateOnlyToLocalDate(dashboardModel.todayIso) ?? now;
  // Keep explicit arrangements independent. Only the default order pairs widgets.
  const standardOrder = dashboardLayout.order
    .filter(id => DESKTOP_DASHBOARD_WIDGET_IDS.includes(id))
    .every((id, index) => DESKTOP_DASHBOARD_WIDGET_IDS[index] === id);
  const groupOverview = standardOrder && !dashboardLayout.hidden.includes("overview");
  const groupUpcoming = groupOverview && !dashboardLayout.hidden.includes("upcoming_payments");
  const groupActivity = groupOverview && !dashboardLayout.hidden.includes("recent_activity");
  const groupGoals = groupOverview && !dashboardLayout.hidden.includes("savings_goals");
  const overviewIndex = dashboardLayout.order.indexOf("overview");
  const groupSnapshot = !dashboardLayout.hidden.includes("overview")
    && !dashboardLayout.hidden.includes("snapshot")
    && dashboardLayout.order[overviewIndex + 1] === "accounts"
    && dashboardLayout.order[overviewIndex + 2] === "snapshot";
  const name = displayName(user);
  const firstName = name.split(/\s+/)[0] || name;

  const {
    activeAccountCount,
    algorithmSuite,
    bankCurrentCheckingBalance: checkingBalance,
    categoryPlan,
    currentGoals: activeGoals,
    goalPercent,
    goalTotals,
    monthlyIncome,
    pendingCheckingSummary,
    paymentsDue,
  } = dashboardModel;
  const checkingBalanceLabel =
    checkingBalance === null ? "Balance unavailable" : currency(checkingBalance, 2);

  const payoffDebts = useMemo(
    () => bills.filter(bill => bill.is_debt && bill.balance > 0.005 && bill.include_in_snowball !== false),
    [bills],
  );
  const payoffBalance = payoffDebts.reduce((sum, bill) => sum + bill.balance, 0);
  const payoffTarget = useMemo(
    () => payoffDebts.filter(bill => !activeDebtPaymentPause(bill, pauseToday)).sort((left, right) => (
      left.balance - right.balance || left.priority - right.priority
    ))[0] ?? null,
    [payoffDebts, pauseToday],
  );
  const {
    planned: dashboardPlanned,
    remaining: dashboardPlanRemaining,
    isShort: dashboardPlanIsShort,
    noMoreIncomeExpected: dashboardNoMoreIncomeExpected,
  } = dashboardMonthlyPlan({
    plannedIncome: dashboardModel.monthlyIncome,
    incomeStillExpected: dashboardModel.cashFlow.monthlyIncome,
    billsDue: dashboardModel.cashFlow.totalBillsDue,
    bucketAllocations: dashboardModel.cashFlow.goalAllocations,
  });
  const low = useDashboardForecastLow(snapshotKey, dashboardModel.todayIso);
  const [forecastLowOpen, setForecastLowOpen] = useState(false);
  const showForecastLow = () => setForecastLowOpen(true);
  const lowValue = low.status === "ready"
    ? currency(low.balance, 2)
    : low.status === "loading" ? "Calculating…" : "Unavailable";
  const belowFloor = !amountsHidden && low.status === "ready" && low.gap < 0;
  const progress = algorithmSuite.stability;
  const nextMilestone =
    [7, 30, 60, 90, 180].find((day) => day > progress.protectedDays) ?? 180;

  const go = (pathname: string, params?: Record<string, string>) =>
    router.push({ pathname: pathname as never, params } as never);
  const openStabilityGuide = (sectionId: "overview" | "flow-score" = "overview") => go(
    "/(tabs)/how-flowledger-works",
    buildFlowGuideRouteParams({
      section: sectionId,
      stage: progress.stage,
      stageLabel: progress.stageLabel,
      protectedDays: progress.protectedDays,
      protectedAmount: progress.protectedAmount,
      reserveTarget: progress.reserveTarget,
      backupTarget: progress.backupTarget,
      safeUntilPayday: progress.safeUntilPayday,
      nextPaycheckLabel: progress.nextPaycheckLabel,
      nextAction: progress.nextAction,
      nextMilestone: progress.nextMilestone,
      nextMilestoneAmount: progress.nextMilestoneAmount,
      lowestBalance: algorithmSuite.safeCushion.lowestBalance,
      safetyFloor: settings.safety_floor,
      confidence: forecastConfidence.label,
      flowScore: algorithmSuite.flowScore.score,
      flowScoreLabel: algorithmSuite.flowScore.label,
      flowScorePlanCoverage: algorithmSuite.flowScore.components.find(component => component.id === "planCoverage")?.earned ?? 0,
      flowScoreMustPay: algorithmSuite.flowScore.components.find(component => component.id === "requiredPayments")?.earned ?? 0,
      flowScoreBackup: algorithmSuite.flowScore.components.find(component => component.id === "backupProgress")?.earned ?? 0,
    }),
  );
  const openBills = (filter: "bills" | "debt" = "bills") => {
    setDashboardFilter(filter);
    go("/(tabs)/bills", { view: filter });
  };
  const askFlo = (prompt: string) => go("/(tabs)/flo", { prompt });

  // Start with the next due payment. Each tab has its own provider-sorted
  // list so a run of bills never pushes upcoming debt out of view, or vice versa.
  const upcomingType = upcomingSelection ?? (upcoming[0]?.isDebt ? "debt" : "bills");
  const upcomingItems = upcomingType === "debt" ? upcomingDebt : upcomingBills;
  const openAccounts = () => go("/(tabs)/more", { section: "accounts", mode: "planner" });
  const balance = savingsOpen ? currency(dashboardModel.savingsAccountBalance, 2) : checkingBalanceLabel;
  const savings = dashboardModel.savingsAccounts;
  const pending = pendingCheckingSummary && pendingCheckingSummary.pendingCount > 0 ? pendingCheckingSummary : null;
  // The bank may already include holds. Show its available amount as supplied.
  const pendingAmounts = pending ? [
    pending.pendingOutflow > 0 ? `−${currency(pending.pendingOutflow, 2)}` : "",
    pending.pendingInflow > 0 ? `+${currency(pending.pendingInflow, 2)}` : "",
    !pending.pendingOutflow && !pending.pendingInflow ? currency(0, 2) : "",
  ].filter(Boolean) : [];
  const checkingDetails: { icon: FeatherName; label: string; value: string; open: () => void; warning?: boolean }[] = [
    { icon: belowFloor ? "alert-triangle" : "trending-down", label: "Forecast low", value: lowValue, open: showForecastLow, warning: belowFloor },
    { icon: "calendar", label: "Next payday", value: compactDateLabel(progress.nextPaycheckLabel || "Not scheduled"), open: () => setReviewMode("payday") },
    { icon: "file-text", label: "Bills left this month", value: currency(paymentsDue.bills, 2), open: () => openBills("bills") },
    { icon: "credit-card", label: "Debt payments left this month", value: currency(paymentsDue.debt, 2), open: () => openBills("debt") },
  ];
  const accountOverview = (
    <View style={[styles.balancePanel, { minHeight: pendingAmounts.length > 1 ? 438 : 413 }]}>
      <FlowBackdrop highContrast={appearance.contrast === "high"} />
      <View style={styles.balanceBody}>
        <View style={styles.balanceSwitch}>
          {(["Checking", "Savings"] as const).map(label => {
            const selected = savingsOpen === (label === "Savings");
            return (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={`Show ${label.toLowerCase()}`}
                accessibilityState={{ selected }}
                onPress={() => setSavingsOpen(label === "Savings")}
                style={({ pressed }) => [styles.balanceOption, selected && styles.balanceSelected, pressed && styles.pressed]}
              >
                <Text style={[styles.balanceOptionText, selected && styles.balanceSelectedText]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.balanceHeading}>
          <Text style={styles.balanceCaption}>{savingsOpen ? "Savings balance" : "Checking balance"}</Text>
          <Text
            sensitive
            style={[styles.balanceAmount, { fontSize: amountsHidden ? 42 : Math.min(42, Math.floor(420 / balance.length)) }]}
          >
            {balance}
          </Text>
        </View>
        {savingsOpen ? (
          <View style={styles.balanceRows}>
            <Pressable accessibilityRole="button" onPress={openAccounts} style={styles.balanceLine}>
              <Feather name="layers" size={16} color="#a7f3da" />
              <Text style={styles.balanceLabel}>{savings.length} savings {savings.length === 1 ? "account" : "accounts"}</Text>
              <Text style={styles.balanceLink}>View all</Text>
              <Feather name="arrow-right" size={15} color="#d8fff6" />
            </Pressable>
            {!dashboardLayout.hidden.includes("accounts") && savings.slice(0, 3).map(account => (
              <Pressable key={account.id} accessibilityRole="button" onPress={openAccounts} style={styles.balanceLine}>
                <Text style={styles.balanceLabel} numberOfLines={2}>{account.name}</Text>
                <Text sensitive style={styles.balanceValue}>{currency(account.balance, 2)}</Text>
                <Feather name="chevron-right" size={14} color="#d8fff6" />
              </Pressable>
            ))}
          </View>
        ) : groupSnapshot ? (
          <View style={styles.balanceRows}>
            {checkingDetails.map(({ icon, label, value, open, warning }) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={`${label}, ${value}${warning ? ", below safety floor" : ""}`}
                onPress={open}
                style={({ pressed }) => [styles.balanceLine, pressed && styles.pressed]}
              >
                <Feather name={icon} size={15} color={warning ? "#ffdc91" : "#a7f3da"} />
                <Text style={styles.balanceLabel}>{label}</Text>
                <Text style={[styles.balanceValue, warning && styles.outgoing]}>{value}</Text>
                <Feather name="chevron-right" size={14} color="#d8fff6" />
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
      {!savingsOpen && pending ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${pending.pendingCount} pending. ${amountsHidden ? "Amounts hidden" : `${pendingAmounts.join(", ")}. ${currency(pending.availableBalance, 2)} available`}. View activity`}
          onPress={() => go("/(tabs)/transactions")}
          style={({ pressed }) => [styles.pendingLine, pressed && styles.pressed]}
        >
          <View style={styles.pendingGroup}>
            <View style={styles.pendingLabel}>
              <Feather name="clock" size={14} color="#ffdc91" />
              <Text style={styles.balanceCaption}>Pending ({pending.pendingCount})</Text>
            </View>
            {pendingAmounts.map(amount => (
              <Text key={amount} sensitive style={[styles.balanceValue, amount.startsWith("+") ? styles.incoming : styles.outgoing]}>
                {amount}
              </Text>
            ))}
          </View>
          <View style={styles.pendingGroup}>
            <Text style={styles.balanceCaption}>Available</Text>
            <Text sensitive style={styles.balanceValue}>{currency(pending.availableBalance, 2)}</Text>
          </View>
          <Feather name="arrow-right" size={17} color="#d8fff6" />
        </Pressable>
      ) : null}
    </View>
  );
  const upcomingCard = (
    <SurfaceCard style={styles.fullHeight} accessibilityLabel="Upcoming bills and debt payments">
      <View style={styles.sectionCardContent}>
        <SectionHeader
          title="Upcoming"
          action={upcomingType === "debt" ? "View all debt" : "View all bills"}
          onAction={() => openBills(upcomingType)}
        />
        <View style={styles.timelineSwitch}>
          {(["bills", "debt"] as const).map(type => {
            const selected = upcomingType === type;
            return (
              <Pressable
                key={type}
                accessibilityRole="button"
                accessibilityLabel={type === "debt" ? "Upcoming debt" : "Upcoming bills"}
                accessibilityState={{ selected }}
                aria-pressed={selected}
                onPress={() => setUpcomingSelection(type)}
                style={({ pressed }) => [styles.timelineTab, selected && styles.timelineTabActive, pressed && styles.pressed]}
              >
                <Text style={[styles.timelineLabel, selected && styles.timelineLabelActive]}>
                  {type === "debt" ? "Debt" : "Bills"}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.timelineList}>
          {upcomingItems.length ? (
            upcomingItems.map((bill, index) => {
              const sourceBill = bills.find(item => item.id === bill.id);
              return (
                <Pressable
                  key={bill.key}
                  {...ledgerRowProps}
                  accessibilityLabel={`Edit ${bill.name}`}
                  disabled={!sourceBill}
                  onPress={() => sourceBill && setBillEditor({ bill: sourceBill, debt: sourceBill.is_debt })}
                  style={({ pressed }) => [
                    styles.timelineRow,
                    index > 0 && styles.rowDivider,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <MerchantBadge
                    logoRef={sourceBill?.merchant_logo_ref}
                    name={bill.name}
                    category={bill.category}
                    kind={bill.isDebt ? "debt" : "bill"}
                    size={36}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.timelineName}>
                      {bill.name}
                    </Text>
                    <Text style={styles.timelineMeta}>
                      {formatMonthDay(bill.year, bill.month, bill.day)} · {bill.pending ? "Pending at bank" : bill.category}
                    </Text>
                  </View>
                  <Text style={styles.timelineAmount}>
                    {bill.amount > 0 ? "−" : ""}
                    {currency(bill.amount, 2)}
                  </Text>
                </Pressable>
              );
            })
          ) : (
            <EmptyState
              icon="calendar"
              text={upcomingType === "debt" ? "No upcoming debt payments in this period." : "No upcoming bills in this period."}
            />
          )}
        </View>
      </View>
    </SurfaceCard>
  );

  const recentCard = (
    <SurfaceCard style={styles.fullHeight} accessibilityLabel="Recent activity">
      <View style={styles.sectionCardContent}>
        <SectionHeader title="Recent activity" action="View all" onAction={() => go("/(tabs)/transactions")} />
        <View style={styles.activityList}>
          {recentActivity.length ? (
            recentActivity.map((transaction, index) => {
              const positive = transaction.amount >= 0;
              const selectedDebt = transactionDebt(transaction, bills);
              const billId = confirmedBillMatchId(transaction) ?? selectedDebt?.id;
              const name = transactionName(transaction);
              return (
                <Pressable
                  key={transaction.id}
                  {...ledgerRowProps}
                  accessibilityLabel={`Open ${name}`}
                  onPress={() => router.push(desktopActivityDestination(transaction.id, String(Date.now())) as never)}
                  style={[styles.activityRow, index > 0 && styles.rowDivider]}
                >
                  <MerchantBadge
                    transaction
                    logoRef={billId ? bills.find(bill => bill.id === billId)?.merchant_logo_ref : null}
                    name={name}
                    category={transaction.category}
                    kind={transaction.review_status === "transfer" ? "transfer" : selectedDebt ? "debt" : positive ? "income" : "expense"}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.activityName}>
                      {name}
                    </Text>
                    <Text style={styles.activityMeta}>
                      {transaction.review_status === "needs_review"
                        ? "Needs review"
                        : transaction.category || (positive ? "Income" : "Spending")}
                    </Text>
                    {selectedDebt ? (
                      <View style={styles.activityDebtMeta}>
                        <Feather name="credit-card" size={8} color={palette.purple} />
                        <Text style={styles.activityDebtText}>
                          Applied to {selectedDebt.name}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.activityAmountWrap}>
                    <Text style={[styles.activityAmount, { color: positive ? palette.green : palette.text }]}>
                      {positive ? "+" : "−"}
                      {currency(Math.abs(transaction.amount), 2)}
                    </Text>
                    <Text style={styles.activityDate}>{formatActivityDate(transaction.date)}</Text>
                  </View>
                </Pressable>
              );
            })
          ) : (
            <EmptyState icon="activity" text="Your recent activity will appear here." />
          )}
        </View>
      </View>
    </SurfaceCard>
  );

  const heldByBucket = useMemo(() => bucketHolds(pendingPlanMatches, pendingBankTransactions, transactions),
    [pendingPlanMatches, pendingBankTransactions, transactions]);
  const goalsCard = (
    <SurfaceCard style={styles.fullHeight} accessibilityLabel="Goal progress">
      <View style={styles.sectionCardContent}>
        <SectionHeader
          title={activeGoals.some(goal => goal.goal_type === "planned_expense") ? "Goals & buckets" : "Savings goals"}
          action="View all"
          onAction={() => go("/(tabs)/more", { section: "goals" })}
        />
        {goalTotals.target > 0 ? (
          <View style={styles.goalSummary}>
            <View>
              <Text style={styles.goalSummaryValue}>{Math.round(goalPercent)}%</Text>
              <Text style={styles.goalSummaryLabel}>savings funded</Text>
            </View>
            <View style={styles.goalSummaryMoney}>
              <Text style={styles.goalFunded}>{currency(goalTotals.current)}</Text>
              <Text style={styles.goalTarget}>of {currency(goalTotals.target)}</Text>
            </View>
          </View>
        ) : null}
        {goalTotals.target > 0 ? <ProgressBar percent={goalPercent} color={palette.green} height={7} /> : null}
        {activeGoals.length > 0 && bucketPersonalization.unavailableReason ? (
          <Text style={styles.goalMeta}>{bucketPersonalization.unavailableReason}</Text>
        ) : null}
        <View style={styles.goalList}>
          {activeGoals.length ? (
            activeGoals.slice(0, 3).map((goal, index) => {
              const bucket = goal.goal_type === "planned_expense" ? bucketAvailability(goal, heldByBucket) : null;
              const percent = goal.target_amount > 0 ? Math.min(100, (goal.current_amount / goal.target_amount) * 100) : 0;
              return (
                <Pressable
                  key={goal.id}
                  {...ledgerRowProps}
                  accessibilityLabel={`Edit ${goal.name}`}
                  onPress={() => setGoalEditor(goal)}
                  style={({ pressed }) => [styles.goalRow, index > 0 && styles.rowDivider, { opacity: pressed ? 0.72 : 1 }]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Personalize ${goal.name}`}
                    accessibilityHint={bucketPersonalization.unavailableReason ?? undefined}
                    disabled={!bucketPersonalization.available}
                    style={{ opacity: bucketPersonalization.available ? 1 : 0.5 }}
                    onPress={event => {
                      event.stopPropagation();
                      bucketPersonalization.open(goal.id);
                    }}
                  >
                    <BucketThumbnail goalId={goal.id} name={goal.name} size={29} />
                  </Pressable>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.goalName}>
                      {goal.name}
                    </Text>
                    <Text style={styles.goalMeta}>
                      {bucket
                        ? `${currency(bucket.planned)} planned · ${currency(bucket.spent)} spent${bucket.held ? ` · ${currency(bucket.held)} pending` : ""}`
                        : goal.target_amount > 0
                          ? `${Math.round(percent)}% funded`
                          : "No savings target set"}
                    </Text>
                  </View>
                  <Text style={styles.goalAmount}>
                    {bucket ? `${currency(bucket.available)} left` : currency(goal.current_amount)}
                  </Text>
                </Pressable>
              );
            })
          ) : (
            <EmptyState icon="target" text="Add a goal to start tracking progress." />
          )}
        </View>
      </View>
    </SurfaceCard>
  );

  return (
    <ScrollView style={[styles.screen, { backgroundImage: "var(--fl-desktop-backdrop, none)" } as never]} contentContainerStyle={styles.content}>
      <MonthlyDebtCheckInModal onReview={() => openBills("debt")} />
      <View style={styles.pageHeader}>
        <View style={styles.headerCopy}>
          <Text style={styles.greeting} numberOfLines={1} accessibilityRole="header">
            {greetingForHour(now.getHours())}
            {firstName ? `, ${firstName}` : ""}
          </Text>
          <Text style={styles.greetingSub}>
            {date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
          </Text>
          <DataFreshnessLabel compact />
        </View>
        <View style={styles.pageActions}>
          {dashboardPreferences.ready && !dashboardLayout.hidden.includes("overview") ? (
            <Pressable
              nativeID="guided-tour-index"
              {...ledgerRowProps}
              accessibilityLabel={`Flow Score ${algorithmSuite.flowScore.score}. ${algorithmSuite.flowScore.label}.`}
              onPress={() => openStabilityGuide("flow-score")}
              style={({ pressed }) => [styles.scoreSummary, pressed && styles.pressed]}
            >
              <FlowScoreRing score={algorithmSuite.flowScore.score} />
              <View>
                <Text style={styles.scoreLabel}>Flow Score</Text>
                <Text style={styles.scoreStatus}>{algorithmSuite.flowScore.label}</Text>
              </View>
              <Feather name="chevron-right" size={16} color={palette.muted} />
            </Pressable>
          ) : null}
          <Pressable
            {...ledgerRowProps}
            accessibilityLabel="Customize dashboard"
            onPress={() => setCustomizerOpen(true)}
            style={({ pressed }) => [styles.pageSettingsButton, pressed && styles.pressed]}
          >
            <Feather name="sliders" size={15} color={palette.textSecondary} />
            <Text style={styles.pageSettingsText}>Customize</Text>
          </Pressable>
        </View>
      </View>

      {!customizerOpen ? <DashboardLayoutStatus {...dashboardPreferences} /> : null}
      <DashboardSections
        desktop
        showMonthlyPlan={dashboardPlanIsShort}
        layout={dashboardLayout}
        ready={dashboardPreferences.ready}
        loading={dashboardPreferences.loading}
        onCustomize={() => setCustomizerOpen(true)}
        onReset={resetDashboardLayout}
        sections={{
          setup: !settings.onboarding_completed ? (
            <View style={styles.setupCard}>
              <View style={styles.setupIcon}>
                <Feather name="compass" size={20} color={palette.purpleDark} />
              </View>
              <View style={styles.setupBody}>
                <Text style={styles.setupTitle}>Continue setup with Flo</Text>
                <Text style={styles.setupCopy}>
                  {setupReadiness.completeCount} of {setupReadiness.stages.length} stages complete. Your place is saved for
                  this household.
                </Text>
                <View style={styles.setupStages}>
                  {setupReadiness.stages.map(stageItem => (
                    <View key={stageItem.id} style={styles.setupStage}>
                      <Feather
                        name={stageItem.complete ? "check-circle" : "circle"}
                        size={14}
                        color={stageItem.complete ? palette.green : palette.muted}
                      />
                      <Text style={[styles.setupStageText, stageItem.complete && styles.setupStageDone]}>
                        {stageItem.shortLabel}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => go("/setup")}
                style={({ pressed }) => [styles.setupButton, { opacity: pressed ? 0.78 : 1 }]}
              >
                <Text style={styles.setupButtonText}>
                  {setupReadiness.isComplete ? "Review and finish" : "Continue setup"}
                </Text>
                <Feather name="arrow-right" size={16} color={palette.primaryForeground} />
              </Pressable>
            </View>
          ) : null,
          overview: (
            <View style={styles.overview}>
              <View style={styles.primaryGrid}>
                <View style={styles.balanceColumn}>
                  {accountOverview}
                  <View style={styles.accountPills}>
                    <Pressable
                      {...ledgerRowProps}
                      accessibilityLabel="Open bank connections"
                      onPress={() => go("/(tabs)/more", { section: "plaid", mode: "planner" })}
                      style={({ pressed }) => [styles.accountPill, pressed && styles.pressed]}
                    >
                      <Feather name="credit-card" size={14} color={palette.purpleDark} />
                      <Text style={styles.accountPillText}>Connections</Text>
                    </Pressable>
                    <Pressable
                      {...ledgerRowProps}
                      onPress={openAccounts}
                      style={({ pressed }) => [styles.accountPill, pressed && styles.pressed]}
                    >
                      <Feather name="layers" size={14} color={palette.purpleDark} />
                      <Text style={styles.accountPillText}>
                        {activeAccountCount} {activeAccountCount === 1 ? "account" : "accounts"}
                      </Text>
                    </Pressable>
                    <Pressable
                      {...ledgerRowProps}
                      onPress={() => askFlo("Explain my checking balance and show which records you used.")}
                      style={({ pressed }) => [styles.accountPill, pressed && styles.pressed]}
                    >
                      <Feather name="message-circle" size={14} color={palette.purpleDark} />
                      <Text style={styles.accountPillText}>Ask Flo</Text>
                    </Pressable>
                  </View>
                </View>
                <View style={styles.forecastColumn}>
                  <BalanceForecast savingsOpen={savingsOpen} />
                </View>
              </View>
              {groupUpcoming || groupActivity || groupGoals ? (
                <View style={styles.primaryGrid}>
                  {groupUpcoming ? <View style={styles.detailColumn}>{upcomingCard}</View> : null}
                  {groupActivity ? <View style={styles.detailColumn}>{recentCard}</View> : null}
                  {groupGoals ? <View style={styles.detailColumn}>{goalsCard}</View> : null}
                </View>
              ) : null}
            </View>
          ),
          accounts: (
            <AccountBalancesCard
              collapsed={dashboardLayout.accountsCollapsed}
              collapseDisabled={dashboardPreferences.loading || !dashboardPreferences.ready}
              onCollapsedChange={() =>
                updateDashboardLayout(current => setDashboardAccountsCollapsed(current, !current.accountsCollapsed))
              }
            />
          ),
          snapshot: (
            <View style={styles.metricGrid}>
              {!groupSnapshot ? (
                <MetricCard
                  label="Forecast low"
                  value={lowValue}
                  warning={belowFloor}
                  detail={low.status === "ready"
                    ? `${belowFloor ? "Below safety floor" : "Lowest close"} · ${compactDateLabel(low.lowDate)}`
                    : "View forecast details"}
                  onPress={showForecastLow}
                />
              ) : null}
              {!groupSnapshot ? (
                <>
                  <MetricCard
                    label="Bills left this month"
                    value={currency(paymentsDue.bills, 2)}
                    detail="View scheduled bills"
                    onPress={() => openBills("bills")}
                  />
                  <MetricCard
                    label="Debt payments left this month"
                    value={currency(paymentsDue.debt, 2)}
                    detail="View scheduled debt payments"
                    onPress={() => openBills("debt")}
                  />
                </>
              ) : null}
              <MetricCard
                label="Monthly income"
                value={currency(monthlyIncome, 2)}
                detail={`${incomes.length} active income ${incomes.length === 1 ? "source" : "sources"}`}
                onPress={() => go("/(tabs)/more", { section: "money" })}
              />
              {goalTotals.target > 0 ? (
                <MetricCard
                  label="Savings progress"
                  value={`${Math.round(goalPercent)}%`}
                  detail={`${currency(goalTotals.current)} of ${currency(goalTotals.target)} funded`}
                  percent={goalPercent}
                  onPress={() => go("/(tabs)/more", { section: "goals" })}
                />
              ) : null}
            </View>
          ),
          today_decisions: todayDecisions.length > 0 && (
            <DashboardUtilityWidgets
              layout={dashboardLayout}
              widgetId="today_decisions"
              decisions={todayDecisions}
              reviewCount={reviewCount}
              onNavigate={go}
            />
          ),
          review_center: (
            <DashboardUtilityWidgets
              layout={dashboardLayout}
              widgetId="review_center"
              decisions={todayDecisions}
              reviewCount={reviewCount}
              onNavigate={go}
            />
          ),
          reports_insights: (
            <DashboardUtilityWidgets
              layout={dashboardLayout}
              widgetId="reports_insights"
              decisions={todayDecisions}
              reviewCount={reviewCount}
              onNavigate={go}
            />
          ),
          monthly_plan: (
            <SurfaceCard accessibilityLabel="Open monthly plan" onPress={() => go("/(tabs)/monthly")}>
              <View style={styles.sectionCardContent}>
                <SectionHeader
                  title="This month's plan"
                  subtitle="Income still expected minus remaining bills, debt and buckets"
                  action="View forecast"
                  onAction={() => go("/(tabs)/monthly")}
                />
                <View style={styles.dashboardMonthlyValueRow}>
                  <Text
                    style={[
                      styles.dashboardMonthlyValue,
                      { color: dashboardPlanRemaining < 0 ? palette.amber : palette.green },
                    ]}
                  >
                    {dashboardModel.monthlyIncome <= 0
                      ? "No income planned"
                      : dashboardNoMoreIncomeExpected
                        ? "No more income expected"
                        : currency(Math.abs(dashboardPlanRemaining), 2)}
                  </Text>
                  <Text style={styles.accountMeta}>
                    {dashboardModel.monthlyIncome <= 0
                      ? "Add expected income to complete the plan"
                      : dashboardNoMoreIncomeExpected
                        ? `${currency(dashboardPlanned, 2)} remains committed to bills, debt and buckets`
                        : dashboardPlanRemaining < 0
                          ? "short against income still expected"
                          : "left after remaining bills, debt and buckets"}
                  </Text>
                </View>
                <View style={styles.dashboardMonthlyBreakdown}>
                  <Text style={styles.accountMeta}>Planned income {currency(dashboardModel.monthlyIncome, 2)}</Text>
                  <Text style={styles.accountMeta}>
                    Income still expected {currency(dashboardModel.cashFlow.monthlyIncome, 2)}
                  </Text>
                  <Text style={styles.accountMeta}>Remaining bills, debt and buckets {currency(dashboardPlanned, 2)}</Text>
                </View>
              </View>
            </SurfaceCard>
          ),
          buckets: (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open spending buckets"
              onPress={() => router.push(SPENDING_BUCKETS_ROUTE)}
              style={({ pressed }) => [styles.quickBucketsShortcut, { opacity: pressed ? 0.72 : 1 }]}
            >
              <Feather name="shopping-bag" size={17} color={palette.purpleDark} />
              <Text style={styles.quickBucketsLabel}>Buckets</Text>
              <Text style={styles.quickBucketsHint}>View all</Text>
              <Feather name="chevron-right" size={16} color={palette.muted} />
            </Pressable>
          ),
          stability_path: (
            <SurfaceCard style={styles.stabilityWrap} accessibilityLabel={`Stability path: ${progress.stageLabel}`}>
              <View style={styles.stabilityCard}>
                <View style={styles.stabilityHeader}>
                  <View style={styles.stabilityIcon}>
                    <Feather name="shield" size={18} color={palette.purpleDark} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.stabilityEyebrow}>STABILITY PATH</Text>
                    <Text style={styles.stabilityTitle}>{progress.stageLabel}</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="More information about your Stability Path"
                    onPress={() => setReviewMode("info")}
                    style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
                  >
                    <Feather name="info" size={20} color={palette.muted} />
                  </Pressable>
                  <View
                    style={[
                      styles.statusBadge,
                      progress.status === "risk"
                        ? styles.statusRisk
                        : progress.status === "watch"
                          ? styles.statusWatch
                          : styles.statusSafe,
                    ]}
                  >
                    <View
                      style={[
                        styles.statusDot,
                        {
                          backgroundColor:
                            progress.status === "risk"
                              ? palette.red
                              : progress.status === "watch"
                                ? palette.amber
                                : palette.green,
                        },
                      ]}
                    />
                    <Text style={styles.statusText}>
                      {progress.status === "risk" ? "ACT NOW" : progress.status === "watch" ? "BUILDING" : "ON TRACK"}
                    </Text>
                  </View>
                </View>

                <View style={styles.stabilitySummary}>
                  <View style={styles.protectedMetric}>
                    <Text style={styles.protectedValue}>{progress.protectedDays}</Text>
                    <View>
                      <Text style={styles.protectedUnit}>days</Text>
                      <Text style={styles.protectedSub}>backed up</Text>
                    </View>
                  </View>
                  <View style={styles.summaryDivider} />
                  <View style={styles.summaryMetric}>
                    <Text style={styles.summaryLabel}>NEXT GOAL</Text>
                    <Text style={styles.summaryValue}>{nextMilestone} protected days</Text>
                  </View>
                </View>

                <View style={styles.stabilityCallout}>
                  <View style={styles.calloutIcon}>
                    <Feather name="check" size={13} color={palette.green} />
                  </View>
                  <Text style={styles.stabilityCalloutText}>
                    {progress.safeUntilPayday === true
                      ? `Safe until ${progress.nextPaycheckLabel ?? "payday"}`
                      : progress.safeUntilPayday === false
                        ? `${currency(progress.paydayShortfall)} to add before ${progress.nextPaycheckLabel ?? "payday"}`
                        : "Next payday not confirmed"}
                  </Text>
                </View>

                <View style={styles.pathHeader}>
                  <Text style={styles.pathLabel}>180-day path</Text>
                  <Text style={styles.pathPercent}>{Math.round(progress.backupProgress * 100)}%</Text>
                </View>
                <ProgressBar percent={progress.backupProgress * 100} color={palette.purple} height={7} />
                <View style={styles.pathMilestones}>
                  {[7, 30, 60, 90, 180].map(day => (
                    <Text key={day} style={styles.pathMilestone}>
                      {day}d
                    </Text>
                  ))}
                </View>

                <View style={styles.nextAction}>
                  <View style={styles.nextActionIcon}>
                    <Feather name="arrow-up-right" size={16} color={palette.purpleDark} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.nextActionLabel}>NEXT</Text>
                    <Text style={styles.nextActionText}>
                      {progress.nextAction}
                    </Text>
                  </View>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Review my payday plan"
                  onPress={() => setReviewMode("payday")}
                  style={({ pressed }) => [styles.howItWorks, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <Feather name="message-circle" size={16} color={palette.purpleDark} />
                  <AppText tone="button" style={styles.howItWorksText}>
                    Review my payday plan
                  </AppText>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="See how your Stability Path works"
                  onPress={() => openStabilityGuide()}
                  style={({ pressed }) => [styles.howItWorks, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <Feather name="map" size={16} color={palette.purpleDark} />
                  <AppText tone="button" style={styles.howItWorksText}>
                    See how your Stability Path works
                  </AppText>
                </Pressable>
              </View>
            </SurfaceCard>
          ),
          debt_planner: (
            <SurfaceCard
              style={styles.debtPlannerCardWrap}
              accessibilityLabel="Open Debt Payoff Planner"
              onPress={() => go("/snowball-plan")}
            >
              <View style={styles.debtPlannerCard}>
                <View style={styles.debtPlannerIcon}>
                  <Feather name="trending-down" size={23} color={palette.purpleDark} />
                </View>
                <View style={styles.debtPlannerCopy}>
                  <Text style={styles.debtPlannerEyebrow}>DEBT PAYOFF</Text>
                  <Text style={styles.debtPlannerTitle}>Debt Payoff Planner</Text>
                  <Text style={styles.debtPlannerDescription}>
                    See your payoff order, forecast payments, rollovers, and safe extra-payment options.
                  </Text>
                </View>
                <View style={styles.debtPlannerStatus}>
                  <Text style={styles.debtPlannerStatusLabel}>{payoffTarget ? "CURRENT TARGET" : "GET STARTED"}</Text>
                  <Text style={styles.debtPlannerStatusValue}>
                    {payoffTarget ? payoffTarget.name : "Build your plan"}
                  </Text>
                  <Text style={styles.debtPlannerStatusMeta}>
                    {payoffTarget
                      ? `${payoffDebts.length} active ${payoffDebts.length === 1 ? "debt" : "debts"} · ${currency(payoffBalance)} remaining`
                      : "Add a debt to preview your payoff path"}
                  </Text>
                </View>
                <View style={styles.debtPlannerAction}>
                  <Text style={styles.debtPlannerActionText}>Open planner</Text>
                  <Feather name="arrow-right" size={17} color={palette.primaryForeground} />
                </View>
              </View>
            </SurfaceCard>
          ),
          quick_actions: (
            <DashboardFavoriteActions
              layout={dashboardLayout}
              canEdit={canEditHousehold}
              onCustomize={() => setCustomizerOpen(true)}
              onNavigate={go}
            />
          ),
          recent_activity: groupActivity ? null : recentCard,
          upcoming_payments: groupUpcoming ? null : upcomingCard,
          category_budget: (
            <SurfaceCard style={{ minWidth: 0 }} accessibilityLabel="Budget categories">
              <View style={styles.sectionCardContent}>
                <SectionHeader
                  title="Budget Categories"
                  subtitle={
                    settings.zeroBasedBudgetEnabled
                      ? "Spending against this month’s plan"
                      : "Zero-based budgeting is currently off"
                  }
                  action="Open budget"
                  onAction={() => go("/(tabs)/category-budget")}
                />
                <View style={styles.categoryList}>
                  {categoryPlan.length ? (
                    categoryPlan.slice(0, 5).map((row, index) => {
                      const color =
                        row.status === "over"
                          ? palette.red
                          : row.status === "watch"
                            ? palette.amber
                            : CATEGORY_COLORS[index % CATEGORY_COLORS.length];
                      return (
                        <Pressable
                          key={row.category}
                          {...ledgerRowProps}
                          accessibilityLabel={`Open ${row.category} budget`}
                          onPress={() => go("/(tabs)/category-budget")}
                          style={({ pressed }) => [styles.categoryRow, { opacity: pressed ? 0.72 : 1 }]}
                        >
                          <View style={styles.categoryLabelRow}>
                            <View style={[styles.categoryDot, { backgroundColor: color }]} />
                            <Text style={styles.categoryName}>
                              {row.category}
                            </Text>
                            <Text style={styles.categoryAmount}>
                              {currency(row.spent)} <Text style={styles.categoryBudget}>/ {currency(row.budgeted)}</Text>
                            </Text>
                          </View>
                          <ProgressBar percent={row.percentUsed} color={color} height={5} />
                        </Pressable>
                      );
                    })
                  ) : (
                    <EmptyState
                      icon="pie-chart"
                      text={
                        settings.zeroBasedBudgetEnabled
                          ? "Your category plan will appear as budgets and activity are added."
                          : "Turn on Zero-Based Budgeting to see category progress here."
                      }
                    />
                  )}
                </View>
              </View>
            </SurfaceCard>
          ),
          savings_goals: groupGoals ? null : goalsCard,
        }}
      />
      {customizerOpen ? <DashboardCustomizer
        visible={customizerOpen}
        layout={dashboardLayout}
        availableWidgetIds={DESKTOP_DASHBOARD_WIDGET_IDS}
        loading={dashboardPreferences.loading || !dashboardPreferences.ready}
        saving={dashboardPreferences.saving}
        saveError={dashboardPreferences.saveError}
        loadError={dashboardPreferences.loadError}
        onRetrySave={dashboardPreferences.retrySave}
        onRetryLoad={dashboardPreferences.retryLoad}
        onChange={updateDashboardLayout}
        onReset={resetDashboardLayout}
        onClose={() => setCustomizerOpen(false)}
      /> : null}

      <View style={styles.footer}>
        <Text style={styles.footerText}>© {now.getFullYear()} FlowLedger Algo. All rights reserved.</Text>
        <View style={styles.footerLinks}>
          <Pressable onPress={() => go("/(tabs)/more", { section: "help", mode: "planner" })}>
            <Text style={styles.footerMeta}>Help</Text>
          </Pressable>
        </View>
      </View>

      {forecastLowOpen ? <ForecastLowModal low={low} onClose={() => setForecastLowOpen(false)} /> : null}
      {reviewMode ? <FloPlanReviewOverlay mode={reviewMode} progress={progress} balanceAvailable={checkingBalance !== null} onClose={() => setReviewMode(null)} /> : null}
      {billEditor !== null ? <AddBillModal
        visible={billEditor !== null}
        onClose={() => setBillEditor(null)}
        onSave={saveBill}
        onDelete={deleteBill}
        onStopFuture={stopFutureBill}
        onResume={resumeBill}
        onDeleteMistake={deleteBillMistake}
        editBill={billEditor?.bill ?? null}
        forceDebt={billEditor?.debt ?? false}
        lockNewType
      /> : null}
      {incomeEditorOpen ? <IncomeModal
        visible={incomeEditorOpen}
        onClose={() => setIncomeEditorOpen(false)}
        onSave={saveIncome}
      /> : null}
      {goalEditor !== undefined ? <GoalModal
        visible={goalEditor !== undefined}
        onClose={() => setGoalEditor(undefined)}
        onSave={saveGoal}
        onDelete={deleteGoal}
        editGoal={goalEditor ?? null}
      /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  content: {
    width: "100%", maxWidth: 1800, alignSelf: "center",
    paddingHorizontal: 24, paddingTop: 22, paddingBottom: 34, gap: 18,
  },
  pressed: { opacity: 0.72 },
  pageHeader: { flexDirection: "row", alignItems: "center", gap: 20 },
  headerCopy: { flex: 1, minWidth: 0 },
  greeting: { color: palette.text, fontSize: 27, lineHeight: 34, fontFamily: "Inter_700Bold", letterSpacing: -0.8 },
  greetingSub: { color: palette.muted, fontSize: 13, lineHeight: 19, fontFamily: "Inter_400Regular", marginTop: 3 },
  pageActions: { flexDirection: "row", alignItems: "center", gap: 20 },
  pageSettingsButton: {
    minHeight: 38, borderRadius: 10, paddingHorizontal: 13, flexDirection: "row", alignItems: "center",
    justifyContent: "center", gap: 8, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface,
  },
  pageSettingsText: { color: palette.textSecondary, fontSize: 13, fontFamily: "Inter_600SemiBold" },
  card: {
    minWidth: 0, borderRadius: 17, borderWidth: 1, borderColor: palette.border,
    backgroundColor: palette.surface, overflow: "hidden",
    shadowColor: "#142e36", shadowOpacity: 0.035, shadowRadius: 3,
    shadowOffset: { width: 0, height: 2 },
  },
  fullHeight: { flexGrow: 1 },
  dashboardMonthlyValueRow: { gap: 5, marginTop: 12 },
  dashboardMonthlyValue: { fontFamily: "Inter_700Bold", fontSize: 32 },
  dashboardMonthlyBreakdown: { flexDirection: "row", flexWrap: "wrap", columnGap: 28, rowGap: 5, marginTop: 14 },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  metricCard: { flexBasis: 240, flexGrow: 1, padding: 20, gap: 8 },
  metricLabel: { color: palette.textSecondary, fontSize: 14, fontFamily: "Inter_600SemiBold" },
  metricValue: { color: palette.text, fontSize: 26, lineHeight: 32, fontFamily: "Inter_700Bold", letterSpacing: -0.7 },
  metricDetail: { color: palette.muted, fontSize: 13, lineHeight: 18, fontFamily: "Inter_400Regular" },
  debtPlannerCardWrap: { minHeight: 132 },
  debtPlannerCard: {
    flex: 1,
    minHeight: 132,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingHorizontal: 21,
    paddingVertical: 18,
  },
  debtPlannerIcon: {
    width: 50,
    height: 50,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.purpleSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  debtPlannerCopy: { flex: 1, minWidth: 140 },
  debtPlannerEyebrow: { color: palette.purpleDark, fontSize: 11, fontFamily: "Inter_700Bold", letterSpacing: 0.95 },
  debtPlannerTitle: { color: palette.text, fontSize: 21, lineHeight: 27, fontFamily: "Inter_700Bold", letterSpacing: -0.35, marginTop: 3 },
  debtPlannerDescription: { color: palette.muted, fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium", marginTop: 3 },
  debtPlannerStatus: {
    width: "27%",
    minWidth: 0,
    borderLeftWidth: 1,
    borderLeftColor: palette.border,
    paddingLeft: 19,
  },
  debtPlannerStatusLabel: { color: palette.purpleDark, fontSize: 11, fontFamily: "Inter_700Bold", letterSpacing: 0.75 },
  debtPlannerStatusValue: { color: palette.text, fontSize: 15, fontFamily: "Inter_700Bold", marginTop: 5 },
  debtPlannerStatusMeta: { color: palette.muted, fontSize: 13, fontFamily: "Inter_600SemiBold", marginTop: 4 },
  debtPlannerAction: {
    minWidth: 132,
    height: 44,
    borderRadius: 13,
    backgroundColor: palette.purple,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 15,
  },
  debtPlannerActionText: { color: palette.primaryForeground, fontSize: 13, fontFamily: "Inter_700Bold" },
  progressTrack: {
    width: "100%",
    borderRadius: 999,
    backgroundColor: palette.borderSoft,
    overflow: "hidden",
  },
  progressFill: {
    borderRadius: 999,
  },
  overview: { gap: 18 },
  primaryGrid: { flexDirection: "row", alignItems: "stretch", flexWrap: "wrap", gap: 18 },
  balanceColumn: { flexGrow: 2, flexBasis: 0, minWidth: 320, gap: 10 },
  forecastColumn: { flexGrow: 3, flexBasis: 0, minWidth: 360 },
  detailColumn: { flexGrow: 1, flexBasis: 330, minWidth: 0 },
  balancePanel: { flexGrow: 1, overflow: "hidden", borderRadius: 18, backgroundColor: "#043d41" },
  balanceBody: { flexGrow: 1, paddingHorizontal: 21, paddingVertical: 15, gap: 12 },
  balanceSwitch: {
    alignSelf: "flex-start", flexDirection: "row", gap: 2, borderRadius: 11,
    padding: 3, borderWidth: 1, borderColor: "#ffffff29", backgroundColor: "#00242d75",
  },
  balanceOption: { minHeight: 30, minWidth: 89, alignItems: "center", justifyContent: "center", borderRadius: 8, paddingHorizontal: 12 },
  balanceSelected: { backgroundColor: "#ebfff8" },
  balanceSelectedText: { color: "#003c3b" },
  balanceOptionText: { color: "#e9fff9", fontFamily: "Inter_600SemiBold", fontSize: 13 },
  balanceHeading: { gap: 2, paddingVertical: 2 },
  balanceCaption: { color: "#dcf9f4", fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 19 },
  balanceAmount: { color: "#ffffff", fontFamily: "Inter_700Bold", lineHeight: 51, letterSpacing: -1.3, fontVariant: ["tabular-nums"] },
  balanceRows: { width: "100%", flexGrow: 1, justifyContent: "center" },
  balanceLine: {
    flexDirection: "row", alignItems: "center", minHeight: 41, gap: 9, paddingVertical: 5,
    borderTopColor: "#ffffff26", borderTopWidth: 1,
  },
  balanceLabel: { color: "#effffc", fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 18, flex: 1, minWidth: 0 },
  balanceValue: { color: "#ffffff", fontFamily: "Inter_700Bold", fontSize: 16, lineHeight: 22, letterSpacing: -0.3, fontVariant: ["tabular-nums"], flexShrink: 1 },
  balanceLink: { color: "#d8fff6", fontFamily: "Inter_600SemiBold", fontSize: 13 },
  pendingLine: {
    flexDirection: "row", alignItems: "center", paddingHorizontal: 21, paddingVertical: 14, gap: 10,
    backgroundColor: "#001c2d4d", borderTopWidth: 1, borderTopColor: "#ffffff33",
  },
  pendingGroup: { flex: 1, minWidth: 0, gap: 3 },
  pendingLabel: { flexDirection: "row", alignItems: "center", gap: 6 },
  outgoing: { color: "#ffdc91" },
  incoming: { color: "#9df5d8" },
  accountMeta: { color: palette.muted, fontSize: 14, fontFamily: "Inter_400Regular", marginTop: 4 },
  accountPills: {
    overflow: "hidden", flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-evenly",
    borderWidth: 1, backgroundColor: palette.surface, borderColor: palette.border, borderRadius: 12,
  },
  accountPill: {
    minHeight: 43, flexDirection: "row", flexGrow: 1, alignItems: "center",
    justifyContent: "center", gap: 6, paddingHorizontal: 6,
  },
  accountPillText: { color: palette.textSecondary, fontSize: 12, fontFamily: "Inter_600SemiBold" },
  scoreSummary: { flexDirection: "row", gap: 10, alignItems: "center", borderRadius: 10, paddingHorizontal: 5, paddingVertical: 3 },
  scoreRingWrap: { width: 46, height: 46, alignItems: "center", justifyContent: "center" },
  scoreRingCenter: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
  scoreValue: { color: palette.text, fontSize: 15, fontFamily: "Inter_700Bold" },
  scoreLabel: { color: palette.text, fontSize: 14, fontFamily: "Inter_700Bold" },
  scoreStatus: { color: palette.muted, fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  sectionCardContent: { flexGrow: 1, paddingHorizontal: 17, paddingTop: 13, paddingBottom: 14 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 10 },
  sectionTitle: { color: palette.text, fontSize: 17, fontFamily: "Inter_700Bold", letterSpacing: -0.3 },
  sectionSubtitle: { color: palette.muted, fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 3 },
  sectionAction: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 35 },
  sectionActionText: { color: palette.purpleDark, fontSize: 13, fontFamily: "Inter_600SemiBold" },
  activityList: { flexGrow: 1 },
  activityRow: { minHeight: 65, paddingVertical: 6, flexDirection: "row", alignItems: "center", gap: 12 },
  rowDivider: { borderTopWidth: 1, borderTopColor: palette.borderSoft },
  activityName: { color: palette.text, fontSize: 14, fontFamily: "Inter_600SemiBold" },
  activityMeta: { color: palette.muted, fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  activityDebtMeta: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 2 },
  activityDebtText: { flexShrink: 1, color: palette.purpleDark, fontSize: 13, fontFamily: "Inter_600SemiBold" },
  activityAmountWrap: { flexShrink: 1, alignItems: "flex-end" },
  activityAmount: { fontVariant: ["tabular-nums"], fontSize: 14, fontFamily: "Inter_700Bold" },
  activityDate: { color: palette.muted, fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  stabilityWrap: { minHeight: 362 },
  stabilityCard: { flex: 1, padding: 16 },
  stabilityHeader: { flexDirection: "row", alignItems: "center", gap: 11 },
  stabilityIcon: {
    width: 33,
    height: 33,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.purpleSoft,
  },
  stabilityEyebrow: { color: palette.purpleDark, fontSize: 13, fontFamily: "Inter_700Bold", letterSpacing: 0.9 },
  stabilityTitle: { color: palette.text, fontSize: 17, fontFamily: "Inter_700Bold", marginTop: 2 },
  statusBadge: {
    height: 26,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 9,
  },
  statusRisk: { borderColor: palette.border, backgroundColor: palette.redSoft },
  statusWatch: { borderColor: palette.border, backgroundColor: palette.amberSoft },
  statusSafe: { borderColor: palette.border, backgroundColor: palette.greenSoft },
  statusDot: { width: 5, height: 5, borderRadius: 3 },
  statusText: { color: palette.text, fontSize: 13, fontFamily: "Inter_700Bold", letterSpacing: 0.5 },
  stabilitySummary: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 22,
    marginTop: 10,
  },
  protectedMetric: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  protectedValue: { color: palette.text, fontSize: 31, lineHeight: 35, fontFamily: "Inter_700Bold", letterSpacing: -1 },
  protectedUnit: { color: palette.text, fontSize: 14, fontFamily: "Inter_700Bold" },
  protectedSub: { color: palette.muted, fontSize: 13, fontFamily: "Inter_500Medium", marginTop: 2 },
  summaryDivider: { width: 1, height: 40, backgroundColor: palette.borderSoft },
  summaryMetric: { flex: 1, minWidth: 0 },
  summaryLabel: { color: palette.purpleDark, fontSize: 13, fontFamily: "Inter_700Bold", letterSpacing: 0.7 },
  summaryValue: { color: palette.text, fontSize: 13, fontFamily: "Inter_700Bold", marginTop: 5 },
  stabilityCallout: {
    minHeight: 34,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.greenSoft,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    marginTop: 2,
  },
  calloutIcon: { width: 22, height: 22, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: palette.greenSoft },
  stabilityCalloutText: { flex: 1, color: palette.green, fontSize: 13, lineHeight: 15, fontFamily: "Inter_600SemiBold" },
  pathHeader: { flexDirection: "row", alignItems: "center", marginTop: 11, marginBottom: 6 },
  pathLabel: { flex: 1, color: palette.muted, fontSize: 13, fontFamily: "Inter_700Bold" },
  pathPercent: { color: palette.text, fontSize: 13, fontFamily: "Inter_700Bold" },
  pathMilestones: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
  pathMilestone: { color: palette.muted, fontSize: 13, fontFamily: "Inter_600SemiBold" },
  nextAction: {
    minHeight: 53,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.purpleSoft,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    marginTop: 10,
  },
  nextActionIcon: { width: 31, height: 31, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: palette.purpleSoft },
  nextActionLabel: { color: palette.purpleDark, fontSize: 13, fontFamily: "Inter_700Bold", letterSpacing: 0.7 },
  nextActionText: { color: palette.text, fontSize: 13, lineHeight: 16, fontFamily: "Inter_700Bold", marginTop: 2 },
  howItWorks: {
    width: "100%",
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.purpleSoft,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    marginTop: 9,
    paddingHorizontal: 12,
  },
  howItWorksText: { color: palette.purpleDark, fontSize: 13, fontFamily: "Inter_700Bold" },
  quickBucketsShortcut: { minHeight: 54, backgroundColor: palette.surface, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: palette.border, flexDirection: "row", alignItems: "center", gap: 9 },
  quickBucketsLabel: { flex: 1, color: palette.text, fontSize: 13, fontFamily: "Inter_700Bold" },
  quickBucketsHint: { color: palette.muted, fontSize: 11 },
  timelineSwitch: { flexDirection: "row", gap: 4, borderRadius: 13, padding: 3, backgroundColor: palette.surfaceMuted },
  timelineTab: { flex: 1, minHeight: 31, alignItems: "center", justifyContent: "center", borderRadius: 11 },
  timelineTabActive: { backgroundColor: palette.purpleSoft },
  timelineLabel: { color: palette.textSecondary, fontSize: 14, fontFamily: "Inter_500Medium" },
  timelineLabelActive: { color: palette.purpleDark, fontFamily: "Inter_700Bold" },
  timelineList: { flexGrow: 1, marginTop: 6 },
  timelineRow: { minHeight: 52, paddingVertical: 6, flexDirection: "row", alignItems: "center", gap: 12 },
  timelineName: { color: palette.text, fontSize: 14, fontFamily: "Inter_600SemiBold" },
  timelineMeta: { color: palette.muted, fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  timelineAmount: { color: palette.text, fontVariant: ["tabular-nums"], flexShrink: 1, fontSize: 14, fontFamily: "Inter_700Bold" },
  categoryList: { flex: 1, gap: 12 },
  categoryRow: { gap: 6 },
  categoryLabelRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  categoryDot: { width: 7, height: 7, borderRadius: 4 },
  categoryName: { flex: 1, color: palette.text, fontSize: 13, fontFamily: "Inter_700Bold" },
  categoryAmount: { color: palette.text, fontSize: 13, fontFamily: "Inter_700Bold" },
  categoryBudget: { color: palette.muted, fontFamily: "Inter_500Medium" },
  goalSummary: { flexDirection: "row", alignItems: "flex-end", marginBottom: 10 },
  goalSummaryValue: { color: palette.text, fontSize: 30, lineHeight: 33, fontFamily: "Inter_700Bold", letterSpacing: -0.9 },
  goalSummaryLabel: { color: palette.muted, fontSize: 13, fontFamily: "Inter_500Medium", marginTop: 2 },
  goalSummaryMoney: { marginLeft: "auto", alignItems: "flex-end" },
  goalFunded: { color: palette.green, fontSize: 15, fontFamily: "Inter_700Bold" },
  goalTarget: { color: palette.muted, fontSize: 13, fontFamily: "Inter_500Medium", marginTop: 2 },
  goalList: { marginTop: 9 },
  goalRow: { minHeight: 58, paddingVertical: 6, flexDirection: "row", alignItems: "center", gap: 9 },
  goalName: { color: palette.text, fontSize: 14, fontFamily: "Inter_700Bold" },
  goalMeta: { color: palette.muted, fontSize: 12, fontFamily: "Inter_500Medium", marginTop: 2 },
  goalAmount: { color: palette.text, fontVariant: ["tabular-nums"], flexShrink: 1, fontSize: 14, fontFamily: "Inter_700Bold" },
  emptyState: { flex: 1, minHeight: 126, alignItems: "center", justifyContent: "center", padding: 18 },
  emptyIcon: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: palette.borderSoft, marginBottom: 8 },
  emptyText: { maxWidth: 260, color: palette.muted, fontSize: 13, lineHeight: 16, textAlign: "center", fontFamily: "Inter_500Medium" },
  footer: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 3,
    marginTop: 2,
  },
  footerLinks: { marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 28 },
  footerText: { color: palette.muted, fontSize: 13, fontFamily: "Inter_600SemiBold" },
  footerMeta: { color: palette.muted, fontSize: 13, fontFamily: "Inter_600SemiBold" },
  setupCard: {
    minHeight: 118,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.purpleSoft,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    padding: 18,
  },
  setupIcon: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: palette.purpleSoft },
  setupBody: { flex: 1, minWidth: 0 },
  setupTitle: { color: palette.text, fontSize: 17, fontFamily: "Inter_700Bold" },
  setupCopy: { color: palette.muted, fontSize: 13, lineHeight: 17, marginTop: 3, fontFamily: "Inter_500Medium" },
  setupStages: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 10 },
  setupStage: { flexDirection: "row", alignItems: "center", gap: 5 },
  setupStageText: { color: palette.text, fontSize: 13, fontFamily: "Inter_700Bold" },
  setupStageDone: { color: palette.muted },
  setupButton: { minHeight: 46, borderRadius: 14, backgroundColor: palette.purple, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 18 },
  setupButtonText: { color: palette.primaryForeground, fontSize: 13, fontFamily: "Inter_700Bold" },
});
