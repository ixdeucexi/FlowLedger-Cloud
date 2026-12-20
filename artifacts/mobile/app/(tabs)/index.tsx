import { dashboardMonthlyPlan } from "@/lib/dashboardMonthlyPlan";
import { usePrivacyAlerts } from "@/hooks/usePrivacyAlerts";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyTextInput as TextInput, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { BucketThumbnail } from "@/components/BucketVisual";
import { useBucketPersonalization } from "@/context/BucketPersonalizationContext";
import { SPENDING_BUCKETS_ROUTE } from "@/lib/settingsNavigation";
import { parseMoneyInput } from "@/lib/moneyFormInput";
import Feather from "@expo/vector-icons/Feather";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Image, Keyboard, Linking, Modal, PanResponder, Platform, ScrollView, StyleSheet, useWindowDimensions, type StyleProp, type TextStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Defs, LinearGradient as SvgLinearGradient, Stop } from "react-native-svg";

import { AddBillModal } from "@/components/AddBillModal";
import { AppText } from "@/components/AppText";
import { AccountBalancesCard } from "@/components/AccountBalancesCard";
import { DashboardSections, MOBILE_DASHBOARD_WIDGET_IDS } from "@/components/DashboardSections";
import { DashboardFavoriteActions } from "@/components/DashboardFavoriteActions";
import { DashboardLayoutStatus } from "@/components/DashboardLayoutStatus";
import { DashboardCustomizer } from "@/components/DashboardCustomizer";
import { MoneyPrivacyToggle } from "@/components/privacy/MoneyPrivacyControls";
import { DashboardSnapshotStage } from "@/components/DashboardSnapshotStage";
import { DataFreshnessLabel } from "@/components/DataFreshnessLabel";
import { DashboardUtilityWidgets } from "@/components/DashboardUtilityWidgets";
import { FlowmentumHandoffModal } from "@/components/FlowmentumHandoffModal";
import { GoalModal } from "@/components/GoalModal";
import { HouseholdSwitcher } from "@/components/HouseholdSwitcher";
import { MonthlyDebtCheckInModal } from "@/components/MonthlyDebtCheckInModal";
import { PremiumBackdrop } from "@/components/PremiumBackdrop";
import { SavingsAccountNameModal } from "@/components/SavingsAccountNameModal";
import { StabilityPathCard } from "@/components/StabilityPathCard";

import colors from "@/constants/colors";
import type { Bill, Goal, PendingBankTransaction } from "@/context/BudgetContext";
import { useBudget } from "@/context/BudgetContext";
import { useAuth } from "@/context/AuthContext";
import { MobileBrandHeader, mobileProfile } from "@/components/MobileBrandHeader";
import { BalanceForecast, LakeBalanceCard } from "@/components/LakeDashboard";
import { useDashboardFinancialSnapshot } from "@/context/DashboardFinancialSnapshotContext";
import { useMembership } from "@/context/MembershipContext";
import { useColors } from "@/hooks/useColors";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useDashboardLayoutPreferences } from "@/hooks/useDashboardLayoutPreferences";
import { setDashboardAccountsCollapsed } from "@/lib/dashboardCustomization";
import { useSetupReadiness } from "@/hooks/useSetupReadiness";
import { applyCategoryBudgetMove, buildZeroBudgetSummary } from "@/lib/categoryPlanning";
import { saveCategoryBudgets as saveCategoryBudgetsRemote } from "@/lib/categoryBudgetStore";
import { parseCategoryAssignments } from "@/lib/moneyFormInput";
import type { DashboardSavingsAccount } from "@/lib/dashboardFinancialModel";
import {
  isDashboardFinancialSnapshotReadyForScope,
  type DashboardFinancialSnapshot,
} from "@/lib/dashboardFinancialSnapshot";
import { isBillEligibleForUpcomingPlan } from "@/lib/billEligibility";
import { compactDateLabel } from "@/lib/dateLabels";
import {
  FLOWMENTUM_URL,
  flowmentumPreviewStorageKey,
  flowmentumSeenStorageKey,
  isFlowmentumHandoffEligible,
  shouldShowFlowmentumHandoff,
} from "@/lib/flowmentumHandoff";
import { transactionCategoryParts } from "@/lib/reviewCenter";
import { spendingBucketSummary } from "@/lib/spendingBuckets";
import type { AlgorithmInsight } from "@/lib/algorithmSuite";
import { unplannedPendingExpenses } from "@/lib/plaidActivity";
import { buildFlowGuideRouteParams } from "@/lib/flowledgerGuide";

const MONTH_FULL  = ["January","February","March","April","May","June","July","August","September","October","November","December"];

const CAT_COLORS: Record<string, string> = {
  Housing: "#0f9b8e", Utilities: "#f0b429", Insurance: "#6366f1",
  Transportation: "#ec4899", Food: "#f97316", Groceries: "#f97316", Restaurant: "#ea580c", Entertainment: "#8b5cf6",
  Health: "#ef4444", Education: "#3b82f6", Savings: "#22c55e", Debt: "#e11d48", Other: "#94a3b8",
};

const FLO_LOGO = require("@/assets/brand/flo-logo.jpg");
const DesktopDashboard = React.lazy(() =>
  import("@/components/desktop/DesktopDashboard").then((module) => ({
    default: module.DesktopDashboard,
  })),
);

function pendingInsightStorageKey(userId: string, householdId: string): string {
  return `flowledger:pending-insights:${userId}:${householdId}`;
}

function algoToneColor(tone: AlgorithmInsight["tone"]) {
  if (tone === "safe") return "#22c55e";
  if (tone === "watch") return "#f59e0b";
  if (tone === "risk") return "#fb7185";
  return "#38bdf8";
}

function formatDashboardCurrency(value: number | null): string {
  if (value === null) return "Balance unavailable";
  const safeValue = Number.isFinite(value) ? value : 0;
  return safeValue.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function DashboardFittedAmount({ value, maxFontSize, style }: { value: string; maxFontSize: number; style: StyleProp<TextStyle> }) {
  const [width, setWidth] = useState(0);
  // The bundled Inter digits have similar advances. Reserve extra room so web
  // can fit the full currency token, where native font fitting is unavailable.
  const textUnits = Array.from(value).reduce((total, character) => total + (character === "," || character === "." ? 0.36 : 0.68), 0);
  const fontSize = width > 0
    ? Math.min(maxFontSize, Math.max(8, Math.floor((width + Math.max(0, value.length - 1)) / textUnits)))
    : maxFontSize;

  return <AppText
    tone="number"
    onLayout={event => {
      const nextWidth = Math.floor(event.nativeEvent.layout.width);
      setWidth(current => current === nextWidth ? current : nextWidth);
    }}
    {...(Platform.OS === "web" ? {} : { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.2 })}
    style={[style, { width: "100%", fontSize, lineHeight: Math.ceil(maxFontSize * 1.12) }]}
  >{value}</AppText>;
}

function FlowScoreGauge({ score }: { score: number }) {
  const c = useColors();
  const size = 58;
  const stroke = 5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const dash = (clamped / 100) * circumference;

  return (
    <View style={[styles.referenceGaugeWrap, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={styles.referenceGaugeSvg}>
        <Defs>
          <SvgLinearGradient id="flowScoreGradient" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={c.primary} stopOpacity="1" />
            <Stop offset="0.52" stopColor="#119b8a" stopOpacity="1" />
            <Stop offset="1" stopColor={c.success} stopOpacity="1" />
          </SvgLinearGradient>
        </Defs>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={c.muted}
          strokeWidth={stroke}
          fill={c.card}
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="url(#flowScoreGradient)"
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="transparent"
          strokeDasharray={`${dash} ${circumference}`}
          rotation="-90"
          originX={size / 2}
          originY={size / 2}
        />
      </Svg>
      <View style={styles.referenceGaugeCenter}>
        <AppText tone="number" style={[styles.referenceGaugeScore, { color: c.foreground }]}>{score}</AppText>
      </View>
    </View>
  );
}

export default function DashboardScreen() {
  const showDesktopDashboard = useDesktopExperience();

  if (!showDesktopDashboard) return <MobileDashboardScreen />;

  return (
    <React.Suspense
      fallback={<DashboardSnapshotStage failed={false} />}
    >
      <DesktopDashboard />
    </React.Suspense>
  );
}

function MobileDashboardScreen() {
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
      <MobileDashboardContent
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

function MobileDashboardContent({
  acknowledgeMounted,
  dashboardSnapshot,
  snapshotKey,
}: {
  acknowledgeMounted: (snapshotKey: string) => () => void;
  dashboardSnapshot: DashboardFinancialSnapshot;
  snapshotKey: string;
}) {
  const { alert: privacyAlert } = usePrivacyAlerts();

  const c = useColors();
  const bucketPersonalization = useBucketPersonalization();
  const heroSurface = Platform.OS === "web"
    ? c.background
    : c.isDark
      ? "#050816"
      : "#ffffff";
  const [isFocused, setIsFocused] = useState(true);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const routeParams = useLocalSearchParams<{ add?: string; action?: string }>();
  const { width: viewportWidth } = useWindowDimensions();
  const isCommandWide = Platform.OS === "web" && viewportWidth >= 900;
  const isIosWeb = Platform.OS === "web" && typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const dashboardTopPadding = Platform.OS === "web" ? Math.max(insets.top, 0) + 16 : insets.top + 12;
  const dashboardBottomPadding = Platform.OS === "web" ? (isIosWeb ? 108 : 104) : insets.bottom + 104;
  const { user } = useAuth();
  const { isAdmin } = useMembership();
  const {
    getPaidAmount, getBillMonthlyTotal, getMonthlyBills,
    addGoal, updateGoal, deleteGoal,
    addBill, getDailyBalances, getTransactionsForMonth, settings,
    accounts, updateAccount, updateConnectedBankAccountDisplayName, forecastConfidence,
    categories, activeHousehold, canEditHousehold, demoMode,
  } = useBudget();
  const {
    model: dashboardModel,
    reviewCenterCount,
    todayDecisions,
    postedIncome,
  } = dashboardSnapshot;
  const { cashFlow, currentMonth } = dashboardModel;
  const currentYear = Number(dashboardModel.todayIso.slice(0, 4));
  const now = new Date();
  const { firstName } = mobileProfile(user);
  const todayLabel = new Date(dashboardModel.todayIso + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric",
  });
  const { readiness: setupReadiness } = useSetupReadiness();
  const categoryBudgetScope = useMemo(() => ({
    userId: user?.id,
    householdId: activeHousehold?.householdId,
    budgetId: activeHousehold?.budgetId,
  }), [activeHousehold?.budgetId, activeHousehold?.householdId, user?.id]);
  const flowmentumHouseholdId = activeHousehold?.householdId ?? activeHousehold?.budgetId ?? "personal";
  const flowmentumSeenKey = user?.id ? flowmentumSeenStorageKey(user.id, flowmentumHouseholdId) : null;
  const flowmentumPreviewKey = user?.id ? flowmentumPreviewStorageKey(user.id, flowmentumHouseholdId) : null;
  const pendingInsightKey = user?.id ? pendingInsightStorageKey(user.id, flowmentumHouseholdId) : null;

  const [goalModalVisible, setGoalModalVisible]     = useState(false);
  const [editGoal, setEditGoal]                     = useState<Goal | null>(null);
  const [savingsAccountNameTarget, setSavingsAccountNameTarget] = useState<DashboardSavingsAccount | null>(null);
  const [actionModalVisible, setActionModalVisible] = useState(false);
  const [addBillVisible, setAddBillVisible]         = useState(false);
  const [addBillForceDebt, setAddBillForceDebt]     = useState(false);
  const [negCalendarVisible, setNegCalendarVisible]  = useState(false);
  const [categoryBudgetModalVisible, setCategoryBudgetModalVisible] = useState(false);
  const [categoryBudgets, setCategoryBudgets] = useState<Record<string, number>>(
    () => ({ ...dashboardSnapshot.categoryBudgets }),
  );
  const [categoryBudgetDrafts, setCategoryBudgetDrafts] = useState<Record<string, string>>({});
  const categoryBudgetEditorBaselineRef = useRef<Record<string, number>>({});
  const [categorySaving, setCategorySaving] = useState(false);
  const categorySavingRef = useRef(false);
  const categorySaveScopeRef = useRef(0);
  useEffect(() => {
    categorySaveScopeRef.current += 1;
    setCategoryBudgetModalVisible(false);
    setMoveMoneyVisible(false);
    return () => { categorySaveScopeRef.current += 1; };
  }, [categoryBudgetScope, currentMonth, currentYear]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [moveMoneyVisible, setMoveMoneyVisible] = useState(false);
  const [moveTargetCategory, setMoveTargetCategory] = useState<string | null>(null);
  const [moveSourceCategory, setMoveSourceCategory] = useState("");
  const [moveAmount, setMoveAmount] = useState("");
  const [moveError, setMoveError] = useState("");
  const [flowScoreVisible, setFlowScoreVisible] = useState(false);
  const [safeCushionVisible, setSafeCushionVisible] = useState(false);
  const [flowmentumVisible, setFlowmentumVisible] = useState(false);
  const [flowmentumAdminPreview, setFlowmentumAdminPreview] = useState(false);
  const [pendingFloCharge, setPendingFloCharge] = useState<PendingBankTransaction | null>(null);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const dashboardPreferences = useDashboardLayoutPreferences();
  const { layout: dashboardLayout, updateLayout: updateDashboardLayout, resetLayout: resetDashboardLayout } = dashboardPreferences;
  // Fold the default snapshot into the balance card. A deliberately moved
  // snapshot remains a separate widget at its saved position.
  const overviewIndex = dashboardLayout.order.indexOf("overview");
  const inlineSnapshot = !dashboardLayout.hidden.includes("overview")
    && !dashboardLayout.hidden.includes("snapshot")
    && dashboardLayout.order[overviewIndex + 1] === "accounts"
    && dashboardLayout.order[overviewIndex + 2] === "snapshot";
  const checkedPendingSignatureRef = useRef("");

  useEffect(
    () => acknowledgeMounted(snapshotKey),
    [acknowledgeMounted, snapshotKey],
  );
  useEffect(() => {
    setCategoryBudgets({ ...dashboardSnapshot.categoryBudgets });
  }, [dashboardSnapshot.categoryBudgets]);
  const flowScoreSwipeResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => gesture.dy > 10 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
    onPanResponderRelease: (_event, gesture) => {
      if (gesture.dy > 64 || gesture.vy > 0.75) setFlowScoreVisible(false);
    },
  }), []);

  useBackDismiss(actionModalVisible, () => setActionModalVisible(false));
  useBackDismiss(negCalendarVisible, () => setNegCalendarVisible(false));
  useBackDismiss(categoryBudgetModalVisible, () => setCategoryBudgetModalVisible(false));
  useBackDismiss(Boolean(selectedCategory), () => setSelectedCategory(null));
  useBackDismiss(moveMoneyVisible, () => setMoveMoneyVisible(false));
  useBackDismiss(flowScoreVisible, () => setFlowScoreVisible(false));
  useBackDismiss(safeCushionVisible, () => setSafeCushionVisible(false));
  useEffect(() => {
    const requestedAdd = Array.isArray(routeParams.add)
      ? routeParams.add[0]
      : routeParams.add;
    const requestedAction = Array.isArray(routeParams.action)
      ? routeParams.action[0]
      : routeParams.action;
    if (requestedAdd !== "1") return;
    if (requestedAction === "bill" || requestedAction === "debt") {
      setAddBillForceDebt(requestedAction === "debt");
      setAddBillVisible(true);
      router.setParams({ add: "", action: "" });
      return;
    }
    if (requestedAction === "goal") {
      setEditGoal(null);
      setGoalModalVisible(true);
      router.setParams({ add: "", action: "" });
      return;
    }
    if (requestedAction === "income") {
      router.replace({ pathname: "/(tabs)/more", params: { section: "money", add: "income" } } as any);
      return;
    }
    setActionModalVisible(true);
    router.setParams({ add: "", action: "" });
  }, [routeParams.action, routeParams.add, router]);
  const dismissFlowmentum = useCallback(() => {
    setFlowmentumVisible(false);
    if (!flowmentumAdminPreview && flowmentumSeenKey) {
      void AsyncStorage.setItem(flowmentumSeenKey, new Date().toISOString()).catch(() => undefined);
    }
    setFlowmentumAdminPreview(false);
  }, [flowmentumAdminPreview, flowmentumSeenKey]);
  useBackDismiss(flowmentumVisible, dismissFlowmentum);
  const exploreFlowmentum = useCallback(() => {
    dismissFlowmentum();
    void Linking.openURL(FLOWMENTUM_URL).catch(() => {
      privacyAlert("Could not open the page", "Visit flowmentum-algo.com in your browser.");
    });
  }, [dismissFlowmentum]);

  useFocusEffect(useCallback(() => {
    setIsFocused(true);
    return () => setIsFocused(false);
  }, []));

  // ── Hero card flip ──────────────────────────────────────────────────────────
  const flipAnim   = useRef(new Animated.Value(0)).current;
  const [flipped, setFlipped] = useState(false);
  const [savingsBucketsExpanded, setSavingsBucketsExpanded] = useState(false);

  const doFlip = () => {
    const toValue = flipped ? 0 : 1;
    if (!flipped) setSavingsBucketsExpanded(false);
    // Web compositing can paint a mirrored back face over the SVG chart.
    // Switch layers in place there while retaining the native flip animation.
    if (Platform.OS !== "web") {
      Animated.timing(flipAnim, { toValue, duration: 260, useNativeDriver: true }).start();
    }
    setFlipped(f => !f);
  };

  const frontRotate = flipAnim.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] });
  const backRotate  = flipAnim.interpolate({ inputRange: [0, 1], outputRange: ["180deg", "360deg"] });

  const timeGreeting = demoMode
    ? "Good morning"
    : now.getHours() < 5
    ? "Good night"
    : now.getHours() < 12
    ? "Good morning"
    : now.getHours() < 17
    ? "Good afternoon"
    : "Good evening";

  // ── 12-month negative schedule ─────────────────────────────────────────────
  type OutlookMonth = { month: number; year: number; label: string; firstNegDay: number | null; lowestBalance: number };
  const [yearNegSchedule, setYearNegSchedule] = useState<OutlookMonth[]>([]);

  useEffect(() => {
    // This full-horizon projection is user-requested on every responsive
    // MobileDashboardContent layout. Even one cold month can be expensive, so
    // never start it merely because a 900-1023px browser viewport is "wide".
    if (!isFocused || !negCalendarVisible) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let i = 0;
    const nextSchedule: OutlookMonth[] = [];
    setYearNegSchedule([]);

    const calculateNextMonth = () => {
      if (cancelled || i >= settings.forecast_horizon_months) return;
      const m = (currentMonth + i) % 12;
      const y = currentYear + Math.floor((currentMonth + i) / 12);
      const balances = getDailyBalances(m, y);
      const negEntry = balances.find(db => db.balance < 0);
      const lowest = balances.reduce((min, db) => db.balance < min ? db.balance : min, Infinity);
      const next: OutlookMonth = {
        month: m, year: y,
        label: `${MONTH_FULL[m]} ${y}`,
        firstNegDay: negEntry?.day ?? null,
        lowestBalance: lowest === Infinity ? 0 : lowest,
      };
      nextSchedule.push(next);
      i += 1;
      if (i < settings.forecast_horizon_months) {
        timer = setTimeout(calculateNextMonth, 0);
        return;
      }
      if (!cancelled) setYearNegSchedule(nextSchedule);
    };

    timer = setTimeout(calculateNextMonth, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [getDailyBalances, currentMonth, currentYear, isFocused, negCalendarVisible, settings.forecast_horizon_months]);

  // First month (across all 12) that needs added breathing room
  const firstYearNegEntry = yearNegSchedule.find(e => e.firstNegDay !== null) ?? null;
  const outlookReady = yearNegSchedule.length >= settings.forecast_horizon_months;

  const { categoryPlan } = dashboardModel;

  const categoryDetail = useMemo(() => {
    if (!selectedCategory) return null;
    const row = categoryPlan.find(item => item.category === selectedCategory);
    if (!row) return null;

    const categoryBills = getMonthlyBills(currentMonth, currentYear)
      .filter(isBillEligibleForUpcomingPlan)
      .filter(bill => (bill.is_debt ? "Debt" : bill.category || "Other") === selectedCategory)
      .map(bill => ({
        id: bill.id,
        name: bill.name,
        amount: getBillMonthlyTotal(bill, currentMonth, currentYear),
        paid: getPaidAmount(bill.id, currentMonth, currentYear),
        dueDay: bill.due_day,
      }))
      .sort((left, right) => left.dueDay - right.dueDay || left.name.localeCompare(right.name));

    const categoryTransactions = getTransactionsForMonth(currentMonth, currentYear)
      .flatMap(transaction => transactionCategoryParts(transaction).map((part, index) => ({
        id: `${transaction.id}:${index}`,
        name: part.label,
        amount: part.amount,
        date: transaction.date,
        category: part.category,
      })))
      .filter(transaction => transaction.category === selectedCategory && transaction.category !== "Income")
      .sort((left, right) => right.date.localeCompare(left.date))
      .map(transaction => ({ id: transaction.id, name: transaction.name || selectedCategory, amount: transaction.amount, date: transaction.date }));

    const largestTransaction = categoryTransactions
      .filter(transaction => transaction.amount < 0)
      .sort((left, right) => Math.abs(right.amount) - Math.abs(left.amount))[0];
    const billTotal = categoryBills.reduce((sum, bill) => sum + bill.amount, 0);
    const actualSpending = categoryTransactions
      .filter(transaction => transaction.amount < 0)
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    const hasCustomBudget = categoryBudgets[selectedCategory] !== undefined;
    const explanation = row.remaining < -0.005
      ? `${selectedCategory} is over by $${Math.abs(row.remaining).toFixed(0)}. ${largestTransaction ? `The biggest transaction is ${largestTransaction.name} at $${Math.abs(largestTransaction.amount).toFixed(0)}.` : "Your actual spending is above the monthly plan."}`
      : row.status === "watch"
      ? `${selectedCategory} is getting close. You've used ${row.percentUsed}% of the monthly plan.`
      : `${selectedCategory} is on plan with $${Math.max(0, row.remaining).toFixed(0)} left.`;

    return { row, categoryBills, categoryTransactions, billTotal, actualSpending, hasCustomBudget, explanation };
  }, [selectedCategory, categoryPlan, categoryBudgets, getMonthlyBills, getBillMonthlyTotal, getPaidAmount, getTransactionsForMonth, currentMonth, currentYear]);

  const budgetEditableCategories = useMemo(() => {
    const names = new Set<string>();
    categories.forEach(category => names.add(category));
    categoryPlan.forEach(row => names.add(row.category));
    return Array.from(names).sort((left, right) => left.localeCompare(right));
  }, [categories, categoryPlan]);

  const moveSourceOptions = useMemo(() => {
    if (!moveTargetCategory) return [];
    return categoryPlan
      .filter(row => row.category !== moveTargetCategory && row.remaining > 0.005)
      .sort((left, right) => right.remaining - left.remaining);
  }, [categoryPlan, moveTargetCategory]);

  const zeroBudgetSummary = buildZeroBudgetSummary(
    settings.zeroBasedBudgetEnabled ? dashboardModel.monthlyIncome : 0,
    categoryPlan,
  );
  const zeroBudgetIncome = zeroBudgetSummary.plannedIncome;
  const zeroBudgetLeftToAssign = zeroBudgetSummary.leftToAssign;
  const persistCategoryBudgets = async (next: Record<string, number>, baseline = categoryBudgets) => {
    if (!canEditHousehold || categorySavingRef.current) return false;
    categorySavingRef.current = true;
    setCategorySaving(true);
    const scope = categorySaveScopeRef.current;
    try {
      const confirmed = await saveCategoryBudgetsRemote(categoryBudgetScope, currentMonth, currentYear, next, baseline);
      if (scope !== categorySaveScopeRef.current) return false;
      setCategoryBudgets(confirmed);
      return true;
    } catch (error) {
      if (scope === categorySaveScopeRef.current) privacyAlert("Category budget not saved", error instanceof Error ? error.message : "Your changes are still here. Please try again.");
      return false;
    } finally {
      categorySavingRef.current = false;
      setCategorySaving(false);
    }
  };

  const openCategoryBudgetEditorForCategory = (category: string) => {
    categoryBudgetEditorBaselineRef.current = { ...categoryBudgets };
    const values = new Map(Object.entries(categoryBudgets));
    const drafts = Object.fromEntries([...new Set([...budgetEditableCategories, category])]
      .map(name => [name, values.has(name) ? String(values.get(name)) : ""]));
    setCategoryBudgetDrafts(drafts);
    setSelectedCategory(null);
    setCategoryBudgetModalVisible(true);
  };

  const openMoveMoney = (targetCategory: string) => {
    const source = categoryPlan
      .filter(row => row.category !== targetCategory && row.remaining > 0.005)
      .sort((left, right) => right.remaining - left.remaining)[0];
    setMoveTargetCategory(targetCategory);
    setMoveSourceCategory(source?.category ?? "");
    setMoveAmount("");
    setMoveError("");
    setSelectedCategory(null);
    setMoveMoneyVisible(true);
  };

  const applyMoveMoney = async () => {
    const targetCategory = moveTargetCategory;
    const sourceCategory = moveSourceCategory;
    const amount = parseMoneyInput(moveAmount);
    const sourceRow = categoryPlan.find(row => row.category === sourceCategory);
    if (!targetCategory || !sourceCategory) {
      setMoveError("Choose a category to move money from.");
      return;
    }
    if (amount === null || amount <= 0) {
      setMoveError("Enter an amount to move.");
      return;
    }
    if (!sourceRow || amount > sourceRow.remaining + 0.005) {
      setMoveError(`You can move up to $${Math.max(0, sourceRow?.remaining ?? 0).toFixed(0)} from ${sourceCategory}.`);
      return;
    }

    const next = applyCategoryBudgetMove(categoryBudgets, categoryPlan, sourceCategory, targetCategory, amount);
    if (!await persistCategoryBudgets(next)) return;
    setMoveMoneyVisible(false);
    setMoveTargetCategory(null);
    setMoveSourceCategory("");
    setMoveAmount("");
    setMoveError("");
  };

  const saveCategoryBudgets = async () => {
    try {
      if (await persistCategoryBudgets(parseCategoryAssignments(categoryBudgetDrafts), categoryBudgetEditorBaselineRef.current)) setCategoryBudgetModalVisible(false);
    } catch (error) { privacyAlert("Check assignments", error instanceof Error ? error.message : "Enter valid assignments."); }
  };

  const clearCategoryBudgets = async () => {
    if (!await persistCategoryBudgets({}, categoryBudgetEditorBaselineRef.current)) return;
    setCategoryBudgetDrafts({});
    setCategoryBudgetModalVisible(false);
  };

  const {
    activePendingMatchIds,
    algorithmSuite,
    bankCurrentCheckingBalance,
    checkingPendingTransactions,
    currentGoals,
    pendingCheckingSummary,
    savingsAccountBalance,
    savingsAccounts,
  } = dashboardModel;
  const unplannedCheckingPending = useMemo(
    () => unplannedPendingExpenses(checkingPendingTransactions, activePendingMatchIds),
    [activePendingMatchIds, checkingPendingTransactions],
  );
  // The balance card is a bank snapshot. Projected closes are separate in the chart.
  const dashboardCheckingBalance = bankCurrentCheckingBalance;

  const saveSavingsAccountName = useCallback(async (account: DashboardSavingsAccount, name: string) => {
    if (account.source === "connected") {
      await updateConnectedBankAccountDisplayName(account.id, name);
      return;
    }
    const manualAccount = accounts.find(item => item.id === account.id && item.account_type === "savings");
    if (!manualAccount) throw new Error("Savings account not found.");
    await updateAccount({ ...manualAccount, name });
  }, [accounts, updateAccount, updateConnectedBankAccountDisplayName]);

  const resetSavingsAccountName = useCallback(async (account: DashboardSavingsAccount) => {
    if (account.source !== "connected") return;
    await updateConnectedBankAccountDisplayName(account.id, null);
  }, [updateConnectedBankAccountDisplayName]);

  // ── Savings summary for back of hero card ──────────────────────────────────
  // ── Affordability check (real calendar projection) ──────────────────────────
  const openAction = (action: string) => {
    setActionModalVisible(false);
    setTimeout(() => {
      if (action === "bill")          setAddBillVisible(true);
      else if (action === "income")   router.push({ pathname: "/(tabs)/more", params: { section: "money", add: "income" } } as any);
      else if (action === "expense")  router.push("/(tabs)/monthly" as any);
      else if (action === "snowball") router.push("/snowball-plan" as any);
      else if (action === "goal")     { setEditGoal(null); setGoalModalVisible(true); }
      else if (action === "buckets")  router.push(SPENDING_BUCKETS_ROUTE);
      else if (action === "afford") {} // handled inline
    }, 250);
  };

  const flowmentumEligible = isFlowmentumHandoffEligible({
    protectedDays: algorithmSuite.stability.protectedDays,
    stage: algorithmSuite.stability.stage,
    status: algorithmSuite.stability.status,
    riskDays: algorithmSuite.stability.riskDays,
    forecastConfidence: forecastConfidence.level,
  });
  useFocusEffect(useCallback(() => {
    if (!flowmentumSeenKey || !flowmentumPreviewKey) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void AsyncStorage.multiGet([flowmentumSeenKey, flowmentumPreviewKey]).then(values => {
      if (cancelled) return;
      const seen = Boolean(values[0]?.[1]);
      const adminPreview = isAdmin && values[1]?.[1] === "true";
      if (adminPreview) {
        void AsyncStorage.removeItem(flowmentumPreviewKey).catch(() => undefined);
      }
      if (!shouldShowFlowmentumHandoff({ eligible: flowmentumEligible, seen, adminPreview })) return;
      setFlowmentumAdminPreview(adminPreview);
      timer = setTimeout(() => {
        if (!cancelled) setFlowmentumVisible(true);
      }, adminPreview ? 250 : 1400);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [flowmentumEligible, flowmentumPreviewKey, flowmentumSeenKey, isAdmin]));
  const openFloWithPrompt = useCallback((prompt: string) => {
    router.push({ pathname: "/(tabs)/flo", params: { prompt } } as any);
  }, [router]);
  const openFlo = useCallback(() => {
    router.push("/(tabs)/flo" as any);
  }, [router]);
  const rememberPendingInsights = useCallback(async (transactionIds: string[]) => {
    if (!pendingInsightKey || !transactionIds.length) return;
    try {
      const stored = await AsyncStorage.getItem(pendingInsightKey);
      const parsed = stored ? JSON.parse(stored) : [];
      const seen = new Set<string>(Array.isArray(parsed) ? parsed.filter(item => typeof item === "string") : []);
      transactionIds.forEach(id => seen.add(id));
      await AsyncStorage.setItem(pendingInsightKey, JSON.stringify([...seen].slice(-150)));
    } catch {
      // A dismissed insight is a convenience preference. Pending money remains visible in Activity.
    }
  }, [pendingInsightKey]);
  const openPendingActivity = useCallback((charge?: PendingBankTransaction | null) => {
    router.push({
      pathname: "/(tabs)/transactions",
      params: charge ? {
        pendingId: charge.plaid_transaction_id,
        pendingAt: String(Date.now()),
      } : undefined,
    } as any);
  }, [router]);
  const dismissPendingFlo = useCallback(() => {
    setPendingFloCharge(null);
    void rememberPendingInsights(unplannedCheckingPending.map(charge => charge.plaid_transaction_id));
  }, [rememberPendingInsights, unplannedCheckingPending]);
  const reviewPendingFloCharge = useCallback(() => {
    const charge = pendingFloCharge;
    if (!charge) return;
    setPendingFloCharge(null);
    void rememberPendingInsights([charge.plaid_transaction_id]);
    openPendingActivity(charge);
  }, [openPendingActivity, pendingFloCharge, rememberPendingInsights]);
  useBackDismiss(Boolean(pendingFloCharge), dismissPendingFlo);
  const pendingInsightSignature = useMemo(
    () => unplannedCheckingPending.map(charge => charge.plaid_transaction_id).sort().join("|"),
    [unplannedCheckingPending],
  );
  useEffect(() => {
    const anotherModalIsOpen = flowmentumVisible
      || actionModalVisible
      || goalModalVisible
      || addBillVisible
      || flowScoreVisible
      || safeCushionVisible
      || categoryBudgetModalVisible
      || moveMoneyVisible
      || Boolean(selectedCategory);
    if (!isFocused || anotherModalIsOpen || pendingFloCharge || !pendingInsightKey || !pendingInsightSignature) return;

    const requestKey = `${pendingInsightKey}:${pendingInsightSignature}`;
    if (checkedPendingSignatureRef.current === requestKey) return;
    checkedPendingSignatureRef.current = requestKey;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    void AsyncStorage.getItem(pendingInsightKey).then(stored => {
      if (cancelled) return;
      let seenIds: string[] = [];
      try {
        const parsed = stored ? JSON.parse(stored) : [];
        seenIds = Array.isArray(parsed) ? parsed.filter(item => typeof item === "string") : [];
      } catch {
        seenIds = [];
      }
      const seen = new Set(seenIds);
      const unseenCharge = unplannedCheckingPending.find(charge => !seen.has(charge.plaid_transaction_id));
      if (!unseenCharge) return;
      timer = setTimeout(() => {
        if (!cancelled) setPendingFloCharge(unseenCharge);
      }, 1500);
    }).catch(() => undefined);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    actionModalVisible,
    addBillVisible,
    categoryBudgetModalVisible,
    flowScoreVisible,
    flowmentumVisible,
    goalModalVisible,
    isFocused,
    moveMoneyVisible,
    pendingFloCharge,
    pendingInsightKey,
    pendingInsightSignature,
    safeCushionVisible,
    selectedCategory,
    unplannedCheckingPending,
  ]);
  const openStabilityGuide = useCallback((sectionId: "overview" | "flow-score" = "overview") => {
    router.push({
      pathname: "/(tabs)/how-flowledger-works",
      params: buildFlowGuideRouteParams({
        section: sectionId,
        stage: algorithmSuite.stability.stage,
        stageLabel: algorithmSuite.stability.stageLabel,
        protectedDays: algorithmSuite.stability.protectedDays,
        protectedAmount: algorithmSuite.stability.protectedAmount,
        reserveTarget: algorithmSuite.stability.reserveTarget,
        backupTarget: algorithmSuite.stability.backupTarget,
        safeUntilPayday: algorithmSuite.stability.safeUntilPayday,
        nextPaycheckLabel: algorithmSuite.stability.nextPaycheckLabel,
        nextAction: algorithmSuite.stability.nextAction,
        nextMilestone: algorithmSuite.stability.nextMilestone,
        nextMilestoneAmount: algorithmSuite.stability.nextMilestoneAmount,
        lowestBalance: algorithmSuite.safeCushion.lowestBalance,
        safetyFloor: settings.safety_floor,
        confidence: forecastConfidence.label,
        flowScore: algorithmSuite.flowScore.score,
        flowScoreLabel: algorithmSuite.flowScore.label,
        flowScorePlanCoverage: algorithmSuite.flowScore.components.find(component => component.id === "planCoverage")?.earned ?? 0,
        flowScoreMustPay: algorithmSuite.flowScore.components.find(component => component.id === "requiredPayments")?.earned ?? 0,
        flowScoreBackup: algorithmSuite.flowScore.components.find(component => component.id === "backupProgress")?.earned ?? 0,
      }),
    } as any);
  }, [algorithmSuite.flowScore.components, algorithmSuite.flowScore.label, algorithmSuite.flowScore.score, algorithmSuite.safeCushion.lowestBalance, algorithmSuite.stability, forecastConfidence.label, router, settings.safety_floor]);
  const dashboardBillsLeft = formatDashboardCurrency(dashboardModel.paymentsDue.bills);
  const dashboardDebtLeft = formatDashboardCurrency(dashboardModel.paymentsDue.debt);
  const openBills = () => router.push({ pathname: "/(tabs)/bills", params: { view: "bills" } });
  const openDebt = () => router.push({ pathname: "/(tabs)/bills", params: { view: "debt" } });
  const [upcomingSelection, setUpcomingSelection] = useState<"bills" | "debt" | null>(null);
  const upcomingType = upcomingSelection ?? (dashboardSnapshot.upcoming[0]?.isDebt ? "debt" : "bills");
  const showUpcomingDebt = upcomingType === "debt";
  const upcomingItems = showUpcomingDebt ? dashboardSnapshot.upcomingDebt : dashboardSnapshot.upcomingBills;
  const upcomingActionLabel = showUpcomingDebt ? "View all debt" : "View all bills";
  const stackSnapshot = viewportWidth < 560;
  const dashboardSafeToSpend = Math.max(0, algorithmSuite.safeCushion.amount);
  const dashboardNextPaydayFull = algorithmSuite.stability.nextPaycheckLabel || "Not scheduled";
  const dashboardNextPayday = compactDateLabel(dashboardNextPaydayFull);
  const {
    planned: dashboardPlanned,
    remaining: dashboardPlanRemaining,
    noMoreIncomeExpected: dashboardNoMoreIncomeExpected,
    isShort: dashboardPlanIsShort,
    commitmentPercent: dashboardCommitmentPercent,
    progress: dashboardProgress,
  } = dashboardMonthlyPlan({
    plannedIncome: dashboardModel.monthlyIncome,
    incomeStillExpected: cashFlow.monthlyIncome,
    billsDue: cashFlow.totalBillsDue,
    bucketAllocations: cashFlow.goalAllocations,
  });
  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: c.background }]}
      contentContainerStyle={[
        styles.content,
        viewportWidth < 360 && styles.contentCompact,
        { paddingTop: dashboardTopPadding, paddingBottom: dashboardBottomPadding },
      ]}
      scrollEnabled
      bounces={false}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="never"
    >
      <PremiumBackdrop variant="purple" />
      <MobileBrandHeader />
      <View style={styles.dashboardHeader}>
        <View style={styles.greetingCopy}>
          <Text
            accessibilityRole="header"
            numberOfLines={2}
            adjustsFontSizeToFit
            style={[styles.greeting, { color: c.foreground, fontSize: viewportWidth < 360 ? 19 : 23 }]}
          >{firstName ? `${timeGreeting}, ${firstName}` : timeGreeting}</Text>
          <AppText style={[styles.subtitle, { color: c.mutedForeground }]}>{todayLabel}</AppText>
        </View>
        <View style={styles.dashboardHeaderActions}>
          <HouseholdSwitcher appearance="header" />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Customize dashboard"
            onPress={() => setCustomizerOpen(true)}
            style={({ pressed }) => [styles.settingsHeaderButton, { borderColor: c.border, backgroundColor: c.card, opacity: pressed ? 0.72 : 1 }]}
          >
            <Feather name="sliders" size={17} color={c.foreground} />
          </Pressable>
        </View>
      </View>
      <DataFreshnessLabel inset compact />
      {!dashboardPreferences.ready || dashboardLayout.hidden.includes("overview") ? (
        <View style={{ alignSelf: "flex-end" }}><MoneyPrivacyToggle label /></View>
      ) : null}


      {pendingFloCharge ? <Modal
        visible={Boolean(pendingFloCharge)}
        transparent
        animationType="fade"
        onRequestClose={dismissPendingFlo}
      >
        <View style={styles.pendingFloBackdrop}>
          <View style={[styles.pendingFloCard, { backgroundColor: c.card, borderColor: colors.brand.blue + "65" }]}>
            <View style={styles.pendingFloHandle} />
            <View style={styles.pendingFloHeader}>
              <View style={[styles.pendingFloAvatarWrap, { borderColor: c.primary + "55" }]}>
                <Image source={FLO_LOGO} style={styles.pendingFloAvatar} resizeMode="cover" />
              </View>
              <View style={{ flex: 1 }}>
                <AppText tone="label" style={[styles.pendingFloEyebrow, { color: c.primary }]}>Flo noticed this</AppText>
                <AppText tone="title" style={[styles.pendingFloTitle, { color: c.foreground }]}>A charge is pending</AppText>
              </View>
              <Pressable accessibilityLabel="Dismiss pending charge message" onPress={dismissPendingFlo} hitSlop={10}>
                <Feather name="x" size={21} color={c.mutedForeground} />
              </Pressable>
            </View>

            <AppText style={[styles.pendingFloMessage, { color: c.foreground }]}>
              {pendingFloCharge?.merchant_name || pendingFloCharge?.name || "This charge"} is pending for {formatDashboardCurrency(Math.abs(pendingFloCharge?.amount ?? 0))}. I don&apos;t see it in your plan yet.
            </AppText>
            {unplannedCheckingPending.length > 1 ? (
              <AppText style={[styles.pendingFloSecondary, { color: c.mutedForeground }]}>
                You also have {unplannedCheckingPending.length - 1} more unplanned pending charge{unplannedCheckingPending.length - 1 === 1 ? "" : "s"}.
              </AppText>
            ) : null}

            <View style={[styles.pendingFloBalanceBox, { backgroundColor: colors.brand.blue + "10", borderColor: colors.brand.blue + "30" }]}>
              <View>
                <AppText tone="label" style={[styles.pendingFloBalanceLabel, { color: c.mutedForeground }]}>Bank balance</AppText>
                <AppText tone="number" style={[styles.pendingFloBalanceValue, { color: c.foreground }]}>
                  {formatDashboardCurrency(dashboardCheckingBalance)}
                </AppText>
              </View>
              <Feather name="arrow-right" size={17} color={colors.brand.blue} />
              <View style={styles.pendingFloAvailableColumn}>
                <AppText tone="label" style={[styles.pendingFloBalanceLabel, { color: c.mutedForeground }]}>Available</AppText>
                <AppText tone="number" style={[styles.pendingFloBalanceValue, { color: c.success }]}>
                  {formatDashboardCurrency(pendingCheckingSummary?.availableBalance ?? dashboardCheckingBalance)}
                </AppText>
              </View>
            </View>

            <AppText style={[styles.pendingFloNote, { color: c.mutedForeground }]}>Pending amounts can change. FlowLedger will replace this preview when the final charge posts.</AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Plan this pending charge"
              onPress={reviewPendingFloCharge}
              style={({ pressed }) => [styles.pendingFloPrimaryButton, { backgroundColor: c.primary, opacity: pressed ? 0.8 : 1 }]}
            >
              <Feather name="calendar" size={17} color={c.primaryForeground} />
              <AppText tone="title" style={[styles.pendingFloPrimaryText, { color: c.primaryForeground }]}>Plan this charge</AppText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Wait until this pending charge posts"
              onPress={dismissPendingFlo}
              style={({ pressed }) => [styles.pendingFloSecondaryButton, { borderColor: c.border, opacity: pressed ? 0.72 : 1 }]}
            >
              <AppText tone="title" style={[styles.pendingFloSecondaryText, { color: c.foreground }]}>Wait until it posts</AppText>
            </Pressable>
          </View>
        </View>
      </Modal> : null}

      {flowmentumVisible ? <FlowmentumHandoffModal
        visible={flowmentumVisible}
        isAdminPreview={flowmentumAdminPreview}
        onDismiss={dismissFlowmentum}
        onExplore={exploreFlowmentum}
      /> : null}

      <MonthlyDebtCheckInModal onReview={openDebt} />

      {savingsAccountNameTarget ? <SavingsAccountNameModal
        account={savingsAccountNameTarget}
        onClose={() => setSavingsAccountNameTarget(null)}
        onSave={saveSavingsAccountName}
        onReset={resetSavingsAccountName}
      /> : null}

      {!customizerOpen ? <DashboardLayoutStatus {...dashboardPreferences} /> : null}
      <DashboardSections layout={dashboardLayout} ready={dashboardPreferences.ready} loading={dashboardPreferences.loading} onCustomize={() => setCustomizerOpen(true)} onReset={resetDashboardLayout} sections={{
setup: (!settings.onboarding_completed && (
        <View style={[styles.setupCard, { backgroundColor: c.card, borderColor: c.border }]}>
          <View style={styles.setupHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.setupTitle, { color: c.foreground }]}>Continue setup with Flo</Text>
              <Text style={[styles.setupDesc, { color: c.mutedForeground }]}>Flo will pick up where you left off. {setupReadiness.completeCount} of {setupReadiness.stages.length} stages complete</Text>
            </View>
          </View>
          {setupReadiness.stages.map(stageItem => (
            <View key={stageItem.id} style={styles.setupStep}>
              <Feather name={stageItem.complete ? "check-circle" : "circle"} size={15} color={stageItem.complete ? c.success : c.mutedForeground} />
              <Text style={[styles.setupStepText, { color: stageItem.complete ? c.mutedForeground : c.foreground }]}>{stageItem.label}</Text>
            </View>
          ))}
          <Pressable accessibilityRole="button" onPress={() => router.push("/setup" as any)} style={[styles.setupButton, { backgroundColor: c.primary }]}>
            <Text style={[styles.setupButtonText, { color: c.primaryForeground }]}>{setupReadiness.isComplete ? "Review and finish" : "Continue with Flo"}</Text>
          </Pressable>
        </View>
      )),
zero_based_budget: (isCommandWide && settings.zeroBasedBudgetEnabled && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open this month's zero-based budget"
          onPress={() => router.push({ pathname: "/(tabs)/category-budget", params: { budgetMonth: String(currentMonth), budgetYear: String(currentYear) } } as any)}
          style={({ pressed }) => [styles.zeroBudgetDashboardCard, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.84 : 1 }]}
        >
          <View style={styles.zeroBudgetDashboardHeader}>
            <View style={[styles.categoryPlanIcon, { backgroundColor: c.primary + "18" }]}>
              <Feather name="pie-chart" size={16} color={c.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.zeroBudgetDashboardTitle, { color: c.foreground }]}>Zero-Based Budget</Text>
              <Text style={[styles.zeroBudgetDashboardSub, { color: c.mutedForeground }]}>{MONTH_FULL[currentMonth]} · ${postedIncome.toFixed(2)} received so far</Text>
            </View>
            <View style={[styles.categoryPlanBadge, { backgroundColor: zeroBudgetLeftToAssign === 0 ? c.success + "18" : zeroBudgetLeftToAssign > 0 ? c.warning + "18" : c.destructive + "18" }]}>
              <Text style={[styles.categoryPlanBadgeText, { color: zeroBudgetLeftToAssign === 0 ? c.success : zeroBudgetLeftToAssign > 0 ? c.warning : c.destructive }]}>
                {zeroBudgetIncome <= 0 ? "Add income" : zeroBudgetLeftToAssign === 0 ? "Balanced" : zeroBudgetLeftToAssign > 0 ? "To assign" : "Overassigned"}
              </Text>
            </View>
          </View>
          <View style={styles.zeroBudgetDashboardStats}>
            <ZeroBudgetStat label="Income" value={zeroBudgetIncome} color={c.success} />
            <ZeroBudgetStat label="Assigned" value={zeroBudgetSummary.assigned} color={c.primary} />
            <ZeroBudgetStat label={zeroBudgetLeftToAssign < 0 ? "Over" : "Left"} value={Math.abs(zeroBudgetLeftToAssign)} color={zeroBudgetLeftToAssign === 0 ? c.success : zeroBudgetLeftToAssign > 0 ? c.warning : c.destructive} />
          </View>
          <View style={styles.zeroBudgetDashboardAction}>
            <Text style={[styles.categoryBudgetEditText, { color: c.primary }]}>{canEditHousehold ? "Assign or move money" : "View category assignments"}</Text>
            <Feather name="chevron-right" size={15} color={c.primary} />
          </View>
        </Pressable>
      )),
breathing_room: (<Pressable
        accessibilityRole="button"
        accessibilityLabel="Open the breathing room outlook"
        onPress={() => {
          setYearNegSchedule([]);
          setNegCalendarVisible(true);
        }}
        style={({ pressed }) => [styles.negWarning, { backgroundColor: c.primary + "18", borderRadius: colors.radius, opacity: pressed ? 0.8 : 1 }]}
      >
        <Feather name={firstYearNegEntry ? "trending-up" : "calendar"} size={15} color={c.primary} />
        <Text style={[styles.negWarningText, { color: c.primary }]}>
          {!outlookReady
            ? `Review your ${settings.forecast_horizon_months}-month breathing room outlook — tap to calculate`
            : firstYearNegEntry
              ? <>
                  Build more breathing room by{" "}
                  <Text style={{ fontFamily: "Inter_700Bold" }}>
                    {formatMonthDay(firstYearNegEntry.month, firstYearNegEntry.year, firstYearNegEntry.firstNegDay)}
                  </Text>
                  {" "}— tap to see full outlook
                </>
              : `No below-zero day found in your ${settings.forecast_horizon_months}-month outlook — tap to review`}
        </Text>
        <Feather name="chevron-right" size={14} color={c.primary} />
      </Pressable>),
overview: (<View style={styles.overview}>
        <LakeBalanceCard
          checking={formatDashboardCurrency(dashboardCheckingBalance)}
          savings={formatDashboardCurrency(savingsAccountBalance)}
          savingsCount={savingsAccounts.length}
          safe={inlineSnapshot ? formatDashboardCurrency(dashboardSafeToSpend) : null}
          bills={inlineSnapshot ? dashboardBillsLeft : null}
          debt={inlineSnapshot ? dashboardDebtLeft : null}
          payday={inlineSnapshot ? dashboardNextPayday : null}
          onBills={openBills}
          onDebt={openDebt}
          onSafe={() => setSafeCushionVisible(true)}
          onPayday={() => router.push({ pathname: "/(tabs)/more", params: { section: "money" } })}
          savingsOpen={flipped}
          onSwitch={doFlip}
        />
        <View style={styles.referenceCommandHeroFlipShell}>
          <Animated.View
            pointerEvents={flipped ? "none" : "auto"}
            accessibilityElementsHidden={flipped}
            importantForAccessibility={flipped ? "no-hide-descendants" : "auto"}
            aria-hidden={flipped}
            {...(Platform.OS === "web" ? { inert: flipped } : {})}
            style={[
              styles.referenceCommandHero,
              isCommandWide ? styles.referenceHeroFrontWide : styles.referenceHeroFaceCompact,
              styles.referenceCommandHeroFlipFace,
              { backgroundColor: heroSurface },
              Platform.OS === "web"
                ? { opacity: flipped ? 0 : 1 }
                : { transform: [{ perspective: 1000 }, { rotateY: frontRotate }] },
            ]}
          >
            {pendingCheckingSummary && pendingCheckingSummary.pendingCount > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${pendingCheckingSummary.pendingCount} pending bank transaction${pendingCheckingSummary.pendingCount === 1 ? "" : "s"}. ${formatDashboardCurrency(pendingCheckingSummary.availableBalance)} available after pending activity.`}
                onPress={() => openPendingActivity(unplannedCheckingPending[0] ?? checkingPendingTransactions[0])}
                style={({ pressed }) => [styles.pendingBalanceStrip, { backgroundColor: c.warning + "12", borderColor: c.warning + "38", opacity: pressed ? 0.76 : 1 }]}
              >
                <Feather name="clock" size={12} color={c.warning} />
                <AppText style={[styles.pendingBalancePrimary, { color: c.warning }]} >
                  {pendingCheckingSummary.pendingOutflow > 0
                    ? `−${formatDashboardCurrency(pendingCheckingSummary.pendingOutflow)} pending`
                    : `+${formatDashboardCurrency(pendingCheckingSummary.pendingInflow)} pending`}
                </AppText>
                <View style={[styles.pendingBalanceDot, { backgroundColor: c.mutedForeground }]} />
                <AppText style={[styles.pendingBalanceAvailable, { color: c.foreground }]} >
                  {formatDashboardCurrency(pendingCheckingSummary.availableBalance)} available
                </AppText>
              </Pressable>
            ) : null}
            <BalanceForecast compact />
            <Pressable
              nativeID="guided-tour-index"
              accessibilityRole="button"
              accessibilityLabel={`View Flow Score details. ${algorithmSuite.flowScore.score}, ${algorithmSuite.flowScore.label}.`}
              onPress={() => setFlowScoreVisible(true)}
              style={({ pressed }) => [
                styles.referenceScorePanel,
                { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.78 : 1 },
              ]}
            >
              <FlowScoreGauge score={algorithmSuite.flowScore.score} />
              <View style={styles.rowCopy}>
                <AppText style={[styles.rowName, { color: c.foreground }]}>Flow Score · {algorithmSuite.flowScore.label}</AppText>
                <AppText style={[styles.subtitle, { color: algorithmSuite.stability.safeUntilPayday === false ? c.warning : c.mutedForeground }]}>
                  {algorithmSuite.stability.safeUntilPayday === true
                    ? `Safe through ${compactDateLabel(algorithmSuite.stability.nextPaycheckLabel || "next payday")}`
                    : algorithmSuite.stability.safeUntilPayday === false
                    ? "Review your plan before payday"
                    : "Add an income date to finish your plan"}
                </AppText>
              </View>
              <Feather name="chevron-right" size={17} color={c.mutedForeground} />
            </Pressable>
          </Animated.View>

          <Animated.View
            pointerEvents={flipped ? "auto" : "none"}
            accessibilityElementsHidden={!flipped}
            importantForAccessibility={!flipped ? "no-hide-descendants" : "auto"}
            aria-hidden={!flipped}
            {...(Platform.OS === "web" ? { inert: !flipped } : {})}
            style={[
              styles.referenceCommandHero,
              styles.referenceSavingsFace,
              styles.referenceCommandHeroFlipFace,
              { backgroundColor: heroSurface },
              Platform.OS === "web"
                ? { opacity: flipped ? 1 : 0 }
                : { transform: [{ perspective: 1000 }, { rotateY: backRotate }] },
            ]}
          >
            <ScrollView style={styles.referenceSavingsScroll} nestedScrollEnabled>
            <View style={[styles.savingsPanel, { backgroundColor: c.card, borderColor: c.border }]}>
            <View style={styles.referenceGoalsHeader}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Goals and buckets, ${currentGoals.length} ${currentGoals.length === 1 ? "item" : "items"}`}
                accessibilityState={{ expanded: savingsBucketsExpanded }}
                aria-expanded={savingsBucketsExpanded}
                onPress={() => setSavingsBucketsExpanded(expanded => !expanded)}
                style={styles.referenceGoalsToggle}
              >
                <AppText tone="title" style={[styles.referenceGoalsTitle, { color: c.foreground }]}>Goals & buckets ({currentGoals.length})</AppText>
                <Feather name={savingsBucketsExpanded ? "chevron-up" : "chevron-down"} size={16} color={c.foreground} />
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => { setEditGoal(null); setGoalModalVisible(true); }} accessibilityLabel="Add goal" style={[styles.referenceGoalAddButton, { backgroundColor: c.primary }]}>
                <Feather name="plus" size={17} color={c.primaryForeground} />
              </Pressable>
            </View>
            {savingsBucketsExpanded ? <>
            {currentGoals.length > 0 && bucketPersonalization.unavailableReason ? <AppText style={{ color: c.foreground, fontSize: 12 }}>{bucketPersonalization.unavailableReason}</AppText> : null}
            {currentGoals.length > 0 ? (
              <View style={styles.referenceGoalsList}>
                {currentGoals.map(goal => {
                  const bucket = goal.goal_type === "planned_expense" ? spendingBucketSummary(goal) : null;
                  const percent = goal.target_amount > 0 ? Math.min(100, Math.max(0, (goal.current_amount / goal.target_amount) * 100)) : 0;
                  return (
                    <Pressable
                      key={goal.id}
                      onPress={() => { setEditGoal(goal); setGoalModalVisible(true); }}
                      accessibilityLabel={`Edit ${goal.name} ${bucket ? "spending bucket" : "savings goal"}`}
                      style={({ pressed }) => [styles.referenceGoalItem, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.72 : 1 }]}
                    >
                      <View style={styles.referenceGoalTopRow}>
                        <Pressable accessibilityRole="button" accessibilityLabel={`Personalize ${goal.name}`} accessibilityHint={bucketPersonalization.unavailableReason ?? undefined} disabled={!bucketPersonalization.available} style={{ opacity: bucketPersonalization.available ? 1 : 0.5 }} onPress={event => { event.stopPropagation(); bucketPersonalization.open(goal.id); }}><BucketThumbnail goalId={goal.id} name={goal.name} size={28} /></Pressable>
                        <AppText style={[styles.referenceGoalName, { color: c.foreground }]} numberOfLines={1}>{goal.name}</AppText>
                        <AppText    style={[styles.referenceGoalAmounts, { color: c.mutedForeground }]}>{bucket ? `${formatDashboardCurrency(bucket.remaining)} left` : `${formatDashboardCurrency(goal.current_amount)} / ${formatDashboardCurrency(goal.target_amount)}`}</AppText>
                      </View>
                      <AppText style={{ color: c.mutedForeground, fontSize: 11 }}>{bucket ? `${formatDashboardCurrency(bucket.planned)} planned · ${formatDashboardCurrency(bucket.spent)} spent` : goal.target_amount > 0 ? `${Math.round(percent)}% funded` : "No savings target set"}</AppText>
                      <View style={[styles.referenceGoalTrack, { backgroundColor: c.muted }]}>
                        <View style={[styles.referenceGoalFill, { backgroundColor: c.primary, width: `${percent}%` as any }]} />
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <Pressable onPress={() => { setEditGoal(null); setGoalModalVisible(true); }} style={[styles.referenceGoalsEmpty, { backgroundColor: c.secondary, borderColor: c.border }]}>
                <Feather name="target" size={17} color={c.secondaryForeground} />
                <AppText style={[styles.referenceGoalsEmptyText, { color: c.foreground }]}>No goals yet.</AppText>
              </Pressable>
            )}
            </> : null}
            </View>
            <View style={[styles.savingsPanel, { backgroundColor: c.card, borderColor: c.border }]}>
              <AppText style={[styles.panelTitle, { color: c.foreground }]}>Savings accounts</AppText>
            <View style={styles.referenceSavingsList}>
              {savingsAccounts.length > 0 ? savingsAccounts.map((account) => (
                <View
                  key={account.id}
                  style={[styles.referenceSavingsItem, { backgroundColor: c.card, borderColor: c.border }]}
                >
                  <View style={styles.referenceSavingsIdentity}>
                    <AppText style={[styles.referenceSavingsName, { color: c.foreground }]} numberOfLines={1}>
                      {account.name}
                    </AppText>
                    {account.mask ? (
                      <AppText style={[styles.referenceSavingsMask, { color: c.mutedForeground }]}>•••• {account.mask}</AppText>
                    ) : null}
                  </View>
                  <View style={styles.referenceSavingsValue}>
                    <AppText tone="number"    style={[styles.referenceSavingsBalance, { color: c.foreground }]}>
                      {formatDashboardCurrency(account.balance)}
                    </AppText>
                    {canEditHousehold ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Name ${account.name} savings account`}
                        hitSlop={8}
                        onPress={() => setSavingsAccountNameTarget(account)}
                        style={({ pressed }) => [styles.referenceSavingsEdit, { backgroundColor: c.secondary, borderColor: c.border, opacity: pressed ? 0.68 : 1 }]}
                      >
                        <Feather name="edit-2" size={12} color={c.secondaryForeground} />
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              )) : (
                <View style={[styles.referenceSavingsEmpty, { backgroundColor: c.card, borderColor: c.border }]}>
                  <AppText style={[styles.referenceSavingsEmptyText, { color: c.foreground }]}>No savings accounts added.</AppText>
                </View>
              )}
            </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ask Flo about your plan"
              onPress={openFlo}
              style={({ pressed }) => [styles.floLink, { backgroundColor: c.secondary, opacity: pressed ? 0.76 : 1 }]}
            >
              <Feather name="message-circle" color={c.secondaryForeground} size={20} />
              <View style={styles.rowCopy}>
                <AppText style={[styles.rowName, { color: c.secondaryForeground }]}>Ask Flo</AppText>
                <AppText style={[styles.subtitle, { color: c.secondaryForeground }]}>Get help understanding your plan</AppText>
              </View>
              <Feather name="arrow-right" size={18} color={c.secondaryForeground} />
            </Pressable>
            </ScrollView>
          </Animated.View>
        </View>
        {!dashboardLayout.hidden.includes("upcoming_payments") && (dashboardSnapshot.upcomingBills.length || dashboardSnapshot.upcomingDebt.length) ? (
          <View style={[styles.upcomingPanel, { backgroundColor: c.card, borderColor: c.border }]}>
            <View style={styles.upcomingHeader}>
              <AppText accessibilityRole="header" style={[styles.panelTitle, { color: c.foreground }]}>Upcoming</AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={upcomingActionLabel}
                onPress={showUpcomingDebt ? openDebt : openBills}
                style={styles.allBills}
              >
                <AppText style={{ color: c.primary, fontSize: 13, fontWeight: "600" }}>{upcomingActionLabel}</AppText>
                <Feather name="arrow-right" color={c.primary} size={15} />
              </Pressable>
            </View>
            <View style={[styles.upcomingSwitch, { backgroundColor: c.muted }]}>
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
                    style={({ pressed }) => [
                      styles.upcomingTab,
                      { backgroundColor: selected ? c.primary : "transparent", opacity: pressed ? 0.76 : 1 },
                    ]}
                  >
                    <AppText style={{ color: selected ? c.primaryForeground : c.mutedForeground, fontSize: 14, fontWeight: "600" }}>
                      {type === "debt" ? "Debt" : "Bills"}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
            {upcomingItems.length ? upcomingItems.map((payment, index) => {
              const date = new Date(payment.year, payment.month, payment.day, 12);
              const openDate = `${payment.year}-${String(payment.month + 1).padStart(2, "0")}-${String(payment.day).padStart(2, "0")}`;
              const label = openDate === dashboardModel.todayIso ? "Today" : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
              const amount = formatDashboardCurrency(payment.amount);
              return (
                <Pressable
                  key={payment.key}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${payment.name} in Forecast, ${label}, ${amount}${payment.pending ? ", pending at bank" : ""}`}
                  onPress={() => router.push({ pathname: "/(tabs)/monthly", params: { openDate, openDateAt: String(Date.now()) } })}
                  style={({ pressed }) => [styles.upcomingRow, { borderTopWidth: index ? 1 : 0, borderTopColor: c.border, opacity: pressed ? 0.75 : 1 }]}
                >
                  <View style={[styles.paymentIcon, { backgroundColor: payment.isDebt ? c.secondary : c.warning + "15" }]}>
                    <Feather name={payment.isDebt ? "credit-card" : "file-text"} size={18} color={payment.isDebt ? c.secondaryForeground : c.warning} />
                  </View>
                  <View style={styles.rowCopy}>
                    <AppText style={[styles.rowName, { color: c.foreground }]} numberOfLines={1}>{payment.name}</AppText>
                    <AppText style={[styles.subtitle, { color: c.mutedForeground }]}>{label}{payment.pending ? " · Pending at bank" : ""}</AppText>
                  </View>
                  <AppText style={[styles.amount, { color: c.foreground }]}>{`−${amount}`}</AppText>
                </Pressable>
              );
            }) : (
              <AppText style={[styles.subtitle, { color: c.mutedForeground, paddingVertical: 16 }]}>
                {showUpcomingDebt ? "No upcoming debt payments in this period." : "No upcoming bills in this period."}
              </AppText>
            )}
          </View>
        ) : null}
      </View>),
accounts: (<AccountBalancesCard
  collapsed={dashboardLayout.accountsCollapsed}
  collapseDisabled={dashboardPreferences.loading || !dashboardPreferences.ready}
  onCollapsedChange={() => updateDashboardLayout(current => setDashboardAccountsCollapsed(current, !current.accountsCollapsed))}
/>),
snapshot: (!inlineSnapshot && (
        <View style={[styles.dashboardSnapshotCard, { backgroundColor: c.card, borderColor: c.border, flexDirection: stackSnapshot ? "column" : "row" }]}>
          <View style={[styles.dashboardSnapshotPair, !stackSnapshot && { flex: 1 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open bills. ${dashboardBillsLeft} left this month.`}
              onPress={openBills}
              style={styles.dashboardSnapshotItem}
            >
              <View style={[styles.dashboardSnapshotIcon, { backgroundColor: c.primary + "16" }]}>
                <Feather name="file-text" size={18} color={c.primary} />
              </View>
              <AppText style={[styles.dashboardSnapshotLabel, { color: c.mutedForeground }]}>Bills left</AppText>
              <DashboardFittedAmount value={dashboardBillsLeft} maxFontSize={18} style={[styles.dashboardSnapshotValue, { color: c.foreground }]} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open debt. ${dashboardDebtLeft} in payments left this month.`}
              onPress={openDebt}
              style={[styles.dashboardSnapshotItem, styles.dashboardSnapshotItemBorder, { borderColor: c.border }]}
            >
              <View style={[styles.dashboardSnapshotIcon, { backgroundColor: c.primary + "16" }]}>
                <Feather name="credit-card" size={18} color={c.primary} />
              </View>
              <AppText style={[styles.dashboardSnapshotLabel, { color: c.mutedForeground }]}>Debt payments</AppText>
              <DashboardFittedAmount value={dashboardDebtLeft} maxFontSize={18} style={[styles.dashboardSnapshotValue, { color: c.foreground }]} />
            </Pressable>
          </View>
          <View style={[
            styles.dashboardSnapshotPair,
            { borderColor: c.border },
            stackSnapshot ? { borderTopWidth: 1 } : { flex: 1, borderLeftWidth: 1 },
          ]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`See safe-to-spend details. ${formatDashboardCurrency(dashboardSafeToSpend)} safe to spend.`}
              onPress={() => setSafeCushionVisible(true)}
              style={styles.dashboardSnapshotItem}
            >
              <View style={[styles.dashboardSnapshotIcon, { backgroundColor: c.success + "16" }]}>
                <Feather name="shield" size={18} color={c.success} />
              </View>
              <AppText style={[styles.dashboardSnapshotLabel, { color: c.mutedForeground }]}>Safe to spend</AppText>
              <DashboardFittedAmount value={formatDashboardCurrency(dashboardSafeToSpend)} maxFontSize={18} style={[styles.dashboardSnapshotValue, { color: c.success }]} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open income plan. Next payday ${dashboardNextPaydayFull}.`}
              onPress={() => router.push({ pathname: "/(tabs)/more", params: { section: "money" } } as any)}
              style={[styles.dashboardSnapshotItem, styles.dashboardSnapshotItemBorder, { borderColor: c.border }]}
            >
              <View style={[styles.dashboardSnapshotIcon, { backgroundColor: c.warning + "16" }]}>
                <Feather name="calendar" size={18} color={c.warning} />
              </View>
              <AppText style={[styles.dashboardSnapshotLabel, { color: c.mutedForeground }]}>Next payday</AppText>
              <AppText tone="number"    style={[styles.dashboardSnapshotValue, { color: c.foreground }]}>{dashboardNextPayday}</AppText>
            </Pressable>
          </View>
        </View>
      )),
today_decisions: (<DashboardUtilityWidgets layout={dashboardLayout} widgetId="today_decisions" decisions={todayDecisions} reviewCount={reviewCenterCount} compact onNavigate={(pathname, params) => router.push({ pathname: pathname as any, params } as any)} />),
review_center: (<DashboardUtilityWidgets layout={dashboardLayout} widgetId="review_center" decisions={todayDecisions} reviewCount={reviewCenterCount} compact onNavigate={(pathname, params) => router.push({ pathname: pathname as any, params } as any)} />),
reports_insights: (<DashboardUtilityWidgets layout={dashboardLayout} widgetId="reports_insights" decisions={todayDecisions} reviewCount={reviewCenterCount} compact onNavigate={(pathname, params) => router.push({ pathname: pathname as any, params } as any)} />),
monthly_plan: (<Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open monthly plan. ${formatDashboardCurrency(dashboardModel.monthlyIncome)} planned income, ${formatDashboardCurrency(cashFlow.monthlyIncome)} income still expected, ${formatDashboardCurrency(dashboardPlanned)} remaining bills, debt and buckets. ${dashboardModel.monthlyIncome <= 0 ? "No income is planned yet." : dashboardNoMoreIncomeExpected ? "No more income expected." : `${formatDashboardCurrency(Math.abs(dashboardPlanRemaining))} ${dashboardPlanIsShort ? "short against income still expected" : "left after remaining bills, debt and buckets"}.`}`}
        onPress={() => router.push("/(tabs)/monthly" as any)}
        style={({ pressed }) => [styles.dashboardProgressCard, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.78 : 1 }]}
      >
        <View style={styles.dashboardProgressHeader}>
          <View style={styles.dashboardProgressHeaderCopy}>
            <AppText tone="title" style={[styles.dashboardProgressTitle, { color: c.foreground }]}>This month&apos;s plan</AppText>
            <AppText style={[styles.dashboardProgressCopy, { color: c.mutedForeground }]}>Income still expected minus remaining bills, debt and buckets</AppText>
          </View>
          <Feather name="arrow-up-right" size={18} color={c.primary} />
        </View>

        <View style={styles.dashboardPlanOutcome}>
          <AppText
            tone="number"
            numberOfLines={dashboardNoMoreIncomeExpected ? 2 : 1}
            adjustsFontSizeToFit
            minimumFontScale={0.72}
            style={[styles.dashboardPlanOutcomeValue, { color: dashboardNoMoreIncomeExpected ? c.foreground : dashboardModel.monthlyIncome <= 0 || dashboardPlanIsShort ? c.warning : c.success }]}
          >
            {dashboardModel.monthlyIncome <= 0 ? "No income planned" : dashboardNoMoreIncomeExpected ? "No more income expected" : formatDashboardCurrency(Math.abs(dashboardPlanRemaining))}
          </AppText>
          <AppText style={[styles.dashboardPlanOutcomeLabel, { color: c.mutedForeground }]}>
            {dashboardModel.monthlyIncome <= 0
              ? "Add expected income to complete the plan"
              : dashboardNoMoreIncomeExpected
                ? `${formatDashboardCurrency(dashboardPlanned)} remains committed to bills, debt and buckets`
                : dashboardPlanIsShort
                  ? "more is committed than income still expected"
                  : "left after remaining bills, debt and buckets"}
          </AppText>
        </View>

        {cashFlow.monthlyIncome > 0 ? (
          <>
            <View style={[styles.dashboardProgressTrack, { backgroundColor: c.muted }]}>
              <View style={[styles.dashboardProgressFill, { width: `${dashboardProgress * 100}%` as any, backgroundColor: dashboardPlanIsShort ? c.warning : "#38bdf8" }]} />
            </View>
            <AppText style={[styles.dashboardCommitmentLabel, { color: dashboardPlanIsShort ? c.warning : c.mutedForeground }]}>
              {dashboardCommitmentPercent}% of income still expected committed
            </AppText>
          </>
        ) : null}

        <View style={[styles.dashboardPlanBreakdown, { borderTopColor: c.border }]}>
          <View style={styles.dashboardPlanBreakdownRow}>
            <View style={styles.dashboardPlanBreakdownLabelWrap}>
              <View style={[styles.dashboardProgressDot, { backgroundColor: "#4f86ff" }]} />
              <AppText style={[styles.dashboardProgressLabel, { color: c.mutedForeground }]}>Planned income</AppText>
            </View>
            <AppText tone="number" style={[styles.dashboardPlanBreakdownValue, { color: c.foreground }]}>
              {formatDashboardCurrency(dashboardModel.monthlyIncome)}
            </AppText>
          </View>
          <View style={styles.dashboardPlanBreakdownRow}>
            <View style={styles.dashboardPlanBreakdownLabelWrap}>
              <View style={[styles.dashboardProgressDot, { backgroundColor: "#38bdf8" }]} />
              <AppText style={[styles.dashboardProgressLabel, { color: c.mutedForeground }]}>Income still expected</AppText>
            </View>
            <AppText tone="number" style={[styles.dashboardPlanBreakdownValue, { color: c.foreground }]}>
              {formatDashboardCurrency(cashFlow.monthlyIncome)}
            </AppText>
          </View>
          <View style={styles.dashboardPlanBreakdownRow}>
            <View style={styles.dashboardPlanBreakdownLabelWrap}>
              <View style={[styles.dashboardProgressDot, { backgroundColor: c.primary }]} />
              <AppText style={[styles.dashboardProgressLabel, { color: c.mutedForeground }]}>Remaining bills, debt and buckets</AppText>
            </View>
            <AppText tone="number" style={[styles.dashboardPlanBreakdownValue, { color: c.foreground }]}>
              {formatDashboardCurrency(dashboardPlanned)}
            </AppText>
          </View>
        </View>
      </Pressable>),
buckets: (<Pressable
        accessibilityRole="button"
        accessibilityLabel="Open spending buckets"
        onPress={() => router.push(SPENDING_BUCKETS_ROUTE)}
        style={({ pressed }) => [styles.dashboardBucketsShortcut, { borderColor: c.border, backgroundColor: c.card, opacity: pressed ? 0.78 : 1 }]}
      >
        <Feather name="shopping-bag" size={19} color={c.primary} />
        <AppText style={{ color: c.foreground, fontFamily: "Inter_700Bold", fontSize: 15, flex: 1 }}>Buckets</AppText>
        <AppText style={{ color: c.mutedForeground, fontSize: 12 }}>View all</AppText>
        <Feather name="chevron-right" size={17} color={c.primary} />
      </Pressable>),
stability_path: (<StabilityPathCard
        progress={algorithmSuite.stability}
        balanceAvailable={dashboardModel.bankCurrentCheckingBalance !== null}
        onViewGuide={() => openStabilityGuide()}
      />),
debt_planner: (<Pressable accessibilityRole="button" accessibilityLabel="Open Debt Payoff Planner" onPress={() => router.push("/snowball-plan" as any)} style={({ pressed }) => [styles.dashboardProgressCard, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.78 : 1 }]}>
  <View style={styles.dashboardProgressHeader}><View style={styles.dashboardProgressHeaderCopy}><AppText tone="title" style={[styles.dashboardProgressTitle, { color: c.foreground }]}>Debt Payoff Planner</AppText><AppText style={[styles.dashboardProgressCopy, { color: c.mutedForeground }]}>Your payoff order and upcoming debt payments</AppText></View><Feather name="trending-down" size={22} color={c.primary} /></View>
  {dashboardSnapshot.upcomingDebt.slice(0, 2).map(payment => <View key={payment.key} style={styles.dashboardPlanBreakdownRow}><AppText style={{ color: c.mutedForeground, flex: 1 }}>{payment.name}</AppText><AppText tone="number" style={{ color: c.foreground, fontFamily: "Inter_700Bold" }}>{formatDashboardCurrency(payment.amount)}</AppText></View>)}
  <AppText style={{ color: c.primary, fontFamily: "Inter_700Bold", marginTop: 8 }}>Open planner →</AppText>
</Pressable>),
quick_actions: (<DashboardFavoriteActions layout={dashboardLayout} canEdit={canEditHousehold} onCustomize={() => setCustomizerOpen(true)} onNavigate={(pathname, params) => router.push({ pathname: pathname as any, params } as any)} />),
}} />

      {customizerOpen ? <DashboardCustomizer
        visible={customizerOpen}
        layout={dashboardLayout}
        availableWidgetIds={MOBILE_DASHBOARD_WIDGET_IDS}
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



      {flowScoreVisible ? <Modal
        visible={flowScoreVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setFlowScoreVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setFlowScoreVisible(false)}>
          <Pressable {...flowScoreSwipeResponder.panHandlers} style={[styles.actionSheet, { backgroundColor: c.card }]} onPress={() => {}}>
            <View style={[styles.sheetHandle, { backgroundColor: c.muted }]} />
            <Text style={[styles.swipeDismissHint, { color: c.mutedForeground }]}>Swipe down to close</Text>
            <View style={styles.flowScoreSheetHeader}>
              <View style={styles.algoScoreRing}>
                <Text style={styles.algoScoreValue}>{algorithmSuite.flowScore.score}</Text>
                <Text style={styles.algoScoreLabel}>FLOW</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.sheetTitle, { color: c.foreground }]}>{algorithmSuite.flowScore.score} - {algorithmSuite.flowScore.label}</Text>
                <Text style={[styles.sheetSub, { color: c.mutedForeground }]}>{algorithmSuite.flowScore.topReason}</Text>
              </View>
            </View>

            <View style={styles.flowScoreColumns}>
              <View style={[styles.flowScoreColumn, { backgroundColor: c.muted }]}>
                <Text style={[styles.flowScoreColumnTitle, { color: c.success }]}>Your progress</Text>
                {(algorithmSuite.flowScore.positiveFactors.length ? algorithmSuite.flowScore.positiveFactors : ["Your plan has enough data to create a Flow Score."]).slice(0, 3).map(item => (
                  <Text key={item} style={[styles.flowScoreFactor, { color: c.foreground }]}>- {item}</Text>
                ))}
              </View>
              <View style={[styles.flowScoreColumn, { backgroundColor: c.muted }]}>
                <Text style={[styles.flowScoreColumnTitle, { color: c.primary }]}>Next opportunities</Text>
                {(algorithmSuite.flowScore.negativeFactors.length ? algorithmSuite.flowScore.negativeFactors : ["Your plan is ready for the next step."]).slice(0, 3).map(item => (
                  <Text key={item} style={[styles.flowScoreFactor, { color: c.foreground }]}>- {item}</Text>
                ))}
              </View>
            </View>

            <View style={[styles.flowScoreNextMove, { backgroundColor: c.primary + "18", borderColor: c.primary + "35" }]}>
              <Text style={[styles.flowScoreColumnTitle, { color: c.primary }]}>Best next move</Text>
              <Text style={[styles.flowScoreFactor, { color: c.foreground }]}>{algorithmSuite.flowScore.topAction}</Text>
            </View>

            <View style={styles.flowScoreBreakdown}>
              {algorithmSuite.flowScore.breakdownItems.slice(0, 5).map(item => (
                <View key={item.label} style={[styles.flowScoreBreakdownRow, { borderTopColor: c.border }]}>
                  <Text style={[styles.flowScoreBreakdownLabel, { color: c.mutedForeground }]}>{item.label}</Text>
                  <Text style={[styles.flowScoreBreakdownValue, { color: algoToneColor(item.tone === "watch" ? "watch" : item.tone === "risk" ? "risk" : item.tone === "safe" ? "safe" : "info") }]}>{item.value}</Text>
                </View>
              ))}
            </View>

            <View style={[styles.flowScoreNextMove, { backgroundColor: c.muted, borderColor: c.border }]}>
              <Text style={[styles.flowScoreColumnTitle, { color: c.foreground }]}>Forecast confidence - not scored</Text>
              <Text style={[styles.flowScoreFactor, { color: c.mutedForeground }]}>{forecastConfidence.label}. Confidence reflects how current the plan inputs are and never changes the score.</Text>
            </View>

            <Pressable
              onPress={() => {
                setFlowScoreVisible(false);
                openStabilityGuide("flow-score");
              }}
              accessibilityRole="button"
              accessibilityLabel="See how the Flow Score works"
              style={({ pressed }) => [styles.flowScoreFloButton, { backgroundColor: c.primary, opacity: pressed ? 0.82 : 1 }]}
            >
              <Feather name="info" size={16} color={c.primaryForeground} />
              <Text style={[styles.flowScoreFloText, { color: c.primaryForeground }]}>See how the score works</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal> : null}

      {safeCushionVisible ? <Modal
        visible={safeCushionVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setSafeCushionVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setSafeCushionVisible(false)}>
          <Pressable style={[styles.actionSheet, { backgroundColor: c.card }]} onPress={() => {}}>
            <View style={[styles.sheetHandle, { backgroundColor: c.muted }]} />
            <Text style={[styles.sheetTitle, { color: c.foreground }]}>Breathing Room</Text>
            <Text style={[styles.sheetSub, { color: c.mutedForeground }]}>
              The calm number: what is still safe after your plan protects the floor.
            </Text>

            <View style={[
              styles.safeCushionHero,
              {
                backgroundColor: algoToneColor(algorithmSuite.safeCushion.status) + "16",
                borderColor: algoToneColor(algorithmSuite.safeCushion.status) + "38",
              },
            ]}>
              <View>
                <Text style={[styles.flowScoreColumnTitle, { color: algoToneColor(algorithmSuite.safeCushion.status) }]}>
                  {algorithmSuite.safeCushion.label}
                </Text>
                <Text style={[styles.safeCushionHeroAmount, { color: c.foreground }]}>
                  ${algorithmSuite.safeCushion.amount.toFixed(0)}
                </Text>
              </View>
              <Text style={[styles.safeCushionHeroCopy, { color: c.mutedForeground }]}>
                {algorithmSuite.safeCushion.topReason}
              </Text>
            </View>

            <View style={styles.flowScoreBreakdown}>
              {algorithmSuite.safeCushion.breakdownItems.map(item => (
                <View key={item.label} style={[styles.flowScoreBreakdownRow, { borderTopColor: c.border }]}>
                  <Text style={[styles.flowScoreBreakdownLabel, { color: c.mutedForeground }]}>{item.label}</Text>
                  <Text style={[styles.flowScoreBreakdownValue, { color: algoToneColor(item.tone === "watch" ? "watch" : item.tone === "risk" ? "risk" : item.tone === "safe" ? "safe" : "info") }]}>{item.value}</Text>
                </View>
              ))}
            </View>

            <View style={[styles.flowScoreNextMove, { backgroundColor: c.primary + "18", borderColor: c.primary + "35" }]}>
              <Text style={[styles.flowScoreColumnTitle, { color: c.primary }]}>What this means</Text>
              <Text style={[styles.flowScoreFactor, { color: c.foreground }]}>{algorithmSuite.safeCushion.reservedLabel}</Text>
              <Text style={[styles.flowScoreFactor, { color: c.foreground, marginTop: 6 }]}>{algorithmSuite.safeCushion.topAction}</Text>
              <Text style={[styles.flowScoreFactor, { color: c.mutedForeground, marginTop: 6 }]}>{algorithmSuite.safeCushion.calendarHint}</Text>
            </View>

            <Pressable
              onPress={() => {
                setSafeCushionVisible(false);
                openFloWithPrompt("What is my breathing room, how was it calculated, and what can I safely do with it?");
              }}
              style={({ pressed }) => [styles.flowScoreFloButton, { backgroundColor: c.primary, opacity: pressed ? 0.82 : 1 }]}
            >
              <Feather name="message-circle" size={16} color={c.primaryForeground} />
              <Text style={[styles.flowScoreFloText, { color: c.primaryForeground }]}>Ask Flo about this</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal> : null}

      {actionModalVisible ? <Modal
        visible={actionModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setActionModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setActionModalVisible(false)}>
          <Pressable style={[styles.actionSheet, { backgroundColor: c.card }]} onPress={() => {}}>
            <View style={[styles.sheetHandle, { backgroundColor: c.muted }]} />
            <Text style={[styles.sheetTitle, { color: c.foreground }]}>What can I do?</Text>
            <Text style={[styles.sheetSub, { color: c.mutedForeground }]}>
              You have{" "}
              <Text style={{ color: cashFlow.remaining >= 0 ? c.success : c.destructive, fontFamily: "Inter_700Bold" }}>
                ${Math.abs(cashFlow.remaining).toFixed(0)}
              </Text>
              {cashFlow.remaining >= 0 ? " available" : " short"} this month
            </Text>

            {[
              { id: "bill",    icon: "file-text"   as const, label: "Add a Bill",       sub: "Track a new recurring expense",       col: c.primary     },
              { id: "income",  icon: "trending-up" as const, label: "Add Income",        sub: "Log a salary, freelance, or other",    col: c.success     },
              { id: "expense", icon: "shopping-bag"as const, label: "Add a Transaction", sub: "Record a one-time expense or income",  col: c.warning     },
              { id: "goal",    icon: "target"      as const, label: "Set Aside Money",   sub: "Create a savings goal or spending bucket", col: "#8b5cf6" },
              { id: "buckets", icon: "archive"     as const, label: "Spending Buckets",  sub: "Open, close, or manage your buckets", col: "#06b6d4" },
              { id: "snowball", icon: "trending-down" as const, label: "Debt Payoff Planner", sub: "See the payoff ladder or plan safe extra money", col: c.destructive },
            ].map(item => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={item.label}
                key={item.id}
                onPress={() => openAction(item.id)}
                style={({ pressed }) => [styles.actionRow, { borderColor: c.border, opacity: pressed ? 0.75 : 1 }]}
              >
                <View style={[styles.actionIcon, { backgroundColor: item.col + "18" }]}>
                  <Feather name={item.icon} size={20} color={item.col} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.actionLabel, { color: c.foreground }]}>{item.label}</Text>
                  <Text style={[styles.actionSub,   { color: c.mutedForeground }]}>{item.sub}</Text>
                </View>
                <Feather name="chevron-right" size={16} color={c.mutedForeground} />
              </Pressable>
            ))}

            <Pressable
              onPress={() => setActionModalVisible(false)}
              style={[styles.sheetCancel, { backgroundColor: c.muted, borderRadius: colors.radius }]}
            >
              <Text style={[styles.sheetCancelText, { color: c.mutedForeground }]}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal> : null}

      {categoryBudgetModalVisible ? <Modal
        visible={categoryBudgetModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setCategoryBudgetModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => { Keyboard.dismiss(); setCategoryBudgetModalVisible(false); }}>
          <Pressable style={[styles.actionSheet, { backgroundColor: c.card }]} onPress={() => {}}>
            <View style={[styles.sheetHandle, { backgroundColor: c.muted }]} />
            <Text style={[styles.sheetTitle, { color: c.foreground }]}>Monthly Category Budgets</Text>
            <Text style={[styles.sheetSub, { color: c.mutedForeground }]}>
              {MONTH_FULL[currentMonth]} {currentYear} · leave blank to use planned bills.
            </Text>

            <ScrollView style={styles.categoryBudgetList} keyboardShouldPersistTaps="handled">
              {budgetEditableCategories.map(category => (
                <View key={category} style={[styles.categoryBudgetRow, { borderTopColor: c.border }]}>
                  <View style={styles.categoryBudgetCopy}>
                    <Text style={[styles.categoryBudgetName, { color: c.foreground }]}>{category}</Text>
                    <Text style={[styles.categoryBudgetHint, { color: c.mutedForeground }]}>
                      Blank = auto from bills
                    </Text>
                  </View>
                  <View style={[styles.categoryBudgetInputWrap, { backgroundColor: c.muted }]}>
                    <Text style={[styles.categoryBudgetDollar, { color: c.mutedForeground }]}>$</Text>
                    <TextInput sensitive
                      value={categoryBudgetDrafts[category] ?? ""}
                      editable={!categorySaving}
                      onChangeText={(value) => setCategoryBudgetDrafts(previous => ({ ...previous, [category]: value }))}
                      placeholder="Auto"
                      placeholderTextColor={c.mutedForeground}
                      keyboardType="decimal-pad"
                      style={[styles.categoryBudgetInput, { color: c.foreground }]}
                    />
                  </View>
                </View>
              ))}
            </ScrollView>

            <View style={styles.expenseBtns}>
              <Pressable disabled={categorySaving} onPress={clearCategoryBudgets} style={[styles.expenseBtn, { backgroundColor: c.muted }]}>
                <Text style={[styles.expenseBtnText, { color: c.mutedForeground }]}>Clear</Text>
              </Pressable>
              <Pressable disabled={categorySaving} onPress={saveCategoryBudgets} style={[styles.expenseBtn, { backgroundColor: c.primary, opacity: categorySaving ? 0.6 : 1 }]}>
                <Text style={[styles.expenseBtnText, { color: c.primaryForeground }]}>{categorySaving ? "Saving…" : "Save"}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal> : null}

      {selectedCategory ? <Modal
        visible={!!selectedCategory}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedCategory(null)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setSelectedCategory(null)}>
          <Pressable style={[styles.actionSheet, { backgroundColor: c.card }]} onPress={() => {}}>
            <View style={[styles.sheetHandle, { backgroundColor: c.muted }]} />
            {categoryDetail && (
              <>
                <View style={styles.categoryDetailHeader}>
                  <View style={[styles.categoryPlanIcon, { backgroundColor: (CAT_COLORS[categoryDetail.row.category] ?? c.primary) + "18" }]}>
                    <Feather
                      name={categoryDetail.row.status === "over" ? "alert-triangle" : categoryDetail.row.status === "watch" ? "eye" : "tag"}
                      size={16}
                      color={categoryDetail.row.status === "over" ? c.destructive : categoryDetail.row.status === "watch" ? c.warning : CAT_COLORS[categoryDetail.row.category] ?? c.primary}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.sheetTitle, { color: c.foreground, marginBottom: 0 }]}>{categoryDetail.row.category}</Text>
                    <Text style={[styles.sheetSub, { color: c.mutedForeground, marginBottom: 0 }]}>
                      {MONTH_FULL[currentMonth]} {currentYear} category detail
                    </Text>
                  </View>
                  <Pressable onPress={() => setSelectedCategory(null)} style={[styles.categoryDetailClose, { backgroundColor: c.muted }]}>
                    <Feather name="x" size={17} color={c.mutedForeground} />
                  </Pressable>
                </View>

                <View style={styles.categoryDetailStats}>
                  <View style={[styles.categoryDetailStat, { backgroundColor: c.muted }]}>
                    <Text style={[styles.categoryDetailStatLabel, { color: c.mutedForeground }]}>Planned</Text>
                    <Text style={[styles.categoryDetailStatValue, { color: c.foreground }]}>${categoryDetail.row.budgeted.toFixed(0)}</Text>
                  </View>
                  <View style={[styles.categoryDetailStat, { backgroundColor: c.muted }]}>
                    <Text style={[styles.categoryDetailStatLabel, { color: c.mutedForeground }]}>Spent</Text>
                    <Text style={[styles.categoryDetailStatValue, { color: c.destructive }]}>${categoryDetail.row.spent.toFixed(0)}</Text>
                  </View>
                  <View style={[styles.categoryDetailStat, { backgroundColor: c.muted }]}>
                    <Text style={[styles.categoryDetailStatLabel, { color: c.mutedForeground }]}>Left</Text>
                    <Text style={[styles.categoryDetailStatValue, { color: categoryDetail.row.remaining < 0 ? c.destructive : c.success }]}>
                      {categoryDetail.row.remaining < 0 ? "-" : ""}${Math.abs(categoryDetail.row.remaining).toFixed(0)}
                    </Text>
                  </View>
                </View>

                <View style={[styles.categoryInsightBox, { backgroundColor: c.primary + "10", borderColor: c.primary + "30" }]}>
                  <Feather name="info" size={15} color={c.primary} />
                  <Text style={[styles.categoryInsightText, { color: c.foreground }]}>{categoryDetail.explanation}</Text>
                </View>

                <ScrollView style={styles.categoryDetailList} keyboardShouldPersistTaps="handled">
                  <Text style={[styles.categoryDetailSectionTitle, { color: c.mutedForeground }]}>Planned bills</Text>
                  {categoryDetail.categoryBills.length ? categoryDetail.categoryBills.map(bill => (
                    <View key={bill.id} style={[styles.categoryDetailItem, { borderTopColor: c.border }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.categoryDetailItemName, { color: c.foreground }]}>{bill.name}</Text>
                        <Text style={[styles.categoryDetailItemMeta, { color: c.mutedForeground }]}>
                          Due {formatMonthDay(currentMonth, currentYear, bill.dueDay)}{bill.paid > 0 ? ` · $${bill.paid.toFixed(0)} paid` : ""}
                        </Text>
                      </View>
                      <Text style={[styles.categoryDetailItemAmount, { color: c.foreground }]}>${bill.amount.toFixed(0)}</Text>
                    </View>
                  )) : (
                    <Text style={[styles.categoryDetailEmpty, { color: c.mutedForeground }]}>No planned bills in this category.</Text>
                  )}

                  <Text style={[styles.categoryDetailSectionTitle, { color: c.mutedForeground, marginTop: 14 }]}>Activity</Text>
                  {categoryDetail.categoryTransactions.length ? categoryDetail.categoryTransactions.slice(0, 6).map(transaction => (
                    <View key={transaction.id} style={[styles.categoryDetailItem, { borderTopColor: c.border }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.categoryDetailItemName, { color: c.foreground }]}>{transaction.name}</Text>
                        <Text style={[styles.categoryDetailItemMeta, { color: c.mutedForeground }]}>{transaction.date}</Text>
                      </View>
                      <Text style={[styles.categoryDetailItemAmount, { color: transaction.amount < 0 ? c.destructive : c.success }]}>
                        {transaction.amount < 0 ? "-" : "+"}${Math.abs(transaction.amount).toFixed(0)}
                      </Text>
                    </View>
                  )) : (
                    <Text style={[styles.categoryDetailEmpty, { color: c.mutedForeground }]}>No transactions in this category yet.</Text>
                  )}
                </ScrollView>

                <View style={styles.categoryDetailActions}>
                  <Pressable
                    onPress={() => openCategoryBudgetEditorForCategory(categoryDetail.row.category)}
                    style={({ pressed }) => [styles.categoryDetailAction, { backgroundColor: c.primary, opacity: pressed ? 0.75 : 1 }]}
                  >
                    <Feather name="edit-3" size={14} color={c.primaryForeground} />
                    <Text style={[styles.categoryDetailActionText, { color: c.primaryForeground }]}>Edit budget</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => openMoveMoney(categoryDetail.row.category)}
                    style={({ pressed }) => [styles.categoryDetailAction, { backgroundColor: c.success + "20", opacity: pressed ? 0.75 : 1 }]}
                  >
                    <Feather name="repeat" size={14} color={c.success} />
                    <Text style={[styles.categoryDetailActionText, { color: c.success }]}>Move money</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setSelectedCategory(null);
                      router.push("/(tabs)/transactions" as any);
                    }}
                    style={({ pressed }) => [styles.categoryDetailAction, { backgroundColor: c.muted, opacity: pressed ? 0.75 : 1 }]}
                  >
                    <Feather name="list" size={14} color={c.foreground} />
                    <Text style={[styles.categoryDetailActionText, { color: c.foreground }]}>Activity</Text>
                  </Pressable>
                </View>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal> : null}

      {moveMoneyVisible ? <Modal
        visible={moveMoneyVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setMoveMoneyVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => { Keyboard.dismiss(); setMoveMoneyVisible(false); }}>
          <Pressable style={[styles.actionSheet, { backgroundColor: c.card }]} onPress={() => {}}>
            <View style={[styles.sheetHandle, { backgroundColor: c.muted }]} />
            <Text style={[styles.sheetTitle, { color: c.foreground }]}>Move money</Text>
            <Text style={[styles.sheetSub, { color: c.mutedForeground }]}>
              Add budget to {moveTargetCategory ?? "this category"} by taking available money from another category.
            </Text>

            <Text style={[styles.categoryDetailSectionTitle, { color: c.mutedForeground }]}>Move from</Text>
            {moveSourceOptions.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.moveCategoryScroller}>
                {moveSourceOptions.map(row => {
                  const selected = moveSourceCategory === row.category;
                  return (
                    <Pressable
                      key={row.category}
                      onPress={() => {
                        setMoveSourceCategory(row.category);
                        setMoveError("");
                      }}
                      style={[
                        styles.moveCategoryChip,
                        {
                          backgroundColor: selected ? c.primary : c.muted,
                          borderColor: selected ? c.primary : c.border,
                        },
                      ]}
                    >
                      <Text style={[styles.moveCategoryChipName, { color: selected ? c.primaryForeground : c.foreground }]}>
                        {row.category}
                      </Text>
                      <Text style={[styles.moveCategoryChipMeta, { color: selected ? c.primaryForeground : c.mutedForeground }]}>
                        ${row.remaining.toFixed(0)} left
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : (
              <View style={[styles.categoryInsightBox, { backgroundColor: c.warning + "12", borderColor: c.warning + "35" }]}>
                <Feather name="alert-circle" size={15} color={c.warning} />
                <Text style={[styles.categoryInsightText, { color: c.foreground }]}>
                  No other category has available money to move right now.
                </Text>
              </View>
            )}

            <Text style={[styles.categoryDetailSectionTitle, { color: c.mutedForeground, marginTop: 10 }]}>Amount</Text>
            <View style={[styles.moveAmountInputWrap, { backgroundColor: c.muted }]}>
              <Text style={[styles.categoryBudgetDollar, { color: c.mutedForeground }]}>$</Text>
              <TextInput sensitive
                value={moveAmount}
                editable={!categorySaving}
                onChangeText={(value) => {
                  setMoveAmount(value);
                  setMoveError("");
                }}
                placeholder="0.00"
                placeholderTextColor={c.mutedForeground}
                keyboardType="decimal-pad"
                style={[styles.moveAmountInput, { color: c.foreground }]}
              />
            </View>
            {moveError ? <Text style={[styles.moveErrorText, { color: c.destructive }]}>{moveError}</Text> : null}

            <View style={styles.expenseBtns}>
              <Pressable
                onPress={() => setMoveMoneyVisible(false)}
                style={[styles.expenseBtn, { backgroundColor: c.muted }]}
              >
                <Text style={[styles.expenseBtnText, { color: c.mutedForeground }]}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={!moveSourceOptions.length || categorySaving}
                onPress={applyMoveMoney}
                style={[styles.expenseBtn, { backgroundColor: moveSourceOptions.length ? c.primary : c.muted, opacity: moveSourceOptions.length ? 1 : 0.6 }]}
              >
                <Text style={[styles.expenseBtnText, { color: moveSourceOptions.length ? c.primaryForeground : c.mutedForeground }]}>{categorySaving ? "Saving…" : "Move"}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal> : null}

      {addBillVisible ? <AddBillModal
        visible={addBillVisible}
        onClose={() => { setAddBillVisible(false); setAddBillForceDebt(false); }}
        onSave={(data) => addBill(data as Omit<Bill, "id" | "created_at">)}
        onDelete={() => {}}
        editBill={null}
        forceDebt={addBillForceDebt}
        lockNewType
      /> : null}

      {goalModalVisible ? <GoalModal
        visible={goalModalVisible}
        onClose={() => { setGoalModalVisible(false); setEditGoal(null); }}
        onSave={(data) => {
          if ("id" in data) return updateGoal(data as Goal);
          return addGoal(data);
        }}
        onDelete={deleteGoal}
        editGoal={editGoal}
      /> : null}

      {/* ── Add savings contribution modal ── */}
      {/* ── 12-Month Balance Outlook modal ── */}
      {negCalendarVisible ? <Modal visible transparent animationType="slide" onRequestClose={() => setNegCalendarVisible(false)}>
        <Pressable style={styles.negSheetOverlay} onPress={() => setNegCalendarVisible(false)}>
          <Pressable style={[styles.negSheet, { backgroundColor: c.card }]} onPress={() => {}}>
            {/* Handle */}
            <View style={[styles.negSheetHandle, { backgroundColor: c.border }]} />
              <Text style={[styles.negSheetTitle, { color: c.foreground }]}>{settings.forecast_horizon_months}-Month Breathing Room Outlook</Text>
            <Text style={[styles.negSheetSub, { color: c.mutedForeground }]}>
              See where small changes can strengthen each month
            </Text>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 420 }}>
              {yearNegSchedule.length === 0 ? (
                <View
                  accessible
                  accessibilityRole="progressbar"
                  accessibilityLabel="Building the breathing room outlook"
                  accessibilityLiveRegion="polite"
                  style={styles.negSheetLoading}
                >
                  <Text style={[styles.negSheetRowDetail, { color: c.mutedForeground }]}>Building outlook...</Text>
                </View>
              ) : yearNegSchedule.map(entry => {
                const isNeg = entry.firstNegDay !== null;
                const isLow = !isNeg && entry.lowestBalance < settings.safety_floor;
                const iconName = isNeg ? "trending-up" as const : isLow ? "target" as const : "check-circle" as const;
                const iconColor = isNeg ? c.primary : isLow ? "#f0b429" : c.success;
                const bgColor  = isNeg ? c.primary + "12" : isLow ? "#f0b42912" : c.success + "0a";
                return (
                  <View
                    key={`${entry.year}-${entry.month}`}
                    style={[styles.negSheetRow, {
                      backgroundColor: bgColor,
                      borderRadius: 12,
                      marginBottom: 8,
                    }]}
                  >
                    <Feather name={iconName} size={20} color={iconColor} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.negSheetRowMonth, { color: c.foreground }]}>{entry.label}</Text>
                      <Text style={[styles.negSheetRowDetail, { color: isNeg ? c.primary : isLow ? "#f0b429" : c.mutedForeground }]}>
                        {isNeg
                          ? `Build more room by ${formatMonthDay(entry.month, entry.year, entry.firstNegDay)}`
                          : isLow
                          ? `Growing cushion · $${entry.lowestBalance.toFixed(0)}`
                          : `Protected · $${entry.lowestBalance.toFixed(0)}`}
                      </Text>
                    </View>
                    {isNeg && (
                      <View style={[styles.negSheetBadge, { backgroundColor: c.primary }]}>
                        <Text style={styles.negSheetBadgeText}>BUILD</Text>
                      </View>
                    )}
                    {isLow && !isNeg && (
                      <View style={[styles.negSheetBadge, { backgroundColor: "#f0b429" }]}>
                        <Text style={styles.negSheetBadgeText}>GROW</Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </ScrollView>

            <Pressable
              onPress={() => setNegCalendarVisible(false)}
              style={[styles.negSheetClose, { backgroundColor: c.muted }]}
            >
              <Text style={[styles.negSheetCloseText, { color: c.mutedForeground }]}>Close</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal> : null}

      {/* ── Save to Budget popup ── */}
    </ScrollView>
  );
}

function formatMonthDay(month: number, year: number, day: number | null | undefined): string {
  if (!day) return `${MONTH_FULL[month] ?? "Month"} ${year}`;
  return `${MONTH_FULL[month] ?? "Month"} ${day}, ${year}`;
}

function ZeroBudgetStat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View style={styles.zeroBudgetDashboardStat}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} style={[styles.zeroBudgetDashboardValue, { color }]}>${value.toFixed(2)}</Text>
      <Text style={styles.zeroBudgetDashboardLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen:  { flex: 1 },
  content: { paddingHorizontal: 14, position: "relative", width: "100%", maxWidth: 810, alignSelf: "center" },
  contentCompact: { paddingHorizontal: 10 },
  dashboardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 18 },
  greetingCopy: { flex: 1, minWidth: 0, gap: 2 },
  greeting: { fontWeight: "700", letterSpacing: -0.85 },
  dashboardHeaderActions: { flexDirection: "row", alignItems: "center", gap: 7 },
  settingsHeaderButton: { width: 42, height: 44, borderRadius: 15, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  subtitle: { fontSize: 13, lineHeight: 18 },
  overview: { gap: 16 },
  rowCopy: { flex: 1, minWidth: 0, gap: 3 },
  rowName: { fontSize: 15, fontWeight: "700" },
  panelTitle: { fontSize: 18, fontWeight: "700", letterSpacing: -0.4 },
  amount: { fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
  upcomingPanel: { paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1, borderRadius: 20 },
  upcomingSwitch: { flexDirection: "row", borderRadius: 15, marginVertical: 6, padding: 4, gap: 4 },
  upcomingTab: { flex: 1, borderRadius: 12, minHeight: 40, alignItems: "center", justifyContent: "center" },
  upcomingHeader: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" },
  upcomingRow: { flexDirection: "row", alignItems: "center", minHeight: 65, paddingVertical: 10, gap: 10 },
  allBills: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5 },
  paymentIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  savingsPanel: { padding: 15, borderRadius: 20, borderWidth: 1, marginBottom: 15 },
  floLink: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, minHeight: 76, borderRadius: 20 },
  setupCard: { borderWidth: 1, borderRadius: 18, padding: 14, marginBottom: 12 },
  setupHeader: { flexDirection: "row", alignItems: "flex-start", marginBottom: 8 },
  setupTitle: { fontSize: 15, fontFamily: "Inter_700Bold" },
  setupDesc: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  setupStep: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 },
  setupStepText: { fontSize: 12, fontFamily: "Inter_500Medium" },
  setupButton: { height: 40, borderRadius: 9, alignItems: "center", justifyContent: "center", marginTop: 10 },
  setupButtonText: { fontSize: 13, fontFamily: "Inter_700Bold" },
  dashboardQuickAccess: { borderWidth: 1, borderRadius: 18, padding: 14, marginTop: 12, marginBottom: 12 },
  dashboardQuickTitle: { fontSize: 14, fontFamily: "Inter_800ExtraBold", marginBottom: 10 },
  dashboardQuickRow: { gap: 9 },
  dashboardQuickButton: { minHeight: 64, borderWidth: 1, borderRadius: 15, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 11 },
  dashboardQuickIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  dashboardQuickCopy: { flex: 1, minWidth: 0 },
  dashboardQuickLabel: { fontSize: 13, fontFamily: "Inter_700Bold" },
  dashboardQuickMeta: { fontSize: 11, lineHeight: 15, fontFamily: "Inter_500Medium", marginTop: 2 },
  pendingFloBackdrop: { flex: 1, backgroundColor: "rgba(2,6,23,0.78)", alignItems: "center", justifyContent: "center", padding: 20 },
  pendingFloCard: { width: "100%", maxWidth: 480, borderRadius: 28, borderWidth: 1, padding: 18, shadowColor: "#000", shadowOffset: { width: 0, height: 22 }, shadowOpacity: 0.42, shadowRadius: 34, elevation: 18 },
  pendingFloHandle: { alignSelf: "center", width: 42, height: 4, borderRadius: 999, backgroundColor: "rgba(148,163,184,0.42)", marginBottom: 15 },
  pendingFloHeader: { flexDirection: "row", alignItems: "center", gap: 11 },
  pendingFloAvatarWrap: { width: 52, height: 52, borderRadius: 18, overflow: "hidden", borderWidth: 1, backgroundColor: "#020617" },
  pendingFloAvatar: { width: "100%", height: "100%" },
  pendingFloEyebrow: { fontSize: 9, letterSpacing: 1.4, textTransform: "uppercase" },
  pendingFloTitle: { fontSize: 21, lineHeight: 25, letterSpacing: -0.5 },
  pendingFloMessage: { fontSize: 17, lineHeight: 24, fontFamily: "Inter_700Bold", marginTop: 17 },
  pendingFloSecondary: { fontSize: 12, lineHeight: 17, fontFamily: "Inter_500Medium", marginTop: 6 },
  pendingFloBalanceBox: { flexWrap: "wrap", borderWidth: 1, borderRadius: 17, paddingHorizontal: 13, paddingVertical: 11, marginTop: 15, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  pendingFloAvailableColumn: { alignItems: "flex-end" },
  pendingFloBalanceLabel: { fontSize: 9, letterSpacing: 0.8, textTransform: "uppercase" },
  pendingFloBalanceValue: { fontSize: 18, lineHeight: 22, letterSpacing: -0.4 },
  pendingFloNote: { fontSize: 11, lineHeight: 16, fontFamily: "Inter_500Medium", marginTop: 11 },
  pendingFloPrimaryButton: { minHeight: 50, borderRadius: 16, marginTop: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  pendingFloPrimaryText: { fontSize: 14 },
  pendingFloSecondaryButton: { minHeight: 46, borderRadius: 16, borderWidth: 1, marginTop: 8, alignItems: "center", justifyContent: "center" },
  pendingFloSecondaryText: { fontSize: 13 },

  referenceCommandHero: { width: "100%", gap: 16 },
  referenceCommandHeroFlipShell: { width: "100%", position: "relative", marginBottom: 6 },
  referenceCommandHeroFlipFace: { width: "100%", backfaceVisibility: "hidden" },
  referenceHeroFaceCompact: { minHeight: 292 },
  referenceSavingsFace: { ...StyleSheet.absoluteFillObject, minHeight: 0 },
  referenceSavingsScroll: { flex: 1, minHeight: 0 },
  referenceHeroFrontWide: { minHeight: 320, alignItems: "stretch" },
  pendingBalanceStrip: { flexWrap: "wrap", alignSelf: "flex-start", maxWidth: "100%", minHeight: 27, borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, marginTop: 3, flexDirection: "row", alignItems: "center", gap: 5 },
  pendingBalancePrimary: { fontSize: 10, fontFamily: "Inter_800ExtraBold" },
  pendingBalanceDot: { width: 3, height: 3, borderRadius: 2 },
  pendingBalanceAvailable: { flexShrink: 1, fontSize: 10, fontFamily: "Inter_700Bold" },
  referenceSavingsList: { marginTop: 8, gap: 5 },
  referenceSavingsItem: { flexWrap: "wrap", minHeight: 31, borderRadius: 10, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 6, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  referenceSavingsIdentity: { flex: 1, minWidth: 120, flexDirection: "row", alignItems: "center", gap: 6 },
  referenceSavingsName: { flexShrink: 1, fontSize: 13, fontFamily: "Inter_700Bold" },
  referenceSavingsMask: { fontSize: 9, fontFamily: "Inter_600SemiBold" },
  referenceSavingsValue: { maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 6 },
  referenceSavingsBalance: { flexShrink: 1, fontSize: 12, lineHeight: 16, fontFamily: "Inter_800ExtraBold" },
  referenceSavingsEdit: { width: 28, height: 28, borderRadius: 9, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  referenceSavingsEmpty: { minHeight: 36, borderRadius: 10, borderWidth: 1, borderStyle: "dashed", alignItems: "center", justifyContent: "center", paddingHorizontal: 9 },
  referenceSavingsEmptyText: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  referenceGoalsHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  referenceGoalsToggle: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingRight: 12 },
  referenceGoalsTitle: { flexShrink: 1, fontSize: 16, fontWeight: "700" },
  referenceGoalAddButton: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  referenceGoalsList: { marginBottom: 2, paddingBottom: 2 },
  referenceGoalItem: { minHeight: 44, borderRadius: 10, backgroundColor: "rgba(15,23,42,0.56)", borderWidth: 1, borderColor: "rgba(148,163,184,0.12)", paddingHorizontal: 9, paddingVertical: 6, marginTop: 4 },
  referenceGoalTopRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  referenceGoalName: { flex: 1, minWidth: 120, color: "#e2e8f0", fontSize: 11, fontFamily: "Inter_700Bold" },
  referenceGoalAmounts: { width: "100%", flexShrink: 0, color: "#94a3b8", fontSize: 11, fontFamily: "Inter_700Bold" },
  referenceGoalTrack: { height: 4, borderRadius: 999, overflow: "hidden", backgroundColor: "rgba(148,163,184,0.22)", marginTop: 5 },
  referenceGoalFill: { height: "100%", borderRadius: 999, backgroundColor: "#34d399" },
  referenceGoalsEmpty: { minHeight: 74, borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: "rgba(167,139,250,0.38)", backgroundColor: "rgba(124,58,237,0.10)", alignItems: "center", justifyContent: "center", gap: 7, padding: 12 },
  referenceGoalsEmptyText: { color: "#cbd5e1", fontSize: 11, lineHeight: 15, textAlign: "center", fontFamily: "Inter_600SemiBold" },
  referenceScorePanel: { minHeight: 82, flexDirection: "row", alignItems: "center", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, borderWidth: 1, gap: 14 },
  referenceGaugeWrap: { width: 98, height: 98, alignItems: "center", justifyContent: "center", backgroundColor: "transparent" },
  referenceGaugeSvg: { backgroundColor: "transparent" },
  referenceGaugeCenter: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
  referenceGaugeScore: { fontSize: 20, fontWeight: "700", lineHeight: 25 },
  dashboardSnapshotPair: { minWidth: 0, flexDirection: "row" },
  dashboardSnapshotCard: { minHeight: 134, borderRadius: 24, borderWidth: 1, overflow: "hidden", marginBottom: 12 },
  dashboardSnapshotItem: { flex: 1, minWidth: 0, paddingVertical: 15, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  dashboardSnapshotItemBorder: { borderLeftWidth: 1 },
  dashboardSnapshotIcon: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", marginBottom: 7 },
  dashboardSnapshotLabel: { fontSize: 10, lineHeight: 13, fontFamily: "Inter_700Bold", textAlign: "center" },
  dashboardSnapshotValue: { maxWidth: "100%", fontSize: 18, lineHeight: 23, letterSpacing: -0.5, fontFamily: "Inter_800ExtraBold", marginTop: 4, textAlign: "center" },
  dashboardProgressCard: { borderWidth: 1, borderRadius: 24, padding: 17, marginTop: 12, marginBottom: 12 },
  dashboardBucketsShortcut: { minHeight: 48, marginBottom: 12, paddingHorizontal: 16, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, borderWidth: 1 },
  dashboardProgressHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  dashboardProgressHeaderCopy: { flex: 1, minWidth: 0 },
  dashboardProgressTitle: { fontSize: 18, letterSpacing: -0.4 },
  dashboardProgressCopy: { fontSize: 12, fontFamily: "Inter_500Medium", marginTop: 3 },
  dashboardPlanOutcome: { marginTop: 17 },
  dashboardPlanOutcomeValue: { fontSize: 28, lineHeight: 34, letterSpacing: -1.1 },
  dashboardPlanOutcomeLabel: { fontSize: 12, lineHeight: 17, fontFamily: "Inter_600SemiBold", marginTop: 2 },
  dashboardProgressTrack: { height: 8, borderRadius: 999, overflow: "hidden", marginTop: 15 },
  dashboardProgressFill: { height: "100%", borderRadius: 999, backgroundColor: "#38bdf8" },
  dashboardCommitmentLabel: { fontSize: 11, lineHeight: 15, fontFamily: "Inter_600SemiBold", marginTop: 6 },
  dashboardPlanBreakdown: { borderTopWidth: 1, marginTop: 15, paddingTop: 11, gap: 9 },
  dashboardPlanBreakdownRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 },
  dashboardPlanBreakdownLabelWrap: { flex: 1, minWidth: 150, flexDirection: "row", alignItems: "center", gap: 8 },
  dashboardProgressDot: { width: 8, height: 8, borderRadius: 4 },
  dashboardProgressLabel: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  dashboardPlanBreakdownValue: { maxWidth: "100%", minWidth: 155, fontSize: 15, lineHeight: 20, letterSpacing: -0.3 },
  algoScoreRing: { width: 68, height: 68, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(124,58,237,0.24)", borderWidth: 1, borderColor: "rgba(34,211,238,0.42)" },
  algoScoreValue: { color: "#f8fafc", fontSize: 24, fontFamily: "Inter_800ExtraBold", lineHeight: 27 },
  algoScoreLabel: { color: "#93c5fd", fontSize: 9, fontFamily: "Inter_800ExtraBold", letterSpacing: 1 },
  flowScoreSheetHeader: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 },
  flowScoreColumns: { flexDirection: "row", gap: 10, marginTop: 6 },
  flowScoreColumn: { flex: 1, borderRadius: 16, padding: 12 },
  flowScoreColumnTitle: { fontSize: 11, fontFamily: "Inter_800ExtraBold", letterSpacing: 0.7, textTransform: "uppercase", marginBottom: 7 },
  flowScoreFactor: { fontSize: 12, fontFamily: "Inter_600SemiBold", lineHeight: 17 },
  flowScoreNextMove: { borderWidth: 1, borderRadius: 16, padding: 12, marginTop: 10 },
  safeCushionHero: { borderWidth: 1, borderRadius: 20, padding: 14, marginTop: -2, marginBottom: 8, gap: 8 },
  safeCushionHeroAmount: { fontSize: 34, fontFamily: "Inter_800ExtraBold", letterSpacing: -1 },
  safeCushionHeroCopy: { fontSize: 13, fontFamily: "Inter_600SemiBold", lineHeight: 18 },
  flowScoreBreakdown: { marginTop: 8 },
  flowScoreBreakdownRow: { borderTopWidth: 1, paddingVertical: 9, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  flowScoreBreakdownLabel: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  flowScoreBreakdownValue: { fontSize: 13, fontFamily: "Inter_800ExtraBold" },
  flowScoreFloButton: { minHeight: 48, borderRadius: 16, marginTop: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  flowScoreFloText: { fontSize: 14, fontFamily: "Inter_800ExtraBold" },
  negWarning:          { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, marginBottom: 14 },
  negWarningText:      { flex: 1, fontSize: 13, fontFamily: "Inter_500Medium" },
  // 12-month outlook sheet
  negSheetOverlay:     { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" },
  negSheet:            { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 36 },
  negSheetHandle:      { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 16 },
  negSheetTitle:       { fontSize: 20, fontFamily: "Inter_700Bold", marginBottom: 4 },
  negSheetSub:         { fontSize: 13, fontFamily: "Inter_400Regular", marginBottom: 16 },
  negSheetLoading:     { minHeight: 160, alignItems: "center", justifyContent: "center", paddingVertical: 32 },
  negSheetRow:         { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  negSheetRowMonth:    { fontSize: 15, fontFamily: "Inter_600SemiBold", marginBottom: 2 },
  negSheetRowDetail:   { fontSize: 12, fontFamily: "Inter_400Regular" },
  negSheetBadge:       { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  negSheetBadgeText:   { fontSize: 10, fontFamily: "Inter_700Bold", color: "#fff" },
  negSheetClose:       { marginTop: 12, paddingVertical: 14, borderRadius: 12, alignItems: "center" },
  negSheetCloseText:   { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  // Financial Outlook
  zeroBudgetDashboardCard: { borderWidth: 1, borderRadius: 20, padding: 14, marginBottom: 14 },
  zeroBudgetDashboardHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  zeroBudgetDashboardTitle: { fontSize: 16, fontFamily: "Inter_800ExtraBold" },
  zeroBudgetDashboardSub: { fontSize: 11, fontFamily: "Inter_500Medium", marginTop: 2 },
  zeroBudgetDashboardStats: { flexDirection: "row", marginTop: 14 },
  zeroBudgetDashboardStat: { flex: 1, alignItems: "center" },
  zeroBudgetDashboardValue: { fontSize: 18, fontFamily: "Inter_800ExtraBold" },
  zeroBudgetDashboardLabel: { color: "#94a3b8", fontSize: 9, fontFamily: "Inter_700Bold", textTransform: "uppercase", marginTop: 2 },
  zeroBudgetDashboardAction: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4, marginTop: 12 },
  categoryBudgetEditText: { fontSize: 10, fontFamily: "Inter_700Bold" },
  categoryPlanBadge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
  categoryPlanBadgeText: { fontSize: 10, fontFamily: "Inter_700Bold", letterSpacing: 0.5 },
  categoryPlanIcon: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  categoryBudgetList: { maxHeight: 420, marginBottom: 14 },
  categoryBudgetRow: { flexDirection: "row", alignItems: "center", gap: 12, borderTopWidth: 1, paddingVertical: 12 },
  categoryBudgetCopy: { flex: 1 },
  categoryBudgetName: { fontSize: 15, fontFamily: "Inter_700Bold" },
  categoryBudgetHint: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 2 },
  categoryBudgetInputWrap: { flexDirection: "row", alignItems: "center", minWidth: 118, borderRadius: 12, paddingHorizontal: 10 },
  categoryBudgetDollar: { fontSize: 14, fontFamily: "Inter_600SemiBold", marginRight: 2 },
  categoryBudgetInput: { flex: 1, minHeight: 44, fontSize: 15, fontFamily: "Inter_600SemiBold", textAlign: "right" },
  categoryDetailHeader: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 },
  categoryDetailClose: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  categoryDetailStats: { flexDirection: "row", gap: 8, marginBottom: 12 },
  categoryDetailStat: { flex: 1, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 10 },
  categoryDetailStatLabel: { fontSize: 10, fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 3 },
  categoryDetailStatValue: { fontSize: 18, fontFamily: "Inter_700Bold" },
  categoryInsightBox: { flexDirection: "row", gap: 9, borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 12 },
  categoryInsightText: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  categoryDetailList: { maxHeight: 340, marginBottom: 14 },
  categoryDetailSectionTitle: { fontSize: 11, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.7, marginBottom: 4 },
  categoryDetailItem: { flexDirection: "row", alignItems: "center", gap: 10, borderTopWidth: 1, paddingVertical: 10 },
  categoryDetailItemName: { fontSize: 14, fontFamily: "Inter_700Bold" },
  categoryDetailItemMeta: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 2 },
  categoryDetailItemAmount: { fontSize: 14, fontFamily: "Inter_700Bold" },
  categoryDetailEmpty: { fontSize: 12, fontFamily: "Inter_400Regular", paddingVertical: 10 },
  categoryDetailActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  categoryDetailAction: { flex: 1, minHeight: 44, borderRadius: 13, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6, paddingHorizontal: 8 },
  categoryDetailActionText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  moveCategoryScroller: { marginBottom: 14 },
  moveCategoryChip: { minWidth: 130, borderWidth: 1, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12, marginRight: 8 },
  moveCategoryChipName: { fontSize: 13, fontFamily: "Inter_700Bold" },
  moveCategoryChipMeta: { fontSize: 11, fontFamily: "Inter_500Medium", marginTop: 3 },
  moveAmountInputWrap: { flexDirection: "row", alignItems: "center", borderRadius: 14, paddingHorizontal: 12, marginBottom: 8 },
  moveAmountInput: { flex: 1, minHeight: 48, fontSize: 18, fontFamily: "Inter_700Bold" },
  moveErrorText: { fontSize: 12, fontFamily: "Inter_600SemiBold", marginBottom: 10 },

  // Upcoming

  expenseBtns:        { flexDirection: "row", gap: 10 },
  expenseBtn:         { flex: 1, paddingVertical: 13, borderRadius: 12, alignItems: "center" },
  expenseBtnText:     { fontSize: 15, fontFamily: "Inter_600SemiBold" },

  // Action sheet modal
  modalOverlay:    { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" },
  actionSheet:     { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 12, paddingBottom: 36, paddingHorizontal: 20 },
  sheetHandle:     { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 16 },
  swipeDismissHint: { fontSize: 10, fontFamily: "Inter_600SemiBold", textAlign: "center", marginTop: -10, marginBottom: 12 },
  sheetTitle:      { fontSize: 20, fontFamily: "Inter_700Bold", marginBottom: 4 },
  sheetSub:        { fontSize: 13, fontFamily: "Inter_400Regular", marginBottom: 16 },
  actionRow:       { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14, borderTopWidth: 1 },
  actionIcon:      { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  actionLabel:     { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  actionSub:       { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  sheetCancel:     { marginTop: 14, paddingVertical: 14, alignItems: "center" },
  sheetCancelText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },

});
