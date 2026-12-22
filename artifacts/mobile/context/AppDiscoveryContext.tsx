import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import { useGlobalSearchParams, useRouter } from "expo-router";

import { useAuth } from "@/context/AuthContext";
import { PrivateOverlayContext } from "@/context/PrivateOverlayContext";
import { buildAutoApprovalReceipts } from "@/lib/autoApprovalReceipts";
import { useBudget } from "@/context/BudgetContext";
import { useMembership } from "@/context/MembershipContext";
import { useWeeklyAccountTipNotification } from "@/hooks/useWeeklyAccountTipNotification";
import {
  accountTipNotificationAction,
  accountTipMarkerAction,
  accountTipOverlayDestination,
  visibleAccountTipOverlay,
  type AccountTipOverlaySelection,
} from "@/lib/accountTipOverlay";
import { localDateInTimeZone } from "@/lib/dailyCheckingClose";
import { buildForecastBillNotifications } from "@/lib/forecastBillNotifications";
import { readInterfacePreferences, updateInterfacePreferences } from "@/lib/interfacePreferences";
import {
  billSavingsNotice,
  dismissNotification,
  EMPTY_NOTIFICATION_STATE,
  markAllNotificationsRead,
  markNotificationRead,
  normalizeNotificationState,
  unreadNotificationCount,
  visibleNotifications,
  type InAppNotification,
  type NotificationCenterState,
} from "@/lib/notificationCenter";
import { bucketHolds } from "@/lib/spendingBuckets";
import { pendingOccurrenceKeySet } from "@/lib/pendingPlanMatches";
import { buildReviewQueue, type ReviewAllocationLike } from "@/lib/reviewCenter";
import { createTransactionNameResolver } from "@/lib/transactionNames";
import { visibleSearchSettings } from "@/lib/settingsHub";
import { supabase } from "@/lib/supabase";
import {
  buildUniversalSearchIndex,
  filterCommands,
  mergeSearchResults,
  searchUniversalIndex,
  type UniversalSearchResult,
} from "@/lib/universalSearch";

type DiscoveryMode = "search" | "commands";

const AutoApprovalSummary = React.lazy(() =>
  import("@/components/AutoApprovalSummary").then(module => ({ default: module.AutoApprovalSummary })),
);
const UniversalSearchModal = React.lazy(() =>
  import("@/components/UniversalSearchModal").then(module => ({ default: module.UniversalSearchModal })),
);
const NotificationCenterModal = React.lazy(() =>
  import("@/components/NotificationCenterModal").then(module => ({ default: module.NotificationCenterModal })),
);
const AccountTipModal = React.lazy(() =>
  import("@/components/AccountTipModal").then(module => ({ default: module.AccountTipModal })),
);

type AppDiscoveryValue = {
  openSearch: () => void;
  openCommands: () => void;
  openNotifications: () => void;
  dismissNotification: (id: string) => void;
  dismissedNotificationIds: string[];
  unreadNotificationCount: number;
};

const AppDiscoveryContext = createContext<AppDiscoveryValue | null>(null);

function currency(value: number) {
  return Math.abs(Number.isFinite(value) ? value : 0).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
}

function localNoonIso(year: number, month: number, day: number) {
  const date = new Date(year, month, day, 12);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function validRecentTimestamp(value: string | undefined, now: Date) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return now.getTime() - date.getTime() <= 90 * 86_400_000 ? date.toISOString() : null;
}

async function saveNotificationCenterStateWithRetry(householdId: string, state: NotificationCenterState) {
  const delays = [0, 250, 1_000] as const;
  let lastError: unknown = null;
  for (const delay of delays) {
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    const { error } = await supabase.rpc("save_notification_center_state", {
      p_household_id: householdId,
      p_state: state,
    });
    if (!error) return;
    lastError = error;
  }
  throw lastError ?? new Error("Notification state could not be saved.");
}

export function AppDiscoveryProvider({ children }: { children: React.ReactNode }) {
  const privateOverlaysReady = useContext(PrivateOverlayContext);
  const router = useRouter();
  const { accountTip: accountTipMarker } = useGlobalSearchParams<{ accountTip?: string | string[] }>();
  const { user, session, demoMode } = useAuth();
  const { isAdmin } = useMembership();
  const {
    activeHousehold,
    autoBillSavings,
    autoMatchingTransactionIds,
    newAutoApprovalIds,
    acknowledgeAutoApprovals,
    startupCoreReady,
    householdTimeZone,
    bills,
    incomes,
    categories,
    goals,
    pendingBankTransactions,
    pendingPlanMatches,
    settings,
    transactions,
    getDailyBalances,
    getDebtMonthSettlements,
    setDashboardFilter,
  } = useBudget();

  const transactionTitle = useMemo(() => createTransactionNameResolver(bills, incomes), [bills, incomes]);
  const [searchVisible, setSearchVisible] = useState(false);
  const [mode, setMode] = useState<DiscoveryMode>("search");
  const [query, setQuery] = useState("");
  const [remoteResults, setRemoteResults] = useState<UniversalSearchResult[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const [notificationState, setNotificationState] = useState<NotificationCenterState>(EMPTY_NOTIFICATION_STATE);
  const [notificationStateScope, setNotificationStateScope] = useState<string | null>(null);
  const [selectedAccountTip, setSelectedAccountTip] = useState<AccountTipOverlaySelection | null>(null);
  const consumedTipMarker = useRef<string | null>(null);
  const notificationStateRef = useRef(notificationState);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const remoteSearchCacheRef = useRef(new Map<string, UniversalSearchResult[]>());
  const remoteSearchNamingRef = useRef({ resolver: transactionTitle, transactions });

  const userId = user?.id ?? null;
  const householdId = activeHousehold?.householdId ?? null;
  const accountTipScope = useMemo(() => ({
    userId,
    householdId,
    ready: startupCoreReady && notificationStateScope === `${userId}:${householdId}`,
    demoMode,
  }), [demoMode, householdId, notificationStateScope, startupCoreReady, userId]);
  const accountTip = useWeeklyAccountTipNotification({
    userId,
    householdId,
    accessToken: session?.access_token ?? null,
    ready: startupCoreReady && notificationStateScope === `${userId}:${householdId}`,
    demoMode,
  });

  const openSearch = useCallback(() => {
    setMode("search");
    setQuery("");
    setSearchVisible(true);
  }, []);
  const openCommands = useCallback(() => {
    setMode("commands");
    setQuery("");
    setSearchVisible(true);
  }, []);
  const openNotifications = useCallback(() => setNotificationsVisible(true), []);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const typing = tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable;
      if (typing) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openCommands();
      } else if (!event.metaKey && !event.ctrlKey && !event.altKey && event.key === "/") {
        event.preventDefault();
        openSearch();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openCommands, openSearch]);

  useEffect(() => {
    let cancelled = false;
    remoteSearchCacheRef.current.clear();
    notificationStateRef.current = EMPTY_NOTIFICATION_STATE;
    setNotificationState(EMPTY_NOTIFICATION_STATE);
    setNotificationStateScope(null);
    if (!userId || !householdId) return () => { cancelled = true; };

    void (async () => {
      const [local, remote] = await Promise.all([
        readInterfacePreferences(userId, householdId),
        demoMode
          ? Promise.resolve(null)
          : supabase.from("user_preferences").select("notification_center_states").eq("user_id", userId).maybeSingle(),
      ]);
      let next = normalizeNotificationState(local.notifications);
      if (remote && !remote.error) {
        const states = remote.data?.notification_center_states;
        if (states && typeof states === "object" && !Array.isArray(states)) {
          const householdState = (states as Record<string, unknown>)[householdId];
          if (householdState) next = normalizeNotificationState(householdState);
        }
      }
      if (cancelled) return;
      notificationStateRef.current = next;
      setNotificationState(next);
      setNotificationStateScope(`${userId}:${householdId}`);
      void updateInterfacePreferences(userId, householdId, { notifications: next });
    })();
    return () => { cancelled = true; };
  }, [demoMode, householdId, userId]);

  const persistNotificationState = useCallback((nextValue: NotificationCenterState | ((current: NotificationCenterState) => NotificationCenterState)) => {
    const next = normalizeNotificationState(typeof nextValue === "function" ? nextValue(notificationStateRef.current) : nextValue);
    notificationStateRef.current = next;
    setNotificationState(next);
    if (!userId || !householdId) return;
    void updateInterfacePreferences(userId, householdId, { notifications: next });
    if (!demoMode) {
      saveQueue.current = saveQueue.current.catch(() => undefined).then(async () => {
        await saveNotificationCenterStateWithRetry(householdId, next);
      }).catch(error => {
        console.warn("Notification state will remain on this device until server sync recovers.", error);
      });
    }
  }, [demoMode, householdId, userId]);

  // An explicit push tap opens public catalog content after the active scope is
  // verified. The notification preference still controls new bell/push tips.
  useEffect(() => {
    const action = accountTipMarkerAction(accountTipMarker, consumedTipMarker.current, accountTipScope);
    if (action.kind === "reset") {
      consumedTipMarker.current = null;
      return;
    }
    if (action.kind !== "consume") return;
    consumedTipMarker.current = action.key;
    // Consume before opening so rerenders/resumes cannot reopen the same tap.
    router.setParams({ accountTip: undefined });
    const selection = action.selection;
    if (!selection) return;
    setNotificationsVisible(false);
    setSelectedAccountTip(selection);
    persistNotificationState(state => markNotificationRead(state, selection.tip.id));
  }, [accountTipMarker, accountTipScope, householdId, persistNotificationState, router, userId]);

  useEffect(() => {
    setSelectedAccountTip(null);
    setNotificationsVisible(false);
  }, [householdId, userId]);

  const dismissAppNotification = useCallback((id: string) => {
    persistNotificationState(state => dismissNotification(state, id));
  }, [persistNotificationState]);

  const searchIndex = useMemo(() => buildUniversalSearchIndex({
    bills,
    incomes,
    goals,
    transactions,
    categories,
    heldByBucket: bucketHolds(pendingPlanMatches, pendingBankTransactions, transactions),
    settings: visibleSearchSettings(isAdmin),
  }), [bills, incomes, categories, goals, isAdmin, transactions, pendingPlanMatches, pendingBankTransactions]);

  const localResults = useMemo(
    () => mode === "commands" ? filterCommands(query) : searchUniversalIndex(searchIndex, query),
    [mode, query, searchIndex],
  );

  useEffect(() => {
    setRemoteResults([]);
    if (remoteSearchNamingRef.current.resolver !== transactionTitle || remoteSearchNamingRef.current.transactions !== transactions) {
      remoteSearchCacheRef.current.clear();
      remoteSearchNamingRef.current = { resolver: transactionTitle, transactions };
    }
    if (!searchVisible || mode !== "search" || demoMode || !userId || !householdId || query.trim().length < 2) {
      setRemoteLoading(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      const safeQuery = query.trim().replace(/[^a-zA-Z0-9 ]/g, " ").replace(/\s+/g, " ").slice(0, 64);
      if (!safeQuery) {
        setRemoteLoading(false);
        return;
      }
      const cacheKey = `${householdId}:${safeQuery.toLowerCase()}`;
      const cached = remoteSearchCacheRef.current.get(cacheKey);
      if (cached) {
        setRemoteResults(cached);
        setRemoteLoading(false);
        return;
      }
      setRemoteLoading(true);
      void supabase
        .from("transactions")
        .select("id,date,amount,category,note,merchant_name,user_edited_at,match_reason,review_status,review_resolution,review_allocations,linked_bill_id,linked_income_id")
        .eq("household_id", householdId)
        .is("removed_at", null)
        .or(`merchant_name.ilike.%${safeQuery}%,note.ilike.%${safeQuery}%,category.ilike.%${safeQuery}%`)
        .order("date", { ascending: false })
        .limit(8)
        .then(({ data, error }) => {
          if (cancelled) return;
          if (error) {
            setRemoteResults([]);
          } else {
            const nextResults = (data ?? []).map(row => ({
              id: String(row.id),
              kind: "Activity" as const,
              title: transactionTitle({
                note: typeof row.note === "string" ? row.note : "",
                category: typeof row.category === "string" ? row.category : "",
                merchant_name: typeof row.merchant_name === "string" ? row.merchant_name : undefined,
                user_edited_at: typeof row.user_edited_at === "string" ? row.user_edited_at : undefined,
                match_reason: typeof row.match_reason === "string" ? row.match_reason : undefined,
                review_status: typeof row.review_status === "string" ? row.review_status : undefined,
                linked_bill_id: typeof row.linked_bill_id === "string" ? row.linked_bill_id : undefined,
                linked_income_id: typeof row.linked_income_id === "string" ? row.linked_income_id : undefined,
                review_resolution: typeof row.review_resolution === "string" ? row.review_resolution : undefined,
                review_allocations: Array.isArray(row.review_allocations) ? row.review_allocations.filter(allocation => allocation !== null && typeof allocation === "object" && !Array.isArray(allocation)) as unknown as ReviewAllocationLike[] : undefined,
              }),
              subtitle: `${row.date} · ${row.category || "Other"} · ${Number(row.amount) >= 0 ? "+" : "−"}${currency(Number(row.amount))}`,
              icon: Number(row.amount) >= 0 ? "arrow-down-left" : "arrow-up-right",
              route: "/(tabs)/transactions",
              params: { activityId: String(row.id), activityDate: String(row.date), activityAt: String(Date.now()) },
              keywords: `${row.merchant_name || ""} ${row.note || ""}`,
            }));
            remoteSearchCacheRef.current.set(cacheKey, nextResults);
            setRemoteResults(nextResults);
          }
          setRemoteLoading(false);
        });
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [demoMode, householdId, mode, query, searchVisible, userId, transactionTitle, transactions]);

  const searchResults = useMemo(
    () => mode === "commands" ? localResults : mergeSearchResults(localResults, remoteResults),
    [localResults, mode, remoteResults],
  );

  const budgetId = activeHousehold?.budgetId;
  const receipts = useMemo(() => userId && householdId && budgetId && startupCoreReady && !demoMode
    ? buildAutoApprovalReceipts({ userId, householdId, budgetId }, transactions, bills, goals, autoBillSavings, new Date())
    : [], [userId, householdId, budgetId, startupCoreReady, demoMode, transactions, bills, goals, autoBillSavings]);

  const financialNotifications = useMemo<InAppNotification[]>(() => {
    const now = new Date();
    const todayDate = localDateInTimeZone(now, householdTimeZone);
    const [year, monthNumber, today] = todayDate.split("-").map(Number);
    const month = monthNumber - 1;
    const result = receipts.map(receipt => receipt.notice);
    const protectedOccurrences = pendingOccurrenceKeySet(pendingPlanMatches, pendingBankTransactions);

    if (startupCoreReady && autoBillSavings?.length && householdId && activeHousehold?.budgetId) {
      // Keep existing household savings notices for other members, but
      // combine the approving member's savings and approval in one entry.
      const covered = new Set(receipts.map(receipt => receipt.transaction.id));
      const payments = new Map(transactions.filter(row => row.auto_matched && row.review_resolution === "bill").map(row => [row.id, row]));
      for (const saving of autoBillSavings) {
        if (covered.has(saving.transaction_id) || saving.household_id !== householdId || saving.budget_id !== activeHousehold.budgetId
          || !validRecentTimestamp(saving.created_at, now)) continue;
        const transaction = payments.get(saving.transaction_id);
        const notice = transaction && billSavingsNotice(saving, transaction);
        if (notice) result.push(notice);
      }
    }

    buildReviewQueue(transactions, todayDate).forEach(transaction => {
      if (autoMatchingTransactionIds?.has(transaction.id)) return;
      result.push({
        id: `review:${transaction.id}`,
        type: "review",
        title: `${transactionTitle(transaction)} needs review`,
        body: "Confirm where this posted activity belongs so your plan stays accurate.",
        timestamp: localNoonIso(Number(transaction.date.slice(0, 4)), Number(transaction.date.slice(5, 7)) - 1, Number(transaction.date.slice(8, 10))),
        route: "/(tabs)/review",
        params: { transactionId: transaction.id },
        tone: "watch",
      });
    });

    result.push(...buildForecastBillNotifications({ today: todayDate, bills, getDailyBalances, getDebtMonthSettlements, protectedOccurrences }));

    const lowest = getDailyBalances(month, year)
      .filter(day => day.day >= today)
      .reduce<{ day: number; balance: number } | null>((current, day) => !current || day.balance < current.balance ? { day: day.day, balance: day.balance } : current, null);
    if (lowest && lowest.balance < settings.safety_floor) {
      const date = `${year}-${String(month + 1).padStart(2, "0")}-${String(lowest.day).padStart(2, "0")}`;
      result.push({ id: `forecast-room:${date}`, type: "forecast", title: "Build more breathing room", body: `Adding ${currency(settings.safety_floor - lowest.balance)} of room by ${new Date(year, month, lowest.day).toLocaleDateString(undefined, { month: "short", day: "numeric" })} would protect your safety floor. Open Forecast to see your options.`, timestamp: localNoonIso(year, month, lowest.day), route: "/(tabs)/monthly", params: { openDate: date }, tone: "watch" });
    }

    goals.filter(goal => goal.goal_type === "savings" && !goal.archived_at && goal.target_amount > 0 && goal.current_amount >= goal.target_amount).forEach(goal => {
      const timestamp = validRecentTimestamp(goal.closed_at || goal.target_date || goal.created_at, now);
      if (timestamp) result.push({ id: `goal-complete:${goal.id}`, type: "goal", title: `${goal.name} is funded`, body: `You reached the ${currency(goal.target_amount)} target.`, timestamp, route: "/(tabs)/more", params: { section: "goals" }, tone: "safe" });
    });

    return result.filter(item => !Number.isNaN(new Date(item.timestamp).getTime()));
  }, [receipts, activeHousehold?.budgetId, autoBillSavings, autoMatchingTransactionIds, bills, getDailyBalances, getDebtMonthSettlements, goals, householdId, householdTimeZone, notificationsVisible, pendingBankTransactions, pendingPlanMatches, settings.safety_floor, startupCoreReady, transactionTitle, transactions]);

  const generatedNotifications = useMemo(
    () => accountTip ? [...financialNotifications, accountTip] : financialNotifications,
    [accountTip, financialNotifications],
  );

  const notifications = useMemo(
    () => visibleNotifications(generatedNotifications, notificationState),
    [generatedNotifications, notificationState],
  );
  const unreadCount = useMemo(
    () => unreadNotificationCount(generatedNotifications, notificationState),
    [generatedNotifications, notificationState],
  );

  const navigateTo = useCallback((result: Pick<UniversalSearchResult, "route" | "params">) => {
    if (result.params?.view === "debt") setDashboardFilter("debt");
    else if (result.params?.view === "bills") setDashboardFilter("bills");
    router.push({ pathname: result.route as never, params: result.params } as never);
  }, [router, setDashboardFilter]);

  const selectResult = useCallback((result: UniversalSearchResult) => {
    setSearchVisible(false);
    navigateTo(result);
  }, [navigateTo]);

  const openNotification = useCallback((notification: InAppNotification) => {
    const action = accountTipNotificationAction(notification, accountTipScope);
    if (action.kind === "ignore") return;
    if (action.kind === "overlay") {
      persistNotificationState(state => markNotificationRead(state, action.selection.tip.id));
      setNotificationsVisible(false);
      setSelectedAccountTip(action.selection);
      return;
    }
    persistNotificationState(state => markNotificationRead(state, notification.id));
    setNotificationsVisible(false);
    navigateTo(notification.type === "bill_savings" || notification.type === "auto_approval"
      ? { route: notification.route, params: { ...notification.params, activityAt: String(Date.now()) } }
      : notification);
  }, [accountTipScope, navigateTo, persistNotificationState]);

  const currentAccountTipOverlay = visibleAccountTipOverlay(selectedAccountTip, accountTipScope);
  const closeAccountTip = useCallback(() => setSelectedAccountTip(null), []);
  const openAccountTipDestination = useCallback(() => {
    const destination = accountTipOverlayDestination(selectedAccountTip, accountTipScope);
    setSelectedAccountTip(null);
    if (destination) navigateTo(destination);
  }, [accountTipScope, navigateTo, selectedAccountTip]);

  // A bucket may take several refreshes to finish. Keep the whole batch
  // together, and never interrupt another sheet or a locked workspace.
  const newReceipts = useMemo(() => {
    if (!newAutoApprovalIds.length) return [];
    const wanted = new Set(newAutoApprovalIds);
    const handled = new Set([...notificationState.readIds, ...notificationState.dismissedIds]);
    return receipts.filter(row => wanted.has(row.transaction.id) && !handled.has(row.notice.id));
  }, [newAutoApprovalIds, receipts, notificationState]);
  const closeSummary = useCallback(() => {
    acknowledgeAutoApprovals(newReceipts.map(row => row.transaction.id));
  }, [acknowledgeAutoApprovals, newReceipts]);
  const showSummary = privateOverlaysReady && accountTipScope.ready
    && !notificationsVisible && !searchVisible && !currentAccountTipOverlay
    && !autoMatchingTransactionIds.size && newReceipts.length > 0;

  const value = useMemo<AppDiscoveryValue>(() => ({
    openSearch,
    openCommands,
    openNotifications,
    dismissNotification: dismissAppNotification,
    dismissedNotificationIds: notificationState.dismissedIds,
    unreadNotificationCount: unreadCount,
  }), [dismissAppNotification, notificationState.dismissedIds, openCommands, openNotifications, openSearch, unreadCount]);

  return (
    <AppDiscoveryContext.Provider value={value}>
      {children}
      {showSummary ? (
        <React.Suspense fallback={null}>
          <AutoApprovalSummary
            receipts={newReceipts}
            onClose={closeSummary}
            onOpen={receipt => {
              closeSummary();
              openNotification(receipt.notice);
            }}
          />
        </React.Suspense>
      ) : null}
      {searchVisible ? (
        <React.Suspense fallback={null}>
          <UniversalSearchModal
            visible
            mode={mode}
            query={query}
            results={searchResults}
            loading={remoteLoading}
            onModeChange={setMode}
            onQueryChange={setQuery}
            onSelect={selectResult}
            onClose={() => setSearchVisible(false)}
          />
        </React.Suspense>
      ) : null}
      {notificationsVisible && privateOverlaysReady ? (
        <React.Suspense fallback={null}>
          <NotificationCenterModal
            visible
            notifications={notifications}
            readIds={notificationState.readIds}
            onOpen={openNotification}
            onRead={id => persistNotificationState(state => markNotificationRead(state, id))}
            onDismiss={id => persistNotificationState(state => dismissNotification(state, id))}
            onMarkAllRead={() => persistNotificationState(state => markAllNotificationsRead(state, generatedNotifications))}
            onClose={() => setNotificationsVisible(false)}
          />
        </React.Suspense>
      ) : null}
      {currentAccountTipOverlay ? (
        <React.Suspense fallback={null}>
          <AccountTipModal
            tip={currentAccountTipOverlay.tip}
            onClose={closeAccountTip}
            onOpenDestination={openAccountTipDestination}
          />
        </React.Suspense>
      ) : null}
    </AppDiscoveryContext.Provider>
  );
}

export function useAppDiscovery() {
  const context = useContext(AppDiscoveryContext);
  if (!context) throw new Error("useAppDiscovery must be used within AppDiscoveryProvider");
  return context;
}
