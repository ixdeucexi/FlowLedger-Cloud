import { usePrivacyAlerts } from "@/hooks/usePrivacyAlerts";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyTextInput as TextInput, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
"use client";

import { LogoLibraryButton } from "@/components/LogoLibraryButton";
import { AppearanceSettings } from "@/components/AppearanceSettings";

import { parseMoneyInput } from "@/lib/moneyFormInput";
import { buildScheduledSubscriptionSummary, canCreateSubscriptionBill, subscriptionAmountLabel, subscriptionCandidateIsRegularBill } from "@/lib/subscriptionPresentation";
import { parseBillCsv } from "@/lib/billCsv";

import { StatementImportPanel, type StatementImportFeedback } from "@/components/StatementImportPanel";

import Feather from "@expo/vector-icons/Feather";
import { UpdateCenter } from "@/components/settings/UpdateCenter";
import { FloLauncherSetting } from "@/components/FloLauncherSetting";
import { AccountDeletionSetting } from "@/components/AccountDeletionSetting";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Haptics from "@/lib/haptics";
import * as Sharing from "expo-sharing";
import { useLocalSearchParams, usePathname, useRouter } from "expo-router";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { Modal, Platform, ScrollView, StyleSheet, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ConnectedBalanceList } from "@/components/ConnectedBalanceList";
import { BankConnectionManager } from "@/components/BankConnectionManager";
import { AccountModal } from "@/components/AccountModal";
import { AccountForecastSettings } from "@/components/AccountForecastSettings";
import { AdminMembershipTools } from "@/components/AdminMembershipTools";
import { BiometricLockSettings } from "@/components/BiometricLockSettings";
import { DataFreshnessLabel } from "@/components/DataFreshnessLabel";
import { FloLogo } from "@/components/FloLogo";
import { FeedbackManageModal } from "@/components/FeedbackManageModal";
import { IncomeModal } from "@/components/IncomeModal";
import { GoalModal } from "@/components/GoalModal";
import { HouseholdMemberActionsModal } from "@/components/HouseholdMemberActionsModal";
import { householdDisplayName } from "@/lib/householdNames";
import { HouseholdNicknameModal, type HouseholdNicknameTarget } from "@/components/HouseholdNicknameModal";
import { HouseholdNameModal, type HouseholdNameEditorTarget } from "@/components/HouseholdNameModal";
import { MembershipPanel } from "@/components/MembershipPanel";
import { FOUNDING_FREE_LAUNCH, FOUNDING_FREE_NAME, hasAdminProAccess } from "@/lib/launchMode";
import { isStoreCaptureMode } from "@/lib/demoMode";
import { NotificationSettings } from "@/components/NotificationSettings";
import { PayRaiseCelebrationModal } from "@/components/PayRaiseCelebrationModal";
import { MoreHub } from "@/components/settings/MoreHub";
import { SettingsSectionHeader } from "@/components/settings/SettingsSectionHeader";
import { PlanFeatureGate } from "@/components/PlanFeatureGate";
import { PremiumBackdrop } from "@/components/PremiumBackdrop";
import { ReviewCenter } from "@/components/ReviewCenter";
import { PWA_INSTALL_EVENT } from "@/components/PwaInstallPrompt";
import { PlaidConnectionRecovery } from "@/components/PlaidConnectionRecovery";
import { PlaidLinkButton } from "@/components/PlaidLinkButton";
import { RecentlyDeletedTransactions } from "@/components/RecentlyDeletedTransactions";
import { RecentChanges } from "@/components/RecentChanges";
import colors from "@/constants/colors";
import type { Account, IncomeItem, Goal } from "@/context/BudgetContext";
import { useBudget } from "@/context/BudgetContext";
import { useMembership } from "@/context/MembershipContext";
import { useAuth } from "@/context/AuthContext";
import { useAppDiscovery } from "@/context/AppDiscoveryContext";
import {
  useThemeMode,
} from "@/context/ThemeContext";
import { useFeedbackBadge } from "@/context/FeedbackBadgeContext";
import { useColors } from "@/hooks/useColors";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import { useSetupReadiness } from "@/hooks/useSetupReadiness";
import { useLocalDay } from "@/hooks/useLocalDay";
import { goalFundingCushion, parseGoalContribution, goalContributionSnapshotMatches, goalContributionStepReducer } from "@/lib/goalFundingReview";
import { isCashFlowTransaction } from "@/lib/billMatching";
import { overlayActivity } from "@/lib/overlayActivity";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { localDateString } from "@/lib/dateLabels";
import { householdActivityHeadline } from "@/lib/householdActivity";
import { parseStatementCsv } from "@/lib/accounts";
import { orderActiveDebtsForStrategy } from "@/lib/debtOrder";
import { resetFloHouseholdMemory } from "@/lib/floChat";
import { floAiConsentStorageKey } from "@/lib/floAiConsent";
import { DEFAULT_FLO_PREFERENCES, saveFloPreferences } from "@/lib/floPreferences";
import {
  getLatestIncomeChange,
  getLatestRecordedIncomeAmount,
  incomeAmountToMonthly,
} from "@/lib/schedule";
import { startLearningTour } from "@/lib/learningTour";
import { confirmAction } from "@/lib/confirmAction";
import {
  type HouseholdInviteRole,
  type HouseholdRole,
  canLeaveHousehold,
  canManageHouseholdMembers,
  canRemoveHouseholdMember,
  householdAssignableRolesFor,
  householdInviteRolesFor,
  householdRoleLabel,
} from "@/lib/householdPermissions";

import {
  loadOnboardingPreferences,
  readOnboardingPreferences,
} from "@/lib/onboardingPreferences";
import { readInterfacePreferences, updateInterfacePreferences } from "@/lib/interfacePreferences";
import { createSettingsRestoreGuard, requestedSettingsSection, restoreSavedSettingsSection, settingsSectionOwnsPathname } from "@/lib/settingsNavigation";
import {
  getForecastSafetyLayout,
  isCompactSettingsLayout,
  shouldStackAccountControls,
} from "@/lib/settingsLayout";
import {
  SETTINGS_SECTIONS,
  attentionCountStatus,
  formatCountStatus,
  type SettingsDestinationId,
  type SettingsSectionId,
  type SettingsStatus,
} from "@/lib/settingsHub";
import { categoryMatches, protectedCategoryReason } from "@/lib/categoryCatalog";
import { supabase } from "@/lib/supabase";
import { assertFinancialMutationOnline } from "@/lib/networkStatus";
import {
  createSubscriptionBillAtomically,
  fundGoalAtomically,
} from "@/lib/atomicFinancialMutations";
import {
  applyMatchMemory,
  matchedOccurrenceAllocations,
  occurrenceKey,
  prioritizeSavedBillTarget,
  rankReviewTargets,
  transactionCategoryParts,
  type RankedReviewTarget,
  type ReviewTarget,
} from "@/lib/reviewCenter";
import { flowLedgerUserGuideTarget } from "@/lib/userGuide";
import {
  type AppFeedbackRow,
  type FeedbackAdminFilter,
  type FeedbackManagementAction,
  type FeedbackType,
  FEEDBACK_TYPES,
  canSubmitFeedback,
  feedbackStatusLabel,
  feedbackStatusMessage,
  customerFeedbackReply,
  sanitizeFeedbackMessage,
} from "@/lib/feedback";
import { manageFeedback, submitFeedback } from "@/lib/feedbackApi";
import {
  buildGoalFundingPlans,
  buildMonthlyMoneyInsights,
  buildReportsSummary,
  buildSmartReminders,
  detectSubscriptions,
  evaluateForecastReadiness,
  normalizeMerchant,
  subscriptionNeedsCleanup,
  type SubscriptionCandidate,
} from "@/lib/competitiveGrowth";
import { buildCategoryPlan } from "@/lib/categoryPlanning";
import { importedSubscriptionDecisionUpdate, importedSubscriptionMetadata, mergeImportedSubscriptionCandidates, parseImportedSubscriptionCandidates, type ImportedSubscriptionCandidate } from "@/lib/importedSubscriptionCandidates";
import { PLAID_CONNECTION_RESULT_EVENT } from "@/lib/plaidOAuth";

const DesktopSettingsDirectory = React.lazy(() => import("@/components/desktop/DesktopSettingsDirectory"));
const ReportsInsightsView = React.lazy(() =>
  import("@/components/ReportsInsightsView").then(module => ({ default: module.ReportsInsightsView })),
);

const FREQ_LABELS: Record<string, string> = {
  monthly: "Forecast",
  biweekly: "Biweekly",
  weekly: "Weekly",
};

const BACKUP_COMPLETE_KEY = "flowledger_backup_exported";
type SubscriptionDecision =
  | "keep"
  | "not_subscription"
  | "cancelled"
  | "bill_created";

type SubscriptionDecisionRow = {
  merchant: string;
  status:
    | "review"
    | "keep"
    | "cancel_manually"
    | "convert_to_bill"
    | "not_subscription";
};

type SubscriptionBillLinkRow = {
  merchant_key: string;
  bill_id: string;
};

function normalizeStorageMap<T extends string>(
  value: unknown,
): Record<string, T> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.entries(value as Record<string, unknown>).reduce<
    Record<string, T>
  >((acc, [key, val]) => {
    if (typeof val === "string") acc[key] = val as T;
    return acc;
  }, {});
}

function subscriptionKey(subscription: SubscriptionCandidate) {
  return normalizeMerchant(subscription.merchant);
}

function newestTransactionDate(
  ids: string[],
  transactions: Array<{ id: string; date: string }>,
) {
  return transactions
    .filter((transaction) => ids.includes(transaction.id))
    .map((transaction) => transaction.date)
    .sort()
    .at(-1);
}

function stableUuidFromString(seed: string) {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < seed.length; i += 1) {
    const code = seed.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ code, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ code, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ code, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ code, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  const chunks = [h1 ^ h2 ^ h3 ^ h4, h2 ^ h1, h3 ^ h1, h4 ^ h1]
    .map((value) => (value >>> 0).toString(16).padStart(8, "0"))
    .join("");
  return `${chunks.slice(0, 8)}-${chunks.slice(8, 12)}-4${chunks.slice(13, 16)}-a${chunks.slice(17, 20)}-${chunks.slice(20, 32)}`;
}

function subscriptionStatusToDecision(
  status: SubscriptionDecisionRow["status"],
): SubscriptionDecision | null {
  if (status === "keep") return "keep";
  if (status === "cancel_manually") return "cancelled";
  if (status === "convert_to_bill") return "bill_created";
  if (status === "not_subscription") return "not_subscription";
  return null;
}

function subscriptionDecisionToStatus(
  decision: SubscriptionDecision,
): SubscriptionDecisionRow["status"] {
  if (decision === "cancelled") return "cancel_manually";
  if (decision === "bill_created") return "convert_to_bill";
  return decision;
}

const VISIBLE_SETTINGS_SECTIONS = SETTINGS_SECTIONS;
const FINANCIAL_DATA_SECTIONS = new Set<SettingsSectionId>([
  "overview",
  "plaid",
  "accounts",
  "money",
  "review",
  "buckets",
  "subscriptions",
  "reports",
  "goals",
  "backup",
  "deleted",
  "recent_changes",
  "admin",
]);

function isSettingsSectionId(value: unknown): value is SettingsSectionId {
  return (
    value === "overview" ||
    VISIBLE_SETTINGS_SECTIONS.some((section) => section.id === value)
  );
}

function csvCell(value: unknown): string {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

function formatMemberDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function formatIncomeEffectiveFrom(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month) return value;
  return new Date(year, month - 1, day || 1, 12).toLocaleDateString(undefined, {
    month: "short",
    ...(day ? { day: "numeric" as const } : {}),
    year: "numeric",
  });
}

function formatActivityTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export default function MoreScreen({
  initialSection,
}: {
  initialSection?: SettingsSectionId;
} = {}) {
  const { alert: privacyAlert, formError: privacyFormError } = usePrivacyAlerts();

  const c = useColors();
  const insets = useSafeAreaInsets();
  const { width: viewportWidth, fontScale } = useWindowDimensions();
  const desktop = useDesktopExperience();
  // The invite field and button sit inside both the account card and a nested panel.
  // Allow for the full sidebar, page padding and the gap between desktop panels.
  const accountPaneWidth = desktop ? (viewportWidth - 232 - 48 - 18) / 2 : viewportWidth;
  const inviteWidth = (accountPaneWidth - 2 * (16 + 12 + 2)) / Math.max(1, fontScale);
  const stackCompactAccountControls = shouldStackAccountControls(inviteWidth);
  const forecastSafetyLayout = useMemo(
    () => getForecastSafetyLayout(viewportWidth),
    [viewportWidth],
  );
  const router = useRouter();
  const pathname = usePathname();
  const settingsRouteActive = settingsSectionOwnsPathname(pathname, initialSection);
  const { openCommands, openNotifications, openSearch, unreadNotificationCount } = useAppDiscovery();
  const routeParams = useLocalSearchParams<{
    section?: string;
    feedback?: string;
    add?: string;
    reviewFilter?: string;
    reviewTransactionId?: string;
    closeBucketId?: string;
    closeBucketScope?: string;
    closeBucketAt?: string;
  }>();
  const { themeMode, presetName } = useThemeMode();
  const {
    enabled: hapticsEnabled,
    ready: hapticsReady,
    setEnabled: setHapticsEnabled,
  } = Haptics.useHapticsPreference();
  const { signOut, user, demoMode: authDemoMode } = useAuth();
  const { newFeedbackCount, refreshFeedbackCount } = useFeedbackBadge();
  const {
    actualPlan,
    hasFoundingAccess,
    effectiveTier,
    isAdmin: feedbackAdmin,
    loading: membershipLoading,
    previewTier,
    accessReady: membershipAccessReady,
    isFeatureLocked,
  } = useMembership();
  const adminProAccess = hasAdminProAccess(actualPlan);
  const {
    bills,
    transactions,
    deletedTransactions,
    overrides,
    incomes,
    goals,
    addGoal,
    updateGoal,
    deleteGoal,
    getPlanSimulationBaseline,
    loading: budgetLoading,
    loadError: budgetLoadError,
    importBills,
    settings,
    updateSettings,
    accounts,
    connectedBankAccounts,
    householdTimeZone,
    startupCoreReady,
    dataUpdatedAt,
    demoMode: budgetDemoMode,
    forecastConfidence,
    addIncome,
    updateIncome,
    deleteIncome,
    getMonthlyIncome,
    categories,
    addCategory,
    updateCategory,
    deleteCategory,
    addAccount,
    updateAccount,
    reconcileAccount,
    importStatementTransactions,
    households,
    householdMembers,
    householdActivity,
    householdDetailsReady,
    activeHousehold,
    householdRole,
    canEditHousehold,
    refreshHouseholds,
    refreshHouseholdActivity,
    switchHousehold,
    createHouseholdInvite,
    acceptHouseholdInvite,
    updateHouseholdMemberRole,
    removeHouseholdMember,
    leaveActiveHousehold,
    refreshBankData,
    getMonthlyBills,
    getBillOccurrencesInMonth,
    getBillMonthlyTotal,
    reconcileTransaction,
    retryBudgetLoad,
  } = useBudget();
  const { readiness: setupReadiness } = useSetupReadiness();

  const [incomeModalVisible, setIncomeModalVisible] = useState(false);
  const [zeroBudgetIntroVisible, setZeroBudgetIntroVisible] = useState(false);
  const [accountModalVisible, setAccountModalVisible] = useState(false);
  const [accountMode, setAccountMode] = useState<"add" | "edit" | "reconcile">(
    "add",
  );
  const [selectedAccount, setSelectedAccount] = useState<Account | null>(null);
  const [editIncome, setEditIncome] = useState<IncomeItem | null>(null);
  const [payRaiseNoticeVisible, setPayRaiseNoticeVisible] = useState(false);
  const [newCategory, setNewCategory] = useState("");
  const [renamingCategory, setRenamingCategory] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [categorySaveBusy, setCategorySaveBusy] = useState(false);
  const categoryMutationInFlightRef = useRef(false);
  const categoryDraftRef = useRef({ renamingCategory, renameValue });
  categoryDraftRef.current = { renamingCategory, renameValue };
  const categoryScopeKey = `${user?.id ?? ""}:${activeHousehold?.householdId ?? ""}:${activeHousehold?.budgetId ?? ""}`;
  const categoryScopeKeyRef = useRef(categoryScopeKey);
  categoryScopeKeyRef.current = categoryScopeKey;
  useEffect(() => {
    setNewCategory("");
    setRenamingCategory(null);
    setRenameValue("");
  }, [categoryScopeKey]);
  const [safetyFloorText, setSafetyFloorText] = useState(
    settings.safety_floor.toString(),
  );
  const [forecastHorizonText, setForecastHorizonText] = useState(
    settings.forecast_horizon_months.toString(),
  );
  const [onboardingPreferences, setOnboardingPreferences] = useState(() =>
    readOnboardingPreferences(),
  );
  const [activeSettingsSection, setActiveSettingsSection] =
    useState<SettingsSectionId>(() => initialSection ?? "overview");
  const settingsRestoreGuard = useRef(createSettingsRestoreGuard()).current;
  const requestedSection = requestedSettingsSection(
    routeParams.section,
    initialSection,
    Platform.OS === "web" && typeof window !== "undefined" ? window.location.search : undefined,
  );
  const settingsRequestKey = JSON.stringify([user?.id, activeHousehold?.householdId, requestedSection]);
  const settingsRequestKeyRef = useRef(settingsRequestKey);
  settingsRequestKeyRef.current = settingsRequestKey;
  const bucketCloseNavigationRef = useRef<{ bucketId?: string; scope?: string; request?: string } | null>(null);
  bucketCloseNavigationRef.current = {
    bucketId: Array.isArray(routeParams.closeBucketId) ? routeParams.closeBucketId[0] : routeParams.closeBucketId,
    scope: Array.isArray(routeParams.closeBucketScope) ? routeParams.closeBucketScope[0] : routeParams.closeBucketScope,
    request: Array.isArray(routeParams.closeBucketAt) ? routeParams.closeBucketAt[0] : routeParams.closeBucketAt,
  };
  const consumeBucketCloseRequest = useCallback((bucketId: string, scope: string, request: string) => {
    const pending = bucketCloseNavigationRef.current;
    if (!pending || pending.bucketId !== bucketId || pending.scope !== scope || pending.request !== request) return;
    bucketCloseNavigationRef.current = null;
    router.setParams({ closeBucketId: undefined, closeBucketScope: undefined, closeBucketAt: undefined });
  }, [router]);
  const requestedReviewTransactionId = Array.isArray(
    routeParams.reviewTransactionId,
  )
    ? routeParams.reviewTransactionId[0]
    : routeParams.reviewTransactionId;
  const requestedReviewFilterParam = Array.isArray(routeParams.reviewFilter)
    ? routeParams.reviewFilter[0]
    : routeParams.reviewFilter;
  const requestedReviewFilter =
    requestedReviewFilterParam === "income" ||
    requestedReviewFilterParam === "expense"
      ? requestedReviewFilterParam
      : "all";
  const settingsScrollRef = useRef<ScrollView>(null);
  const scrollToBucketManager = useCallback(() => {
    settingsScrollRef.current?.scrollTo({ y: 0, animated: true });
  }, []);
  const openSettingsSection = useCallback((sectionId: SettingsSectionId) => {
    // Invalidate synchronously: a preference promise can finish before the
    // router commits its new params and the previous effect cleans up.
    settingsRestoreGuard.invalidate();
    setActiveSettingsSection(sectionId);
    router.setParams({ section: sectionId === "overview" ? "" : sectionId });
    if (user && activeHousehold) {
      void updateInterfacePreferences(user.id, activeHousehold.householdId, {
        settingsSection: sectionId,
      });
    }
  }, [activeHousehold, router, settingsRestoreGuard, user]);
  // Keep this section's history listener stable while a bucket editor owns
  // nested entries. Its UI-driven history.back() must not also leave Settings.
  const bucketOverlayHistoryRef = useRef({ active: false, layers: new Set<string>() });
  const onBucketOverlayChange = useCallback((active: boolean) => {
    const owned = bucketOverlayHistoryRef.current;
    if (active && !owned.active) owned.layers.clear();
    owned.active = active;
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const layer: unknown = window.history.state?.flowledgerLayer;
    if (typeof layer !== "string" || !layer.startsWith("flowledger-editor-")) return;
    owned.layers.add(layer);
    if (layer.endsWith("-history")) owned.layers.add(layer.slice(0, -"-history".length));
  }, []);
  const logoLibraryActiveRef = useRef(false);
  const onLogoLibraryChange = useCallback((active: boolean) => {
    logoLibraryActiveRef.current = active;
  }, []);
  const customColorOverlayActiveRef = useRef(false);
  const onCustomColorOverlayChange = useCallback((active: boolean) => {
    customColorOverlayActiveRef.current = active;
  }, []);
  useBackDismiss(activeSettingsSection !== "overview" && settingsRouteActive, (event) => {
    // popstate may precede React's route update/effect cleanup. Check the
    // browser destination synchronously before writing any section params.
    if (Platform.OS === "web" && typeof window !== "undefined"
      && !settingsSectionOwnsPathname(window.location.pathname, initialSection)) return;
    // Review owns a page-level Back entry. A visible receipt or editor
    // above it must be dismissed before the page handles Back.
    if (activeSettingsSection === "review" && overlayActivity.getSnapshot()) return;
    if (logoLibraryActiveRef.current) return;
    // A color draft owns the top Back entry while Appearance stays open.
    if (activeSettingsSection === "appearance" && customColorOverlayActiveRef.current) return;
    if (activeSettingsSection === "buckets" || activeSettingsSection === "review") {
      const owned = bucketOverlayHistoryRef.current;
      const destination = event ? event.state : Platform.OS === "web" && typeof window !== "undefined" ? window.history.state : undefined;
      const layer: unknown = destination && typeof destination === "object" && "flowledgerLayer" in destination ? destination.flowledgerLayer : undefined;
      if (owned.active || (typeof layer === "string" && owned.layers.has(layer))) return;
    }
    openSettingsSection("overview");
  }, activeSettingsSection !== "review");
  useEffect(() => {
    if (activeSettingsSection === "buckets" || activeSettingsSection === "review") return;
    bucketOverlayHistoryRef.current.active = false;
    bucketOverlayHistoryRef.current.layers.clear();
  }, [activeSettingsSection]);
  useEffect(() => {
    if (
      !membershipLoading &&
      (activeSettingsSection === "admin" || activeSettingsSection === "updates") &&
      !feedbackAdmin
    ) {
      openSettingsSection("overview");
    }
  }, [
    activeSettingsSection,
    feedbackAdmin,
    membershipLoading,
    openSettingsSection,
  ]);
  useEffect(() => {
    settingsScrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [activeSettingsSection]);
  const [householdInviteRole, setHouseholdInviteRole] =
    useState<HouseholdInviteRole>("editor");
  const [householdInviteCode, setHouseholdInviteCode] = useState("");
  const [householdJoinCode, setHouseholdJoinCode] = useState("");
  const [householdBusy, setHouseholdBusy] = useState(false);
  const [householdNicknameEditor, setHouseholdNicknameEditor] = useState<HouseholdNicknameTarget | null>(null);
  const [householdNameEditor, setHouseholdNameEditor] = useState<HouseholdNameEditorTarget | null>(null);
  const [householdMessage, setHouseholdMessage] = useState<string | null>(null);
  const [managedHouseholdMember, setManagedHouseholdMember] = useState<{
    userId: string;
    label: string;
    role: HouseholdRole;
  } | null>(null);
  const [feedbackType, setFeedbackType] = useState<FeedbackType>("bug");
  const [feedbackMessage, setFeedbackMessage] = useState("");
  const [feedbackRating, setFeedbackRating] = useState<number | null>(null);
  const [feedbackCanContact, setFeedbackCanContact] = useState(true);
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const [feedbackInbox, setFeedbackInbox] = useState<AppFeedbackRow[]>([]);
  const [feedbackInboxLoading, setFeedbackInboxLoading] = useState(false);
  const [feedbackStatusFilter, setFeedbackStatusFilter] =
    useState<FeedbackAdminFilter>("active");
  const [myFeedback, setMyFeedback] = useState<AppFeedbackRow[]>([]);
  const [myFeedbackLoading, setMyFeedbackLoading] = useState(false);
  const myFeedbackReplies = useMemo(() => myFeedback.map(item => ({
    item,
    reply: customerFeedbackReply(item.admin_note, item.status),
  })), [myFeedback]);
  const [managedFeedback, setManagedFeedback] = useState<AppFeedbackRow | null>(
    null,
  );
  const [feedbackManageBusy, setFeedbackManageBusy] = useState(false);
  const [subscriptionDecisions, setSubscriptionDecisions] = useState<
    Record<string, SubscriptionDecision>
  >({});
  const demoMode = Boolean(authDemoMode || budgetDemoMode);
  const feedbackCopyScopeKey = JSON.stringify([user?.id, activeHousehold?.householdId, activeHousehold?.budgetId, demoMode, feedbackAdmin, membershipLoading, membershipAccessReady]);
  useEffect(() => { setManagedFeedback(null); }, [feedbackCopyScopeKey]);
  const newSubscriptionReviewsEnabled = !demoMode && !membershipLoading && membershipAccessReady && !feedbackAdmin && !isFeatureLocked("connected_insights");
  const subscriptionReviewScope = JSON.stringify([user?.id, activeHousehold?.householdId, activeHousehold?.budgetId, newSubscriptionReviewsEnabled, canEditHousehold]);
  const subscriptionReviewLive = useRef({ key: subscriptionReviewScope, generation: 0 });
  const subscriptionReviewMounted = useRef(true);
  if (subscriptionReviewLive.current.key !== subscriptionReviewScope) subscriptionReviewLive.current = { key: subscriptionReviewScope, generation: subscriptionReviewLive.current.generation + 1 };
  const [importedSubscriptionState, setImportedSubscriptionState] = useState<{ scope: string; candidates: ImportedSubscriptionCandidate[]; loading?: boolean; error?: string }>({ scope: subscriptionReviewScope, candidates: [] });
  const importedSubscriptions = importedSubscriptionState.scope === subscriptionReviewScope ? importedSubscriptionState.candidates : [];
  const [importedSubscriptionReload, setImportedSubscriptionReload] = useState(0);
  const importedSubscriptionDataVersion = newSubscriptionReviewsEnabled ? dataUpdatedAt : null;
  useEffect(() => {
    subscriptionReviewMounted.current = true;
    return () => { subscriptionReviewMounted.current = false; subscriptionReviewLive.current.generation += 1; };
  }, []);
  const [subscriptionMatchBusy, setSubscriptionMatchBusy] = useState<string | null>(null);
  const importedSubscriptionActions = useRef(new Set<string>());
  const [importedSubscriptionActionBusy, setImportedSubscriptionActionBusy] = useState(false);
  const importedSubscriptionReadBusy = newSubscriptionReviewsEnabled ? importedSubscriptionActionBusy : false;
  const importedSubscriptionBusyScope = useRef<string | null>(null);
  const [goalContributionBusy, setGoalContributionBusy] = useState<string | null>(null);
  const [goalEditor, setGoalEditor] = useState<Goal | "new" | null>(null);
  const [contributionGoalId, setContributionGoalId] = useState<string | null>(null);
  const [contributionText, setContributionText] = useState("");
  const [contributionAccountId, setContributionAccountId] = useState<string | null>(null);
  const [contributionStep, dispatchContributionStep] = useReducer(goalContributionStepReducer, { stage: "entry" });
  const [contributionError, setContributionError] = useState<string | null>(null);
  const [goalCushionReview, setGoalCushionReview] = useState<{ revision: unknown; date: string; householdId?: string; safetyFloor: number; amount: number | null; endDate: string } | null>(null);
  const subscriptionCreateInFlightRef = useRef(false);
  const goalContributionInFlightRef = useRef(false);
  const [savedSubscriptionBillLinks, setSubscriptionBillLinks] = useState<Record<string, string>>({});
  const [subscriptionLinksStatus, setSubscriptionLinksStatus] = useState({ scope: subscriptionReviewScope, loading: true, error: "" });
  const [subscriptionLinksReload, setSubscriptionLinksReload] = useState(0);
  const subscriptionLinksRevision = useRef(0);
  const subscriptionBillLinks = subscriptionLinksStatus.scope === subscriptionReviewScope ? savedSubscriptionBillLinks : {};
  const [subscriptionExpansion, setSubscriptionExpansion] = useState({ scope: subscriptionReviewScope, scheduled: false, review: false });
  const showAllScheduledSubscriptions = subscriptionExpansion.scope === subscriptionReviewScope && subscriptionExpansion.scheduled;
  const showAllSubscriptionReviews = subscriptionExpansion.scope === subscriptionReviewScope && subscriptionExpansion.review;
  const [subscriptionLinkCandidate, setSubscriptionLinkCandidate] = useState<SubscriptionCandidate | null>(null);
  const subscriptionLinkScope = useRef<{ scope: string; generation: number } | null>(null);
  useEffect(() => {
    if (subscriptionLinkScope.current && subscriptionLinkScope.current.scope !== subscriptionReviewScope) { subscriptionLinkScope.current = null; setSubscriptionLinkCandidate(null); }
    if (importedSubscriptionBusyScope.current && importedSubscriptionBusyScope.current !== subscriptionReviewScope) { importedSubscriptionBusyScope.current = null; setSubscriptionMatchBusy(null); }
  }, [subscriptionReviewScope]);
  const [statementImportOpen, setStatementImportOpen] = useState(false);
  const [statementImportBusy, setStatementImportBusy] = useState(false);
  const [statementImportFeedback, setStatementImportFeedback] = useState<StatementImportFeedback | null>(null);
  const statementImportInFlightRef = useRef(false);
  const statementImportMountedRef = useRef(true);
  const statementImportScopeRef = useRef({ key: "", canEdit: false, revision: 0 });
  const statementImportDraftScopeRef = useRef<{ key: string; revision: number } | null>(null);
  const statementImportAccountsRef = useRef(accounts);
  statementImportAccountsRef.current = accounts;
  const statementImportScopeKey = JSON.stringify([user?.id, activeHousehold?.householdId, activeHousehold?.budgetId]);
  if (statementImportScopeRef.current.key !== statementImportScopeKey || statementImportScopeRef.current.canEdit !== canEditHousehold) {
    statementImportScopeRef.current = { key: statementImportScopeKey, canEdit: canEditHousehold, revision: statementImportScopeRef.current.revision + 1 };
  }
  useEffect(() => {
    statementImportMountedRef.current = true;
    return () => { statementImportMountedRef.current = false; statementImportScopeRef.current.revision++; };
  }, []);
  useEffect(() => {
    const draft = statementImportDraftScopeRef.current;
    if (draft && (draft.key !== statementImportScopeRef.current.key || draft.revision !== statementImportScopeRef.current.revision || !canEditHousehold)) {
      statementImportDraftScopeRef.current = null;
      setStatementImportOpen(false);
      setStatementImportFeedback({ kind: "info", message: "Your household or editing access changed. Review Activity in the original household before retrying an import." });
    }
  }, [statementImportScopeKey, canEditHousehold]);
  useEffect(() => {
    setStatementImportOpen(false);
    statementImportDraftScopeRef.current = null;
    setStatementImportFeedback(null);
  }, [activeSettingsSection]);
  const billImportInFlightRef = useRef(false);
  const billImportScopeRef = useRef({ key: "", canEdit: false });
  billImportScopeRef.current = {
    key: JSON.stringify([user?.id, activeHousehold?.householdId, activeHousehold?.budgetId]),
    canEdit: canEditHousehold,
  };
  const [backupExported, setBackupExported] = useState(() => {
    try {
      return (
        Platform.OS === "web" &&
        globalThis.localStorage?.getItem(BACKUP_COMPLETE_KEY) === "true"
      );
    } catch {
      return false;
    }
  });
  const [signingOut, setSigningOut] = useState(false);
  const inviteRoles = useMemo(
    () => householdInviteRolesFor(activeHousehold?.role),
    [activeHousehold?.role],
  );
  const subscriptionDecisionStorageKey = user?.id
    ? `flowledger_subscription_decisions_${user.id}`
    : "flowledger_subscription_decisions_guest";
  const latestIncomeChange = useMemo(
    () =>
      incomes
        .map((income) => ({ change: getLatestIncomeChange(income), income }))
        .filter(
          (
            entry,
          ): entry is {
            change: NonNullable<ReturnType<typeof getLatestIncomeChange>>;
            income: IncomeItem;
          } => Boolean(entry.change),
        )
        .sort((left, right) =>
          right.change.effectiveFrom.localeCompare(left.change.effectiveFrom),
        )[0] ?? null,
    [incomes],
  );
  const latestRaise =
    latestIncomeChange && latestIncomeChange.change.difference > 0.005
      ? latestIncomeChange
      : null;
  const snowballDebtTarget = useMemo(
    () =>
      orderActiveDebtsForStrategy(
        bills.filter((bill) => bill.is_debt),
        "snowball",
      )[0] ?? null,
    [bills],
  );
  const payRaiseNoticeKey = latestRaise
    ? `flowledger_raise_seen_${activeHousehold?.householdId ?? user?.id ?? "guest"}_${latestRaise.income.id}_${latestRaise.change.effectiveFrom}_${latestRaise.change.currentAmount}`
    : null;

  useEffect(() => {
    let cancelled = false;
    if (
      activeSettingsSection !== "money" ||
      incomeModalVisible ||
      !payRaiseNoticeKey
    ) {
      setPayRaiseNoticeVisible(false);
      return () => {
        cancelled = true;
      };
    }
    void AsyncStorage.getItem(payRaiseNoticeKey)
      .then((seen) => {
        if (!cancelled) setPayRaiseNoticeVisible(!seen);
      })
      .catch(() => {
        if (!cancelled) setPayRaiseNoticeVisible(true);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSettingsSection, incomeModalVisible, payRaiseNoticeKey]);

  const dismissPayRaiseNotice = useCallback(() => {
    setPayRaiseNoticeVisible(false);
    if (payRaiseNoticeKey) void AsyncStorage.setItem(payRaiseNoticeKey, "true");
  }, [payRaiseNoticeKey]);

  useEffect(() => {
    const generation = settingsRestoreGuard.begin();
    if (requestedSection !== undefined) {
      setActiveSettingsSection(isSettingsSectionId(requestedSection) ? requestedSection : "overview");
      return;
    }
    setActiveSettingsSection("overview");
    if (!user || !activeHousehold) return;
    let active = true;
    void restoreSavedSettingsSection({
      read: () => readInterfacePreferences(user.id, activeHousehold.householdId),
      isCurrent: () => active
        && settingsRestoreGuard.isCurrent(generation)
        && settingsRequestKeyRef.current === settingsRequestKey,
      isSection: isSettingsSectionId,
      apply: setActiveSettingsSection,
      overview: "overview",
    });
    return () => { active = false; };
  }, [activeHousehold?.householdId, requestedSection, settingsRequestKey, settingsRestoreGuard, user?.id]);

  useEffect(() => {
    const requestedAdd = Array.isArray(routeParams.add)
      ? routeParams.add[0]
      : routeParams.add;
    if (requestedAdd !== "income") return;
    openSettingsSection("money");
    setEditIncome(null);
    setIncomeModalVisible(true);
    router.setParams({ add: "" });
  }, [openSettingsSection, routeParams.add, router]);

  useEffect(() => {
    setSafetyFloorText(settings.safety_floor.toString());
    setForecastHorizonText(settings.forecast_horizon_months.toString());
  }, [settings.safety_floor, settings.forecast_horizon_months]);

  useEffect(() => {
    let cancelled = false;
    void loadOnboardingPreferences(user?.id).then((next) => {
      if (!cancelled) setOnboardingPreferences(next);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  useEffect(() => {
    let cancelled = false;
    const generation = subscriptionReviewLive.current.generation;
    if (newSubscriptionReviewsEnabled && importedSubscriptionActions.current.size > 0) return;
    setImportedSubscriptionState(previous => ({ scope: subscriptionReviewScope, candidates: previous.scope === subscriptionReviewScope && newSubscriptionReviewsEnabled ? previous.candidates : [], loading: newSubscriptionReviewsEnabled, error: "" }));
    void (async () => {
      const value = await AsyncStorage.getItem(
        subscriptionDecisionStorageKey,
      ).catch(() => null);
      if (!cancelled) {
        if (newSubscriptionReviewsEnabled) {
          try { setSubscriptionDecisions(value ? normalizeStorageMap<SubscriptionDecision>(JSON.parse(value)) : {}); } catch { /* A fresh remote read can recover a malformed device cache. */ }
        } else setSubscriptionDecisions(value ? normalizeStorageMap<SubscriptionDecision>(JSON.parse(value)) : {});
      }
      if (!user?.id || !activeHousehold?.householdId) return;
      const query = supabase.from("subscription_candidates");
      const { data, error } = newSubscriptionReviewsEnabled
        ? await query.select("id,household_id,merchant,status,cadence,average_amount,monthly_equivalent,yearly_equivalent,confidence,source_transaction_ids,initial_import_version,initial_import_item_id,source_plaid_transaction_ids")
          .eq("household_id", activeHousehold.householdId)
          .or("status.neq.review,and(status.eq.review,initial_import_version.eq.1)")
        : await query.select("merchant,status").eq("household_id", activeHousehold.householdId).neq("status", "review");
      if (cancelled || subscriptionReviewLive.current.key !== subscriptionReviewScope || subscriptionReviewLive.current.generation !== generation) return;
      if (error || !data) {
        if (newSubscriptionReviewsEnabled) setImportedSubscriptionState(previous => ({ ...previous, loading: false, error: "Could not load subscription suggestions. Try again." }));
        return;
      }
      if (newSubscriptionReviewsEnabled) setImportedSubscriptionState({ scope: subscriptionReviewScope, candidates: parseImportedSubscriptionCandidates(data, activeHousehold.householdId), loading: false, error: "" });
      const mapped = (data as SubscriptionDecisionRow[]).reduce<
        Record<string, SubscriptionDecision>
      >((acc, row) => {
        const decision = subscriptionStatusToDecision(row.status);
        if (decision) acc[normalizeMerchant(row.merchant)] = decision;
        return acc;
      }, {});
      setSubscriptionDecisions(mapped);
      await AsyncStorage.setItem(
        subscriptionDecisionStorageKey,
        JSON.stringify(mapped),
      ).catch(() => undefined);
    })().catch(() => {
      if (!cancelled) {
        if (newSubscriptionReviewsEnabled && subscriptionReviewLive.current.key === subscriptionReviewScope) setImportedSubscriptionState(previous => ({ ...previous, loading: false, error: "Could not load subscription suggestions. Try again." }));
        else if (!newSubscriptionReviewsEnabled) setSubscriptionDecisions({});
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeHousehold?.householdId, importedSubscriptionDataVersion, importedSubscriptionReadBusy, importedSubscriptionReload, newSubscriptionReviewsEnabled, subscriptionDecisionStorageKey, subscriptionReviewScope, user?.id]);

  useEffect(() => {
    if (!newSubscriptionReviewsEnabled || typeof globalThis.addEventListener !== "function") return;
    const reload = () => setImportedSubscriptionReload(previous => previous + 1);
    globalThis.addEventListener(PLAID_CONNECTION_RESULT_EVENT, reload);
    return () => globalThis.removeEventListener(PLAID_CONNECTION_RESULT_EVENT, reload);
  }, [newSubscriptionReviewsEnabled]);

  useEffect(() => {
    if (!newSubscriptionReviewsEnabled || activeSettingsSection !== "subscriptions" || !settingsRouteActive) return;
    setImportedSubscriptionReload(previous => previous + 1);
    let checks = 0;
    const timer = setInterval(() => {
      checks += 1;
      if (typeof document === "undefined" || document.visibilityState === "visible") setImportedSubscriptionReload(previous => previous + 1);
      if (checks >= 6) clearInterval(timer);
    }, 10_000);
    return () => clearInterval(timer);
  }, [activeSettingsSection, newSubscriptionReviewsEnabled, settingsRouteActive, subscriptionReviewScope]);

  useEffect(() => {
    let cancelled = false;
    const scope = subscriptionReviewScope;
    const revision = subscriptionLinksRevision.current;
    setSubscriptionLinksStatus({ scope, loading: true, error: "" });
    if (subscriptionLinksStatus.scope !== scope) setSubscriptionBillLinks({});
    if (!user?.id || !activeHousehold?.householdId) {
      setSubscriptionBillLinks({});
      setSubscriptionLinksStatus({ scope, loading: false, error: "Select a household to load subscriptions." });
      return () => { cancelled = true; };
    }
    const failed = () => {
      if (!cancelled && subscriptionReviewLive.current.key === scope) setSubscriptionLinksStatus({ scope, loading: false, error: "Could not load saved bill links. Retry to confirm the full estimate." });
    };
    void supabase.from("subscription_bill_links").select("merchant_key,bill_id")
      .eq("household_id", activeHousehold.householdId)
      .then(({ data, error }) => {
        if (cancelled || subscriptionReviewLive.current.key !== scope) return;
        if (error || !Array.isArray(data)) { failed(); return; }
        if (subscriptionLinksRevision.current === revision) {
          setSubscriptionBillLinks(Object.fromEntries(data.flatMap(row => {
            const link = row as SubscriptionBillLinkRow;
            return link.merchant_key && link.bill_id ? [[link.merchant_key, link.bill_id]] : [];
          })));
        }
        setSubscriptionLinksStatus({ scope, loading: false, error: "" });
      }, failed);
    return () => { cancelled = true; };
  }, [activeHousehold?.householdId, user?.id, subscriptionReviewScope, subscriptionLinksReload]);

  useEffect(() => {
    if (inviteRoles.length > 0 && !inviteRoles.includes(householdInviteRole)) {
      setHouseholdInviteRole(inviteRoles[0]);
    }
  }, [householdInviteRole, inviteRoles]);

  const loadFeedbackInbox = async () => {
    if (!feedbackAdmin) return;
    setFeedbackInboxLoading(true);
    try {
      let query = supabase
        .from("app_feedback")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(75);
      if (feedbackStatusFilter === "active") {
        query = query.is("archived_at", null);
      } else if (feedbackStatusFilter === "archived") {
        query = query.not("archived_at", "is", null);
      } else if (feedbackStatusFilter !== "all") {
        query = query.eq("status", feedbackStatusFilter);
      }
      const { data, error } = await query;
      if (error) throw error;
      setFeedbackInbox((data ?? []) as AppFeedbackRow[]);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not load feedback.";
      setFeedbackNotice(message);
    } finally {
      setFeedbackInboxLoading(false);
    }
  };

  const loadMyFeedback = async () => {
    if (!user?.id) return;
    setMyFeedbackLoading(true);
    try {
      const { data, error } = await supabase
        .from("app_feedback")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(25);
      if (error) throw error;
      const requestedFeedbackId = Array.isArray(routeParams.feedback)
        ? routeParams.feedback[0]
        : routeParams.feedback;
      const rows = (data ?? []) as AppFeedbackRow[];
      setMyFeedback(
        requestedFeedbackId
          ? [...rows].sort(
              (a, b) =>
                Number(b.id === requestedFeedbackId) -
                Number(a.id === requestedFeedbackId),
            )
          : rows,
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not load your feedback.";
      setFeedbackNotice(message);
    } finally {
      setMyFeedbackLoading(false);
    }
  };

  useEffect(() => {
    if (activeSettingsSection === "help") void loadMyFeedback();
    if (activeSettingsSection === "admin" && feedbackAdmin)
      void loadFeedbackInbox();
  }, [
    activeSettingsSection,
    feedbackAdmin,
    feedbackStatusFilter,
    routeParams.feedback,
    user?.id,
  ]);

  const saveSafetySettings = () => {
    const floor = parseMoneyInput(safetyFloorText);
    const horizonText = forecastHorizonText.trim();
    const horizon = /^\d+$/.test(horizonText) ? Number(horizonText) : NaN;
    if (floor === null || !Number.isSafeInteger(horizon) || horizon < 1 || horizon > 24) {
      privacyFormError("Check safety settings", "Enter a nonnegative floor with up to two decimal places and a whole-number forecast horizon from 1 to 24 months.");
      return;
    }
    setSafetyFloorText(floor.toString());
    setForecastHorizonText(horizon.toString());
    updateSettings({ safety_floor: floor, forecast_horizon_months: horizon });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const handleSubmitFeedback = async () => {
    if (!user?.id) {
      setFeedbackNotice("Sign in before sending feedback.");
      return;
    }
    const message = sanitizeFeedbackMessage(feedbackMessage);
    if (!canSubmitFeedback(message)) {
      setFeedbackNotice("Add a little more detail before sending.");
      return;
    }
    setFeedbackSubmitting(true);
    setFeedbackNotice(null);
    try {
      await submitFeedback({
        feedback_type: feedbackType,
        screen: "Settings / Help & Feedback",
        message,
        rating: feedbackRating,
        can_contact: feedbackCanContact,
        app_version: process.env.EXPO_PUBLIC_APP_VERSION ?? null,
        platform: Platform.OS,
      });
      setFeedbackMessage("");
      setFeedbackRating(null);
      setFeedbackType("bug");
      setFeedbackNotice(
        "Thank you for your feedback. It’s appreciated and will be reviewed.",
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (feedbackAdmin) void loadFeedbackInbox();
      else void loadMyFeedback();
    } catch (error) {
      const messageText =
        error instanceof Error ? error.message : "Could not send feedback.";
      setFeedbackNotice(messageText);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  const buildCodexFeedbackPrompt = (item: AppFeedbackRow) => {
    const typeLabel =
      FEEDBACK_TYPES.find((type) => type.id === item.feedback_type)?.label ??
      "Feedback";
    return [
      "FlowLedger tester feedback to review:",
      "",
      `Type: ${typeLabel}`,
      `Status: ${feedbackStatusLabel(item.status)}`,
      `From: ${item.user_email ?? "Unknown user"}`,
      `Screen: ${item.screen ?? "Unknown screen"}`,
      item.rating ? `Rating: ${item.rating}/5` : null,
      "",
      "Feedback:",
      item.message,
      "",
      "Please help me turn this into a clear update plan for FlowLedger. Include likely cause, recommended fix, test steps, and rollout/rollback notes.",
      "For the customer reply, say what changed in one or two plain sentences. Keep release IDs, test results, and rollback details in engineering notes.",
    ]
      .filter(Boolean)
      .join("\n");
  };

  const handleCopyFeedbackForCodex = async (item: AppFeedbackRow) => {
    const prompt = buildCodexFeedbackPrompt(item);
    try {
      if (Platform.OS === "web" && globalThis.navigator?.clipboard) {
        await globalThis.navigator.clipboard.writeText(prompt);
        setFeedbackNotice(
          "Codex plan prompt copied. Paste it here and we’ll turn it into an update plan.",
        );
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        return;
      }
      setFeedbackNotice(
        "Copy is not available on this device. Open this feedback and paste it into Codex manually.",
      );
    } catch {
      setFeedbackNotice("Could not copy the Codex prompt. Try again.");
    }
  };

  const handleManageFeedbackAction = (
    action: FeedbackManagementAction,
    note: string,
  ) => {
    const item = managedFeedback;
    if (!item || feedbackManageBusy) return;

    const runAction = async () => {
      setFeedbackManageBusy(true);
      setFeedbackNotice(null);
      try {
        const result = await manageFeedback(item.id, action, note);
        await Promise.all([loadFeedbackInbox(), refreshFeedbackCount()]);
        setManagedFeedback(null);
        const notifiedText = result.notified ? " The tester was notified." : "";
        const messages: Record<FeedbackManagementAction, string> = {
          reviewing: `Feedback is still under review.${notifiedText}`,
          updated: `Marked Updated and archived.${notifiedText}`,
          not_planned: `Marked Not planned and archived.${notifiedText}`,
          archive: "Feedback archived without notifying the tester.",
          restore: "Feedback restored to the active inbox.",
          delete: "Feedback permanently deleted without notifying the tester.",
        };
        setFeedbackNotice(messages[action]);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch (error) {
        const messageText =
          error instanceof Error ? error.message : "Could not update feedback.";
        setFeedbackNotice(messageText);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      } finally {
        setFeedbackManageBusy(false);
      }
    };

    void runAction();
  };

  const handleCreateHouseholdInvite = async () => {
    setHouseholdBusy(true);
    setHouseholdMessage(null);
    try {
      const code = await createHouseholdInvite(householdInviteRole);
      setHouseholdInviteCode(code);
      setHouseholdMessage(
        `${householdRoleLabel(householdInviteRole)} invite created. Share this code with the person you want to add.`,
      );
      if (Platform.OS === "web" && globalThis.navigator?.clipboard) {
        await globalThis.navigator.clipboard
          .writeText(code)
          .catch(() => undefined);
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Couldn’t create invite code. Try again.";
      setHouseholdMessage(message);
      privacyAlert("Household invite", message);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setHouseholdBusy(false);
    }
  };

  const handleJoinHousehold = async () => {
    const code = householdJoinCode.trim();
    if (!code) return;
    setHouseholdBusy(true);
    setHouseholdMessage(null);
    try {
      await acceptHouseholdInvite(code);
      await refreshHouseholds();
      setHouseholdJoinCode("");
      setHouseholdMessage(
        "Household joined. FlowLedger is now showing that household plan.",
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Couldn’t join that household. Try again.";
      setHouseholdMessage(message);
      privacyAlert("Join household", message);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setHouseholdBusy(false);
    }
  };

  const handleUpdateHouseholdRole = async (
    memberUserId: string,
    role: HouseholdInviteRole,
  ) => {
    setHouseholdBusy(true);
    setHouseholdMessage(null);
    try {
      await updateHouseholdMemberRole(memberUserId, role);
      setHouseholdMessage(`${householdRoleLabel(role)} access saved.`);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return true;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not update member access.";
      setHouseholdMessage(message);
      privacyAlert("Household member", message);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return false;
    } finally {
      setHouseholdBusy(false);
    }
  };

  const handleRemoveHouseholdMember = async (
    memberUserId: string,
    label: string,
  ) => {
    setHouseholdBusy(true);
    setHouseholdMessage(null);
    try {
      await removeHouseholdMember(memberUserId);
      setHouseholdMessage(`${label} was removed from this household.`);
      setManagedHouseholdMember(null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not remove that member.";
      setHouseholdMessage(message);
      privacyAlert("Household member", message);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      throw error;
    } finally {
      setHouseholdBusy(false);
    }
  };

  const handleLeaveHousehold = () => {
    if (!activeHousehold) return;
    if (!canLeaveHousehold(activeHousehold.role)) {
      privacyAlert(
        "Transfer ownership first",
        "The household owner must make someone else the owner before leaving.",
      );
      return;
    }
    const householdName = householdDisplayName(activeHousehold);
    confirmAction({
      title: `Leave ${householdName}?`,
      message:
        "You will lose access to this shared plan. Other household members will keep their access.",
      confirmText: "Leave household",
      destructive: true,
      onConfirm: async () => {
        setHouseholdBusy(true);
        setHouseholdMessage(null);
        try {
          await leaveActiveHousehold();
          setManagedHouseholdMember(null);
          setHouseholdMessage(`You left ${householdName}.`);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : "Could not leave that household.";
          setHouseholdMessage(message);
          privacyAlert("Leave household", message);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        } finally {
          setHouseholdBusy(false);
        }
      },
    });
  };

  const totalMonthlyIncome = getMonthlyIncome();
  const setupSteps = setupReadiness.stages.map(stageItem => ({
    key: stageItem.id,
    label: stageItem.label,
    detail: stageItem.detail,
    done: stageItem.complete,
    action: "Continue",
  }));
  const setupComplete = setupReadiness.completeCount;
  const currentSetupStep =
    setupSteps.find((step) => !step.done) ?? setupSteps[setupSteps.length - 1];
  const setupIsComplete = settings.onboarding_completed;
  const shouldShowFloSetup = !setupIsComplete;
  const currentMonthPrefix = localDateString().slice(0, 7);
  const todayIso = useLocalDay();
  const activeAccounts = useMemo(
    () => accounts.filter((account) => account.is_active),
    [accounts],
  );
  const growthTransactions = useMemo(
    () =>
      transactions.map((transaction) => ({
        id: transaction.id,
        date: transaction.date,
        amount: transaction.amount,
        description:
          transaction.note?.trim() || transaction.category || "Transaction",
        category: transaction.category,
        accountId: transaction.account_id,
        importHash: transaction.import_hash,
        source: transaction.import_hash
          ? ("import" as const)
          : transaction.debt_applied_bill_id
            ? ("debt" as const)
            : transaction.linked_bill_id
              ? ("bill" as const)
              : ("manual" as const),
        linkedBillId:
          transaction.linked_bill_id ??
          transaction.debt_applied_bill_id ??
          null,
      })),
    [transactions],
  );
  const growthInsightTransactions = useMemo(
    () =>
      growthTransactions.flatMap((transaction) => {
        const source = transactions.find((item) => item.id === transaction.id);
        if (!source) return [transaction];
        if (!isCashFlowTransaction(source)) return [];
        const parts = transactionCategoryParts(source);
        if (parts.length === 0) return source.amount > 0 ? [transaction] : [];
        return parts.map((part, index) => ({
          ...transaction,
          id: `${transaction.id}:${index}`,
          amount: part.amount,
          description: part.label,
          category: part.category,
        }));
      }),
    [growthTransactions, transactions],
  );
  const growthReportTransactions = useMemo(
    () =>
      growthInsightTransactions.filter((transaction) =>
        transaction.date.startsWith(currentMonthPrefix),
      ),
    [currentMonthPrefix, growthInsightTransactions],
  );
  const growthBills = useMemo(
    () =>
      bills.map((bill) => ({
        id: bill.id,
        name: bill.name,
        amount: bill.amount,
        category: bill.category,
        dueDay: bill.due_day,
        isDebt: bill.is_debt,
        isRecurring: bill.is_recurring,
        stopped: Boolean(bill.end_date && bill.end_date < todayIso),
      })),
    [bills, todayIso],
  );
  const growthDebts = useMemo(
    () =>
      bills
        .filter((bill) => bill.is_debt)
        .map((bill) => ({
          id: bill.id,
          name: bill.name,
          balance: Math.max(0, bill.balance),
          minimumPayment: Math.max(0, bill.amount),
          apr: bill.interest_rate,
          dueDay: bill.due_day,
          includeInSnowball: bill.include_in_snowball !== false,
        })),
    [bills],
  );
  const growthGoals = useMemo(
    () =>
      goals.filter(goal => goal.goal_type !== "planned_expense").map((goal) => ({
        id: goal.id,
        name: goal.name,
        targetAmount: goal.target_amount,
        currentAmount: goal.current_amount,
        targetDate: goal.target_date,
        type:
          goal.goal_type === "planned_expense"
            ? ("other" as const)
            : goal.goal_type,
      })),
    [goals],
  );
  const reviewTransactionCount = useMemo(
    () =>
      transactions.filter(
        (transaction) =>
          transaction.source === "plaid" &&
          transaction.review_status === "needs_review" &&
          transaction.date.startsWith(todayIso.slice(0, 7)),
      ).length,
    [todayIso, transactions],
  );
  const subscriptions = useMemo(
    () =>
      (newSubscriptionReviewsEnabled
        ? mergeImportedSubscriptionCandidates(detectSubscriptions(growthTransactions), importedSubscriptions)
        : detectSubscriptions(growthTransactions)).filter(
        (item) => {
          if (subscriptionDecisions[subscriptionKey(item)] === "not_subscription") return false;
          if (subscriptionCandidateIsRegularBill(item, transactions, bills, subscriptionBillLinks[subscriptionKey(item)])) return false;
          return subscriptionNeedsCleanup(item, transactions, subscriptionBillLinks[subscriptionKey(item)]);
        },
      ),
    [bills, growthTransactions, importedSubscriptions, newSubscriptionReviewsEnabled, subscriptionBillLinks, subscriptionDecisions, transactions],
  );
  const subscriptionBillMatches = useMemo(() => {
    const result = new Map<string, { transactionId: string; transactionName: string; target?: RankedReviewTarget }>();
    const billMatches = matchedOccurrenceAllocations(transactions, "bill");
    subscriptions.forEach(subscription => {
      const transaction = transactions
        .filter(item => subscription.transactionIds.includes(item.id))
        .filter(item => item.source === "plaid" && item.review_status === "needs_review" && item.amount < 0 && !item.pending && !item.removed_at)
        .sort((left, right) => right.date.localeCompare(left.date) || right.id.localeCompare(left.id))[0];
      if (!transaction) return;
      const [year, monthNumber] = transaction.date.split("-").map(Number);
      const month = monthNumber - 1;
      if (!Number.isInteger(year) || !Number.isInteger(month) || month < 0 || month > 11) return;
      const targets: ReviewTarget[] = [];
      getMonthlyBills(month, year)
        .filter(bill => !bill.is_debt)
        .forEach(bill => {
          const days = getBillOccurrencesInMonth(bill, month, year);
          const monthlyTotal = getBillMonthlyTotal(bill, month, year);
          const plannedAmount = days.length ? monthlyTotal / days.length : bill.amount;
          days.forEach(day => {
            const occurrenceDate = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
            const previous = billMatches.get(occurrenceKey(bill.id, occurrenceDate));
            const remaining = Math.max(0, plannedAmount - Number(previous?.amount || 0));
            if (remaining <= 0.005) return;
            targets.push({
              type: "bill",
              id: bill.id,
              name: bill.name,
              category: bill.category || "Other",
              plannedAmount: remaining,
              occurrenceDate,
            });
          });
        });
      const remembered = applyMatchMemory(transaction, rankReviewTargets(transaction, targets), transactions);
      const rankedTarget = prioritizeSavedBillTarget(remembered, subscriptionBillLinks[subscriptionKey(subscription)])[0];
      const target = rankedTarget?.score >= 48 ? rankedTarget : undefined;
      result.set(subscriptionKey(subscription), {
        transactionId: transaction.id,
        transactionName: transaction.merchant_name?.trim() || transaction.note?.trim() || subscription.merchant,
        target,
      });
    });
    return result;
  }, [getBillMonthlyTotal, getBillOccurrencesInMonth, getMonthlyBills, subscriptionBillLinks, subscriptions, transactions]);
  const linkableSubscriptionBills = useMemo(
    () => bills
      .filter(bill => !bill.is_debt && !(bill.end_date && bill.end_date < todayIso))
      .sort((left, right) => left.name.localeCompare(right.name)),
    [bills, todayIso],
  );
  const recurringPlanCandidates = useMemo(() => {
    const billNames = bills.map((bill) => normalizeMerchant(bill.name));
    return subscriptions.filter(
      (candidate) =>
        candidate.confidence !== "low" &&
        subscriptionDecisions[subscriptionKey(candidate)] !== "bill_created" &&
        !billNames.some(
          (name) =>
            name &&
            (name.includes(candidate.merchant) ||
              candidate.merchant.includes(name)),
        ),
    );
  }, [bills, subscriptionDecisions, subscriptions]);
  const scheduledSubscriptions = useMemo(
    () => buildScheduledSubscriptionSummary(bills, todayIso, Object.values(subscriptionBillLinks)),
    [bills, todayIso, subscriptionBillLinks],
  );
  const subscriptionPlanReady = startupCoreReady && !budgetLoading && !budgetLoadError;
  const subscriptionLinksReady = subscriptionLinksStatus.scope === subscriptionReviewScope
    && !subscriptionLinksStatus.loading && !subscriptionLinksStatus.error;
  const subscriptionSuggestionsLoading = newSubscriptionReviewsEnabled
    && (importedSubscriptionState.scope !== subscriptionReviewScope || importedSubscriptionState.loading !== false);
  const subscriptionSuggestionsError = newSubscriptionReviewsEnabled && importedSubscriptionState.scope === subscriptionReviewScope
    ? importedSubscriptionState.error : "";
  const subscriptionReviewReady = subscriptionPlanReady && subscriptionLinksReady
    && !subscriptionSuggestionsLoading && !subscriptionSuggestionsError;
  const subscriptionMutationsReady = subscriptionPlanReady && subscriptionLinksReady && canEditHousehold;
  const visibleSubscriptionReviews = showAllSubscriptionReviews ? subscriptions : subscriptions.slice(0, 10);
  const visibleScheduledSubscriptions = showAllScheduledSubscriptions ? scheduledSubscriptions.rows : scheduledSubscriptions.rows.slice(0, 8);
  const subscriptionPriceChanges = subscriptions.filter(item => item.priceIncrease).length;
  const goalFundingPlans = useMemo(
    () => buildGoalFundingPlans(growthGoals, new Date(`${todayIso}T12:00:00`)),
    [growthGoals, todayIso],
  );
  const goalEstimateReady = !budgetLoading && !budgetLoadError && forecastConfidence.level === "high";
  useEffect(() => {
    if (activeSettingsSection !== "goals" || !goalEstimateReady) return;
    let secondFrame = 0;
    let cancelled = false;
    // Paint the Goals screen first. Reuse the bounded, canonical three-month ledger.
    const frame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        if (cancelled) return;
        try {
          const baseline = getPlanSimulationBaseline(3, todayIso);
          setGoalCushionReview({ revision: getPlanSimulationBaseline, date: todayIso, householdId: activeHousehold?.householdId, safetyFloor: settings.safety_floor, amount: goalFundingCushion(baseline, settings.safety_floor), endDate: baseline.endDate });
        } catch { setGoalCushionReview(null); }
      });
    });
    return () => { cancelled = true; cancelAnimationFrame(frame); cancelAnimationFrame(secondFrame); };
  }, [activeSettingsSection, goalEstimateReady, getPlanSimulationBaseline, todayIso, activeHousehold?.householdId, settings.safety_floor]);
  const sharedGoalCushion = goalEstimateReady && goalCushionReview?.revision === getPlanSimulationBaseline
    && goalCushionReview.date === todayIso && goalCushionReview.householdId === activeHousehold?.householdId
    && goalCushionReview.safetyFloor === settings.safety_floor
    ? goalCushionReview.amount : null;
  const goalMutationSnapshotRef = useRef({ householdId: activeHousehold?.householdId, goals, date: todayIso, revision: getPlanSimulationBaseline, canEdit: canEditHousehold, accounts });
  goalMutationSnapshotRef.current = { householdId: activeHousehold?.householdId, goals, date: todayIso, revision: getPlanSimulationBaseline, canEdit: canEditHousehold, accounts };
  useEffect(() => { setContributionGoalId(null); setGoalEditor(null); }, [activeHousehold?.householdId]);
  const reportsSummary = useMemo(
    () =>
      buildReportsSummary(
        growthReportTransactions,
        growthBills,
        growthDebts,
        growthGoals,
      ),
    [growthBills, growthDebts, growthGoals, growthReportTransactions],
  );
  const reportCategoryPlan = useMemo(
    () =>
      buildCategoryPlan(
        categories,
        bills
          .filter((bill) => !(bill.end_date && bill.end_date < todayIso))
          .map((bill) => ({
            category: bill.category || "Other",
            amount: bill.amount,
            is_debt: bill.is_debt,
          })),
        growthReportTransactions.map((transaction) => ({
          category: transaction.category || "Other",
          amount: transaction.amount,
        })),
      ),
    [bills, categories, growthReportTransactions, todayIso],
  );
  const monthlyMoneyInsights = useMemo(
    () =>
      buildMonthlyMoneyInsights(
        growthInsightTransactions,
        currentMonthPrefix,
        12,
      ),
    [currentMonthPrefix, growthInsightTransactions],
  );
  const forecastReadiness = useMemo(() => {
    const wantsDebt =
      onboardingPreferences.goals.includes("pay_off_debt") ||
      bills.some((bill) => bill.is_debt);
    const wantsSavings =
      onboardingPreferences.goals.includes("grow_savings") || goals.length > 0;
    const recentlyReconciled = activeAccounts.some((account) => {
      const reviewed = account.last_reconciled_at ?? account.balance_as_of;
      const age = Math.floor(
        (Date.now() - new Date(reviewed).getTime()) / 86_400_000,
      );
      return Number.isFinite(age) && age <= 31;
    });
    return evaluateForecastReadiness({
      accounts: activeAccounts.length,
      hasCurrentBalance: activeAccounts.some((account) =>
        Number.isFinite(account.current_balance),
      ),
      incomes: incomes.length,
      recurringBills: bills.filter((bill) => bill.is_recurring && !bill.is_debt)
        .length,
      debts: growthDebts.length,
      goals: goals.length,
      debtPayoffSelected: wantsDebt,
      savingsSelected: wantsSavings,
      safetyFloorReviewed: settings.safety_floor >= 0,
      firstForecastViewed: true,
      reconciledRecently: recentlyReconciled,
    });
  }, [
    activeAccounts,
    bills,
    goals.length,
    growthDebts.length,
    incomes.length,
    onboardingPreferences.goals,
    settings.safety_floor,
  ]);
  const smartReminders = useMemo(
    () =>
      buildSmartReminders({
        today: todayIso,
        bills: growthBills,
        reviewCount: reviewTransactionCount,
        subscriptionIncreases: subscriptions.filter(
          (subscription) => subscription.priceIncrease,
        ).length,
        lowestBalance: null,
        safetyFloor: settings.safety_floor,
        goals: goalFundingPlans,
        needsReconcile: forecastReadiness.missing.includes(
          "Reconcile an account",
        ),
      }),
    [
      forecastReadiness.missing,
      goalFundingPlans,
      growthBills,
      reviewTransactionCount,
      settings.safety_floor,
      subscriptions,
      todayIso,
    ],
  );
  const membershipStatusLabel = membershipLoading
    ? "Loading"
    : previewTier
      ? `${effectiveTier === "pro" ? "Pro" : "Free"} preview`
      : adminProAccess
        ? "Pro · Admin"
        : actualPlan.tier === "pro"
          ? actualPlan.source === "grandfathered" ? "Pro · Permanent" : "Pro"
          : hasFoundingAccess ? FOUNDING_FREE_NAME : "Free";
  const hubStatuses = useMemo<
    Partial<Record<SettingsDestinationId, SettingsStatus>>
  >(
    () => ({
      accounts: { label: formatCountStatus(activeAccounts.length, "account") },
      goals: { label: formatCountStatus(growthGoals.length, "goal") },
      buckets: { label: formatCountStatus(goals.filter(goal => goal.goal_type === "planned_expense" && !goal.archived_at).length, "bucket") },
      review: attentionCountStatus(
        reviewTransactionCount,
        "Clear",
        "to review",
        "to review",
      ),
      subscriptions: { label: `${subscriptions.length} found` },
      reports: { label: formatCountStatus(smartReminders.length, "reminder") },
      setup: setupIsComplete
        ? { label: "Complete" }
        : {
            label: `${setupComplete}/${setupSteps.length} complete`,
            tone: "attention",
          },
      appearance: { label: presetName },
      backup: backupExported
        ? { label: "Backup saved" }
        : { label: "Not backed up", tone: "attention" },
      deleted: {
        label: deletedTransactions.length
          ? formatCountStatus(deletedTransactions.length, "item")
          : "Empty",
      },
      recent_changes: { label: "Review edits" },
      membership: { label: membershipStatusLabel },
      admin: newFeedbackCount
        ? {
            label: formatCountStatus(newFeedbackCount, "new item"),
            tone: "attention",
          }
        : { label: "Admin tools" },
    }),
    [
      activeAccounts.length,
      backupExported,
      deletedTransactions.length,
      goals,
      growthGoals.length,
      membershipStatusLabel,
      newFeedbackCount,
      reviewTransactionCount,
      setupComplete,
      setupIsComplete,
      setupSteps.length,
      smartReminders.length,
      subscriptions.length,
      themeMode,
      presetName,
    ],
  );

  const saveSubscriptionDecisions = async (
    next: Record<string, SubscriptionDecision>,
  ) => {
    setSubscriptionDecisions(next);
    await AsyncStorage.setItem(
      subscriptionDecisionStorageKey,
      JSON.stringify(next),
    ).catch(() => undefined);
  };

  const beginImportedSubscriptionAction = (subscription: SubscriptionCandidate) => {
    const imported = importedSubscriptionMetadata(subscription);
    if (!subscriptionReviewMounted.current || subscriptionReviewLive.current.key !== subscriptionReviewScope || !imported || !newSubscriptionReviewsEnabled || demoMode || !canEditHousehold || importedSubscriptionActions.current.size > 0 || subscriptionCreateInFlightRef.current || subscriptionMatchBusy
      || !importedSubscriptions.some(candidate => candidate.savedCandidateId === imported.savedCandidateId)) return null;
    importedSubscriptionActions.current.add(imported.savedCandidateId);
    const generation = ++subscriptionReviewLive.current.generation;
    importedSubscriptionBusyScope.current = subscriptionReviewScope;
    setImportedSubscriptionActionBusy(true);
    setSubscriptionMatchBusy(subscriptionKey(subscription));
    const current = () => subscriptionReviewMounted.current && subscriptionReviewLive.current.key === subscriptionReviewScope && subscriptionReviewLive.current.generation === generation;
    return { current, finish: () => {
      importedSubscriptionActions.current.delete(imported.savedCandidateId);
      if (!subscriptionReviewMounted.current) return;
      setImportedSubscriptionActionBusy(false);
      if (importedSubscriptionBusyScope.current === subscriptionReviewScope && subscriptionReviewLive.current.key === subscriptionReviewScope) {
        importedSubscriptionBusyScope.current = null;
        setSubscriptionMatchBusy(null);
      }
    } };
  };

  const markSubscriptionDecision = async (
    subscription: SubscriptionCandidate,
    decision: SubscriptionDecision,
  ) => {
    if (!subscriptionMutationsReady || subscriptionReviewLive.current.key !== subscriptionReviewScope) return;
    const imported = importedSubscriptionMetadata(subscription);
    if (imported) {
      if (!user?.id || !activeHousehold?.householdId) return;
      const action = beginImportedSubscriptionAction(subscription);
      if (!action) return;
      try {
        assertFinancialMutationOnline();
        const status = subscriptionDecisionToStatus(decision);
        const { data, error } = await supabase.from("subscription_candidates")
          .update(importedSubscriptionDecisionUpdate(status, new Date().toISOString(), user.id))
          .eq("id", imported.savedCandidateId).eq("household_id", activeHousehold.householdId).eq("initial_import_version", 1)
          .select("id,status").maybeSingle();
        if (!action.current()) return;
        if (error || !data) throw new Error("Could not confirm the saved subscription choice. Please retry.");
        setImportedSubscriptionState(previous => previous.scope === subscriptionReviewScope ? { ...previous, loading: false, candidates: previous.candidates.map(candidate => candidate.savedCandidateId === imported.savedCandidateId ? { ...candidate, savedStatus: status } : candidate) } : previous);
        await saveSubscriptionDecisions({ ...subscriptionDecisions, [subscriptionKey(subscription)]: decision });
      } catch (error) {
        if (action.current()) {
          setImportedSubscriptionState(previous => ({ ...previous, loading: false }));
          throw error;
        }
      } finally { action.finish(); }
      return;
    }
    const generation = subscriptionReviewLive.current.generation;
    const nextDecisions = {
      ...subscriptionDecisions,
      [subscriptionKey(subscription)]: decision,
    };
    if (user?.id && activeHousehold?.householdId && canEditHousehold) {
      assertFinancialMutationOnline();
      const { error } = await supabase.from("subscription_candidates").upsert({
        id: stableUuidFromString(
          `subscription:${activeHousehold.householdId}:${subscriptionKey(subscription)}`,
        ),
        user_id: user.id,
        household_id: activeHousehold.householdId,
        merchant: subscription.merchant,
        cadence: subscription.cadence,
        average_amount: subscription.averageAmount,
        monthly_equivalent: subscription.monthlyEquivalent,
        yearly_equivalent: subscription.yearlyEquivalent,
        confidence: subscription.confidence,
        status: subscriptionDecisionToStatus(decision),
        source_transaction_ids: subscription.transactionIds,
        last_reviewed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      if (error) throw new Error(`Save subscription decision: ${error.message}`);
    }
    if (!subscriptionReviewMounted.current || subscriptionReviewLive.current.key !== subscriptionReviewScope || subscriptionReviewLive.current.generation !== generation) return;
    await saveSubscriptionDecisions(nextDecisions);
  };

  const handleCreateBillFromSubscription = async (
    subscription: SubscriptionCandidate,
  ) => {
    if (!subscriptionMutationsReady || subscriptionReviewLive.current.key !== subscriptionReviewScope) return;
    if (!canCreateSubscriptionBill(subscription.cadence)) {
      router.push({ pathname: "/(tabs)/bills", params: {
        view: "bills", addSubscription: "1", subscriptionName: subscription.merchant,
        subscriptionAmount: String(subscription.averageAmount || subscription.lastAmount || ""),
        subscriptionFrequency: subscription.cadence === "annual" ? "yearly" : "monthly",
      } });
      return;
    }
    const imported = importedSubscriptionMetadata(subscription);
    if (imported?.evidenceOnly) return;
    const generation = subscriptionReviewLive.current.generation;
    let importedAction: ReturnType<typeof beginImportedSubscriptionAction> = null;
    const importedScopeCurrent = () => importedAction ? importedAction.current() : subscriptionReviewMounted.current && canEditHousehold && subscriptionReviewLive.current.key === subscriptionReviewScope && subscriptionReviewLive.current.generation === generation && (!imported || (newSubscriptionReviewsEnabled && !demoMode));
    const householdId = activeHousehold?.householdId;
    const key = subscriptionKey(subscription);
    if (!user?.id || !householdId || !canEditHousehold || subscriptionMatchBusy) {
      return;
    }
    const rawAmount = Math.max(0, subscription.averageAmount || subscription.lastAmount);
    const amount = Math.round((rawAmount + Number.EPSILON) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
      privacyAlert("Check subscription", "A finite positive bill amount is required.");
      return;
    }
    const latestDate =
      newestTransactionDate(subscription.transactionIds, growthTransactions) ??
      todayIso;
    const dueDay = Math.min(
      28,
      Math.max(1, Number(latestDate.slice(8, 10)) || 1),
    );
    confirmAction({
      title: "Create subscription bill?",
      message: `Add ${subscription.merchant} as a recurring bill for $${amount.toFixed(2)}, due around day ${dueDay}?`,
      confirmText: "Create bill",
      onConfirm: async () => {
        if (subscriptionCreateInFlightRef.current || !importedScopeCurrent()) return;
        if (imported) { importedAction = beginImportedSubscriptionAction(subscription); if (!importedAction) return; }
        subscriptionCreateInFlightRef.current = true;
        const candidateId = imported?.savedCandidateId || stableUuidFromString(
          `subscription:${householdId}:${key}`,
        );
        const billId = stableUuidFromString(
          `subscription-bill:${candidateId}`,
        );
        setSubscriptionMatchBusy(key);
        try {
          assertFinancialMutationOnline();
          await createSubscriptionBillAtomically({
            candidateId,
            billId,
            householdId,
            merchant: subscription.merchant.replace(/\b\w/g, (letter) =>
              letter.toUpperCase(),
            ),
            cadence: subscription.cadence,
            averageAmount: subscription.averageAmount,
            monthlyEquivalent: subscription.monthlyEquivalent,
            yearlyEquivalent: subscription.yearlyEquivalent,
            confidence: subscription.confidence,
            sourceTransactionIds: imported ? imported.persistedTransactionIds : subscription.transactionIds,
            amount,
            startDate: latestDate,
            dueDay,
            frequency:
              subscription.cadence === "weekly" ? "weekly" : "monthly",
          });
          if (!importedScopeCurrent()) return;
          await saveSubscriptionDecisions({
            ...subscriptionDecisions,
            [key]: "bill_created",
          });
          if (!importedScopeCurrent()) return;
          subscriptionLinksRevision.current += 1;
          setSubscriptionBillLinks((current) => ({ ...current, [key]: billId }));
          await retryBudgetLoad();
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (error) {
          if (!importedScopeCurrent()) return;
          privacyAlert(
            "Couldn’t create bill",
            error instanceof Error ? error.message : "Try again.",
          );
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        } finally {
          subscriptionCreateInFlightRef.current = false;
          if (importedAction) importedAction.finish();
          else setSubscriptionMatchBusy(null);
        }
      },
    });
  };

  const openSubscriptionInReview = (transactionId: string) => {
    setActiveSettingsSection("review");
    router.setParams({ section: "review", reviewFilter: "expense", reviewTransactionId: transactionId });
  };

  const handleMatchSubscriptionBill = async (
    subscription: SubscriptionCandidate,
    match: { transactionId: string; transactionName: string; target?: RankedReviewTarget },
  ) => {
    if (!subscriptionMutationsReady || subscriptionReviewLive.current.key !== subscriptionReviewScope) return;
    const imported = importedSubscriptionMetadata(subscription);
    if (imported?.evidenceOnly) return;
    const importedAction = imported ? beginImportedSubscriptionAction(subscription) : null;
    if (imported && !importedAction) return;
    const transaction = transactions.find(item => item.id === match.transactionId);
    if (!transaction || subscriptionMatchBusy) { importedAction?.finish(); return; }
    if (!match.target) {
      openSubscriptionInReview(match.transactionId);
      importedAction?.finish();
      return;
    }
    const actual = Math.abs(transaction.amount);
    if (Math.abs(actual - match.target.plannedAmount) >= 0.005) {
      openSubscriptionInReview(match.transactionId);
      importedAction?.finish();
      return;
    }
    const key = subscriptionKey(subscription);
    setSubscriptionMatchBusy(key);
    try {
      await reconcileTransaction({
        transactionId: match.transactionId,
        resolution: "bill",
        targetId: match.target.id,
        occurrenceDate: match.target.occurrenceDate,
        plannedAmount: match.target.plannedAmount,
        settlement: "exact",
      });
      if (importedAction && !importedAction.current()) return;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      if (importedAction && !importedAction.current()) return;
      privacyAlert("Couldn’t match bill", error instanceof Error ? error.message : "Please try again.");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      if (importedAction) importedAction.finish();
      else setSubscriptionMatchBusy(null);
    }
  };

  const openSubscriptionBillPicker = (subscription: SubscriptionCandidate) => {
    if (!subscriptionMutationsReady || subscriptionReviewLive.current.key !== subscriptionReviewScope) return;
    const imported = importedSubscriptionMetadata(subscription);
    if (imported && (!subscriptionReviewMounted.current || subscriptionReviewLive.current.key !== subscriptionReviewScope || !newSubscriptionReviewsEnabled || demoMode || !canEditHousehold || importedSubscriptionActionBusy || !importedSubscriptions.some(candidate => candidate.savedCandidateId === imported.savedCandidateId))) return;
    subscriptionLinkScope.current = { scope: subscriptionReviewScope, generation: subscriptionReviewLive.current.generation };
    setSubscriptionLinkCandidate(subscription);
  };

  const handleLinkSubscriptionBill = async (billId: string) => {
    const subscription = subscriptionLinkCandidate;
    const householdId = activeHousehold?.householdId;
    if (!subscription || !user?.id || !householdId || subscriptionMatchBusy || !subscriptionMutationsReady || subscriptionReviewLive.current.key !== subscriptionReviewScope) return;
    const imported = importedSubscriptionMetadata(subscription);
    if (!subscriptionReviewMounted.current || !subscriptionLinkScope.current || subscriptionLinkScope.current.scope !== subscriptionReviewScope || subscriptionLinkScope.current.generation !== subscriptionReviewLive.current.generation) return;
    const importedAction = imported ? beginImportedSubscriptionAction(subscription) : null;
    if (imported && !importedAction) return;
    const generation = subscriptionReviewLive.current.generation;
    const scopeCurrent = () => subscriptionReviewMounted.current && subscriptionReviewLive.current.key === subscriptionReviewScope && subscriptionReviewLive.current.generation === generation;
    if (!canEditHousehold) {
      privacyAlert("View only", "You need household edit access to link a subscription to a bill.");
      importedAction?.finish();
      return;
    }
    const key = subscriptionKey(subscription);
    setSubscriptionMatchBusy(key);
    try {
      const { error } = await supabase.from("subscription_bill_links").upsert({
        user_id: user.id,
        household_id: householdId,
        merchant_key: key,
        merchant_label: subscription.merchant,
        bill_id: billId,
        updated_at: new Date().toISOString(),
      }, { onConflict: "household_id,merchant_key" });
      if (!scopeCurrent() || (importedAction && !importedAction.current())) return;
      if (error) throw error;
      subscriptionLinkScope.current = null;
      subscriptionLinksRevision.current += 1;
      setSubscriptionBillLinks(current => ({ ...current, [key]: billId }));
      setSubscriptionLinkCandidate(null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const pendingMatch = subscriptionBillMatches.get(key);
      if (pendingMatch) {
        openSubscriptionInReview(pendingMatch.transactionId);
      } else {
        const billName = bills.find(bill => bill.id === billId)?.name ?? "that bill";
        privacyAlert("Bill linked", `Future ${subscription.merchant} charges will suggest ${billName} first.`);
      }
    } catch (error) {
      if (!scopeCurrent() || (importedAction && !importedAction.current())) return;
      privacyAlert("Couldn’t link bill", error instanceof Error ? error.message : "Please try again.");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      if (importedAction) importedAction.finish();
      else setSubscriptionMatchBusy(null);
    }
  };

  const handleMarkSubscription = (
    subscription: SubscriptionCandidate,
    decision: SubscriptionDecision,
  ) => {
    void markSubscriptionDecision(subscription, decision)
      .then(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light))
      .catch(error => privacyAlert("Couldn’t save subscription", error instanceof Error ? error.message : "Please try again."));
  };

  const handleRecordGoalContribution = (goalId: string) => {
    const goal = goals.find((item) => item.id === goalId);
    const householdId = activeHousehold?.householdId;
    if (!goal || !householdId || !canEditHousehold || goalContributionBusy) return;
    const contribution = parseGoalContribution(contributionText, goal.target_amount - goal.current_amount);
    if (contribution === null) {
      setContributionError("Enter a positive amount with up to two decimal places, no more than the remaining target.");
      return;
    }
    const accountId = contributionAccountId;
    const account = activeAccounts.find(item => item.id === accountId);
    if (accountId && !account) return;
    const expected = { householdId, goalId, currentAmount: goal.current_amount, targetAmount: goal.target_amount, date: todayIso, revision: getPlanSimulationBaseline };
    const caution = sharedGoalCushion === null ? "The forecast needs review before estimating new savings. "
      : contribution > sharedGoalCushion ? "This exceeds the shared forecast cushion. Protect bills and required debt payments before setting aside new money. " : "";
    setContributionError(null);
    dispatchContributionStep({ type: "review", review: {
      expected, amount: contribution, accountId,
      message: `${caution}Record $${contribution.toFixed(2)} toward ${goal.name} today, ${account ? `from ${account.name}` : "with no account assigned"}? This adds an Activity entry and updates goal progress; it does not transfer money. Do not record it again if it is already in Activity.`,
    } });
  };
  const handleConfirmGoalContribution = async () => {
        if (contributionStep.stage !== "review") return;
        const { expected, amount: contribution, accountId } = contributionStep.review;
        const { householdId, goalId, date, currentAmount } = expected;
        if (goalContributionInFlightRef.current) return;
        const current = goalMutationSnapshotRef.current;
        if (!goalContributionSnapshotMatches(expected, current)
          || (accountId && !current.accounts.some(item => item.id === accountId && item.is_active))) {
          dispatchContributionStep({ type: "edit" });
          setContributionError("Your plan changed. Review the current goal and amount, then confirm again.");
          return;
        }
        goalContributionInFlightRef.current = true;
        dispatchContributionStep({ type: "record" });
        setContributionError(null);
        const transactionId = stableUuidFromString(
          [
            "goal-funding",
            householdId,
            goalId,
            date,
            currentAmount.toFixed(2),
            contribution.toFixed(2),
            accountId ?? "unassigned",
          ].join(":"),
        );
        setGoalContributionBusy(goalId);
        try {
          assertFinancialMutationOnline();
          await fundGoalAtomically({
            goalId,
            transactionId,
            amount: contribution,
            date,
            expectedCurrentAmount: currentAmount,
            accountId,
          });
          if (goalMutationSnapshotRef.current.householdId === householdId) {
            setContributionGoalId(null);
            retryBudgetLoad();
          }
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (error) {
          if (goalMutationSnapshotRef.current.householdId === householdId) {
            setContributionError(error instanceof Error ? error.message : "Couldn’t record contribution. Try again.");
            dispatchContributionStep({ type: "retry" });
          }
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        } finally {
          goalContributionInFlightRef.current = false;
          setGoalContributionBusy(null);
        }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      if (Platform.OS === "web" && typeof window !== "undefined") {
        window.location.assign("/login");
        return;
      }
      router.replace("/login");
      setSigningOut(false);
    }
  };

  const handleDeleteIncome = (item: IncomeItem) => {
    const doDelete = async () => {
      await deleteIncome(item.id);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    };
    confirmAction({
      title: "Delete Income",
      message: `Remove "${item.name}"?`,
      confirmText: "Delete",
      destructive: true,
      onConfirm: doDelete,
    });
  };

  const handleAddCategory = async () => {
    const trimmed = newCategory.trim();
    const scopeAtIntent = categoryScopeKey;
    if (!trimmed || categoryMutationInFlightRef.current || categoryScopeKeyRef.current !== scopeAtIntent) return;
    categoryMutationInFlightRef.current = true;
    setCategorySaveBusy(true);
    try {
      await addCategory(trimmed);
      if (categoryScopeKeyRef.current !== scopeAtIntent) return;
      setNewCategory(current => current === newCategory ? "" : current);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (error) {
      if (categoryScopeKeyRef.current === scopeAtIntent) privacyFormError("Couldn’t add category", error instanceof Error ? error.message : "Please try again.");
    } finally {
      categoryMutationInFlightRef.current = false;
      setCategorySaveBusy(false);
    }
  };

  const handleRenameCategory = async (oldName: string) => {
    const scopeAtIntent = categoryScopeKey;
    if (categoryMutationInFlightRef.current || categoryScopeKeyRef.current !== scopeAtIntent) return;
    const trimmed = renameValue.trim();
    if (!trimmed || trimmed === oldName) {
      setRenamingCategory(null);
      return;
    }
    categoryMutationInFlightRef.current = true;
    setCategorySaveBusy(true);
    try {
      await updateCategory(oldName, trimmed);
      if (categoryScopeKeyRef.current !== scopeAtIntent) return;
      if (categoryDraftRef.current.renamingCategory === oldName && categoryDraftRef.current.renameValue === renameValue) setRenamingCategory(null);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (error) {
      if (categoryScopeKeyRef.current === scopeAtIntent) privacyFormError("Couldn’t rename category", error instanceof Error ? error.message : "Please try again.");
    } finally {
      categoryMutationInFlightRef.current = false;
      setCategorySaveBusy(false);
    }
  };

  const handleDeleteCategory = (name: string) => {
    const scopeAtIntent = categoryScopeKey;
    if (categoryScopeKeyRef.current !== scopeAtIntent) return;
    const inUse =
      bills.filter((b) => categoryMatches(b.category, name)).length +
      transactions.filter((t) => categoryMatches(t.category, name)).length;
    if (categoryMutationInFlightRef.current) return;
    const doDelete = async () => {
      if (categoryMutationInFlightRef.current || categoryScopeKeyRef.current !== scopeAtIntent) return;
      categoryMutationInFlightRef.current = true;
      setCategorySaveBusy(true);
      try {
        await deleteCategory(name);
        if (categoryScopeKeyRef.current !== scopeAtIntent) return;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      } catch (error) {
        if (categoryScopeKeyRef.current === scopeAtIntent) privacyFormError("Couldn’t delete category", error instanceof Error ? error.message : "Please try again.");
      } finally {
        categoryMutationInFlightRef.current = false;
        setCategorySaveBusy(false);
      }
    };
    const msg =
      inUse > 0
        ? `"${name}" is used by ${inUse} item(s). They and any saved category assignments will move to "Other". Your bills and transactions will be kept.`
        : `Delete category "${name}"? Any saved category assignments will move to "Other". Your bills and transactions will be kept.`;
    confirmAction({
      title: "Delete Category",
      message: msg,
      confirmText: "Delete",
      destructive: true,
      onConfirm: doDelete,
    });
  };

  const openAccount = (
    mode: "add" | "edit" | "reconcile",
    account: Account | null = null,
  ) => {
    setSelectedAccount(account);
    setAccountMode(mode);
    setAccountModalVisible(true);
  };

  const handleExport = async () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

      const accountHeader =
        "Id,Name,Type,CurrentBalance,BalanceAsOf,LastReconciledAt,IsActive";
      const accountRows = accounts
        .map((account) =>
          [
            account.id,
            account.name,
            account.account_type,
            account.current_balance,
            account.balance_as_of,
            account.last_reconciled_at ?? "",
            account.is_active,
          ]
            .map(csvCell)
            .join(","),
        )
        .join("\n");

      const incomeHeader =
        "Name,Amount,Frequency,StartDate,NextPaymentDate,LastReviewedAt";
      const incomeRows = incomes
        .map((income) =>
          [
            income.name,
            income.amount,
            income.frequency,
            income.start_date ?? "",
            income.next_payment_date ?? "",
            income.last_reviewed_at ?? "",
          ]
            .map(csvCell)
            .join(","),
        )
        .join("\n");

      const billHeader =
        "Name,Amount,Category,Priority,IsDebt,Balance,InterestRate,DueDay,IsRecurring,Frequency,DayOfWeek,NextPaymentDate,StartDate,EndDate,DebtPaymentPauses";
      const billRows = bills
        .map((b) =>
          [
            b.name,
            b.amount,
            b.category,
            b.priority,
            b.is_debt,
            b.balance,
            b.interest_rate,
            b.due_day,
            b.is_recurring,
            b.frequency ?? "monthly",
            b.day_of_week ?? "",
            b.next_payment_date ?? "",
            b.start_date ?? "",
            b.end_date ?? "",
            JSON.stringify(b.debt_payment_pauses ?? []),
          ]
            .map(csvCell)
            .join(","),
        )
        .join("\n");

      const txHeader =
        "Date,Amount,Category,Note,AccountId,LinkedBillId,TransferGroupId,ImportHash";
      const txRows = transactions
        .map((t) =>
          [
            t.date,
            t.amount,
            t.category,
            t.note,
            t.account_id ?? "",
            t.linked_bill_id ?? "",
            t.transfer_group_id ?? "",
            t.import_hash ?? "",
          ]
            .map(csvCell)
            .join(","),
        )
        .join("\n");

      const ovrHeader = "BillId,Month,Year,CustomAmount,PaidAmount";
      const ovrRows = overrides
        .map((o) =>
          [o.bill_id, o.month, o.year, o.custom_amount ?? "", o.paid_amount]
            .map(csvCell)
            .join(","),
        )
        .join("\n");

      const goalHeader = "Name,TargetAmount,CurrentAmount,TargetDate,Type";
      const goalRows = goals
        .map((goal) =>
          [
            goal.name,
            goal.target_amount,
            goal.current_amount,
            goal.target_date ?? "",
            goal.goal_type ?? "",
          ]
            .map(csvCell)
            .join(","),
        )
        .join("\n");

      const csv = [
        "=== ACCOUNTS ===",
        accountHeader,
        accountRows,
        "",
        "=== INCOME ===",
        incomeHeader,
        incomeRows,
        "",
        "=== BILLS ===",
        billHeader,
        billRows,
        "",
        "=== TRANSACTIONS ===",
        txHeader,
        txRows,
        "",
        "=== MONTHLY OVERRIDES ===",
        ovrHeader,
        ovrRows,
        "",
        "=== GOALS ===",
        goalHeader,
        goalRows,
      ].join("\n");
      const filename = `flowledger-backup-${Date.now()}.csv`;

      if (Platform.OS === "web") {
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        const fileUri = `${FileSystem.cacheDirectory}${filename}`;
        try {
          await FileSystem.writeAsStringAsync(fileUri, csv);
          if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(fileUri);
        } finally {
          await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined);
        }
      }

      setBackupExported(true);
      try {
        if (Platform.OS === "web")
          globalThis.localStorage?.setItem(BACKUP_COMPLETE_KEY, "true");
      } catch {}
    } catch {
      privacyAlert("Error", "Export failed.");
    }
  };

  const handleImport = async () => {
    if (billImportInFlightRef.current) return;
    billImportInFlightRef.current = true;
    const importScope = billImportScopeRef.current;
    try {
      if (!importScope.canEdit) throw new Error("This household is view only. Choose an editable household before importing bills.");
      const result = await DocumentPicker.getDocumentAsync({
        type: ["text/csv", "text/comma-separated-values", "*/*"],
      });
      if (result.canceled || !result.assets?.length) return;

      const file = result.assets[0];
      let content: string;
      if (Platform.OS === "web") {
        const response = await fetch(file.uri);
        if (!response.ok) throw new Error("The selected file could not be read.");
        content = await response.text();
      } else {
        content = await FileSystem.readAsStringAsync(file.uri);
      }
      const imported = parseBillCsv(content);
      if (!imported.length) {
        privacyFormError("No Data", "No bill rows were found. Other backup sections are not imported as bills.");
        return;
      }
      if (billImportScopeRef.current.key !== importScope.key || !billImportScopeRef.current.canEdit) {
        throw new Error("Your account, household, or editing permission changed. Select the file again in the intended household.");
      }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      await importBills(imported);
      privacyFormError("Imported", `${imported.length} bills added.`);
    } catch (error) {
      privacyFormError("Import failed", error instanceof Error ? error.message : "The bills could not be imported. Please try again.");
    } finally {
      billImportInFlightRef.current = false;
    }
  };

  const readPickedFile = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: ["text/csv", "text/comma-separated-values", "*/*"] });
    if (result.canceled || !result.assets?.length) return null;
    const file = result.assets[0];
    if (Platform.OS === "web") {
      const response = await fetch(file.uri);
      if (!response.ok) throw new Error("The selected file could not be read. Choose the file again.");
      return response.text();
    }
    return FileSystem.readAsStringAsync(file.uri);
  };

  const assertStatementImportAccess = (scope: { key: string; revision: number } | null, accountId?: string) => {
    const current = statementImportScopeRef.current;
    if (!statementImportMountedRef.current || !scope || !current.canEdit || current.key !== scope.key || current.revision !== scope.revision) {
      throw new Error("Your account, household, or editing permission changed. Start again in the intended household.");
    }
    if (accountId && !statementImportAccountsRef.current.some(account => account.id === accountId && account.is_active)) {
      throw new Error("This account is no longer active. Choose another account before importing.");
    }
  };

  const importStatementFor = async (accountId: string) => {
    if (statementImportInFlightRef.current || !statementImportMountedRef.current) return;
    statementImportInFlightRef.current = true;
    setStatementImportBusy(true);
    setStatementImportFeedback(null);
    const importScope = statementImportDraftScopeRef.current;
    try {
      assertStatementImportAccess(importScope, accountId);
      const content = await readPickedFile();
      assertStatementImportAccess(importScope, accountId);
      if (content === null) {
        setStatementImportFeedback({ kind: "info", message: "No file selected. Choose an account to try again, or cancel." });
        return;
      }
      const rows = parseStatementCsv(content, accountId);
      if (!rows.length) {
        setStatementImportFeedback({ kind: "error", message: "No transactions found. Use a CSV with Date, Description, and Amount columns (or separate Debit and Credit columns)." });
        return;
      }
      assertStatementImportAccess(importScope, accountId);
      const result = await importStatementTransactions(accountId, rows);
      if (!statementImportMountedRef.current || statementImportScopeRef.current.key !== importScope!.key || statementImportScopeRef.current.revision !== importScope!.revision) return;
      setStatementImportOpen(false);
      statementImportDraftScopeRef.current = null;
      setStatementImportFeedback({ kind: "success", message: `Statement imported. ${result.imported} new transaction${result.imported === 1 ? "" : "s"} added.${result.duplicates ? ` ${result.duplicates} duplicate${result.duplicates === 1 ? " was" : "s were"} skipped.` : ""}` });
    } catch (error) {
      if (statementImportMountedRef.current) {
        const currentScope = statementImportScopeRef.current;
        const changed = !importScope || currentScope.key !== importScope.key || currentScope.revision !== importScope.revision || !currentScope.canEdit;
        setStatementImportFeedback(changed
          ? { kind: "info", message: "Your household or editing access changed. Review Activity in the original household before retrying an import." }
          : { kind: "error", message: `Import failed. ${error instanceof Error ? error.message : "The statement could not be imported. Please try again."}` });
      }
    } finally {
      statementImportInFlightRef.current = false;
      if (statementImportMountedRef.current) setStatementImportBusy(false);
    }
  };

  const handleStatementImport = () => {
    if (statementImportInFlightRef.current || !statementImportMountedRef.current) return;
    const scope = statementImportScopeRef.current;
    if (!scope.canEdit) {
      setStatementImportFeedback({ kind: "info", message: "Only household editors can import statements." });
      return;
    }
    if (!statementImportAccountsRef.current.some(account => account.is_active)) {
      statementImportDraftScopeRef.current = null;
      setStatementImportOpen(false);
      setStatementImportFeedback({ kind: "info", message: "Add an active account first. Transactions need an account so FlowLedger can detect duplicate statement rows." });
      return;
    }
    statementImportDraftScopeRef.current = { key: scope.key, revision: scope.revision };
    setStatementImportFeedback(null);
    setStatementImportOpen(true);
  };

  const cancelStatementImport = () => {
    if (statementImportInFlightRef.current || !statementImportMountedRef.current) return;
    statementImportDraftScopeRef.current = null;
    setStatementImportOpen(false);
    setStatementImportFeedback(null);
  };

  const handleResetFlo = () => {
    if (!user || !activeHousehold?.householdId) return;
    confirmAction({
      title: "Reset Flo Memory?",
      message:
        "Remove Flo's saved preferences and context? Your financial data will not change.",
      confirmText: "Reset",
      destructive: true,
      onConfirm: async () => {
        await resetFloHouseholdMemory(activeHousehold.householdId, user.id);
        await saveFloPreferences(user.id, activeHousehold.householdId, DEFAULT_FLO_PREFERENCES);
        privacyAlert("Flo Memory Reset", "Flo's saved memory was removed.");
      },
    });
  };

  const handleWithdrawFloAiConsent = () => {
    if (!user?.id) return;
    confirmAction({
      title: "Turn Off Flo AI Access?",
      message: "Flo will stop sending new questions and relevant household records to OpenAI. The rest of FlowLedger will keep working.",
      confirmText: "Turn Off",
      destructive: true,
      onConfirm: async () => {
        await AsyncStorage.removeItem(floAiConsentStorageKey(user.id));
        privacyAlert("Flo AI Access Off", "Flo will ask for permission again before sending any new account question.");
      },
    });
  };

  const handleShowInstallPrompt = () => {
    if (Platform.OS === "web") {
      globalThis.dispatchEvent?.(new Event(PWA_INSTALL_EVENT));
      return;
    }
    privacyAlert(
      "Install FlowLedger",
      "Open FlowLedger in your phone browser, then use Add to Home Screen.",
    );
  };

  const handleSetupStep = (_key: string) => {
    router.push("/setup" as any);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const openUserGuide = useCallback(() => {
    const target = flowLedgerUserGuideTarget("mobile");
    router.push(target.href as never);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [router]);

  const webTopPad = Platform.OS === "web" ? 4 : 0;
  const activeSettingsMeta = VISIBLE_SETTINGS_SECTIONS.find(
    (section) => section.id === activeSettingsSection,
  );
  return (
    <View style={[styles.screen, !desktop && { backgroundColor: c.background }]}>
      {!desktop && <PremiumBackdrop variant="blue" />}
      <ScrollView
        ref={settingsScrollRef}
        style={styles.scroller}
        contentContainerStyle={[
          styles.content,
          desktop ? styles.desktopContent : {
            paddingTop: insets.top + 12 + webTopPad,
            paddingBottom: insets.bottom + 100,
          },
        ]}
      >
        {desktop ? (
          <React.Suspense fallback={null}>
            <DesktopSettingsDirectory
              active={activeSettingsSection}
              householdName={householdDisplayName(activeHousehold)}
              householdRole={householdRole ? `${householdRoleLabel(householdRole)} access` : "Private plan"}
              identity={isStoreCaptureMode() ? "Fictional reviewer" : user?.email ?? "Signed in"}
              membershipLabel={membershipStatusLabel}
              statuses={hubStatuses}
              isAdmin={feedbackAdmin}
              onOpenSection={openSettingsSection}
            />
          </React.Suspense>
        ) : activeSettingsSection === "overview" ? (
          <MoreHub
            householdName={householdDisplayName(activeHousehold)}
            householdRole={
              householdRole
                ? `${householdRoleLabel(householdRole)} access`
                : "Private plan"
            }
            identity={isStoreCaptureMode() ? "Fictional reviewer" : user?.email ?? "Signed in"}
            membershipLabel={membershipStatusLabel}
            statuses={hubStatuses}
            isAdmin={feedbackAdmin}
            onOpenSearch={openSearch}
            onOpenCommands={openCommands}
            onOpenNotifications={openNotifications}
            unreadNotificationCount={unreadNotificationCount}
            onOpenSection={(sectionId) => {
              openSettingsSection(sectionId);
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            }}
          />
        ) : activeSettingsMeta ? (
          <SettingsSectionHeader
            section={activeSettingsMeta}
            backLabel="Settings"
            onBack={() => openSettingsSection("overview")}
          />
        ) : null}
        {FINANCIAL_DATA_SECTIONS.has(activeSettingsSection) ? <DataFreshnessLabel inset compact /> : null}

        {activeSettingsSection === "membership" && <MembershipPanel />}
        {activeSettingsSection === "updates" && feedbackAdmin ? <UpdateCenter /> : null}

        {activeSettingsSection === "setup" && shouldShowFloSetup && (
          <>
            <View
              style={[
                styles.card,
                { backgroundColor: c.card, borderRadius: colors.radius },
              ]}
            >
              <View
                style={[
                  styles.floSetupHero,
                  {
                    backgroundColor: c.primary + "10",
                    borderColor: c.primary + "30",
                  },
                ]}
              >
                <FloLogo size={54} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.floSetupTitle, { color: c.foreground }]}>
                    Let&apos;s set up your plan.
                  </Text>
                  <Text
                    style={[styles.floSetupDesc, { color: c.mutedForeground }]}
                  >
                    I&apos;ll ask one question at a time, then FlowLedger will
                    use your answers for forecasts and decisions.
                  </Text>
                </View>
              </View>
              <View
                style={[
                  styles.floQuestionCard,
                  { backgroundColor: c.muted, borderColor: c.border },
                ]}
              >
                <Text style={[styles.floQuestionEyebrow, { color: c.primary }]}>
                  Flo asks
                </Text>
                <Text style={[styles.floQuestionText, { color: c.foreground }]}>
                  {currentSetupStep.label}
                </Text>
                <Text
                  style={[styles.floQuestionHelp, { color: c.mutedForeground }]}
                >
                  {currentSetupStep.detail}
                </Text>
                <Pressable
                  onPress={() => handleSetupStep(currentSetupStep.key)}
                  style={({ pressed }) => [
                    styles.floQuestionButton,
                    { backgroundColor: c.primary, opacity: pressed ? 0.8 : 1 },
                  ]}
                >
                  <Text
                    style={[
                      styles.floQuestionButtonText,
                      { color: c.primaryForeground },
                    ]}
                  >
                    {currentSetupStep.done
                      ? "Review this with Flo"
                      : currentSetupStep.action}
                  </Text>
                </Pressable>
              </View>
              <View
                style={[
                  styles.setupProgressTrack,
                  { backgroundColor: c.muted },
                ]}
              >
                <View
                  style={[
                    styles.setupProgressFill,
                    {
                      backgroundColor: c.primary,
                      width:
                        `${Math.round((setupComplete / setupSteps.length) * 100)}%` as any,
                    },
                  ]}
                />
              </View>
              <Text
                style={[styles.setupProgressText, { color: c.mutedForeground }]}
              >
                {setupComplete} of {setupSteps.length} setup steps complete
              </Text>
              {setupSteps.map((step, index) => (
                <View
                  key={step.key}
                  style={[
                    styles.floSetupStep,
                    { borderTopWidth: index ? 1 : 0, borderTopColor: c.border },
                  ]}
                >
                  <View
                    style={[
                      styles.floSetupNumber,
                      {
                        backgroundColor: step.done ? c.success + "18" : c.muted,
                      },
                    ]}
                  >
                    {step.done ? (
                      <Feather name="check" size={15} color={c.success} />
                    ) : (
                      <Text
                        style={[
                          styles.floSetupNumberText,
                          { color: c.mutedForeground },
                        ]}
                      >
                        {index + 1}
                      </Text>
                    )}
                  </View>
                  <View style={styles.floSetupBody}>
                    <Text style={[styles.dataLabel, { color: c.foreground }]}>
                      {step.label}
                    </Text>
                    <Text
                      style={[styles.dataDesc, { color: c.mutedForeground }]}
                    >
                      {step.detail}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => handleSetupStep(step.key)}
                    style={({ pressed }) => [
                      styles.floSetupAction,
                      {
                        backgroundColor: step.done ? c.muted : c.primary + "18",
                        opacity: pressed ? 0.75 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.floSetupActionText,
                        { color: step.done ? c.mutedForeground : c.primary },
                      ]}
                    >
                      {step.done ? "Review" : step.action}
                    </Text>
                  </Pressable>
                </View>
              ))}
              <View
                style={[
                  styles.priorityNote,
                  {
                    backgroundColor: c.primary + "12",
                    borderRadius: 8,
                    marginTop: 10,
                  },
                ]}
              >
                <Feather name="message-circle" size={12} color={c.primary} />
                <Text
                  style={[
                    styles.priorityNoteText,
                    { color: c.mutedForeground },
                  ]}
                >
                  Once these are done, ask Flo things like “Can I afford $500?”
                  or “How can I build more breathing room next week?” and she&apos;ll use
                  your real setup.
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  router.push("/setup" as any);
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                }}
                style={({ pressed }) => [
                  styles.setupRestartBtn,
                  { borderColor: c.border, opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <Feather name="refresh-cw" size={14} color={c.primary} />
                <Text style={[styles.setupRestartText, { color: c.primary }]}>
                  Continue setup walkthrough
                </Text>
              </Pressable>
            </View>

            {/* ── Appearance ── */}
          </>
        )}

        {activeSettingsSection === "setup" && !shouldShowFloSetup && (
          <View
            style={[
              styles.card,
              { backgroundColor: c.card, borderRadius: colors.radius },
            ]}
          >
            <View
              style={[
                styles.confidenceBox,
                { backgroundColor: c.success + "14" },
              ]}
            >
              <Feather name="check-circle" size={16} color={c.success} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.accountName, { color: c.foreground }]}>
                  Setup is complete
                </Text>
                <Text style={[styles.switchDesc, { color: c.mutedForeground }]}>
                  Review setup or replay the Guided Tour.
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Review setup walkthrough"
              onPress={() => {
                router.push("/setup" as any);
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              }}
              style={({ pressed }) => [
                styles.addBtn,
                {
                  backgroundColor: c.primary + "18",
                  borderRadius: 10,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Feather name="refresh-cw" size={16} color={c.primary} />
              <Text style={[styles.addBtnText, { color: c.primary }]}>
                Review setup walkthrough
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Replay Guided Tour"
              onPress={() => {
                startLearningTour();
                router.push("/(tabs)" as any);
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              }}
              style={({ pressed }) => [
                styles.addBtn,
                {
                  backgroundColor: c.muted,
                  borderRadius: 10,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Feather name="compass" size={16} color={c.primary} />
              <Text style={[styles.addBtnText, { color: c.primary }]}>
                Replay Guided Tour
              </Text>
            </Pressable>
          </View>
        )}

        {activeSettingsSection === "plaid" && (
          <SettingsColumns desktop={desktop}>
            <>
            <PlaidConnectionRecovery />
            <ConnectedBalanceList
              accounts={connectedBankAccounts}
              ready={startupCoreReady && !budgetLoading && !budgetLoadError}
              unavailable={Boolean(budgetLoadError)}
              timeZone={householdTimeZone}
              presentation="connections"
            />
            <BankConnectionManager ready={startupCoreReady && !budgetLoading && !budgetLoadError} />
            </>
            <View
              style={[
                styles.card,
                { backgroundColor: c.card, borderRadius: colors.radius },
              ]}
            >
              <PlanFeatureGate feature="plaid_sync" compact>
                {FOUNDING_FREE_LAUNCH && !adminProAccess ? (
                  <View style={[styles.infoCard, { backgroundColor: c.card, borderColor: c.border }]}>
                    <Feather name="clock" size={22} color={c.primary} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.infoCardTitle, { color: c.foreground }]}>Bank sync is planned for Pro</Text>
                      <Text style={[styles.infoCardText, { color: c.mutedForeground }]}>Use manual accounts and activity for now. We’ll open secure bank connections after production approval and testing are complete.</Text>
                    </View>
                  </View>
                ) : <PlaidLinkButton colors={c} onConnected={feedbackAdmin && !membershipLoading ? refreshBankData : () => refreshBankData({ savedOnly: true })} />}
              </PlanFeatureGate>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Import a bank statement"
                disabled={statementImportBusy || !canEditHousehold}
                onPress={handleStatementImport}
                style={({ pressed }) => [
                  styles.balanceSaveFullBtn,
                  { backgroundColor: c.primary, opacity: statementImportBusy || !canEditHousehold ? 0.5 : pressed ? 0.78 : 1 },
                ]}
              >
                <Feather name="upload" size={15} color={c.primaryForeground} />
                <Text
                  style={[
                    styles.balanceSaveBtnText,
                    { color: c.primaryForeground },
                  ]}
                >
                  Import a bank statement
                </Text>
              </Pressable>
              <StatementImportPanel key={statementImportScopeKey} open={statementImportOpen} accounts={accounts} canEdit={canEditHousehold} busy={statementImportBusy} feedback={statementImportFeedback} onSelect={accountId => void importStatementFor(accountId)} onCancel={cancelStatementImport} />
            </View>
          </SettingsColumns>
        )}

        {activeSettingsSection === "notifications" && (
          <>
            <SLabel c={c} text="Phone notifications" />
            <NotificationSettings />
          </>
        )}

        {activeSettingsSection === "appearance" && (
          <SettingsColumns desktop={desktop} reverse compactAside>
            <>
              <LogoLibraryButton location="appearance" onOpenChange={onLogoLibraryChange} />
              <FloLauncherSetting />
            </>
            <>
            <AppearanceSettings onCustomColorOverlayChange={onCustomColorOverlayChange} />
            <SLabel c={c} text="Touch feedback" />
            <PlanningToolToggle
              c={c}
              icon="smartphone"
              label="Haptic feedback"
              description="Gentle feedback for navigation, saves, and confirmations on this device."
              enabled={hapticsEnabled}
              disabled={!hapticsReady}
              onPress={() => void setHapticsEnabled(!hapticsEnabled)}
            />
            </>
          </SettingsColumns>
        )}

        {activeSettingsSection === "accounts" && (
          <SettingsColumns desktop={desktop} reverse>
            <>
            {!desktop && <SLabel c={c} text="Household" />}
            <View
              style={[
                styles.card,
                { backgroundColor: c.card, borderRadius: colors.radius },
              ]}
            >
              <View style={styles.householdHeader}>
                <View
                  style={[
                    styles.settingsSectionIcon,
                    { backgroundColor: c.primary + "16" },
                  ]}
                >
                  <Feather name="users" size={20} color={c.primary} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.accountName, { color: c.foreground }]}>
                    {householdDisplayName(activeHousehold)}
                  </Text>
                  <Text
                    style={[styles.switchDesc, { color: c.mutedForeground }]}
                  >
                    {householdRole
                      ? `${householdRoleLabel(householdRole)} access`
                      : "Your private FlowLedger plan"}
                    {canEditHousehold ? " • editing allowed" : " • view only"}
                  </Text>
                </View>
              </View>
              {user && activeHousehold && householdRole && !budgetDemoMode ? (
                <View style={styles.householdNicknameRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.householdPanelTitle, { color: c.foreground }]}>Nickname · only for you</Text>
                    <Text style={[styles.switchDesc, { color: c.mutedForeground }]}>{activeHousehold.nickname ? `Shared name: ${activeHousehold.name}` : "Choose a name to tell households apart."}</Text>
                  </View>
                  <Pressable accessibilityRole="button" accessibilityLabel="Edit household nickname" disabled={householdBusy || !startupCoreReady} onPress={() => setHouseholdNicknameEditor({ userId: user.id, householdId: activeHousehold.householdId })} style={[styles.householdRenameButton, { backgroundColor: c.primary + "16", borderColor: c.primary + "30" }]}>
                    <Feather name="edit-2" size={17} color={c.primary} />
                  </Pressable>
                </View>
              ) : null}
              {user && activeHousehold && !budgetDemoMode && canManageHouseholdMembers(householdRole) ? (
                <View style={styles.householdNicknameRow}>
                  <View style={{ flex: 1, minWidth: 0 }}><Text style={[styles.householdPanelTitle, { color: c.foreground }]}>Shared household name</Text><Text style={[styles.switchDesc, { color: c.mutedForeground }]}>{activeHousehold.name}</Text></View>
                  <Pressable accessibilityRole="button" accessibilityLabel="Rename household" disabled={householdBusy || !startupCoreReady} onPress={() => setHouseholdNameEditor({ userId: user.id, householdId: activeHousehold.householdId, name: activeHousehold.name })} style={[styles.householdRenameButton, { backgroundColor: c.primary + "16", borderColor: c.primary + "30" }]}><Feather name="edit-2" size={17} color={c.primary} /></Pressable>
                </View>
              ) : null}
              <HouseholdNicknameModal target={householdNicknameEditor} onClose={() => setHouseholdNicknameEditor(null)} />
              <HouseholdNameModal target={householdNameEditor} onClose={() => setHouseholdNameEditor(null)} />

              {households.length > 1 && (
                <View style={styles.householdChipWrap}>
                  {households.map((household) => {
                    const selected =
                      activeHousehold?.householdId === household.householdId;
                    return (
                      <Pressable
                        key={household.householdId}
                        accessibilityRole="button"
                        accessibilityLabel={householdDisplayName(household)}
                        accessibilityState={{ selected }}
                        onPress={async () => {
                          if (selected || householdBusy) return;
                          setHouseholdBusy(true);
                          setHouseholdMessage(null);
                          try {
                            await switchHousehold(household.householdId);
                            setHouseholdMessage(
                              `Switched to ${householdDisplayName(household)}.`,
                            );
                          } catch (error) {
                            const message =
                              error instanceof Error
                                ? error.message
                                : "Could not switch households.";
                            setHouseholdMessage(message);
                          } finally {
                            setHouseholdBusy(false);
                          }
                        }}
                        style={({ pressed }) => [
                          styles.householdChip,
                          {
                            backgroundColor: selected ? c.primary : c.muted,
                            borderColor: selected ? c.primary : c.border,
                            opacity: pressed ? 0.76 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.householdChipText,
                            {
                              color: selected
                                ? c.primaryForeground
                                : c.foreground,
                            },
                          ]}
                        >
                          {householdDisplayName(household)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              <View
                style={[
                  styles.householdPanel,
                  { backgroundColor: c.muted, borderColor: c.border },
                ]}
              >
                <View style={styles.householdPanelHeader}>
                  <View style={styles.householdPanelHeaderCopy}>
                    <Text
                      style={[
                        styles.householdPanelTitle,
                        { color: c.foreground },
                      ]}
                    >
                      Members
                    </Text>
                    <Text
                      style={[styles.switchDesc, { color: c.mutedForeground }]}
                    >
                      Shared by this household.
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Refresh households"
                    onPress={refreshHouseholds}
                    disabled={householdBusy}
                    hitSlop={10}
                    style={({ pressed }) => ({
                      opacity: pressed || householdBusy ? 0.6 : 1,
                    })}
                  >
                    <Feather name="refresh-cw" size={16} color={c.primary} />
                  </Pressable>
                </View>
                {!householdDetailsReady ? (
                  <Text
                    style={[styles.emptyText, { color: c.mutedForeground }]}
                  >
                    Loading members…
                  </Text>
                ) : householdMembers.length === 0 ? (
                  <Text
                    style={[styles.emptyText, { color: c.mutedForeground }]}
                  >
                    No members yet.
                  </Text>
                ) : (
                  householdMembers.map((member) => {
                    const label =
                      member.displayName ||
                      member.email ||
                      `Member ${member.userId.slice(0, 6)}`;
                    const assignableRoles = householdAssignableRolesFor(
                      activeHousehold?.role,
                      member.role,
                      member.isCurrentUser,
                    );
                    const canRemove = canRemoveHouseholdMember(
                      activeHousehold?.role,
                      member.role,
                      member.isCurrentUser,
                    );
                    return (
                      <View
                        key={member.userId}
                        style={[styles.memberRow, { borderTopColor: c.border }]}
                      >
                        <View
                          style={[
                            styles.memberAvatar,
                            {
                              backgroundColor:
                                member.role === "owner"
                                  ? c.primary + "24"
                                  : c.card,
                            },
                          ]}
                        >
                          <Feather
                            name={member.role === "owner" ? "star" : "user"}
                            size={15}
                            color={
                              member.role === "owner"
                                ? c.primary
                                : c.mutedForeground
                            }
                          />
                        </View>
                        <View style={styles.memberInfo}>
                          <Text
                            style={[styles.memberName, { color: c.foreground }]}
                          >
                            {label}
                            {member.isCurrentUser ? " (you)" : ""}
                          </Text>
                          <Text
                            style={[
                              styles.memberMeta,
                              { color: c.mutedForeground },
                            ]}
                          >
                            {householdRoleLabel(member.role)}
                            {member.joinedAt
                              ? ` • joined ${formatMemberDate(member.joinedAt)}`
                              : ""}
                          </Text>
                        </View>
                        {(assignableRoles.length > 0 || canRemove) && (
                          <View style={styles.memberActions}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Manage ${label}`}
                              onPress={() =>
                                setManagedHouseholdMember({
                                  userId: member.userId,
                                  label,
                                  role: member.role,
                                })
                              }
                              disabled={householdBusy}
                              style={[
                                styles.memberActionPill,
                                { backgroundColor: c.primary + "16" },
                              ]}
                            >
                              <Feather
                                name="settings"
                                size={13}
                                color={c.primary}
                              />
                              <Text
                                style={[
                                  styles.memberActionText,
                                  { color: c.primary },
                                ]}
                              >
                                Manage
                              </Text>
                            </Pressable>
                          </View>
                        )}
                      </View>
                    );
                  })
                )}
              </View>

              {activeHousehold ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Leave ${householdDisplayName(activeHousehold)} household`}
                  disabled={householdBusy}
                  onPress={handleLeaveHousehold}
                  style={({ pressed }) => [
                    styles.leaveHouseholdButton,
                    {
                      borderColor: c.destructive + "55",
                      opacity: householdBusy ? 0.55 : pressed ? 0.72 : 1,
                    },
                  ]}
                >
                  <Feather name="log-out" size={16} color={c.destructive} />
                  <View style={styles.memberInfo}>
                    <Text
                      style={[
                        styles.leaveHouseholdTitle,
                        { color: c.destructive },
                      ]}
                    >
                      Leave household
                    </Text>
                    <Text
                      style={[styles.memberMeta, { color: c.mutedForeground }]}
                    >
                      {activeHousehold.role === "owner"
                        ? "Transfer ownership before leaving."
                        : "Remove your access to this shared plan."}
                    </Text>
                  </View>
                </Pressable>
              ) : null}

              <HouseholdMemberActionsModal
                visible={Boolean(managedHouseholdMember)}
                memberName={managedHouseholdMember?.label ?? "Household member"}
                currentRole={managedHouseholdMember?.role ?? "viewer"}
                roleOptions={householdInviteRolesFor(activeHousehold?.role)}
                canRemove={
                  managedHouseholdMember
                    ? canRemoveHouseholdMember(
                        activeHousehold?.role,
                        managedHouseholdMember.role,
                        false,
                      )
                    : false
                }
                busy={householdBusy}
                onClose={() => setManagedHouseholdMember(null)}
                onChangeRole={(role) => {
                  if (!managedHouseholdMember) return;
                  void handleUpdateHouseholdRole(
                    managedHouseholdMember.userId,
                    role,
                  ).then((saved) => {
                    if (saved)
                      setManagedHouseholdMember((current) =>
                        current ? { ...current, role } : current,
                      );
                  });
                }}
                onRemove={() => {
                  if (managedHouseholdMember)
                    return handleRemoveHouseholdMember(
                      managedHouseholdMember.userId,
                      managedHouseholdMember.label,
                    );
                }}
              />

              <View
                style={[
                  styles.householdPanel,
                  { backgroundColor: c.muted, borderColor: c.border },
                ]}
              >
                <Text
                  style={[styles.householdPanelTitle, { color: c.foreground }]}
                >
                  Share this household
                </Text>
                <Text style={[styles.switchDesc, { color: c.mutedForeground }]}>
                  Invite someone to the active household. They’ll only see this
                  household’s plan, not code, keys, or admin tools.
                </Text>
                {inviteRoles.length > 0 ? (
                  <>
                    <View style={styles.roleRow}>
                      {inviteRoles.map((role) => {
                        const selected = householdInviteRole === role;
                        return (
                          <Pressable
                            key={role}
                            onPress={() => setHouseholdInviteRole(role)}
                            style={[
                              styles.roleButton,
                              {
                                backgroundColor: selected ? c.primary : c.card,
                                borderColor: selected ? c.primary : c.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.roleButtonText,
                                {
                                  color: selected
                                    ? c.primaryForeground
                                    : c.foreground,
                                },
                              ]}
                            >
                              {householdRoleLabel(role)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <Pressable
                      onPress={handleCreateHouseholdInvite}
                      disabled={householdBusy}
                      style={({ pressed }) => [
                        styles.addBtn,
                        {
                          backgroundColor: c.primary + "18",
                          borderRadius: 10,
                          opacity: pressed || householdBusy ? 0.65 : 1,
                        },
                      ]}
                    >
                      <Feather name="send" size={16} color={c.primary} />
                      <Text style={[styles.addBtnText, { color: c.primary }]}>
                        Create invite code
                      </Text>
                    </Pressable>
                    {!!householdInviteCode && (
                      <View
                        style={[
                          styles.inviteCodeBox,
                          { backgroundColor: c.card, borderColor: c.border },
                        ]}
                      >
                        <Text
                          style={[
                            styles.inviteCodeLabel,
                            { color: c.mutedForeground },
                          ]}
                        >
                          Invite code
                        </Text>
                        <Text
                          selectable
                          style={[
                            styles.inviteCodeText,
                            { color: c.foreground },
                          ]}
                        >
                          {householdInviteCode}
                        </Text>
                      </View>
                    )}
                  </>
                ) : (
                  <Text
                    style={[styles.emptyText, { color: c.mutedForeground }]}
                  >
                    Only owners and managers can invite.
                  </Text>
                )}
              </View>

              <View
                style={[
                  styles.householdPanel,
                  { backgroundColor: c.muted, borderColor: c.border },
                ]}
              >
                <Text
                  style={[styles.householdPanelTitle, { color: c.foreground }]}
                >
                  Join a household
                </Text>
                <View
                  style={[
                    styles.joinRow,
                    stackCompactAccountControls && styles.joinRowCompact,
                  ]}
                >
                  <TextInput
                    style={[
                      styles.renameInput,
                      styles.joinInput,
                      stackCompactAccountControls && styles.joinInputCompact,
                      {
                        backgroundColor: c.card,
                        color: c.foreground,
                        borderColor: c.border,
                      },
                    ]}
                    accessibilityLabel="Household invite code"
                    editable={!householdBusy}
                    value={householdJoinCode}
                    onChangeText={(text) =>
                      setHouseholdJoinCode(text.toUpperCase())
                    }
                    placeholder="Enter invite code"
                    placeholderTextColor={c.mutedForeground}
                    autoCapitalize="characters"
                    returnKeyType="done"
                    onSubmitEditing={handleJoinHousehold}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Join household"
                    onPress={handleJoinHousehold}
                    disabled={householdBusy || !householdJoinCode.trim()}
                    style={({ pressed }) => [
                      styles.joinButton,
                      stackCompactAccountControls && styles.joinButtonCompact,
                      {
                        backgroundColor: c.primary,
                        opacity:
                          pressed || householdBusy || !householdJoinCode.trim()
                            ? 0.55
                            : 1,
                      },
                    ]}
                  >
                    <Feather
                      name="log-in"
                      size={16}
                      color={c.primaryForeground}
                    />
                    <Text style={{ color: c.primaryForeground, fontFamily: "Inter_700Bold", fontSize: 13 }}>{householdBusy ? "Please wait…" : "Join household"}</Text>
                  </Pressable>
                </View>
                <Text style={[styles.switchDesc, { color: c.mutedForeground, marginTop: 10 }]}>Ask the owner for Can edit access if you want to make changes.</Text>
              </View>

              <View
                style={[
                  styles.householdPanel,
                  { backgroundColor: c.muted, borderColor: c.border },
                ]}
              >
                <View style={styles.householdPanelHeader}>
                  <View style={styles.householdPanelHeaderCopy}>
                    <Text
                      style={[
                        styles.householdPanelTitle,
                        { color: c.foreground },
                      ]}
                    >
                      Recent activity
                    </Text>
                    <Text
                      style={[styles.switchDesc, { color: c.mutedForeground }]}
                    >
                      A clear summary of household changes.
                    </Text>
                  </View>
                  <Pressable
                    onPress={refreshHouseholdActivity}
                    disabled={householdBusy}
                    hitSlop={10}
                    style={({ pressed }) => ({
                      opacity: pressed || householdBusy ? 0.6 : 1,
                    })}
                  >
                    <Feather name="refresh-cw" size={16} color={c.primary} />
                  </Pressable>
                </View>
                {!householdDetailsReady ? (
                  <Text
                    style={[styles.emptyText, { color: c.mutedForeground }]}
                  >
                    Loading household activity…
                  </Text>
                ) : householdActivity.length === 0 ? (
                  <Text
                    style={[styles.emptyText, { color: c.mutedForeground }]}
                  >
                    No household changes yet.
                  </Text>
                ) : (
                  householdActivity.slice(0, 12).map((activity) => {
                    return (
                      <View
                        key={activity.id}
                        style={[
                          styles.activityRow,
                          { borderTopColor: c.border },
                        ]}
                      >
                        <View
                          style={[
                            styles.activityIcon,
                            { backgroundColor: c.primary + "14" },
                          ]}
                        >
                          <Feather
                            name={
                              activity.action === "deleted" ||
                              activity.action === "removed"
                                ? "trash-2"
                                : "clock"
                            }
                            size={14}
                            color={
                              activity.action === "deleted" ||
                              activity.action === "removed"
                                ? c.destructive
                                : c.primary
                            }
                          />
                        </View>
                        <View style={styles.activityInfo}>
                          <Text
                            style={[
                              styles.activityText,
                              { color: c.foreground },
                            ]}
                            numberOfLines={2}
                          >
                            {householdActivityHeadline(activity)}
                          </Text>
                          <Text
                            style={[
                              styles.memberMeta,
                              { color: c.mutedForeground },
                            ]}
                          >
                            {formatActivityTime(activity.createdAt)}
                          </Text>
                        </View>
                      </View>
                    );
                  })
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="View recent changes and undo options"
                  onPress={() => openSettingsSection("recent_changes")}
                  style={{ marginTop: 14, flexDirection: "row", alignItems: "center", gap: 8 }}
                >
                  <Feather name="rotate-ccw" size={15} color={c.primary} />
                  <Text style={{ color: c.primary, fontFamily: "Inter_600SemiBold", fontSize: 12 }}>View recent changes</Text>
                  <Feather name="chevron-right" size={14} color={c.primary} />
                </Pressable>
              </View>

              {!!householdMessage && (
                <Text
                  style={[
                    styles.householdMessage,
                    {
                      color: /couldn|invalid|expired|required|only/i.test(
                        householdMessage,
                      )
                        ? c.destructive
                        : c.success,
                    },
                  ]}
                >
                  {householdMessage}
                </Text>
              )}
            </View>

            </>
            <>
            <AccountForecastSettings
              onEditManualAccount={account => openAccount("edit", account)}
              onReconcileManualAccount={account => openAccount("reconcile", account)}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add manual account"
              disabled={!canEditHousehold}
              onPress={() => openAccount("add")}
              style={[styles.addBtn, { backgroundColor: c.primary + "12", borderRadius: 10, opacity: canEditHousehold ? 1 : .5 }]}
            >
              <Feather name="plus" size={16} color={c.primary} />
              <Text style={[styles.addBtnText, { color: c.primary }]}>Add manual account</Text>
            </Pressable>
            </>
          </SettingsColumns>
        )}

        {activeSettingsSection === "money" && (
          <SettingsColumns desktop={desktop}>
            <>
            <SLabel c={c} text="Planning Tools" />
            <View
              style={[
                styles.card,
                { backgroundColor: c.card, borderRadius: colors.radius },
              ]}
            >
              <Text
                style={[styles.planningModeIntro, { color: c.mutedForeground }]}
              >
                Choose your budgeting and payoff tools. Switching keeps your
                data.
              </Text>
              <View style={styles.planningModeList}>
                <PlanningToolToggle
                  c={c}
                  icon="pie-chart"
                  label="Zero-Based Budget"
                  description="Give every dollar a job across spending, savings, and debt."
                  enabled={settings.zeroBasedBudgetEnabled}
                  disabled={!canEditHousehold}
                  onPress={() => {
                    if (settings.zeroBasedBudgetEnabled)
                      void updateSettings({ zeroBasedBudgetEnabled: false });
                    else setZeroBudgetIntroVisible(true);
                  }}
                />
                <PlanningToolToggle
                  c={c}
                  icon="trending-down"
                  label="Debt Payoff Plan"
                  description="Show Snowball recommendations and safe extra payments."
                  enabled={settings.debtPayoffEnabled}
                  disabled={!canEditHousehold}
                  onPress={() =>
                    void updateSettings({
                      debtPayoffEnabled: !settings.debtPayoffEnabled,
                    })
                  }
                />
              </View>
              <Text
                style={[
                  styles.planningModeDescription,
                  { color: c.mutedForeground },
                ]}
              >
                {settings.zeroBasedBudgetEnabled && settings.debtPayoffEnabled
                  ? "Balanced view: category assignments first, followed by your debt payoff plan."
                  : settings.zeroBasedBudgetEnabled
                    ? "Budget view: focus on income, assignments, and category availability."
                    : settings.debtPayoffEnabled
                      ? "Debt view: keep cash-flow tracking with payoff recommendations."
                      : "Tracking view: focus on balances, bills, transactions, and forecasts."}
              </Text>
            </View>

            <SLabel c={c} text="Income" />
            <View
              style={[
                styles.card,
                { backgroundColor: c.card, borderRadius: colors.radius },
              ]}
            >
              {incomes.length === 0 ? (
                <Text style={[styles.emptyText, { color: c.mutedForeground }]}>
                  No income sources added yet.
                </Text>
              ) : (
                incomes.map((item, i) => {
                  const currentAmount = getLatestRecordedIncomeAmount(item);
                  const monthly = incomeAmountToMonthly(
                    currentAmount,
                    item.frequency,
                  );
                  const historyCount = item.amount_history?.length ?? 0;
                  const latestEffectiveFrom = item.amount_history
                    ?.slice()
                    .sort((a, b) =>
                      a.effective_from.localeCompare(b.effective_from),
                    )
                    .at(-1)?.effective_from;
                  return (
                    <View
                      key={item.id}
                      style={[
                        styles.incomeRow,
                        {
                          borderTopWidth: i > 0 ? 1 : 0,
                          borderTopColor: c.border,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.incomeIcon,
                          { backgroundColor: c.success + "20" },
                        ]}
                      >
                        <Feather
                          name="trending-up"
                          size={16}
                          color={c.success}
                        />
                      </View>
                      <Pressable
                        onPress={() => {
                          setEditIncome(item);
                          setIncomeModalVisible(true);
                        }}
                        style={styles.incomeInfo}
                      >
                        <Text
                          style={[styles.incomeName, { color: c.foreground }]}
                        >
                          {item.name}
                        </Text>
                        <Text
                          style={[
                            styles.incomeFreq,
                            { color: c.mutedForeground },
                          ]}
                        >
                          $
                          {currentAmount.toLocaleString("en-US", {
                            minimumFractionDigits: 0,
                            maximumFractionDigits: 2,
                          })}{" "}
                          · {FREQ_LABELS[item.frequency]}
                          {latestEffectiveFrom
                            ? ` · current from ${formatIncomeEffectiveFrom(latestEffectiveFrom)}`
                            : item.start_date
                              ? ` · from ${formatIncomeEffectiveFrom(item.start_date)}`
                              : ""}
                        </Text>
                        {historyCount > 0 ? (
                          <View style={styles.incomeHistoryHint}>
                            <Feather name="clock" size={11} color={c.primary} />
                            <Text
                              style={[
                                styles.incomeHistoryHintText,
                                { color: c.primary },
                              ]}
                            >
                              {historyCount} pay{" "}
                              {historyCount === 1 ? "change" : "changes"} · tap
                              for history
                            </Text>
                          </View>
                        ) : null}
                      </Pressable>
                      <View style={styles.incomeRight}>
                        <Text
                          style={[styles.incomeMonthly, { color: c.success }]}
                        >
                          ${monthly.toFixed(0)}
                          <Text
                            style={[
                              styles.incomeMonthlyUnit,
                              { color: c.mutedForeground },
                            ]}
                          >
                            /mo
                          </Text>
                        </Text>
                        <Pressable
                          onPress={() => handleDeleteIncome(item)}
                          accessibilityRole="button"
                          accessibilityLabel={`Delete ${item.name} income`}
                          hitSlop={12}
                          style={styles.deleteIcon}
                        >
                          <Feather
                            name="trash-2"
                            size={15}
                            color={c.destructive}
                          />
                        </Pressable>
                      </View>
                    </View>
                  );
                })
              )}
              {incomes.length > 0 && (
                <View
                  style={[styles.incomeTotal, { borderTopColor: c.border }]}
                >
                  <Text
                    style={[
                      styles.incomeTotalLabel,
                      { color: c.mutedForeground },
                    ]}
                  >
                    Total Monthly Income
                  </Text>
                  <Text style={[styles.incomeTotalValue, { color: c.success }]}>
                    ${totalMonthlyIncome.toFixed(0)}/mo
                  </Text>
                </View>
              )}
              <Pressable
                onPress={() => {
                  setEditIncome(null);
                  setIncomeModalVisible(true);
                }}
                style={({ pressed }) => [
                  styles.addBtn,
                  {
                    backgroundColor: c.primary + "18",
                    borderRadius: 10,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
              >
                <Feather name="plus" size={16} color={c.primary} />
                <Text style={[styles.addBtnText, { color: c.primary }]}>
                  Add Income Source
                </Text>
              </Pressable>
            </View>

            </>
            <>
            {/* ── Categories ── */}
            <SLabel
              c={c}
              text={
                settings.zeroBasedBudgetEnabled
                  ? "Budget Categories"
                  : "Spending Categories"
              }
            />
            <View
              style={[
                styles.card,
                { backgroundColor: c.card, borderRadius: colors.radius },
              ]}
            >
              {(
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Category budgets"
                  onPress={() => router.push("/(tabs)/category-budget" as any)}
                  style={({ pressed }) => [
                    styles.categoryBudgetLink,
                    {
                      backgroundColor: c.primary + "18",
                      borderColor: c.primary + "30",
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.dataIcon,
                      { backgroundColor: c.primary + "18" },
                    ]}
                  >
                    <Feather name="pie-chart" size={16} color={c.primary} />
                  </View>
                  <View style={styles.switchInfo}>
                    <Text style={[styles.switchLabel, { color: c.foreground }]}>
                      Category budgets
                    </Text>
                    <Text
                      style={[styles.switchDesc, { color: c.mutedForeground }]}
                    >
                      Set monthly amounts and see what is left.
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={18} color={c.primary} />
                </Pressable>
              )}
              <Text style={[styles.categoryHelp, { color: c.mutedForeground }]}>
                Rename a category or delete it to move its items to Other. Renaming to an existing name combines their items and assignments. Debt, Savings, and Other support your plan and stay available.
              </Text>
              {categories.map((cat, i) => (
                <View
                  key={cat}
                  style={[
                    styles.categoryRow,
                    { borderTopWidth: i > 0 ? 1 : 0, borderTopColor: c.border },
                  ]}
                >
                  {renamingCategory === cat ? (
                    <View style={styles.renameRow}>
                      <TextInput
                        style={[
                          styles.renameInput,
                          { backgroundColor: c.muted, color: c.foreground },
                        ]}
                        value={renameValue}
                        accessibilityLabel="Category name"
                        maxLength={80}
                        editable={!categorySaveBusy}
                        onChangeText={setRenameValue}
                        autoFocus
                        returnKeyType="done"
                        onSubmitEditing={() => handleRenameCategory(cat)}
                      />
                      <Pressable
                        onPress={() => handleRenameCategory(cat)}
                        disabled={categorySaveBusy || !canEditHousehold}
                        accessibilityRole="button"
                        accessibilityLabel="Save category name"
                        style={[
                          styles.renameConfirm,
                          { backgroundColor: c.primary },
                        ]}
                      >
                        <Feather
                          name="check"
                          size={14}
                          color={c.primaryForeground}
                        />
                      </Pressable>
                      <Pressable
                        onPress={() => setRenamingCategory(null)}
                        disabled={categorySaveBusy}
                        accessibilityRole="button"
                        accessibilityLabel="Cancel category rename"
                        hitSlop={8}
                      >
                        <Feather name="x" size={16} color={c.mutedForeground} />
                      </Pressable>
                    </View>
                  ) : (
                    <>
                      <View
                        style={[
                          styles.catDot,
                          { backgroundColor: c.primary + "60" },
                        ]}
                      />
                      <Text style={[styles.catName, { color: c.foreground }]}>
                        {cat}
                      </Text>
                      {protectedCategoryReason(cat) ? (
                        <Text style={[styles.builtInCategoryLabel, { color: c.mutedForeground }]}>{protectedCategoryReason(cat)}</Text>
                      ) : (
                        <View style={styles.catActions}>
                          <Pressable
                            accessibilityLabel={`Rename ${cat}`}
                            accessibilityRole="button"
                            disabled={categorySaveBusy || !canEditHousehold}
                            onPress={() => {
                              setRenamingCategory(cat);
                              setRenameValue(cat);
                            }}
                            hitSlop={8}
                            style={styles.catActionBtn}
                          >
                            <Feather
                              name="edit-2"
                              size={14}
                              color={c.mutedForeground}
                            />
                          </Pressable>
                          <Pressable
                            accessibilityLabel={`Delete ${cat}`}
                            accessibilityRole="button"
                            disabled={categorySaveBusy || !canEditHousehold}
                            onPress={() => handleDeleteCategory(cat)}
                            hitSlop={8}
                            style={styles.catActionBtn}
                          >
                            <Feather
                              name="trash-2"
                              size={14}
                              color={c.destructive}
                            />
                          </Pressable>
                        </View>
                      )}
                    </>
                  )}
                </View>
              ))}

              <View
                style={[
                  styles.addCatRow,
                  {
                    borderTopWidth: categories.length > 0 ? 1 : 0,
                    borderTopColor: c.border,
                  },
                ]}
              >
                <TextInput
                  style={[
                    styles.addCatInput,
                    { backgroundColor: c.muted, color: c.foreground },
                  ]}
                  value={newCategory}
                  accessibilityLabel="New category name"
                  maxLength={80}
                  editable={!categorySaveBusy && canEditHousehold}
                  onChangeText={setNewCategory}
                  placeholder="New category name..."
                  placeholderTextColor={c.mutedForeground}
                  returnKeyType="done"
                  onSubmitEditing={handleAddCategory}
                />
                <Pressable
                  onPress={handleAddCategory}
                  disabled={categorySaveBusy || !canEditHousehold}
                  accessibilityRole="button"
                  accessibilityLabel="Add category"
                  style={({ pressed }) => [
                    styles.addCatBtn,
                    { backgroundColor: c.primary, opacity: pressed ? 0.75 : 1 },
                  ]}
                >
                  <Feather name="plus" size={16} color={c.primaryForeground} />
                </Pressable>
              </View>
            </View>

            {/* ── Debt Payoff Strategy ── */}
            {settings.debtPayoffEnabled && (
              <>
                <SLabel c={c} text="Debt Payoff Strategy" />
                <View
                  style={[
                    styles.card,
                    { backgroundColor: c.card, borderRadius: colors.radius },
                  ]}
                >
                  <Text
                    style={[styles.methodDesc, { color: c.mutedForeground }]}
                  >
                    Snowball pays the smallest balances first. Freed-up minimums
                    roll into the next debt as extra payoff money without changing
                    its lender-required minimum.
                  </Text>
                  <View
                    style={[
                      styles.priorityNote,
                      { backgroundColor: c.primary + "12", borderRadius: 8 },
                    ]}
                  >
                    <Feather name="info" size={12} color={c.primary} />
                    <Text
                      style={[
                        styles.priorityNoteText,
                        { color: c.mutedForeground },
                      ]}
                    >
                      Debt priorities are auto-assigned by balance (lowest
                      balance = priority #1).
                    </Text>
                  </View>
                </View>

                {/* ── Behavior ── */}
              </>
            )}
            <SLabel c={c} text="Forecast Controls" />
            <View
              style={[
                styles.card,
                { backgroundColor: c.card, borderRadius: colors.radius },
              ]}
            >
              <View>
                <Text
                  style={[
                    styles.switchLabel,
                    { color: c.foreground, marginBottom: 2 },
                  ]}
                >
                  Forecast Safety
                </Text>
                <Text
                  style={[
                    styles.switchDesc,
                    { color: c.mutedForeground, marginBottom: 10 },
                  ]}
                >
                  The minimum balance your forecast protects.
                </Text>
                <View style={forecastSafetyLayout.fields}>
                  <View style={forecastSafetyLayout.field}>
                    <Text
                      style={[
                        styles.balanceFieldLabel,
                        { color: c.mutedForeground },
                      ]}
                    >
                      Safety floor ($)
                    </Text>
                    <TextInput sensitive
                      style={[
                        styles.balanceFullInput,
                        forecastSafetyLayout.input,
                        { backgroundColor: c.muted, color: c.foreground },
                      ]}
                      value={safetyFloorText}
                      onChangeText={setSafetyFloorText}
                      keyboardType="decimal-pad"
                      placeholder="200"
                      placeholderTextColor={c.mutedForeground}
                    />
                  </View>
                  <View style={forecastSafetyLayout.field}>
                    <Text
                      style={[
                        styles.balanceFieldLabel,
                        { color: c.mutedForeground },
                      ]}
                    >
                      Months (1–24)
                    </Text>
                    <TextInput
                      style={[
                        styles.balanceFullInput,
                        forecastSafetyLayout.input,
                        { backgroundColor: c.muted, color: c.foreground },
                      ]}
                      value={forecastHorizonText}
                      onChangeText={setForecastHorizonText}
                      keyboardType="number-pad"
                      placeholder="6"
                      placeholderTextColor={c.mutedForeground}
                    />
                  </View>
                </View>
                <Pressable
                  onPress={saveSafetySettings}
                  style={({ pressed }) => [
                    styles.balanceSaveFullBtn,
                    { backgroundColor: c.primary, opacity: pressed ? 0.8 : 1 },
                  ]}
                >
                  <Feather
                    name="shield"
                    size={15}
                    color={c.primaryForeground}
                  />
                  <Text
                    style={[
                      styles.balanceSaveBtnText,
                      { color: c.primaryForeground },
                    ]}
                  >
                    Save Forecast Safety
                  </Text>
                </Pressable>
              </View>
              <View
                style={[styles.balanceDivider, { borderTopColor: c.border }]}
              >
                <Text
                  style={[
                    styles.switchLabel,
                    { color: c.foreground, marginBottom: 2 },
                  ]}
                >
                  Forecast balance source
                </Text>
                <Text style={[styles.switchDesc, { color: c.mutedForeground }]}>
                  Reconcile when FlowLedger and your bank differ.
                </Text>
              </View>
            </View>

            </>
          </SettingsColumns>
        )}

        {activeSettingsSection === "buckets" && (
          <ReviewCenter
            key={`${user?.id ?? "demo"}:${activeHousehold?.householdId ?? "personal"}:${activeHousehold?.budgetId ?? "personal"}:buckets`}
            viewMode="buckets"
            desktop={desktop}
            onBucketOverlayChange={onBucketOverlayChange}
            onCloseBucketRequestHandled={consumeBucketCloseRequest}
            closeBucketId={Array.isArray(routeParams.closeBucketId) ? routeParams.closeBucketId[0] : routeParams.closeBucketId}
            closeBucketScope={Array.isArray(routeParams.closeBucketScope) ? routeParams.closeBucketScope[0] : routeParams.closeBucketScope}
            closeBucketRequest={Array.isArray(routeParams.closeBucketAt) ? routeParams.closeBucketAt[0] : routeParams.closeBucketAt}
            subscriptionBillLinks={subscriptionBillLinks}
          />
        )}

        {activeSettingsSection === "review" && (
          <>
            {!desktop && <SLabel c={c} text="Transaction Reconciliation" />}
            <PlanFeatureGate feature="transaction_matching" compact>
              <ReviewCenter
                key={`${activeHousehold?.householdId ?? activeHousehold?.budgetId ?? "personal"}:${requestedReviewFilter}:${requestedReviewTransactionId ?? "queue"}`}
                onCloseBucketRequestHandled={consumeBucketCloseRequest}
                closeBucketId={Array.isArray(routeParams.closeBucketId) ? routeParams.closeBucketId[0] : routeParams.closeBucketId}
                closeBucketScope={Array.isArray(routeParams.closeBucketScope) ? routeParams.closeBucketScope[0] : routeParams.closeBucketScope}
                closeBucketRequest={Array.isArray(routeParams.closeBucketAt) ? routeParams.closeBucketAt[0] : routeParams.closeBucketAt}
                onBucketOverlayChange={onBucketOverlayChange}
                desktop={desktop}
                focusTransactionId={requestedReviewTransactionId}
                initialFilter={requestedReviewFilter}
                onManageBuckets={scrollToBucketManager}
                subscriptionBillLinks={subscriptionBillLinks}
              />
            </PlanFeatureGate>
          </>
        )}

        {activeSettingsSection === "subscriptions" && (
          <>
            <PlanFeatureGate feature="connected_insights" compact>
              <View style={styles.subscriptionIntro}>
                <Text style={[styles.subscriptionIntroText, { color: c.mutedForeground }]}>Your scheduled subscriptions and new charges to review.</Text>
                {newSubscriptionReviewsEnabled ? <Pressable accessibilityRole="button" accessibilityLabel="Reload subscription suggestions"
                  disabled={subscriptionSuggestionsLoading} onPress={() => { setImportedSubscriptionReload(previous => previous + 1); setSubscriptionLinksReload(previous => previous + 1); }}
                  style={[styles.subscriptionRefresh, { borderColor: c.border }]}>
                  <Feather name="refresh-cw" size={18} color={c.primary} />
                </Pressable> : null}
              </View>
              <View style={[styles.card, { backgroundColor: c.card, borderRadius: colors.radius }]}>
                <View style={styles.subscriptionMetrics}>
                  <View style={[styles.subscriptionMetric, { backgroundColor: c.muted }]}>
                    <Text testID="subscriptions-monthly-estimate" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} style={[styles.subscriptionMetricValue, { color: c.primary }]}>
                      {subscriptionAmountLabel(subscriptionPlanReady && subscriptionLinksReady ? scheduledSubscriptions.monthlyEstimate : null)}
                    </Text>
                    <Text style={[styles.growthMetricLabel, { color: c.mutedForeground }]}>Monthly estimate</Text>
                  </View>
                  <View style={[styles.subscriptionMetric, { backgroundColor: c.muted }]}>
                    <Text testID="subscriptions-review-count" numberOfLines={1} style={[styles.subscriptionMetricValue, { color: c.warning }]}>{subscriptionReviewReady ? subscriptions.length : "—"}</Text>
                    <Text style={[styles.growthMetricLabel, { color: c.mutedForeground }]}>To review</Text>
                  </View>
                </View>
                <Text style={[styles.subscriptionHint, { color: c.mutedForeground }]}>Estimate from active saved bills. Weekly and yearly costs are averaged monthly.</Text>
                {!subscriptionPlanReady ? <View style={styles.subscriptionState}>
                  <Text accessibilityRole={budgetLoadError ? "alert" : undefined} style={{ color: budgetLoadError ? c.warning : c.mutedForeground }}>{budgetLoadError ? "Could not load your saved plan." : "Loading subscriptions…"}</Text>
                  {budgetLoadError ? <Pressable accessibilityRole="button" accessibilityLabel="Retry loading subscriptions" onPress={() => { void retryBudgetLoad(); }} style={styles.subscriptionTextButton}><Text style={{ color: c.primary }}>Try again</Text></Pressable> : null}
                </View> : <>
                {subscriptionLinksStatus.scope === subscriptionReviewScope && subscriptionLinksStatus.error ? <View style={styles.subscriptionState}>
                  <Text accessibilityRole="alert" style={{ color: c.warning }}>{subscriptionLinksStatus.error}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Retry saved subscription links" onPress={() => setSubscriptionLinksReload(previous => previous + 1)} style={styles.subscriptionTextButton}><Text style={{ color: c.primary }}>Try again</Text></Pressable>
                </View> : !subscriptionLinksReady ? <Text accessibilityLiveRegion="polite" style={[styles.subscriptionHint, { color: c.mutedForeground }]}>Loading saved bill links…</Text> : scheduledSubscriptions.monthlyEstimate === null ? <Text accessibilityRole="alert" style={[styles.subscriptionHint, { color: c.warning }]}>Check unavailable bill amounts or frequencies in Bills.</Text> : null}
                {subscriptionSuggestionsError ? <View style={styles.subscriptionState}><Text accessibilityRole="alert" style={{ color: c.warning }}>{subscriptionSuggestionsError}</Text></View> : subscriptionSuggestionsLoading ? <Text accessibilityLiveRegion="polite" style={[styles.subscriptionHint, { color: c.mutedForeground }]}>Loading subscription suggestions…</Text> : null}
                {subscriptions.length ? <View style={styles.subscriptionSectionHeader}>
                  <Text style={[styles.subscriptionSectionTitle, { color: c.foreground }]}>To review ({subscriptions.length})</Text>
                  {subscriptionPriceChanges ? <Text style={[styles.subscriptionBadge, { color: c.warning, backgroundColor: c.warning + "14" }]}>{subscriptionPriceChanges} price {subscriptionPriceChanges === 1 ? "change" : "changes"}</Text> : null}
                </View> : subscriptionReviewReady ? <View style={styles.subscriptionClearState}>
                  <Feather name="check-circle" size={18} color={c.success} /><Text style={[styles.subscriptionHint, { color: c.mutedForeground, marginBottom: 0 }]}>No charges to review.</Text>
                </View> : null}
                {visibleSubscriptionReviews.map((subscription, index) => {
                  const key = subscriptionKey(subscription);
                  const imported = importedSubscriptionMetadata(subscription);
                  const importedReadOnly = !subscriptionMutationsReady || (Boolean(imported) && (demoMode || !newSubscriptionReviewsEnabled));
                  const importedBusy = Boolean(imported) && (importedSubscriptionActionBusy || subscriptionMatchBusy !== null);
                  const match = subscriptionBillMatches.get(key);
                  const linkedBillId = subscriptionBillLinks[key];
                  const linkedBill = linkedBillId ? bills.find(bill => bill.id === linkedBillId) : undefined;
                  const matching = subscriptionMatchBusy === key;
                  return (
                    <View
                      key={subscription.merchant}
                      style={[
                        styles.growthListRow,
                        {
                          borderTopWidth: index ? 1 : 0,
                          borderTopColor: c.border,
                        },
                      ]}
                    >
                    <View
                      style={[
                        styles.dataIcon,
                        { backgroundColor: c.warning + "18" },
                      ]}
                    >
                      <Feather name="repeat" size={17} color={c.warning} />
                    </View>
                    <View style={styles.dataBody}>
                      <Text
                        style={[
                          styles.dataLabel,
                          { color: c.foreground, textTransform: "capitalize" },
                        ]}
                        numberOfLines={1}
                      >
                        {subscription.merchant}
                      </Text>
                      <Text
                        style={[styles.dataDesc, { color: c.mutedForeground }]}
                      >
                        ${subscription.monthlyEquivalent.toFixed(2)}/mo •{" "}
                        {subscription.cadence} • {subscription.confidence}{" "}
                        confidence
                      </Text>
                      <Text
                        style={[
                          styles.growthTinyText,
                          {
                            color: subscription.priceIncrease
                              ? c.warning
                              : c.mutedForeground,
                          },
                        ]}
                      >
                        {subscription.priceIncrease
                          ? "Possible price increase. "
                          : ""}
                        {imported?.evidenceOnly
                          ? "Bank history only. Review before creating a bill."
                          : linkedBill
                          ? `Linked to ${linkedBill.name}.`
                          : match?.target
                          ? `Suggested bill: ${match.target.name}.`
                          : match
                            ? "Choose the bill this charge covers."
                          : subscription.duplicateRisk
                            ? "Check for a duplicate before creating a bill."
                            : "Link an existing bill or review this charge."}
                      </Text>
                      <View style={styles.subscriptionActionRow}>
                        {match?.target && !imported?.evidenceOnly ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Match ${match.transactionName} to ${match.target.name}`}
                            disabled={matching || importedBusy || importedReadOnly || imported?.evidenceOnly === true}
                            onPress={() => void handleMatchSubscriptionBill(subscription, match)}
                            style={({ pressed }) => [
                              styles.growthPillButton,
                              {
                                backgroundColor: c.success + "18",
                                borderColor: c.success + "55",
                                opacity: matching ? 0.5 : pressed ? 0.72 : 1,
                              },
                            ]}
                          >
                            <Text style={[styles.growthPillButtonText, { color: c.success }]}>
                              {matching
                                ? "Matching…"
                                : Math.abs(Math.abs(transactions.find(item => item.id === match.transactionId)?.amount ?? 0) - match.target.plannedAmount) < 0.005
                                    ? "Match bill"
                                    : "Review match"}
                            </Text>
                          </Pressable>
                        ) : null}
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${linkedBill ? "Change" : "Link"} bill for ${subscription.merchant}`}
                          disabled={matching || importedBusy || importedReadOnly}
                          onPress={() => openSubscriptionBillPicker(subscription)}
                          style={({ pressed }) => [
                            styles.growthPillButton,
                            {
                              backgroundColor: c.primary + "18",
                              borderColor: c.primary + "55",
                              opacity: matching || !canEditHousehold ? 0.5 : pressed ? 0.72 : 1,
                            },
                          ]}
                        >
                          <Text style={[styles.growthPillButtonText, { color: c.primary }]}>
                            {linkedBill ? "Change bill" : "Link to bill"}
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Keep ${subscription.merchant}`}
                          disabled={importedReadOnly || importedBusy || matching}
                          onPress={() =>
                            handleMarkSubscription(subscription, "keep")
                          }
                          style={({ pressed }) => [
                            styles.growthPillButton,
                            {
                              backgroundColor: c.success + "14",
                              borderColor: c.success + "44",
                              opacity: pressed ? 0.72 : 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.growthPillButtonText,
                              { color: c.success },
                            ]}
                          >
                            Keep
                          </Text>
                        </Pressable>
                        {!linkedBillId && canCreateSubscriptionBill(subscription.cadence) ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Create recurring bill for ${subscription.merchant}`}
                            accessibilityState={{ disabled: matching || importedBusy || importedReadOnly || imported?.evidenceOnly === true, busy: matching }}
                            disabled={matching || importedBusy || importedReadOnly || imported?.evidenceOnly === true}
                            onPress={() =>
                              void handleCreateBillFromSubscription(subscription)
                            }
                            style={({ pressed }) => [
                              styles.growthPillButton,
                              {
                                backgroundColor: c.primary + "18",
                                borderColor: c.primary + "44",
                                opacity: matching || importedBusy || importedReadOnly || imported?.evidenceOnly === true ? 0.5 : pressed ? 0.72 : 1,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.growthPillButtonText,
                                { color: c.primary },
                              ]}
                            >
                              {matching ? "Creating…" : "Create bill"}
                            </Text>
                          </Pressable>
                        ) : null}
                        {!linkedBillId && !canCreateSubscriptionBill(subscription.cadence) ? <Pressable accessibilityRole="button" accessibilityLabel={`Set up ${subscription.merchant} in Bills`}
                          accessibilityState={{ disabled: importedReadOnly || importedBusy || matching }} disabled={importedReadOnly || importedBusy || matching}
                          onPress={() => handleCreateBillFromSubscription(subscription)}
                          style={[styles.growthPillButton, { backgroundColor: c.primary + "18", borderColor: c.primary + "44", opacity: importedReadOnly || importedBusy || matching ? 0.5 : 1 }]}>
                          <Text style={[styles.growthPillButtonText, { color: c.primary }]}>Set up in Bills</Text>
                        </Pressable> : null}
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Not a subscription: ${subscription.merchant}`}
                          disabled={importedReadOnly || importedBusy || matching}
                          onPress={() =>
                            handleMarkSubscription(
                              subscription,
                              "not_subscription",
                            )
                          }
                          style={({ pressed }) => [
                            styles.growthPillButton,
                            {
                              backgroundColor: c.muted,
                              borderColor: c.border,
                              opacity: pressed ? 0.72 : 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.growthPillButtonText,
                              { color: c.mutedForeground },
                            ]}
                          >
                            Not subscription
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Mark ${subscription.merchant} cancelled`}
                          disabled={importedReadOnly || importedBusy || matching}
                          onPress={() =>
                            handleMarkSubscription(subscription, "cancelled")
                          }
                          style={({ pressed }) => [
                            styles.growthPillButton,
                            {
                              backgroundColor: c.destructive + "14",
                              borderColor: c.destructive + "44",
                              opacity: pressed ? 0.72 : 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.growthPillButtonText,
                              { color: c.destructive },
                            ]}
                          >
                            Mark cancelled
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                    </View>
                  );
                })}
                {subscriptions.length > 10 ? <Pressable accessibilityRole="button" accessibilityLabel={showAllSubscriptionReviews ? "Show fewer subscription suggestions" : `Show all ${subscriptions.length} subscription suggestions`}
                  onPress={() => setSubscriptionExpansion(previous => ({ scope: subscriptionReviewScope, scheduled: previous.scope === subscriptionReviewScope && previous.scheduled, review: !showAllSubscriptionReviews }))}
                  style={styles.subscriptionTextButton}><Text style={{ color: c.primary }}>{showAllSubscriptionReviews ? "Show fewer" : `Show all ${subscriptions.length}`}</Text></Pressable> : null}
                {subscriptions.length ? <Text style={[styles.subscriptionHint, { color: c.mutedForeground }]}>Cancel with your provider first, then choose Mark cancelled.</Text> : null}
                <View style={[styles.subscriptionSectionHeader, { marginTop: 16 }]}>
                  <Text style={[styles.subscriptionSectionTitle, { color: c.foreground }]}>Scheduled ({scheduledSubscriptions.rows.length})</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Manage subscription bills" onPress={() => router.push("/(tabs)/bills")} style={styles.subscriptionTextButton}><Text style={[styles.growthPillButtonText, { color: c.primary }]}>Manage bills</Text><Feather name="chevron-right" size={15} color={c.primary} /></Pressable>
                </View>
                {visibleScheduledSubscriptions.map(({ bill, chargeAmount, monthlyEquivalent, cadenceLabel }, index) => <View key={bill.id} testID={`scheduled-subscription-${bill.id}`} style={[styles.subscriptionScheduledRow, { borderTopWidth: index ? 1 : 0, borderTopColor: c.border }]}>
                  <View style={[styles.subscriptionScheduledIcon, { backgroundColor: c.primary + "14" }]}><Feather name="repeat" size={17} color={c.primary} /></View>
                  <View style={styles.subscriptionScheduledBody}>
                    <Text numberOfLines={1} accessibilityLabel={bill.name} style={[styles.dataLabel, { color: c.foreground }]}>{bill.name}</Text>
                    <Text style={[styles.dataDesc, { color: c.mutedForeground }]}>{cadenceLabel}{bill.frequency && bill.frequency !== "monthly" && monthlyEquivalent !== null ? ` · ${subscriptionAmountLabel(monthlyEquivalent)}/mo estimate` : ""}</Text>
                  </View>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} style={[styles.subscriptionScheduledAmount, { color: c.foreground }]}>{subscriptionAmountLabel(chargeAmount)}</Text>
                </View>)}
                {scheduledSubscriptions.rows.length > 8 ? <Pressable accessibilityRole="button" accessibilityLabel={showAllScheduledSubscriptions ? "Show fewer scheduled subscriptions" : `Show all ${scheduledSubscriptions.rows.length} scheduled subscriptions`}
                  onPress={() => setSubscriptionExpansion(previous => ({ scope: subscriptionReviewScope, review: previous.scope === subscriptionReviewScope && previous.review, scheduled: !showAllScheduledSubscriptions }))}
                  style={styles.subscriptionTextButton}><Text style={{ color: c.primary }}>{showAllScheduledSubscriptions ? "Show fewer" : `Show all ${scheduledSubscriptions.rows.length}`}</Text></Pressable> : null}
                {!scheduledSubscriptions.rows.length && subscriptionLinksReady ? <Text style={[styles.subscriptionHint, { color: c.mutedForeground }]}>No active subscriptions scheduled in Bills.</Text> : null}
                </>}

              </View>
            </PlanFeatureGate>
          </>
        )}

        {activeSettingsSection === "reports" && (
          <React.Suspense
            fallback={
              <View style={[styles.card, styles.reportsLoadingCard, { backgroundColor: c.card, borderColor: c.border }]}>
                <Text style={[styles.reportsLoadingTitle, { color: c.foreground }]}>Loading reports…</Text>
                <Text style={[styles.reportsLoadingText, { color: c.mutedForeground }]}>Your existing plan stays available while charts prepare.</Text>
              </View>
            }
          >
            <ReportsInsightsView
              desktop={desktop}
              monthLabel={new Date(
                `${currentMonthPrefix}-01T12:00:00`,
              ).toLocaleDateString(undefined, {
                month: "long",
                year: "numeric",
              })}
              summary={reportsSummary}
              reminders={smartReminders}
              categoryPlan={reportCategoryPlan}
              monthlyInsights={monthlyMoneyInsights}
              recurringCandidates={recurringPlanCandidates}
              plannedMonthlyIncome={totalMonthlyIncome}
              onOpenReview={() => openSettingsSection("review")}
              onOpenBills={() => router.push("/(tabs)/bills")}
              onOpenSubscriptions={() => openSettingsSection("subscriptions")}
            />
          </React.Suspense>
        )}

        {activeSettingsSection === "goals" && (
          <>
            <SettingsColumns desktop={desktop} reverse compactAside>
            <View style={[styles.card, { backgroundColor: c.card, borderRadius: colors.radius, gap: 12 }, desktop && { borderColor: c.primary + "44" }]}>
              <Text style={[styles.dataLabel, { color: c.foreground }, desktop && styles.desktopGoalTitle]}>Protect bills first. Build savings next.</Text>
              <Text style={[styles.dataDesc, { color: c.mutedForeground }]}>
                {sharedGoalCushion === null
                  ? "Review your account balances, income and bills before estimating room for new savings."
                  : `One shared estimated cushion: $${sharedGoalCushion.toFixed(2)}, from ${todayIso} through ${goalCushionReview?.endDate}. Based on the recorded Forecast after planned bills, debt payments and your safety floor—not an amount available for each goal or a monthly promise.`}
              </Text>
              <Pressable accessibilityRole="button" onPress={() => router.push("/(tabs)/monthly")}><Text style={{ color: c.primary, paddingVertical: 12 }}>Review Forecast</Text></Pressable>
              {canEditHousehold && (
                <Pressable accessibilityRole="button" onPress={() => setGoalEditor("new")} style={desktop && [styles.desktopGoalButton, { backgroundColor: c.primary }]}>
                  {desktop && <Feather name="plus" size={16} color={c.primaryForeground} />}
                  <Text style={{ color: desktop ? c.primaryForeground : c.primary, paddingVertical: 12 }}>Add savings goal</Text>
                </Pressable>
              )}
            </View>
            <View
              style={[
                styles.card,
                { backgroundColor: c.card, borderRadius: colors.radius },
              ]}
            >
              {goalFundingPlans.map((plan, index) => {
                const goal = goals.find((item) => item.id === plan.goalId);
                return (
                  <View
                    key={plan.goalId}
                    style={[
                      styles.growthListRow,
                      {
                        borderTopWidth: index ? 1 : 0,
                        borderTopColor: c.border,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.dataIcon,
                        {
                          backgroundColor:
                            plan.status === "on_track"
                              ? c.success + "18"
                              : c.warning + "18",
                        },
                      ]}
                    >
                      <Feather
                        name="target"
                        size={17}
                        color={
                          plan.status === "on_track" ? c.success : c.warning
                        }
                      />
                    </View>
                    <View style={styles.dataBody}>
                      <Text style={[styles.dataLabel, { color: c.foreground }, desktop && styles.desktopGoalTitle]}>
                        {goal?.name ?? "Goal"}
                      </Text>
                      <Text
                        style={[styles.dataDesc, { color: c.mutedForeground }, desktop && styles.desktopGoalDescription]}
                      >
                        {plan.message}
                      </Text>
                      <Text
                        style={[
                          styles.growthTinyText,
                          { color: c.mutedForeground },
                          desktop && [styles.desktopGoalRecorded, { color: c.foreground }],
                        ]}
                      >
                        Recorded ${goal?.current_amount.toFixed(2)} of ${goal?.target_amount.toFixed(2)}
                      </Text>
                      {canEditHousehold && <Pressable accessibilityRole="button" onPress={() => goal && setGoalEditor(goal)}><Text style={{ color: c.primary, paddingVertical: 12 }}>Edit goal or date</Text></Pressable>}
                      {canEditHousehold && goal && goal.current_amount < goal.target_amount ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Record contribution to ${goal?.name ?? "goal"}`}
                          accessibilityState={{
                            disabled: Boolean(goalContributionBusy),
                            busy: goalContributionBusy === plan.goalId,
                          }}
                          disabled={Boolean(goalContributionBusy)}
                          onPress={() =>
                            { setContributionGoalId(plan.goalId); setContributionText(""); setContributionAccountId(null); setContributionError(null); dispatchContributionStep({ type: "reset" }); }
                          }
                          style={({ pressed }) => [
                            styles.growthInlineButton,
                            {
                              minHeight: 44,
                              backgroundColor: c.primary + "18",
                              borderColor: c.primary + "44",
                              opacity: goalContributionBusy
                                ? 0.5
                                : pressed
                                  ? 0.72
                                  : 1,
                            },
                          ]}
                        >
                          <Feather
                            name="plus-circle"
                            size={13}
                            color={c.primary}
                          />
                          <Text
                            style={[
                              styles.growthSmallButtonText,
                              { color: c.primary },
                            ]}
                          >
                            {goalContributionBusy === plan.goalId
                              ? "Adding…"
                              : "Record contribution"}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                );
              })}
              {!goalFundingPlans.length && (
                <Text style={[styles.emptyText, { color: c.mutedForeground }]}>
                  Add a goal to build its funding plan.
                </Text>
              )}
            </View>
            </SettingsColumns>
            {contributionGoalId && <Modal visible transparent animationType="fade" onRequestClose={() => { if (!goalContributionBusy) setContributionGoalId(null); }}>
              <View style={{ flex: 1, justifyContent: "center", padding: 20, backgroundColor: "rgba(0,0,0,0.65)" }}>
              <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, maxHeight: "90%", width: "100%", maxWidth: 520, alignSelf: "center", borderRadius: colors.radius, backgroundColor: c.card }} contentContainerStyle={{ padding: 20, gap: 12 }}>
              {contributionError && <Text accessibilityRole="alert" style={{ color: c.warning, fontSize: 15, lineHeight: 22 }}>{contributionError}</Text>}
              {contributionStep.stage === "entry" ? <>
              <Text style={[styles.dataLabel, { color: c.foreground }]}>Record contribution: {goals.find(goal => goal.id === contributionGoalId)?.name}</Text>
              <Text style={[styles.dataDesc, { color: c.mutedForeground }]}>Only record money already set aside and not already recorded in Activity. This does not move money between bank accounts.</Text>
              <TextInput sensitive accessibilityLabel="Contribution amount" placeholder="Amount (0.00)" placeholderTextColor={c.mutedForeground} value={contributionText} onChangeText={setContributionText} keyboardType="decimal-pad" editable={!goalContributionBusy} style={{ color: c.foreground, fontSize: 16, minHeight: 48, borderWidth: 1, borderColor: c.border, padding: 12, borderRadius: 12 }} />
              <Text style={[styles.dataDesc, { color: c.mutedForeground }]}>Source account (optional)</Text>
              {[{ id: null, name: "Unassigned — no account selected" }, ...activeAccounts].map(account => <Pressable key={account.id ?? "unassigned"} accessibilityRole="radio" accessibilityState={{ checked: contributionAccountId === account.id }} disabled={Boolean(goalContributionBusy)} onPress={() => setContributionAccountId(account.id)} style={{ minHeight: 44, justifyContent: "center", paddingVertical: 12 }}><Text style={{ fontSize: 15, color: contributionAccountId === account.id ? c.primary : c.foreground }}>{contributionAccountId === account.id ? "✓ " : ""}{account.name}</Text></Pressable>)}
              <Pressable accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center" }} disabled={Boolean(goalContributionBusy)} onPress={() => handleRecordGoalContribution(contributionGoalId)}><Text style={{ fontSize: 16, color: c.primary, paddingVertical: 12 }}>Review and record</Text></Pressable>
              </> : <>
                <Text style={[styles.dataLabel, { color: c.foreground }]}>Record money already set aside?</Text>
                <Text style={{ color: c.mutedForeground, fontSize: 16, lineHeight: 24 }}>{contributionStep.review.message}</Text>
                <Pressable accessibilityRole="button" accessibilityState={{ busy: contributionStep.stage === "saving", disabled: contributionStep.stage === "saving" }} disabled={contributionStep.stage === "saving"} onPress={() => void handleConfirmGoalContribution()} style={{ minHeight: 48, padding: 12, borderRadius: 12, backgroundColor: c.primary, alignItems: "center", justifyContent: "center" }}><Text style={{ color: "#fff", fontSize: 16, fontWeight: "600" }}>{contributionStep.stage === "saving" ? "Recording…" : "Record contribution now"}</Text></Pressable>
                <Pressable accessibilityRole="button" disabled={contributionStep.stage === "saving"} onPress={() => { dispatchContributionStep({ type: "edit" }); setContributionError(null); }} style={{ minHeight: 44, justifyContent: "center" }}><Text style={{ color: c.primary, fontSize: 16, paddingVertical: 12 }}>Back to edit</Text></Pressable>
              </>}
              <Pressable accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center" }} disabled={Boolean(goalContributionBusy)} onPress={() => setContributionGoalId(null)}><Text style={{ fontSize: 16, color: c.mutedForeground, paddingVertical: 12 }}>Cancel</Text></Pressable>
              </ScrollView></View>
            </Modal>}
            {goalEditor && <GoalModal visible onClose={() => setGoalEditor(null)} editGoal={goalEditor === "new" ? null : goalEditor} initialMode="savings" lockedMode="savings" onSave={goal => "id" in goal ? updateGoal(goal) : addGoal(goal)} onDelete={deleteGoal} />}
          </>
        )}

        {activeSettingsSection === "backup" && (
          <>
            <View
              style={[
                styles.card,
                { backgroundColor: c.card, borderRadius: colors.radius },
              ]}
            >
              {[
                {
                  icon: "upload" as const,
                  label: "Import Bills from CSV",
                  desc: "Name, Amount, Category, Balance, Interest Rate…",
                  onPress: handleImport,
                  color: c.primary,
                },
                {
                  icon: "file-text" as const,
                  label: "Import Bank Statement",
                  desc: "Transactions CSV with automatic duplicate detection",
                  onPress: handleStatementImport,
                  color: c.success,
                },
                {
                  icon: "download" as const,
                  label: "Export Full Backup (CSV)",
                  desc: "Accounts, income, bills, transactions, goals, and overrides",
                  onPress: handleExport,
                  color: "#6366f1",
                },
                {
                  icon: "smartphone" as const,
                  label: "Install FlowLedger App",
                  desc: "Show Apple and Android install instructions",
                  onPress: handleShowInstallPrompt,
                  color: "#22c55e",
                },
                {
                  icon: "refresh-cw" as const,
                  label: "Reset Flo Memory",
                  desc: "Remove Flo's rolling preference summary",
                  onPress: handleResetFlo,
                  color: "#3b82f6",
                },
                {
                  icon: "shield" as const,
                  label: "Turn Off Flo AI Access",
                  desc: "Require permission again before Flo sends account data to OpenAI",
                  onPress: handleWithdrawFloAiConsent,
                  color: "#f59e0b",
                },
                {
                  icon: "trash-2" as const,
                  label: "Request Account Deletion",
                  desc: "Start a verified request and review shared-household effects",
                  onPress: () => router.push("/delete-account" as never),
                  color: c.destructive,
                },
              ].map((item, i) => (
                <React.Fragment key={item.label}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.label === "Import Bank Statement" ? item.label : undefined}
                  disabled={item.label === "Import Bank Statement" && (statementImportBusy || !canEditHousehold)}
                  onPress={item.onPress}
                  style={({ pressed }) => [
                    styles.dataRow,
                    {
                      borderTopWidth: i > 0 ? 1 : 0,
                      borderTopColor: c.border,
                      opacity: item.label === "Import Bank Statement" && (statementImportBusy || !canEditHousehold) ? 0.5 : pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.dataIcon,
                      { backgroundColor: item.color + "18" },
                    ]}
                  >
                    <Feather name={item.icon} size={17} color={item.color} />
                  </View>
                  <View style={styles.dataBody}>
                    <Text style={[styles.dataLabel, { color: c.foreground }]}>
                      {item.label}
                    </Text>
                    <Text
                      style={[styles.dataDesc, { color: c.mutedForeground }]}
                    >
                      {item.desc}
                    </Text>
                  </View>
                  <Feather
                    name="chevron-right"
                    size={15}
                    color={c.mutedForeground}
                  />
                </Pressable>
                {item.label === "Import Bank Statement" ? <StatementImportPanel key={statementImportScopeKey} open={statementImportOpen} accounts={accounts} canEdit={canEditHousehold} busy={statementImportBusy} feedback={statementImportFeedback} onSelect={accountId => void importStatementFor(accountId)} onCancel={cancelStatementImport} /> : null}
                </React.Fragment>
              ))}
            </View>

            {/* ── Summary ── */}
          </>
        )}

        {activeSettingsSection === "deleted" && <RecentlyDeletedTransactions />}
        {activeSettingsSection === "recent_changes" && <RecentChanges />}

        {activeSettingsSection === "admin" && feedbackAdmin ? (
          <>
            <SLabel c={c} text="Logo library" />
            <LogoLibraryButton location="admin" onOpenChange={onLogoLibraryChange} />
            <SLabel c={c} text="Access & testers" />
            <AdminMembershipTools />

            <SLabel c={c} text="Test labs" />
            <View
              style={[
                styles.card,
                { backgroundColor: c.card, borderRadius: colors.radius },
              ]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open isolated Zero Budget Lab"
                onPress={() => router.push("/(tabs)/zero-budget-lab" as any)}
                style={[
                  styles.zeroBudgetLabCard,
                  {
                    backgroundColor: c.primary + "12",
                    borderColor: c.primary + "3D",
                  },
                ]}
              >
                <View
                  style={[
                    styles.zeroBudgetLabIcon,
                    { backgroundColor: c.primary + "1F" },
                  ]}
                >
                  <Feather name="shield" size={19} color={c.primary} />
                </View>
                <View style={styles.zeroBudgetLabCopy}>
                  <View style={styles.zeroBudgetLabTitleRow}>
                    <Text
                      style={[
                        styles.zeroBudgetLabTitle,
                        { color: c.foreground },
                      ]}
                    >
                      Zero Budget Lab
                    </Text>
                    <View
                      style={[
                        styles.zeroBudgetLabBadge,
                        { backgroundColor: c.success + "1F" },
                      ]}
                    >
                      <Text
                        style={[
                          styles.zeroBudgetLabBadgeText,
                          { color: c.success },
                        ]}
                      >
                        ISOLATED
                      </Text>
                    </View>
                  </View>
                  <Text
                    style={[
                      styles.zeroBudgetLabDescription,
                      { color: c.mutedForeground },
                    ]}
                  >
                    Test Zero Budget with sample money.
                  </Text>
                </View>
                <Feather name="chevron-right" size={19} color={c.primary} />
              </Pressable>
            </View>

            <SLabel c={c} text="Admin notifications" />
            <NotificationSettings scope="admin" />
          </>
        ) : null}

        {(activeSettingsSection === "help" ||
          activeSettingsSection === "admin") && (
          <>
            {activeSettingsSection === "help" ? (
              <>
                <SLabel c={c} text="Guides & support" />
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel="Open FlowLedger User Guide"
                  accessibilityHint="Opens the illustrated in-app user guide"
                  onPress={openUserGuide}
                  style={({ pressed }) => [
                    styles.card,
                    styles.dataRow,
                    {
                      backgroundColor: c.card,
                      borderRadius: colors.radius,
                      opacity: pressed ? 0.76 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.dataIcon,
                      { backgroundColor: c.primary + "18" },
                    ]}
                  >
                    <Feather name="book-open" size={18} color={c.primary} />
                  </View>
                  <View style={styles.dataBody}>
                    <Text style={[styles.dataLabel, { color: c.foreground }]}>
                      FlowLedger User Guide
                    </Text>
                    <Text
                      style={[styles.dataDesc, { color: c.mutedForeground }]}
                    >
                      Step-by-step cards for Dashboard, Activity,
                      Forecast, debt planning, savings, and Flo.
                    </Text>
                  </View>
                  <Feather name="external-link" size={18} color={c.primary} />
                </Pressable>
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel="Open FlowLedger support"
                  onPress={() => router.push("/support" as any)}
                  style={({ pressed }) => [
                    styles.card,
                    styles.dataRow,
                    {
                      backgroundColor: c.card,
                      borderRadius: colors.radius,
                      opacity: pressed ? 0.76 : 1,
                    },
                  ]}
                >
                  <View style={[styles.dataIcon, { backgroundColor: c.success + "18" }]}>
                    <Feather name="help-circle" size={18} color={c.success} />
                  </View>
                  <View style={styles.dataBody}>
                    <Text style={[styles.dataLabel, { color: c.foreground }]}>Support & troubleshooting</Text>
                    <Text style={[styles.dataDesc, { color: c.mutedForeground }]}>Contact FlowLedger or follow safe recovery steps.</Text>
                  </View>
                  <Feather name="chevron-right" size={18} color={c.primary} />
                </Pressable>
                <SLabel c={c} text="Tester Feedback" />
                <View
                  style={[
                    styles.card,
                    { backgroundColor: c.card, borderRadius: colors.radius },
                  ]}
                >
                  <View style={styles.feedbackHero}>
                    <View
                      style={[
                        styles.dataIcon,
                        { backgroundColor: c.primary + "18" },
                      ]}
                    >
                      <Feather
                        name="message-square"
                        size={17}
                        color={c.primary}
                      />
                    </View>
                    <View style={styles.switchInfo}>
                      <Text
                        style={[styles.switchLabel, { color: c.foreground }]}
                      >
                        Send FlowLedger feedback
                      </Text>
                      <Text
                        style={[
                          styles.switchDesc,
                          { color: c.mutedForeground },
                        ]}
                      >
                        Tell us what worked or needs improvement.
                      </Text>
                    </View>
                  </View>
                  <View style={styles.feedbackChipGrid}>
                    {FEEDBACK_TYPES.map((type) => {
                      const active = feedbackType === type.id;
                      return (
                        <Pressable
                          key={type.id}
                          onPress={() => {
                            setFeedbackType(type.id);
                            Haptics.impactAsync(
                              Haptics.ImpactFeedbackStyle.Light,
                            );
                          }}
                          style={({ pressed }) => [
                            styles.feedbackChip,
                            {
                              backgroundColor: active ? c.primary : c.muted,
                              borderColor: active ? c.primary : c.border,
                              opacity: pressed ? 0.75 : 1,
                            },
                          ]}
                        >
                          <Feather
                            name={type.icon as any}
                            size={13}
                            color={
                              active ? c.primaryForeground : c.mutedForeground
                            }
                          />
                          <Text
                            style={[
                              styles.feedbackChipText,
                              {
                                color: active
                                  ? c.primaryForeground
                                  : c.mutedForeground,
                              },
                            ]}
                          >
                            {type.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <TextInput
                    value={feedbackMessage}
                    onChangeText={setFeedbackMessage}
                    multiline
                    textAlignVertical="top"
                    placeholder="Example: I tapped Save Account during setup and nothing happened..."
                    placeholderTextColor={c.mutedForeground}
                    style={[
                      styles.feedbackInput,
                      {
                        backgroundColor: c.muted,
                        borderColor: c.border,
                        color: c.foreground,
                      },
                    ]}
                  />
                  <View style={styles.feedbackRatingRow}>
                    <Text
                      style={[
                        styles.feedbackSmallLabel,
                        { color: c.mutedForeground },
                      ]}
                    >
                      How was it?
                    </Text>
                    {[1, 2, 3, 4, 5].map((value) => {
                      const active = feedbackRating === value;
                      return (
                        <Pressable
                          key={value}
                          onPress={() =>
                            setFeedbackRating(active ? null : value)
                          }
                          style={({ pressed }) => [
                            styles.feedbackRatingButton,
                            {
                              backgroundColor: active
                                ? c.primary + "25"
                                : c.muted,
                              borderColor: active ? c.primary : c.border,
                              opacity: pressed ? 0.75 : 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.feedbackRatingText,
                              { color: active ? c.primary : c.mutedForeground },
                            ]}
                          >
                            {value}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <Pressable
                    onPress={() => setFeedbackCanContact((value) => !value)}
                    style={({ pressed }) => [
                      styles.feedbackContactRow,
                      { opacity: pressed ? 0.75 : 1 },
                    ]}
                  >
                    <View
                      style={[
                        styles.feedbackCheck,
                        {
                          backgroundColor: feedbackCanContact
                            ? c.success
                            : c.muted,
                          borderColor: feedbackCanContact
                            ? c.success
                            : c.border,
                        },
                      ]}
                    >
                      {feedbackCanContact ? (
                        <Feather name="check" size={12} color="#fff" />
                      ) : null}
                    </View>
                    <Text
                      style={[styles.switchDesc, { color: c.mutedForeground }]}
                    >
                      It’s okay to contact me about this feedback.
                    </Text>
                  </Pressable>
                  {feedbackNotice ? (
                    <Text
                      style={[
                        styles.feedbackNotice,
                        {
                          color:
                            /thank|copied|deleted|review|updated|archived|restored|not planned/i.test(
                              feedbackNotice,
                            )
                              ? c.success
                              : c.destructive,
                        },
                      ]}
                    >
                      {feedbackNotice}
                    </Text>
                  ) : null}
                  <Pressable
                    onPress={handleSubmitFeedback}
                    disabled={
                      feedbackSubmitting || !canSubmitFeedback(feedbackMessage)
                    }
                    style={({ pressed }) => [
                      styles.balanceSaveFullBtn,
                      {
                        backgroundColor: canSubmitFeedback(feedbackMessage)
                          ? c.primary
                          : c.muted,
                        opacity: pressed || feedbackSubmitting ? 0.75 : 1,
                      },
                    ]}
                  >
                    <Feather
                      name="send"
                      size={15}
                      color={
                        canSubmitFeedback(feedbackMessage)
                          ? c.primaryForeground
                          : c.mutedForeground
                      }
                    />
                    <Text
                      style={[
                        styles.balanceSaveBtnText,
                        {
                          color: canSubmitFeedback(feedbackMessage)
                            ? c.primaryForeground
                            : c.mutedForeground,
                        },
                      ]}
                    >
                      {feedbackSubmitting ? "Sending..." : "Send Feedback"}
                    </Text>
                  </Pressable>
                </View>
                <SLabel c={c} text="My Feedback" />
                <View
                  style={[
                    styles.card,
                    { backgroundColor: c.card, borderRadius: colors.radius },
                  ]}
                >
                  <View style={styles.feedbackInboxHeader}>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[styles.switchLabel, { color: c.foreground }]}
                      >
                        Updates from FlowLedger
                      </Text>
                      <Text
                        style={[
                          styles.switchDesc,
                          { color: c.mutedForeground },
                        ]}
                      >
                        Your feedback and replies stay here even when phone
                        alerts are off.
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Refresh my feedback"
                      onPress={() => void loadMyFeedback()}
                      style={({ pressed }) => [
                        styles.feedbackRefreshButton,
                        {
                          backgroundColor: c.muted,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <Feather name="refresh-cw" size={15} color={c.primary} />
                    </Pressable>
                  </View>
                  {myFeedbackLoading ? (
                    <Text
                      style={[
                        styles.switchDesc,
                        { color: c.mutedForeground, marginTop: 12 },
                      ]}
                    >
                      Loading your feedback...
                    </Text>
                  ) : myFeedback.length ? (
                    myFeedbackReplies.map(({ item, reply }) => (
                      <View
                        key={item.id}
                        style={[
                          styles.feedbackInboxItem,
                          { borderColor: c.border, backgroundColor: c.muted },
                        ]}
                      >
                        <View style={styles.feedbackInboxTop}>
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.feedbackInboxTitle,
                                { color: c.foreground },
                              ]}
                            >
                              {FEEDBACK_TYPES.find(
                                (type) => type.id === item.feedback_type,
                              )?.label ?? "Feedback"}
                            </Text>
                            <Text
                              style={[
                                styles.feedbackInboxMeta,
                                { color: c.mutedForeground },
                              ]}
                            >
                              {formatMemberDate(item.created_at)}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.feedbackStatusPill,
                              { backgroundColor: c.primary + "18" },
                            ]}
                          >
                            <Text
                              style={[
                                styles.feedbackStatusText,
                                { color: c.primary },
                              ]}
                            >
                              {feedbackStatusLabel(item.status)}
                            </Text>
                          </View>
                        </View>
                        <Text
                          style={[
                            styles.feedbackInboxMessage,
                            { color: c.foreground },
                          ]}
                        >
                          {item.message}
                        </Text>
                        {item.status !== "fixed" || !reply ? (
                          <Text
                            style={[
                              styles.feedbackHistoryStatus,
                              { color: c.mutedForeground },
                            ]}
                          >
                            {feedbackStatusMessage(item.status)}
                          </Text>
                        ) : null}
                        {reply ? (
                          <View
                            style={[
                              styles.feedbackReply,
                              {
                                backgroundColor: c.card,
                                borderColor: c.primary + "45",
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.feedbackSmallLabel,
                                { color: c.primary },
                              ]}
                            >
                              {item.status === "fixed" ? "WHAT’S NEW" : "REPLY"}
                            </Text>
                            <Text
                              style={[
                                styles.feedbackReplyText,
                                { color: c.foreground },
                              ]}
                            >
                              {reply}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    ))
                  ) : (
                    <Text
                      style={[
                        styles.switchDesc,
                        { color: c.mutedForeground, marginTop: 12 },
                      ]}
                    >
                      You have not sent any feedback yet.
                    </Text>
                  )}
                </View>
              </>
            ) : null}

            {activeSettingsSection === "admin" && feedbackAdmin ? (
              <>
                <SLabel c={c} text="Feedback Inbox" />
                <View
                  style={[
                    styles.card,
                    { backgroundColor: c.card, borderRadius: colors.radius },
                  ]}
                >
                  <View style={styles.feedbackInboxHeader}>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[styles.switchLabel, { color: c.foreground }]}
                      >
                        App admin inbox
                      </Text>
                      <Text
                        style={[
                          styles.switchDesc,
                          { color: c.mutedForeground },
                        ]}
                      >
                        Work from Active, then archive completed decisions.
                        Tester history stays available unless you permanently
                        delete it.
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => void loadFeedbackInbox()}
                      style={({ pressed }) => [
                        styles.feedbackRefreshButton,
                        {
                          backgroundColor: c.muted,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <Feather name="refresh-cw" size={15} color={c.primary} />
                    </Pressable>
                  </View>
                  <View style={styles.feedbackFilterRow}>
                    {(
                      [
                        "active",
                        "new",
                        "reviewing",
                        "fixed",
                        "wont_fix",
                        "archived",
                        "all",
                      ] as FeedbackAdminFilter[]
                    ).map((status) => {
                      const active = feedbackStatusFilter === status;
                      return (
                        <Pressable
                          key={status}
                          onPress={() => setFeedbackStatusFilter(status)}
                          style={({ pressed }) => [
                            styles.feedbackStatusFilter,
                            {
                              backgroundColor: active ? c.primary : c.muted,
                              borderColor: active ? c.primary : c.border,
                              opacity: pressed ? 0.75 : 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.feedbackChipText,
                              {
                                color: active
                                  ? c.primaryForeground
                                  : c.mutedForeground,
                              },
                            ]}
                          >
                            {status === "active"
                              ? "Active"
                              : status === "archived"
                                ? "Archived"
                                : status === "all"
                                  ? "All"
                                  : feedbackStatusLabel(status)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  {feedbackNotice ? (
                    <Text
                      style={[
                        styles.feedbackNotice,
                        {
                          color:
                            /thank|copied|deleted|review|updated|archived|restored|not planned/i.test(
                              feedbackNotice,
                            )
                              ? c.success
                              : c.destructive,
                        },
                      ]}
                    >
                      {feedbackNotice}
                    </Text>
                  ) : null}
                  {feedbackInboxLoading ? (
                    <Text
                      style={[
                        styles.switchDesc,
                        { color: c.mutedForeground, marginTop: 10 },
                      ]}
                    >
                      Loading feedback...
                    </Text>
                  ) : feedbackInbox.length ? (
                    feedbackInbox.map((item) => (
                      <View
                        key={item.id}
                        style={[
                          styles.feedbackInboxItem,
                          { borderColor: c.border, backgroundColor: c.muted },
                        ]}
                      >
                        <View style={styles.feedbackInboxTop}>
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.feedbackInboxTitle,
                                { color: c.foreground },
                              ]}
                            >
                              {FEEDBACK_TYPES.find(
                                (type) => type.id === item.feedback_type,
                              )?.label ?? "Feedback"}
                            </Text>
                            <Text
                              style={[
                                styles.feedbackInboxMeta,
                                { color: c.mutedForeground },
                              ]}
                              numberOfLines={1}
                            >
                              {item.user_email ?? "Unknown user"} ·{" "}
                              {formatMemberDate(item.created_at)} ·{" "}
                              {item.platform ?? "app"}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.feedbackStatusPill,
                              { backgroundColor: c.primary + "18" },
                            ]}
                          >
                            <Text
                              style={[
                                styles.feedbackStatusText,
                                { color: c.primary },
                              ]}
                            >
                              {feedbackStatusLabel(item.status)}
                            </Text>
                          </View>
                        </View>
                        <Text
                          style={[
                            styles.feedbackInboxMessage,
                            { color: c.foreground },
                          ]}
                        >
                          {item.message}
                        </Text>
                        {item.admin_note ? (
                          <View
                            style={[
                              styles.feedbackReply,
                              {
                                backgroundColor: c.card,
                                borderColor: c.primary + "45",
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.feedbackSmallLabel,
                                { color: c.primary },
                              ]}
                            >
                              SAVED REPLY
                            </Text>
                            <Text
                              style={[
                                styles.feedbackReplyText,
                                { color: c.foreground },
                              ]}
                            >
                              {item.admin_note}
                            </Text>
                          </View>
                        ) : null}
                        <View style={styles.feedbackInboxFooter}>
                          <Text
                            style={[
                              styles.feedbackInboxMeta,
                              { color: c.mutedForeground },
                            ]}
                          >
                            {item.rating ? `Rating: ${item.rating}/5 · ` : ""}
                            {item.can_contact
                              ? "Contact allowed"
                              : "No contact requested"}
                            {item.archived_at ? " · Archived" : ""}
                          </Text>
                          <View style={styles.feedbackAdminActions}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Copy feedback for Codex"
                              onPress={() =>
                                void handleCopyFeedbackForCodex(item)
                              }
                              style={({ pressed }) => [
                                styles.feedbackAdminActionButton,
                                {
                                  backgroundColor: c.primary + "18",
                                  borderColor: c.primary + "55",
                                  opacity: pressed ? 0.75 : 1,
                                },
                              ]}
                            >
                              <Feather
                                name="copy"
                                size={13}
                                color={c.primary}
                              />
                              <Text
                                style={[
                                  styles.feedbackAdminActionText,
                                  { color: c.primary },
                                ]}
                              >
                                Copy Codex Plan
                              </Text>
                            </Pressable>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Manage feedback"
                              onPress={() => setManagedFeedback(item)}
                              style={({ pressed }) => [
                                styles.feedbackAdminActionButton,
                                {
                                  backgroundColor: c.primary,
                                  borderColor: c.primary,
                                  opacity: pressed ? 0.75 : 1,
                                },
                              ]}
                            >
                              <Feather
                                name="sliders"
                                size={13}
                                color={c.primaryForeground}
                              />
                              <Text
                                style={[
                                  styles.feedbackAdminActionText,
                                  { color: c.primaryForeground },
                                ]}
                              >
                                Manage feedback
                              </Text>
                            </Pressable>
                          </View>
                        </View>
                      </View>
                    ))
                  ) : (
                    <Text
                      style={[
                        styles.switchDesc,
                        { color: c.mutedForeground, marginTop: 10 },
                      ]}
                    >
                      No feedback in this filter yet.
                    </Text>
                  )}
                </View>
                <FeedbackManageModal
                  feedback={managedFeedback}
                  busy={feedbackManageBusy}
                  onClose={() => {
                    if (!feedbackManageBusy) setManagedFeedback(null);
                  }}
                  onAction={handleManageFeedbackAction}
                  updateCenterCopyAccess={{
                    scopeKey: feedbackCopyScopeKey,
                    userId: user?.id ?? null,
                    allowed: Boolean(user?.id && feedbackAdmin && membershipAccessReady && !membershipLoading && !demoMode),
                  }}
                  onOpenUpdateCenter={() => {
                    setManagedFeedback(null);
                    openSettingsSection("updates");
                  }}
                />
              </>
            ) : null}
          </>
        )}

        {activeSettingsSection === "security" && (
          <>
            <View style={{ marginTop: 8, marginBottom: 8 }}>
              <BiometricLockSettings />
              <AccountDeletionSetting />
              <View
                style={[
                  styles.card,
                  { borderRadius: 14, backgroundColor: c.card },
                ]}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingBottom: 12,
                    marginBottom: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: c.border,
                  }}
                >
                  <View
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 19,
                      backgroundColor: c.primary + "22",
                      alignItems: "center",
                      justifyContent: "center",
                      marginRight: 12,
                    }}
                  >
                    <Feather name="user" size={18} color={c.primary} />
                  </View>
                  <Text
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: 14,
                      lineHeight: 20,
                      fontFamily: "Inter_500Medium",
                      color: c.mutedForeground,
                    }}
                  >
                    {user?.email}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    if (Platform.OS === "web") {
                      void handleSignOut();
                      return;
                    }
                    privacyAlert("Sign Out", "Sign out of FlowLedger?", [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Sign Out",
                        style: "destructive",
                        onPress: () => void handleSignOut(),
                      },
                    ]);
                  }}
                  disabled={signingOut}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    opacity: pressed || signingOut ? 0.7 : 1,
                  })}
                >
                  <Feather name="log-out" size={18} color={c.destructive} />
                  <Text
                    style={{
                      fontSize: 15,
                      fontFamily: "Inter_600SemiBold",
                      color: c.destructive,
                    }}
                  >
                    {signingOut ? "Signing Out…" : "Sign Out"}
                  </Text>
                </Pressable>
              </View>
            </View>
          </>
        )}

        <Modal
          visible={Boolean(subscriptionLinkCandidate)}
          transparent
          animationType="slide"
          onRequestClose={() => !subscriptionMatchBusy && setSubscriptionLinkCandidate(null)}
        >
          <Pressable
            style={styles.infoOverlay}
            onPress={() => !subscriptionMatchBusy && setSubscriptionLinkCandidate(null)}
          >
            <Pressable
              style={[
                styles.infoSheet,
                styles.subscriptionLinkSheet,
                { backgroundColor: c.card, borderColor: c.border },
              ]}
              onPress={() => undefined}
            >
              <View style={styles.infoSheetHeader}>
                <View style={[styles.infoSheetIcon, { backgroundColor: c.primary + "18" }]}>
                  <Feather name="link" size={20} color={c.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.infoSheetEyebrow, { color: c.primary }]}>Remember this match</Text>
                  <Text style={[styles.infoSheetTitle, { color: c.foreground }]}>Choose the existing bill</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close bill chooser"
                  disabled={Boolean(subscriptionMatchBusy)}
                  onPress={() => setSubscriptionLinkCandidate(null)}
                >
                  <Feather name="x" size={22} color={c.mutedForeground} />
                </Pressable>
              </View>
              <Text style={[styles.infoSheetDesc, { color: c.mutedForeground }]}>
                FlowLedger will suggest this bill first for future {subscriptionLinkCandidate?.merchant} charges. If a charge still needs review, you’ll confirm it next.
              </Text>
              <ScrollView style={styles.subscriptionBillList} contentContainerStyle={{ paddingBottom: 4 }}>
                {linkableSubscriptionBills.map((bill, index) => {
                  const selected = subscriptionLinkCandidate
                    ? subscriptionBillLinks[subscriptionKey(subscriptionLinkCandidate)] === bill.id
                    : false;
                  return (
                    <Pressable
                      key={bill.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected, disabled: Boolean(subscriptionMatchBusy) }}
                      disabled={Boolean(subscriptionMatchBusy)}
                      onPress={() => void handleLinkSubscriptionBill(bill.id)}
                      style={({ pressed }) => [
                        styles.dataRow,
                        {
                          borderTopWidth: index ? 1 : 0,
                          borderTopColor: c.border,
                          opacity: subscriptionMatchBusy ? 0.5 : pressed ? 0.72 : 1,
                        },
                      ]}
                    >
                      <View style={[styles.dataIcon, { backgroundColor: selected ? c.success + "18" : c.muted }]}>
                        <Feather name={selected ? "check-circle" : "calendar"} size={17} color={selected ? c.success : c.primary} />
                      </View>
                      <View style={styles.dataBody}>
                        <Text style={[styles.dataLabel, { color: c.foreground }]}>{bill.name}</Text>
                        <Text style={[styles.dataDesc, { color: c.mutedForeground }]}>${bill.amount.toFixed(2)} · due day {bill.due_day}</Text>
                      </View>
                    </Pressable>
                  );
                })}
                {!linkableSubscriptionBills.length ? (
                  <Text style={[styles.infoSheetDesc, { color: c.mutedForeground }]}>No active bills are available yet. Create the bill first, then return here to link it.</Text>
                ) : null}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>

        <Modal
          visible={zeroBudgetIntroVisible}
          transparent
          animationType="slide"
          onRequestClose={() => setZeroBudgetIntroVisible(false)}
        >
          <Pressable
            style={styles.infoOverlay}
            onPress={() => setZeroBudgetIntroVisible(false)}
          >
            <Pressable
              style={[
                styles.infoSheet,
                { backgroundColor: c.card, borderColor: c.border },
              ]}
              onPress={() => undefined}
            >
              <View style={styles.infoSheetHeader}>
                <View
                  style={[
                    styles.infoSheetIcon,
                    { backgroundColor: c.primary + "18" },
                  ]}
                >
                  <Feather name="pie-chart" size={20} color={c.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.infoSheetEyebrow, { color: c.primary }]}>
                    Planning tool
                  </Text>
                  <Text
                    style={[styles.infoSheetTitle, { color: c.foreground }]}
                  >
                    Use Zero-Based Budget
                  </Text>
                </View>
              </View>
              <Text
                style={[styles.infoSheetDesc, { color: c.mutedForeground }]}
              >
                Assign planned income to bills, savings, debt, and spending.
              </Text>
              <View style={styles.zeroBudgetIntroSteps}>
                {[
                  "Confirm monthly income",
                  "Review suggested assignments",
                  "Reach $0 left to assign",
                ].map((step, index) => (
                  <View key={step} style={styles.zeroBudgetIntroStep}>
                    <View
                      style={[
                        styles.zeroBudgetIntroNumber,
                        { backgroundColor: c.primary + "18" },
                      ]}
                    >
                      <Text
                        style={[
                          styles.zeroBudgetIntroNumberText,
                          { color: c.primary },
                        ]}
                      >
                        {index + 1}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.switchLabel,
                        { color: c.foreground, flex: 1 },
                      ]}
                    >
                      {step}
                    </Text>
                  </View>
                ))}
              </View>
              <Pressable
                onPress={async () => {
                  await updateSettings({ zeroBasedBudgetEnabled: true });
                  setZeroBudgetIntroVisible(false);
                  router.push("/(tabs)/transactions" as any);
                }}
                style={({ pressed }) => [
                  styles.infoDoneButton,
                  { backgroundColor: c.primary, opacity: pressed ? 0.82 : 1 },
                ]}
              >
                <Text
                  style={[styles.infoDoneText, { color: c.primaryForeground }]}
                >
                  Turn on and set up this month
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setZeroBudgetIntroVisible(false)}
                style={styles.zeroBudgetIntroLater}
              >
                <Text style={[styles.switchDesc, { color: c.mutedForeground }]}>
                  Not now
                </Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>

        <PayRaiseCelebrationModal
          visible={payRaiseNoticeVisible && Boolean(latestRaise)}
          difference={latestRaise?.change.difference ?? 0}
          monthlyDifference={latestRaise?.change.monthlyDifference ?? 0}
          debtName={snowballDebtTarget?.name}
          onClose={dismissPayRaiseNotice}
          onViewDebt={() => {
            dismissPayRaiseNotice();
            router.push({
              pathname: "/snowball-plan",
              params: {
                suggested: (latestRaise?.change.difference ?? 0).toFixed(2),
              },
            } as never);
          }}
        />

        <IncomeModal
          visible={incomeModalVisible}
          onClose={() => {
            setIncomeModalVisible(false);
            setEditIncome(null);
          }}
          onSave={(data) => {
            if ("id" in data) return updateIncome(data as IncomeItem);
            return addIncome(data);
          }}
          editItem={editIncome}
        />
        <AccountModal
          visible={accountModalVisible}
          account={selectedAccount}
          mode={accountMode}
          onClose={() => setAccountModalVisible(false)}
          onSave={(value) => {
            if (selectedAccount)
              return updateAccount({
                ...selectedAccount,
                name: value.name,
                account_type: value.account_type,
                current_balance: value.current_balance,
                balance_as_of: value.balance_as_of,
              });
            return addAccount({ ...value, is_active: true });
          }}
          onReconcile={(balance, date) =>
            selectedAccount
              ? reconcileAccount(selectedAccount.id, balance, date)
              : Promise.resolve()
          }
        />
      </ScrollView>
    </View>
  );
}

/** Retain the original phone order and show related controls alongside each other on the web. */
function SettingsColumns({ desktop, children, reverse, compactAside }: {
  desktop: boolean;
  children: [React.ReactNode, React.ReactNode];
  reverse?: boolean;
  compactAside?: boolean;
}) {
  if (!desktop) return <>{children}</>;
  const [first, second] = children;
  return (
    <View style={styles.desktopColumns}>
      <View style={styles.desktopColumn}>{reverse ? second : first}</View>
      <View style={[styles.desktopColumn, compactAside && styles.desktopAside]}>{reverse ? first : second}</View>
    </View>
  );
}

function SLabel({ c, text }: { c: any; text: string }) {
  return (
    <Text
      style={{
        color: c.mutedForeground,
        fontSize: 11,
        fontFamily: "Inter_600SemiBold",
        textTransform: "uppercase",
        letterSpacing: 0.8,
        marginBottom: 8,
        marginTop: 4,
      }}
    >
      {text}
    </Text>
  );
}

function PlanningToolToggle({
  c,
  icon,
  label,
  description,
  enabled,
  disabled,
  onPress,
}: {
  c: any;
  icon: React.ComponentProps<typeof Feather>["name"];
  label: string;
  description: string;
  enabled: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { width: viewportWidth } = useWindowDimensions();
  const compactLayout = isCompactSettingsLayout(viewportWidth);

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked: enabled, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.planningModeOption,
        compactLayout && styles.planningModeOptionCompact,
        {
          backgroundColor: enabled ? c.primary + "16" : c.muted,
          borderColor: enabled ? c.primary : c.border,
          opacity: disabled ? 0.55 : pressed ? 0.78 : 1,
        },
      ]}
    >
      <View
        style={[
          styles.planningModeIcon,
          { backgroundColor: enabled ? c.primary : c.card },
        ]}
      >
        <Feather
          name={icon}
          size={17}
          color={enabled ? c.primaryForeground : c.mutedForeground}
        />
      </View>
      <View style={styles.planningModeCopy}>
        <Text style={[styles.planningModeTitle, { color: c.foreground }]}>
          {label}
        </Text>
        <Text style={[styles.planningModeShort, { color: c.mutedForeground }]}>
          {description}
        </Text>
      </View>
      <View
        style={[
          styles.planningToolSwitch,
          compactLayout && styles.planningToolSwitchCompact,
          { backgroundColor: enabled ? c.primary : c.border },
        ]}
      >
        <View
          style={[
            styles.planningToolThumb,
            {
              backgroundColor: c.primaryForeground,
              transform: [{ translateX: enabled ? 18 : 0 }],
            },
          ]}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroller: { flex: 1 },
  desktopContent: { maxWidth: 1800, paddingHorizontal: 24, paddingTop: 22, paddingBottom: 44 },
  desktopColumns: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 18 },
  desktopColumn: { flexGrow: 1, flexBasis: 348, minWidth: 0 },
  desktopAside: { flexBasis: 300, maxWidth: 390 },
  desktopGoalTitle: { fontSize: 17, fontFamily: "Inter_700Bold", lineHeight: 23 },
  desktopGoalDescription: { fontSize: 13, lineHeight: 20, marginTop: 6 },
  desktopGoalRecorded: { fontSize: 14, lineHeight: 19, marginTop: 12, fontFamily: "Inter_600SemiBold" },
  desktopGoalButton: { flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  content: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    paddingHorizontal: 16,
  },
  infoCard: {
    minHeight: 88,
    borderWidth: 1,
    borderRadius: 22,
    padding: 16,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  infoCardTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  infoCardText: { fontSize: 12, lineHeight: 18, fontFamily: "Inter_500Medium", marginTop: 4 },
  settingsSectionIcon: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: "rgba(148,163,184,0.12)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.10,
    shadowRadius: 16,
    elevation: 3,
  },
  planningModeIntro: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    lineHeight: 18,
    marginBottom: 12,
  },
  planningModeList: { gap: 9 },
  planningModeOption: {
    minHeight: 66,
    borderWidth: 1,
    borderRadius: 16,
    padding: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  planningModeOptionCompact: {
    alignItems: "stretch",
    flexDirection: "column",
    gap: 8,
  },
  planningModeIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  planningModeCopy: { flex: 1 },
  planningModeTitle: { fontSize: 14, fontFamily: "Inter_800ExtraBold" },
  planningModeShort: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
  },
  planningModeDescription: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    lineHeight: 18,
    marginTop: 12,
  },
  zeroBudgetLabCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    marginTop: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  zeroBudgetLabIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  zeroBudgetLabCopy: { flex: 1, minWidth: 0 },
  zeroBudgetLabTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 7,
  },
  zeroBudgetLabTitle: { fontSize: 14, fontFamily: "Inter_800ExtraBold" },
  zeroBudgetLabBadge: {
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  zeroBudgetLabBadgeText: {
    fontSize: 8,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 0.7,
  },
  zeroBudgetLabDescription: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    lineHeight: 16,
    marginTop: 3,
  },
  planningToolSwitch: {
    width: 44,
    height: 26,
    borderRadius: 13,
    padding: 3,
    justifyContent: "center",
  },
  planningToolSwitchCompact: { alignSelf: "flex-end" },
  planningToolThumb: { width: 20, height: 20, borderRadius: 10 },
  zeroBudgetIntroSteps: { gap: 10, marginTop: 16, marginBottom: 4 },
  zeroBudgetIntroStep: { flexDirection: "row", alignItems: "center", gap: 10 },
  zeroBudgetIntroNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  zeroBudgetIntroNumberText: { fontSize: 12, fontFamily: "Inter_800ExtraBold" },
  zeroBudgetIntroLater: {
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    paddingVertical: 8,
  },

  incomeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    paddingVertical: 12,
    gap: 10,
  },
  incomeIcon: {
    width: 36,
    height: 36,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  incomeInfo: { flex: 1, minWidth: 140 },
  incomeName: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  incomeFreq: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  incomeHistoryHint: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 5,
  },
  incomeHistoryHintText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  incomeRight: { minWidth: 155, alignItems: "flex-end", gap: 4 },
  incomeMonthly: { fontSize: 15, fontFamily: "Inter_700Bold" },
  incomeMonthlyUnit: { fontSize: 11, fontFamily: "Inter_400Regular" },
  deleteIcon: { padding: 4 },
  incomeTotal: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 10,
    borderTopWidth: 1,
    marginTop: 4,
  },
  incomeTotalLabel: { fontSize: 12, fontFamily: "Inter_500Medium" },
  incomeTotalValue: { fontSize: 15, fontFamily: "Inter_700Bold" },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 11,
    marginTop: 10,
  },
  addBtnText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  householdHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 12,
  },
  householdNicknameRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, marginBottom: 8 },
  householdRenameButton: { minWidth: 44, minHeight: 44, borderWidth: 1, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  householdChipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 12,
  },
  householdChip: {
    maxWidth: "100%",
    flexShrink: 1,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  householdChipText: { minWidth: 0, flexShrink: 1, fontSize: 12, fontFamily: "Inter_800ExtraBold" },
  householdPanel: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginTop: 10,
  },
  householdPanelHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  householdPanelHeaderCopy: { flex: 1, minWidth: 0 },
  householdPanelTitle: {
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
    marginBottom: 4,
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 10,
  },
  memberAvatar: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  memberInfo: { flex: 1, minWidth: 0 },
  memberName: { fontSize: 13, fontFamily: "Inter_800ExtraBold" },
  memberMeta: { fontSize: 11, fontFamily: "Inter_500Medium", marginTop: 2 },
  memberActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  memberActionPill: {
    minHeight: 32,
    borderRadius: 999,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  memberActionText: { fontSize: 10, fontFamily: "Inter_800ExtraBold" },
  leaveHouseholdButton: {
    minHeight: 62,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  leaveHouseholdTitle: { fontSize: 13, fontFamily: "Inter_800ExtraBold" },
  activityRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 10,
  },
  activityIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  activityInfo: { flex: 1, minWidth: 0 },
  activityText: { fontSize: 12, fontFamily: "Inter_700Bold", lineHeight: 17 },
  roleRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  roleButton: {
    flex: 1,
    minWidth: 88,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  roleButtonText: { fontSize: 13, fontFamily: "Inter_800ExtraBold" },
  inviteCodeBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginTop: 10,
  },
  inviteCodeLabel: {
    fontSize: 10,
    fontFamily: "Inter_800ExtraBold",
    textTransform: "uppercase",
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  inviteCodeText: {
    fontSize: 22,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 1.8,
  },
  joinRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
  },
  joinRowCompact: { flexDirection: "column", alignItems: "stretch" },
  joinInput: { flex: 1, minWidth: 0, borderWidth: 1, height: 44 },
  joinInputCompact: {
    flex: 0,
    width: "100%",
    minHeight: 44,
    paddingVertical: 10,
  },
  joinButton: {
    minWidth: 136,
    paddingHorizontal: 12,
    flexDirection: "row",
    gap: 7,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  joinButtonCompact: { width: "100%" },
  householdMessage: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    lineHeight: 17,
    marginTop: 10,
  },
  confidenceBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    padding: 11,
    borderRadius: 10,
    marginBottom: 8,
  },
  accountRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
  },
  accountRowCompact: { alignItems: "flex-start", flexWrap: "wrap" },
  accountName: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    textTransform: "capitalize",
  },
  accountRight: { alignItems: "flex-end", gap: 3 },
  accountRightCompact: {
    width: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    alignItems: "center",
    justifyContent: "space-between",
  },
  reconcileText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  floSetupHero: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
  },
  floSetupTitle: { fontSize: 17, fontFamily: "Inter_800ExtraBold" },
  floSetupDesc: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    lineHeight: 17,
    marginTop: 3,
  },
  floQuestionCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
  },
  floQuestionEyebrow: {
    fontSize: 10,
    fontFamily: "Inter_800ExtraBold",
    textTransform: "uppercase",
    letterSpacing: 0.8,
    marginBottom: 5,
  },
  floQuestionText: {
    fontSize: 18,
    fontFamily: "Inter_800ExtraBold",
    lineHeight: 23,
  },
  floQuestionHelp: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
    marginTop: 6,
  },
  floQuestionButton: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    paddingVertical: 12,
    marginTop: 12,
  },
  floQuestionButtonText: { fontSize: 14, fontFamily: "Inter_800ExtraBold" },
  setupRestartBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 11,
    marginTop: 12,
  },
  setupRestartText: { fontSize: 12, fontFamily: "Inter_800ExtraBold" },
  setupProgressTrack: {
    height: 6,
    borderRadius: 999,
    overflow: "hidden",
    marginBottom: 6,
  },
  setupProgressFill: { height: 6, borderRadius: 999 },
  setupProgressText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    marginBottom: 6,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  floSetupStep: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
  },
  floSetupNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  floSetupNumberText: { fontSize: 12, fontFamily: "Inter_800ExtraBold" },
  floSetupBody: { flex: 1 },
  floSetupAction: {
    minWidth: 76,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  floSetupActionText: { fontSize: 11, fontFamily: "Inter_800ExtraBold" },

  categoryBudgetLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
  },
  categoryRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 11,
  },
  catDot: { width: 8, height: 8, borderRadius: 4, marginRight: 10 },
  catName: { flex: 1, fontSize: 14, fontFamily: "Inter_500Medium" },
  builtInCategoryLabel: { maxWidth: "42%", textAlign: "right", fontSize: 11, fontFamily: "Inter_600SemiBold" },
  categoryHelp: { fontSize: 12, lineHeight: 18, paddingHorizontal: 16, paddingVertical: 12, fontFamily: "Inter_400Regular" },
  catActions: { flexDirection: "row", gap: 14 },
  catActionBtn: { padding: 2 },
  renameRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  renameInput: {
    flex: 1,
    height: 36,
    borderRadius: 8,
    paddingHorizontal: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  renameConfirm: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  addCatRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
  },
  addCatInput: {
    flex: 1,
    minWidth: 0,
    height: 40,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  addCatBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },

  themeRow: { flexDirection: "row", padding: 4, gap: 4 },
  themeRowCompact: { flexDirection: "column" },
  themeBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
  },
  themeBtnCompact: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: "auto",
    minHeight: 40,
    width: "100%",
  },
  themeBtnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  methodDesc: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 19,
  },
  priorityNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    marginTop: 10,
  },
  priorityNoteText: {
    flex: 1,
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    lineHeight: 17,
  },

  subscriptionIntro: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
  subscriptionIntroText: { flex: 1, minWidth: 0, fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 19 },
  subscriptionRefresh: { minHeight: 44, minWidth: 44, borderWidth: 1, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  subscriptionMetrics: { flexDirection: "row", gap: 10, marginBottom: 10 },
  subscriptionMetric: { flex: 1, minWidth: 0, borderRadius: 14, padding: 12 },
  subscriptionMetricValue: { fontSize: 24, fontFamily: "Inter_800ExtraBold" },
  subscriptionHint: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 18, marginBottom: 10 },
  subscriptionState: { gap: 6, marginBottom: 10 },
  subscriptionClearState: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8 },
  subscriptionSectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 4 },
  subscriptionSectionTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  subscriptionBadge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 5, fontSize: 11, fontFamily: "Inter_700Bold" },
  subscriptionTextButton: { alignSelf: "flex-start", minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4, justifyContent: "center" },
  subscriptionScheduledRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 13 },
  subscriptionScheduledIcon: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  subscriptionScheduledBody: { flex: 1, minWidth: 0 },
  subscriptionScheduledAmount: { maxWidth: "42%", minWidth: 0, flexShrink: 1, fontSize: 16, fontFamily: "Inter_700Bold", textAlign: "right" },

  growthMetricGrid: { flexDirection: "row", gap: 10, marginBottom: 12 },
  growthMetricGridCompact: { flexDirection: "column" },
  growthMetric: {
    flex: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  growthMetricValue: { fontSize: 18, fontFamily: "Inter_800ExtraBold" },
  growthMetricLabel: {
    fontSize: 10,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 0.7,
    marginTop: 2,
    textTransform: "uppercase",
  },
  growthListRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
  },
  growthTinyText: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    lineHeight: 15,
    marginTop: 3,
  },
  growthSmallButtonText: { fontSize: 12, fontFamily: "Inter_800ExtraBold" },
  growthPillButton: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  growthPillButtonText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  subscriptionActionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 10,
  },
  growthInlineButton: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 8,
  },
  switchInfo: { flex: 1, marginRight: 12 },
  switchLabel: { fontSize: 15, fontFamily: "Inter_500Medium" },
  switchDesc: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  infoOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
    padding: 16,
  },
  infoSheet: {
    borderWidth: 1,
    borderRadius: 24,
    padding: 18,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 12,
  },
  subscriptionLinkSheet: {
    maxHeight: "82%",
  },
  subscriptionBillList: {
    maxHeight: 420,
    marginTop: 10,
  },
  infoSheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
  },
  infoSheetIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  infoSheetEyebrow: {
    fontSize: 10,
    fontFamily: "Inter_800ExtraBold",
    textTransform: "uppercase",
    letterSpacing: 0.9,
    marginBottom: 2,
  },
  infoSheetTitle: {
    fontSize: 21,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: -0.3,
  },
  infoSheetDesc: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    lineHeight: 20,
  },
  infoDoneButton: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 46,
    borderRadius: 14,
    marginTop: 16,
  },
  infoDoneText: { fontSize: 14, fontFamily: "Inter_800ExtraBold" },
  balanceDivider: { borderTopWidth: 1, marginTop: 14, paddingTop: 14 },
  balanceFieldLabel: {
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
    textTransform: "uppercase",
    letterSpacing: 0.7,
    marginBottom: 6,
  },
  balanceFullInput: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
    fontFamily: "Inter_400Regular",
  },
  balanceSaveFullBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 44,
    borderRadius: 10,
    marginTop: 12,
  },
  balanceSaveBtnText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  dataRow: { flexDirection: "row", alignItems: "center", paddingVertical: 13 },
  dataIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  dataBody: { flex: 1 },
  dataLabel: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  dataDesc: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  feedbackHero: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 12,
  },
  feedbackChipGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 12,
  },
  feedbackChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  feedbackChipText: { fontSize: 12, fontFamily: "Inter_800ExtraBold" },
  feedbackInput: {
    minHeight: 112,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    lineHeight: 20,
  },
  feedbackRatingRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 12,
  },
  feedbackSmallLabel: {
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginRight: 2,
  },
  feedbackRatingButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  feedbackRatingText: { fontSize: 13, fontFamily: "Inter_800ExtraBold" },
  feedbackContactRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 12,
  },
  feedbackCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  feedbackNotice: {
    fontSize: 12,
    fontFamily: "Inter_800ExtraBold",
    lineHeight: 17,
    marginTop: 10,
  },
  feedbackInboxHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  feedbackRefreshButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  feedbackFilterRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 12, paddingBottom: 4 },
  feedbackStatusFilter: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  feedbackInboxItem: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    marginTop: 12,
  },
  feedbackInboxTop: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  feedbackInboxTitle: { fontSize: 14, fontFamily: "Inter_800ExtraBold" },
  feedbackInboxMeta: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    marginTop: 3,
  },
  feedbackStatusPill: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  feedbackStatusText: { fontSize: 10, fontFamily: "Inter_800ExtraBold" },
  feedbackInboxMessage: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 19,
    marginTop: 10,
  },
  feedbackInboxFooter: { marginTop: 12, gap: 8 },
  feedbackAdminActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  feedbackAdminActionButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  feedbackAdminActionText: { fontSize: 11, fontFamily: "Inter_800ExtraBold" },
  feedbackHistoryStatus: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_600SemiBold",
    marginTop: 8,
  },
  feedbackReply: {
    borderWidth: 1,
    borderRadius: 13,
    padding: 11,
    marginTop: 10,
  },
  feedbackReplyText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_600SemiBold",
    marginTop: 5,
  },
  reportsLoadingCard: {
    minHeight: 220,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  reportsLoadingTitle: { fontFamily: "Inter_800ExtraBold", fontSize: 18 },
  reportsLoadingText: { fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 19, marginTop: 6, textAlign: "center" },
});
