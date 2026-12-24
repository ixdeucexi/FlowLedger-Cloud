import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import Feather from "@expo/vector-icons/Feather";
import { BlurView } from "expo-blur";
import { Tabs, useGlobalSearchParams, useRouter, useSegments } from "expo-router";
import React from "react";
import { AccessibilityInfo, ActivityIndicator, Image, Platform, ScrollView, StyleSheet, useWindowDimensions, ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/context/AuthContext";
import { AppDiscoveryProvider } from "@/context/AppDiscoveryContext";
import { useBudget } from "@/context/BudgetContext";
import { useDashboardFinancialSnapshotStatus } from "@/context/DashboardFinancialSnapshotContext";
import { SaveStatusBanner } from "@/components/SaveStatusBanner";
import { ConnectivityBanner } from "@/components/ConnectivityBanner";
import { DecisionDueModal } from "@/components/DecisionDueModal";
import { AppLoadingIntro } from "@/components/AppLoadingIntro";
import { FloDialogHeader } from "@/components/FloDialogHeader";
import { FloLauncher } from "@/components/FloLauncher";
import { OverdueDebtCountContext } from "@/components/MobileBrandHeader";
import { PlanPreviewBanner } from "@/components/PlanPreviewBanner";
import { useColors } from "@/hooks/useColors";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { desktopAddDestination } from "@/lib/desktopActions";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import { useEffectiveThemeMode } from "@/hooks/useEffectiveThemeMode";
import {
  clearLearningTour,
  hydrateLearningTourState,
  LEARNING_TOUR_STEPS,
  readLearningTourState,
  subscribeToLearningTour,
  writeLearningTourState,
} from "@/lib/learningTour";
import { clearStoredSetupStep } from "@/lib/setupProgress";
import {
  FeedbackBadgeProvider,
  useFeedbackBadge,
} from "@/context/FeedbackBadgeContext";
import { countReviewQueue } from "@/lib/reviewCenter";
import { tabBadgeValue } from "@/lib/tabBadge";
import {
  buildOverdueBillOccurrences,
  groupOverdueBills,
} from "@/lib/overdueBills";
import { requiredDebtPlanTotal } from "@/lib/debtPaymentPlan";
import {
  pendingOccurrenceKeySet,
  unmatchedPendingTransactions,
} from "@/lib/pendingPlanMatches";
import { nativeTabBarMetrics, webTabBarMetrics, tabBarDisplayLabel, tabBarLabelSize } from "@/lib/mobileLayout";
import {
  appNotificationCount,
  clearAppBadge,
  syncAppBadge,
} from "@/lib/appBadge";
import { planningTabPresentation } from "@/lib/planningMode";
import { MOBILE_RIBBON_ITEMS } from "@/lib/mobileRibbon";
import * as Haptics from "@/lib/haptics";
import { isStoreCaptureMode } from "@/lib/demoMode";
import {
  currentWebStartupCoverGeneration,
  nextWebWorkspaceRevealToken,
  publishWebWorkspaceReadiness,
  webStartupCoverReason,
  webWorkspaceRevealTokenIsReady,
  WEB_STARTUP_COVER_ARMED_EVENT,
  type WebStartupCoverArmedDetail,
} from "@/lib/webStartupCover";

function todayIsoDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const DesktopChrome = React.lazy(() =>
  import("@/components/desktop/DesktopChrome").then((module) => ({
    default: module.DesktopChrome,
  })),
);

const DEMO_TOUR_KEY = "flowledger_demo_tour_step";
const DEMO_TOUR_STEPS = LEARNING_TOUR_STEPS.map((step, index) => ({
  ...step,
  nextLabel:
    index === LEARNING_TOUR_STEPS.length - 1
      ? "Finish tour"
      : `Open ${LEARNING_TOUR_STEPS[index + 1].title}`,
  short: step.focus,
  detail: step.floSays,
}));

function BudgetLoadDelayScreen({ onRetry }: { onRetry: () => void }) {
  const colors = useColors();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.loadingScreen, { backgroundColor: colors.background }]}
    >
      <Image
        source={require("../../assets/images/startup_f_transparent.png")}
        style={styles.loadingLogo}
        resizeMode="contain"
      />
      <Text style={[styles.loadErrorTitle, { color: colors.foreground }]}>
        Welcome back
      </Text>
      <Text style={[styles.loadErrorBody, { color: colors.mutedForeground }]}>
        We’re getting your plan ready. It’s taking a little longer than usual.
      </Text>
      <ActivityIndicator
        accessibilityLabel="Getting your plan ready"
        color={colors.primary}
        size="small"
        style={styles.loadDelaySpinner}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Keep loading your plan"
        onPress={onRetry}
        style={[styles.loadRetryButton, { backgroundColor: colors.primary }]}
      >
        <Text
          style={[styles.loadRetryText, { color: colors.primaryForeground }]}
        >
          Keep loading
        </Text>
      </Pressable>
    </View>
  );
}

function readDemoTourStep() {
  if (Platform.OS !== "web") return 0;
  try {
    const stored = Number(globalThis.localStorage?.getItem(DEMO_TOUR_KEY) ?? 0);
    return Number.isFinite(stored)
      ? Math.max(0, Math.min(DEMO_TOUR_STEPS.length - 1, stored))
      : 0;
  } catch {
    return 0;
  }
}

function writeDemoTourStep(step: number) {
  if (Platform.OS !== "web") return;
  try {
    globalThis.localStorage?.setItem(
      DEMO_TOUR_KEY,
      String(Math.max(0, Math.min(DEMO_TOUR_STEPS.length - 1, step))),
    );
  } catch {}
}

function routeKeyFromSegments(segments: string[]) {
  const known = DEMO_TOUR_STEPS.find((step) => segments.includes(step.route));
  return known?.route ?? "index";
}

function DemoModeBanner() {
  const colors = useColors();
  const router = useRouter();
  const segments = useSegments();
  const { stopDemoMode, resetDemoMode } = useAuth();
  const [expanded, setExpanded] = React.useState(true);
  const [tourStepIndex, setTourStepIndex] = React.useState(readDemoTourStep);
  const [showDetails, setShowDetails] = React.useState(true);
  const routeName = routeKeyFromSegments(segments.map(String));
  const routeStepIndex = DEMO_TOUR_STEPS.findIndex(
    (step) => step.route === routeName,
  );
  const activeStepIndex = routeStepIndex >= 0 ? routeStepIndex : tourStepIndex;
  const activeStep = DEMO_TOUR_STEPS[activeStepIndex] ?? DEMO_TOUR_STEPS[0];
  const nextStep = DEMO_TOUR_STEPS[activeStepIndex + 1];

  React.useEffect(() => {
    if (routeStepIndex < 0) return;
    setTourStepIndex(routeStepIndex);
    writeDemoTourStep(routeStepIndex);
    setShowDetails(true);
  }, [routeStepIndex]);

  const startRealSetup = () => {
    clearStoredSetupStep();
    stopDemoMode();
    router.replace("/setup" as any);
  };

  const resetDemo = () => {
    resetDemoMode();
    writeDemoTourStep(0);
    setTourStepIndex(0);
    setShowDetails(true);
    router.replace("/(tabs)" as any);
  };

  const askSampleQuestion = () => {
    router.push({
      pathname: "/(tabs)/flo",
      params: { prompt: "Which account records can you explain?" },
    } as any);
  };

  const openNextTourStep = () => {
    if (!nextStep) {
      setExpanded(false);
      return;
    }
    const nextIndex = activeStepIndex + 1;
    setTourStepIndex(nextIndex);
    writeDemoTourStep(nextIndex);
    setShowDetails(true);
    router.push(nextStep.path as any);
  };

  return (
    <View style={[styles.demoBanner, { borderColor: colors.primary + "55" }]}>
      <Pressable
        onPress={() => setExpanded((value) => !value)}
        style={styles.demoBannerHeader}
      >
        <View style={styles.demoBadge}>
          <Feather name="play" size={13} color="#bae6fd" />
          <Text style={styles.demoBadgeText}>Sample plan</Text>
        </View>
        <Text style={styles.demoBannerTitle}>
          {expanded
            ? `${activeStep.title} · ${activeStepIndex + 1} of ${DEMO_TOUR_STEPS.length}`
            : "Sample budget tour"}
        </Text>
        <Feather
          name={expanded ? "chevron-up" : "chevron-down"}
          size={18}
          color="#93c5fd"
        />
      </Pressable>
      {expanded ? (
        <>
          <Pressable
            onPress={() => setShowDetails((value) => !value)}
            style={styles.demoExplainCard}
          >
            <View style={styles.demoExplainHeader}>
              <Feather name="info" size={15} color="#38bdf8" />
              <Text style={styles.demoExplainTitle}>{activeStep.short}</Text>
            </View>
            {showDetails ? (
              <Text style={styles.demoBannerBody}>{activeStep.detail}</Text>
            ) : null}
            <Text style={styles.demoTapHint}>
              {showDetails ? "Hide" : "Explain"}
            </Text>
          </Pressable>
          <View style={styles.demoButtonRow}>
            <Pressable
              onPress={openNextTourStep}
              style={[styles.demoSmallButton, styles.demoPrimaryButton]}
            >
              <Text style={styles.demoPrimaryButtonText}>
                {nextStep ? activeStep.nextLabel : "Finish tour"}
              </Text>
            </Pressable>
            <Pressable
              onPress={askSampleQuestion}
              style={styles.demoSmallButton}
            >
              <Text style={styles.demoSmallButtonText}>Ask Flo</Text>
            </Pressable>
          </View>
          <View style={styles.demoButtonRow}>
            <Pressable onPress={resetDemo} style={styles.demoSmallButton}>
              <Text style={styles.demoSmallButtonText}>Reset sample</Text>
            </Pressable>
            <Pressable
              onPress={startRealSetup}
              style={[styles.demoSmallButton, styles.demoPrimaryButton]}
            >
              <Text style={styles.demoPrimaryButtonText}>
                Start my real setup
              </Text>
            </Pressable>
          </View>
        </>
      ) : null}
    </View>
  );
}

function GuidedTour() {
  const colors = useColors();
  const router = useRouter();
  const segments = useSegments();
  const insets = useSafeAreaInsets();
  const { width: viewportWidth, height: viewportHeight } = useWindowDimensions();
  const [state, setState] = React.useState(readLearningTourState);
  const [collapsed, setCollapsed] = React.useState(false);
  const [targetRect, setTargetRect] = React.useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const activeStep =
    LEARNING_TOUR_STEPS[state.stepIndex] ?? LEARNING_TOUR_STEPS[0];
  const currentRoute = routeKeyFromSegments(segments.map(String));
  const isOnStepRoute = currentRoute === activeStep.route;

  const closeTour = React.useCallback(() => {
    clearLearningTour();
    setState({ active: false, stepIndex: 0 });
  }, []);

  useBackDismiss(state.active, closeTour);

  React.useEffect(() => {
    let mounted = true;
    const openTour = (next: ReturnType<typeof readLearningTourState>) => {
      if (!mounted) return;
      setState(next);
      if (!next.active) return;
      const step =
        LEARNING_TOUR_STEPS[next.stepIndex] ?? LEARNING_TOUR_STEPS[0];
      router.push(step.path as any);
    };
    const unsubscribe = subscribeToLearningTour(openTour);
    void hydrateLearningTourState().then(openTour);
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [router]);

  React.useEffect(() => {
    if (!state.active) return;
    AccessibilityInfo.announceForAccessibility(
      `Guided Tour, step ${state.stepIndex + 1} of ${LEARNING_TOUR_STEPS.length}. ${activeStep.title}. ${activeStep.focus}.`,
    );
  }, [activeStep.focus, activeStep.title, state.active, state.stepIndex]);

  React.useEffect(() => {
    setTargetRect(null);
    if (!state.active || !isOnStepRoute || Platform.OS !== "web" || typeof document === "undefined") return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    let didScrollToTarget = false;
    let waitingForTarget: MutationObserver | undefined;
    const measure = () => {
      const element = document.getElementById(`guided-tour-${activeStep.route}`);
      if (!element || !element.offsetWidth || !element.offsetHeight) return;
      waitingForTarget?.disconnect();
      waitingForTarget = undefined;
      if (!didScrollToTarget) {
        // Leave room for Flo's bottom sheet above the navigation on short phones.
        if (viewportWidth < 900 && viewportHeight < 850 && activeStep.route !== "flo") {
          const margin = element.style.scrollMarginTop;
          element.style.scrollMarginTop = `${insets.top + 16}px`;
          element.scrollIntoView({ block: "start", inline: "nearest", behavior: "auto" });
          element.style.scrollMarginTop = margin;
        } else {
          element.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
        }
        didScrollToTarget = true;
      }
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setTargetRect({ top: rect.top, left: rect.left, width: rect.width, height: rect.height });
      }
    };
    // A slow account load can mount the target after the initial layout settles.
    if (typeof MutationObserver !== "undefined") {
      waitingForTarget = new MutationObserver(measure);
      waitingForTarget.observe(document.body, { childList: true, subtree: true });
    }
    [0, 180, 520].forEach(delay => timers.push(setTimeout(measure, delay)));
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      timers.forEach(clearTimeout);
      waitingForTarget?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [activeStep.route, insets.top, isOnStepRoute, state.active, state.stepIndex, viewportHeight, viewportWidth]);

  React.useEffect(() => {
    if (!state.active || isOnStepRoute) return;
    router.push(activeStep.path as any);
  }, [activeStep.path, isOnStepRoute, router, state.active]);

  React.useEffect(() => setCollapsed(false), [state.stepIndex]);

  const goToStep = (stepIndex: number) => {
    const bounded = Math.max(
      0,
      Math.min(LEARNING_TOUR_STEPS.length - 1, stepIndex),
    );
    writeLearningTourState(true, bounded);
    setState({ active: true, stepIndex: bounded });
    router.push(
      (LEARNING_TOUR_STEPS[bounded] ?? LEARNING_TOUR_STEPS[0]).path as any,
    );
  };

  const next = () => {
    if (state.stepIndex >= LEARNING_TOUR_STEPS.length - 1) {
      closeTour();
      return;
    }
    goToStep(state.stepIndex + 1);
  };

  if (!state.active) return null;

  const targetPosition: ViewStyle = targetRect
    ? {
        top: targetRect.top - 6,
        left: Math.max(4, targetRect.left - 6),
        width: targetRect.width + 12,
        height: targetRect.height + 12,
      }
    : {};
  const sheetPosition: ViewStyle = viewportWidth >= 900
    ? { top: insets.top + 18, right: 20, left: "auto" as any, width: 380 }
    : activeStep.route === "flo"
      ? {
          top: Math.max(insets.top + 12, Math.min(150, viewportHeight * 0.2)),
          left: 12,
          right: 12,
        }
      : { bottom: insets.bottom + 92, left: 12, right: 12 };

  return (
    <View pointerEvents="box-none" style={styles.learningLayer}>
      {Platform.OS === "web" && targetRect ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={[styles.learningTarget, targetPosition]}
        >
          <View style={styles.learningTargetRing} />
          <Feather
            name="mouse-pointer"
            size={24}
            color="#f8fafc"
            style={styles.learningCursor}
          />
          <Text style={styles.learningTargetText}>Tap here</Text>
        </View>
      ) : null}
      <View
        accessibilityViewIsModal
        accessibilityLiveRegion="polite"
        style={[
          styles.learningSheet,
          collapsed && styles.learningSheetCollapsed,
          sheetPosition,
          { backgroundColor: colors.card, borderColor: colors.border, maxHeight: Math.max(140, viewportHeight * 0.74 - insets.bottom) },
        ]}
      >
        <FloDialogHeader
          topic={`Tour · ${state.stepIndex + 1} of ${LEARNING_TOUR_STEPS.length}`}
          accessory={
            <View style={styles.learningHeader}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setCollapsed((value) => !value)}
                style={styles.learningClose}
                hitSlop={8}
                accessibilityLabel={
                  collapsed ? "Expand Guided Tour" : "Minimize Guided Tour"
                }
              >
                <Feather
                  name={collapsed ? "chevron-down" : "chevron-up"}
                  size={18}
                  color="#cbd5e1"
                />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={closeTour}
                style={styles.learningClose}
                hitSlop={8}
                accessibilityLabel="Close Guided Tour"
              >
                <Feather name="x" size={18} color="#cbd5e1" />
              </Pressable>
            </View>
          }
        />
        {!collapsed ? (
          <ScrollView key={activeStep.route} keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }}>
            <Text style={[styles.learningTitle, { color: colors.foreground }]}>{activeStep.title} · {activeStep.focus}</Text>
            <Text style={[styles.learningBody, { color: colors.mutedForeground }]}>{activeStep.floSays}</Text>
            <View style={styles.learningTryRow}>
              <Feather name="mouse-pointer" size={15} color={colors.primary} />
              <Text style={[styles.learningTryText, { color: colors.foreground }]}>{activeStep.tryThis}</Text>
            </View>
            <View style={styles.learningActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous guided tour step"
                onPress={() => goToStep(state.stepIndex - 1)}
                disabled={state.stepIndex === 0}
                style={[
                  styles.learningSecondary,
                  { opacity: state.stepIndex === 0 ? 0.42 : 1 },
                ]}
              >
                <Text style={styles.learningSecondaryText}>Back</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  state.stepIndex >= LEARNING_TOUR_STEPS.length - 1
                    ? "Finish guided tour"
                    : "Next guided tour step"
                }
                onPress={next}
                style={[
                  styles.learningPrimary,
                  { backgroundColor: colors.primary },
                ]}
              >
                <Text
                  style={[
                    styles.learningPrimaryText,
                    { color: colors.primaryForeground },
                  ]}
                >
                  {state.stepIndex >= LEARNING_TOUR_STEPS.length - 1
                    ? "Finish"
                    : "Next"}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        ) : null}
      </View>
    </View>
  );
}

function TabContent() {
  const { width: viewportWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const router = useRouter();
  const segments = useSegments();
  const { view } = useGlobalSearchParams<{ view?: string }>();
  const showingDebt = segments[segments.length - 1] === "bills" && view === "debt";
  const { user } = useAuth();
  const {
    loading,
    startupCoreReady,
    loadError,
    dataUpdatedAt,
    retryBudgetLoad,
    demoMode,
    activeHousehold,
    settings,
    transactions,
    autoMatchingTransactionIds,
    pendingBankTransactions,
    pendingPlanMatches,
    getMonthlyBills,
    getBillOccurrencesInMonth,
    getBillEffectiveMonthlyTotal,
    getDebtMonthSettlements,
    getPaidAmount,
  } = useBudget();
  const {
    dashboardSnapshotDemanded,
    dashboardSnapshotStartupSettled,
    dashboardSnapshotTargetKey,
  } = useDashboardFinancialSnapshotStatus();
  const { newFeedbackCount } = useFeedbackBadge();
  const themeMode = useEffectiveThemeMode();
  const isDark = themeMode === "dark";
  const isIOS = Platform.OS === "ios";
  const isWeb = Platform.OS === "web";
  const isDesktop = useDesktopExperience();
  const nativeTabMetrics = nativeTabBarMetrics(insets.bottom);
  const isIosWeb =
    isWeb &&
    typeof navigator !== "undefined" &&
    /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const webTabMetrics = webTabBarMetrics(insets.bottom, isIosWeb);
  const activityReviewCount = React.useMemo(
    () => countReviewQueue(transactions, todayIsoDate(), undefined, autoMatchingTransactionIds),
    [transactions, autoMatchingTransactionIds],
  );
  const pendingAlertCount = React.useMemo(
    () =>
      unmatchedPendingTransactions(pendingPlanMatches, pendingBankTransactions)
        .length,
    [pendingBankTransactions, pendingPlanMatches],
  );
  const activityAlertCount = activityReviewCount + pendingAlertCount;
  const { overdueBillCount, overdueDebtCount } = React.useMemo(() => {
    const now = new Date();
    const month = now.getMonth();
    const year = now.getFullYear();
    const protectedOccurrences = pendingOccurrenceKeySet(
      pendingPlanMatches,
      pendingBankTransactions,
    );
    const debtSettlements = getDebtMonthSettlements(month, year);
    const monthlyBills = getMonthlyBills(month, year);
    const occurrences = buildOverdueBillOccurrences(
      monthlyBills.map((bill) => {
        const occurrenceDays = getBillOccurrencesInMonth(bill, month, year);
        const debtSettlement = bill.is_debt
          ? debtSettlements.get(bill.id)
          : undefined;
        return {
          billId: bill.id,
          name: bill.name,
          closed: bill.is_debt && bill.balance <= 0.009,
          occurrenceDays,
          plannedTotal: bill.is_debt
            ? (debtSettlement?.configuredObligation
              ?? requiredDebtPlanTotal(bill, occurrenceDays.length))
            : getBillEffectiveMonthlyTotal(bill, month, year),
          paidTotal: bill.is_debt
            ? (debtSettlement?.paidAmount ?? getPaidAmount(bill.id, month, year))
            : getPaidAmount(bill.id, month, year),
          occurrences: debtSettlement?.occurrences?.map(occurrence => ({
            day: Number(occurrence.occurrenceDate.slice(8, 10)),
            requiredAmount: occurrence.configuredObligation,
            paidAmount: occurrence.paidAmount,
          })),
        };
      }),
      month,
      year,
      now.getDate(),
    ).filter(
      (occurrence) =>
        !protectedOccurrences.has(
          `${occurrence.billId}:${occurrence.occurrenceDate}`,
        ),
    );
    // Keep a single alert per overdue account, after settlement and pending-match exclusions.
    const grouped = groupOverdueBills(occurrences);
    const debtIds = new Set(monthlyBills.filter(bill => bill.is_debt).map(bill => bill.id));
    const overdueDebtCount = grouped.filter(alert => debtIds.has(alert.billId)).length;
    return { overdueBillCount: grouped.length - overdueDebtCount, overdueDebtCount };
  }, [
    getBillEffectiveMonthlyTotal,
    getBillOccurrencesInMonth,
    getDebtMonthSettlements,
    getMonthlyBills,
    getPaidAmount,
    pendingBankTransactions,
    pendingPlanMatches,
  ]);
  const notificationCount = appNotificationCount(
    activityAlertCount,
    overdueBillCount,
    overdueDebtCount,
    newFeedbackCount,
  );
  const [workspaceMounted, setWorkspaceMounted] = React.useState(false);
  const [revealedWorkspace, setRevealedWorkspace] = React.useState<{
    scopeKey: string;
    generation: number;
    contentKey: string;
  } | null>(null);
  const [webStartupCoverGeneration, setWebStartupCoverGeneration] =
    React.useState(() => currentWebStartupCoverGeneration());
  const workspaceScopeKey = user
    ? `${user.id}:${activeHousehold?.householdId ?? "personal"}`
    : null;
  const workspaceContentKey = dashboardSnapshotDemanded
    ? `dashboard:${dashboardSnapshotTargetKey ?? "pending"}`
    : `route:${segments.join("/")}`;
  const workspaceReadyToReveal = webWorkspaceRevealTokenIsReady({
    revealed: revealedWorkspace,
    currentScopeKey: workspaceScopeKey,
    currentGeneration: webStartupCoverGeneration,
    currentContentKey: workspaceContentKey,
    coverArmed: Platform.OS === "web" && webStartupCoverReason() !== null,
  });
  const workspaceInteractionReady = workspaceReadyToReveal;

  React.useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const handleStartupCoverArmed = (event: Event) => {
      const detail = (event as CustomEvent<WebStartupCoverArmedDetail>).detail;
      setWebStartupCoverGeneration(
        Number.isSafeInteger(detail?.generation)
          ? detail.generation
          : currentWebStartupCoverGeneration(),
      );
    };
    window.addEventListener(WEB_STARTUP_COVER_ARMED_EVENT, handleStartupCoverArmed);
    // Close the layout-effect-before-passive-listener race on initial mount.
    setWebStartupCoverGeneration(currentWebStartupCoverGeneration());
    return () => {
      window.removeEventListener(WEB_STARTUP_COVER_ARMED_EVENT, handleStartupCoverArmed);
    };
  }, []);

  React.useEffect(() => {
    const coverArmed = Platform.OS === "web" && webStartupCoverReason() !== null;
    const readinessSatisfied = Boolean(
      dataUpdatedAt
      && startupCoreReady
      && workspaceMounted
      && dashboardSnapshotStartupSettled,
    );
    if (!readinessSatisfied) {
      setRevealedWorkspace((current) =>
        nextWebWorkspaceRevealToken({
          revealed: current,
          currentScopeKey: workspaceScopeKey,
          currentGeneration: webStartupCoverGeneration,
          currentContentKey: workspaceContentKey,
          readinessSatisfied: false,
          coverArmed,
        }),
      );
      return;
    }

    // The document cover remains the only web loader until the exact-scope
    // usable core and mounted destination have completed two frames. After reveal,
    // same-scope background refresh state is deliberately monotonic.
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        setRevealedWorkspace((current) =>
          nextWebWorkspaceRevealToken({
            revealed: current,
            currentScopeKey: workspaceScopeKey,
            currentGeneration: webStartupCoverGeneration,
            currentContentKey: workspaceContentKey,
            readinessSatisfied: true,
            coverArmed,
          }),
        );
      });
    });

    return () => {
      cancelAnimationFrame(firstFrame);
      if (secondFrame) cancelAnimationFrame(secondFrame);
    };
  }, [
    dashboardSnapshotStartupSettled,
    dataUpdatedAt,
    startupCoreReady,
    webStartupCoverGeneration,
    workspaceContentKey,
    workspaceMounted,
    workspaceScopeKey,
  ]);

  React.useEffect(() => {
    if (Platform.OS !== "web" || !workspaceScopeKey) return;
    publishWebWorkspaceReadiness(
      workspaceScopeKey,
      workspaceReadyToReveal,
      webStartupCoverGeneration,
    );
    return () => {
      publishWebWorkspaceReadiness(
        workspaceScopeKey,
        false,
        webStartupCoverGeneration,
      );
    };
  }, [webStartupCoverGeneration, workspaceReadyToReveal, workspaceScopeKey]);

  React.useEffect(() => {
    if (!dataUpdatedAt) return;
    void syncAppBadge(notificationCount);
  }, [dataUpdatedAt, notificationCount]);

  React.useEffect(
    () => () => {
      void clearAppBadge();
    },
    [],
  );

  return (
    <View
      style={[styles.tabTransitionRoot, { backgroundColor: colors.background }]}
    >
      <View style={styles.tabTransitionContent}>
        <View
          accessibilityElementsHidden={!workspaceInteractionReady}
          importantForAccessibility={
            workspaceInteractionReady ? "auto" : "no-hide-descendants"
          }
          style={styles.tabTransitionContent}
        >
        <ConnectivityBanner desktop={isDesktop} />
        <AppDiscoveryProvider>
        <ResponsiveDesktopChrome enabled={isDesktop}>
          <View
            onLayout={() => setWorkspaceMounted(true)}
            style={styles.tabsFrame}
          >
          <OverdueDebtCountContext.Provider value={overdueDebtCount}>
          <Tabs
            backBehavior="history"
            detachInactiveScreens
            screenListeners={{
              tabPress: () => {
                void Haptics.selectionAsync();
              },
            }}
            screenOptions={{
              animation: "none",
              freezeOnBlur: !isWeb,
              lazy: true,
              sceneStyle: {
                backgroundColor: colors.background,
              },
              tabBarActiveTintColor: showingDebt ? colors.mutedForeground : colors.primary,
              tabBarInactiveTintColor: colors.mutedForeground,
              headerShown: false,
              tabBarShowLabel: true,
              tabBarLabelPosition: isWeb ? "below-icon" : undefined,
              tabBarLabelStyle: {
                fontFamily: "Inter_600SemiBold",
                fontSize: viewportWidth >= 390 ? 11 : tabBarLabelSize(viewportWidth),
                marginTop: 1,
                width: "100%",
                textAlign: "center",
                ...(isWeb ? { lineHeight: 12, minHeight: 12, flexShrink: 0 } : {}),
              },
              tabBarItemStyle: {
                flex: 1,
                flexBasis: 0,
                minWidth: 0,
                paddingVertical: 6,
                borderRadius: 18,
              },
              tabBarIconStyle: {
                width: 28,
                height: 28,
                ...(isWeb ? { flexShrink: 0 } : {}),
              },
              tabBarStyle: {
                display: isDesktop ? "none" : "flex",
                position: "absolute",
                left: 0,
                right: 0,
                bottom: 0,
                backgroundColor: isIOS ? "transparent" : colors.card,
                borderTopWidth: 1,
                borderTopColor: colors.border,
                shadowColor: "#193e46",
                shadowOffset: { width: 0, height: -4 },
                shadowOpacity: 0.05,
                shadowRadius: 16,
                elevation: 5,
                paddingHorizontal: 6,
                overflow: "visible",
                ...(isWeb
                  ? {
                      height: webTabMetrics.height,
                      paddingTop: webTabMetrics.paddingTop,
                      paddingBottom: webTabMetrics.paddingBottom,
                    }
                   : {
                      height: nativeTabMetrics.height,
                      paddingTop: 6,
                      paddingBottom: nativeTabMetrics.paddingBottom,
                    }),
              },
              tabBarBackground: () =>
                isIOS ? (
                  <BlurView
                    intensity={100}
                    tint={isDark ? "dark" : "light"}
                    style={StyleSheet.absoluteFill}
                  />
                ) : null,
            }}
          >
            {MOBILE_RIBBON_ITEMS.map((item) => {
              const tab = item.name === "transactions" ? { ...item, ...planningTabPresentation(settings.zeroBasedBudgetEnabled) } : item;
              const isAdd = tab.name === "add";
              const isBills = tab.name === "bills";
              const isActivity = tab.name === "transactions";
              const badge = isBills
                ? tabBadgeValue(overdueBillCount)
                : isActivity
                  ? tabBadgeValue(activityAlertCount)
                  : undefined;
              return (
                <Tabs.Screen
                  key={tab.name}
                  name={tab.name}
                  listeners={isBills && !isDesktop ? {
                    tabPress: event => {
                      // Bills and Debt share a route. An already-focused Bills tab
                      // must reset the view when tapped from Debt, too.
                      event.preventDefault();
                      router.navigate({ pathname: "/(tabs)/bills", params: { view: "bills" } });
                    },
                  } : undefined}
                  options={{
                    title: tab.title,
                    tabBarLabel: tabBarDisplayLabel(tab.title, viewportWidth),
                    tabBarIcon: isAdd
                      ? undefined
                      : ({ color }) => (
                          <Feather name={tab.name === "index" ? "grid" : tab.icon} size={22} color={color} />
                        ),
                    tabBarButton: isAdd
                      ? () => (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Add to FlowLedger"
                            onPress={() => {
                              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                              router.push({
                                pathname: "/(tabs)",
                                params: { add: "1" },
                              } as any)
                            }}
                            style={({ pressed }) => [
                              styles.addTabSlot,
                              { opacity: pressed ? 0.78 : 1 },
                            ]}
                          >
                            <View
                              style={[
                                styles.addTabButton,
                                {
                                  backgroundColor: colors.primary,
                                  shadowColor: colors.primary,
                                  shadowOffset: { width: 0, height: 4 },
                                  shadowOpacity: 0.17,
                                  shadowRadius: 10,
                                },
                              ]}
                            >
                              <Feather
                                name="plus"
                                size={27}
                                color={colors.primaryForeground}
                              />
                            </View>
                          </Pressable>
                        )
                      : undefined,
                    tabBarBadge: badge,
                    tabBarBadgeStyle: badge ? styles.alertTabBadge : undefined,
                    tabBarAccessibilityLabel: isActivity && badge
                      ? `${tab.title}, ${activityReviewCount} item${activityReviewCount === 1 ? "" : "s"} need review and ${pendingAlertCount} unmatched transaction${pendingAlertCount === 1 ? "" : "s"} pending`
                      : isBills && badge
                        ? `Bills, ${overdueBillCount} past-due bill${overdueBillCount === 1 ? "" : "s"} need action`
                        : tab.title,
                  }}
                />
              );
            })}
            <Tabs.Screen name="accounts" options={{ href: null }} />
            <Tabs.Screen name="transfers" options={{ href: null }} />
            <Tabs.Screen name="more" options={{ href: null }} />
            <Tabs.Screen name="reports" options={{ href: null }} />
            <Tabs.Screen name="review" options={{ href: null }} />
            <Tabs.Screen name="flo" options={{ href: null }} />
            <Tabs.Screen name="category-budget" options={{ href: null }} />
            <Tabs.Screen
              name="zero-budget-lab"
              options={{ href: null, tabBarStyle: { display: "none" } }}
            />
            <Tabs.Screen
              name="how-flowledger-works"
              options={{ href: null, tabBarStyle: { display: "none" } }}
            />
          </Tabs>
          </OverdueDebtCountContext.Provider>
          {!loading ? <FloLauncher desktop={isDesktop} /> : null}
          </View>
        </ResponsiveDesktopChrome>
        </AppDiscoveryProvider>
        {demoMode && !isStoreCaptureMode() ? <DemoModeBanner /> : null}
        <PlanPreviewBanner />
        <SaveStatusBanner />
        <DecisionDueModal />
        <GuidedTour />
        </View>
        {loadError ? (
          <View style={styles.workspaceErrorOverlay}>
            <BudgetLoadDelayScreen onRetry={retryBudgetLoad} />
          </View>
        ) : Platform.OS !== "web" && !workspaceReadyToReveal ? (
          <View style={styles.nativeWorkspaceLoadingOverlay}>
            <AppLoadingIntro
              phase="workspace"
              accessibilityLabel="FlowLedger is opening your plan"
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function ResponsiveDesktopChrome({
  enabled,
  children,
}: {
  enabled: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  if (!enabled) return <>{children}</>;

  return (
    <React.Suspense
      fallback={<AppLoadingIntro phase="workspace" accessibilityLabel="FlowLedger is opening your workspace" />}
    >
      <DesktopChrome onAdd={action => router.push(desktopAddDestination(action))}>
        {children}
      </DesktopChrome>
    </React.Suspense>
  );
}

export default function TabLayout() {
  return (
    <FeedbackBadgeProvider>
      <TabContent />
    </FeedbackBadgeProvider>
  );
}

const styles = StyleSheet.create({
  tabTransitionRoot: {
    flex: 1,
    backgroundColor: "#050816",
  },
  tabTransitionContent: {
    flex: 1,
  },
  tabsFrame: {
    flex: 1,
    minWidth: 0,
  },
  workspaceErrorOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
  },
  nativeWorkspaceLoadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
  },
  alertTabBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#ef4444",
    color: "#ffffff",
    fontFamily: "Inter_800ExtraBold",
    fontSize: 10,
    lineHeight: 18,
  },
  addTabSlot: {
    flex: 1,
    flexBasis: 0,
    minWidth: 50,
    alignItems: "center",
    justifyContent: "center",
  },
  addTabButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    elevation: 4,
  },
  loadingScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#050816",
  },
  loadingLogo: {
    width: 118,
    height: 118,
    marginBottom: 14,
    backgroundColor: "transparent",
  },
  loadErrorTitle: {
    fontSize: 24,
    fontWeight: "900",
    marginTop: 14,
  },
  loadErrorBody: {
    maxWidth: 320,
    textAlign: "center",
    fontSize: 14,
    lineHeight: 20,
    marginTop: 8,
  },
  loadDelaySpinner: {
    marginTop: 18,
  },
  loadRetryButton: {
    minWidth: 160,
    minHeight: 48,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 14,
    paddingHorizontal: 22,
  },
  loadRetryText: {
    fontSize: 16,
    fontWeight: "800",
  },
  demoBanner: {
    position: "absolute",
    top: Platform.OS === "ios" ? 54 : 14,
    left: 14,
    right: 14,
    zIndex: 80,
    borderWidth: 1,
    borderRadius: 18,
    padding: 12,
    backgroundColor: "rgba(15,23,42,0.96)",
    shadowColor: "#2563eb",
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  demoBannerHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  demoBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 5,
    backgroundColor: "rgba(37,99,235,0.22)",
  },
  demoBadgeText: {
    color: "#bfdbfe",
    fontSize: 11,
    fontWeight: "800",
  },
  demoBannerTitle: {
    flex: 1,
    color: "#f8fafc",
    fontSize: 14,
    fontWeight: "800",
  },
  demoBannerBody: {
    color: "#cbd5e1",
    fontSize: 13,
    lineHeight: 18,
    marginTop: 8,
  },
  demoExplainCard: {
    borderWidth: 1,
    borderColor: "rgba(56,189,248,0.18)",
    borderRadius: 14,
    backgroundColor: "rgba(15,23,42,0.74)",
    padding: 10,
    marginTop: 10,
  },
  demoExplainHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  demoExplainTitle: {
    flex: 1,
    color: "#f8fafc",
    fontSize: 13,
    fontWeight: "800",
  },
  demoTapHint: {
    color: "#93c5fd",
    fontSize: 11,
    fontWeight: "700",
    marginTop: 8,
  },
  demoButtonRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 10,
  },
  demoSmallButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
    backgroundColor: "rgba(30,41,59,0.9)",
    borderWidth: 1,
    borderColor: "rgba(148,163,184,0.18)",
  },
  demoSmallButtonText: {
    color: "#dbeafe",
    fontSize: 12,
    fontWeight: "800",
    textAlign: "center",
  },
  demoPrimaryButton: {
    backgroundColor: "#2563eb",
    borderColor: "#60a5fa",
  },
  demoPrimaryButtonText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "800",
    textAlign: "center",
  },
  learningLayer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 110,
  },
  learningTarget: {
    position: "absolute",
    width: 66,
    height: 66,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1,
  },
  learningTargetRing: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: "#a78bfa",
    backgroundColor: "rgba(167,139,250,0.12)",
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 4,
  },
  learningCursor: {
    position: "absolute",
    top: 34,
    right: 2,
    textShadowColor: "#020617",
    textShadowRadius: 5,
  },
  learningTargetText: {
    position: "absolute",
    bottom: -24,
    color: "#e0f2fe",
    backgroundColor: "rgba(2,6,23,0.88)",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    fontSize: 10,
    fontWeight: "900",
  },
  learningSheet: {
    position: "absolute",
    zIndex: 2,
    left: 12,
    right: 12,
    borderWidth: 1,
    borderRadius: 24,
    padding: 14,
    backgroundColor: "rgba(15,23,42,0.96)",
    shadowColor: "#000",
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  learningSheetCollapsed: { padding: 6 },
  learningHeader: { flexDirection: "row", alignItems: "center", gap: 4 },
  learningTitle: { fontSize: 16, lineHeight: 21, fontFamily: "Inter_700Bold", marginTop: 12 },
  learningClose: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(148,163,184,0.12)",
  },
  learningBody: { fontFamily: "Inter_400Regular", fontSize: 14, lineHeight: 20, marginTop: 6 },
  learningTryRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
    marginTop: 8,
    padding: 8,
    borderRadius: 14,
    backgroundColor: "rgba(167,139,250,0.10)",
    borderWidth: 1,
    borderColor: "rgba(167,139,250,0.24)",
  },
  learningTryText: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: "Inter_600SemiBold" },
  learningActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 8,
  },
  learningSecondary: {
    flex: 1,
    minHeight: 44,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(148,163,184,0.22)",
    backgroundColor: "rgba(15,23,42,0.72)",
  },
  learningSecondaryText: {
    color: "#cbd5e1",
    fontSize: 14,
    fontWeight: "900",
  },
  learningPrimary: {
    flex: 1,
    minHeight: 44,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  learningPrimaryText: {
    fontSize: 14,
    fontWeight: "900",
  },
});
