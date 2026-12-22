import type { AutoBillSaving } from "./autoBillSavings";
import type { Transaction } from "./financialProjectionTypes";
import { isBillEligibleForUpcomingPlan } from "./billEligibility";

export type InAppNotificationTone = "safe" | "watch" | "risk" | "info";

export type InAppNotification = {
  id: string;
  type: "bill" | "forecast" | "goal" | "debt" | "review" | "tip" | "bill_savings" | "auto_approval";
  title: string;
  body: string;
  timestamp: string;
  route: string;
  params?: Record<string, string>;
  tone: InAppNotificationTone;
  rolloverTransactionId?: string;
};

const savingsMoney = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Keep one notice per settled bill, including after making the rollover available. */
export function billSavingsNotice(saving: AutoBillSaving, transaction: Transaction): InAppNotification | null {
  if (saving.status === "pending" || saving.transaction_id !== transaction.id
    || !transaction.auto_matched || transaction.review_status !== "matched" || transaction.review_resolution !== "bill"
    || transaction.deleted_at || transaction.removed_at || transaction.pending || !Number.isFinite(saving.amount)
    || saving.amount <= 0 || !Number.isFinite(Date.parse(saving.created_at))) return null;

  const routed = saving.status === "routed";
  const amount = savingsMoney(saving.amount);
  const name = transaction.merchant_name?.trim() || saving.bill_name;
  let body = saving.status === "released"
    ? `${amount} is now available to spend. Your bill stays paid.`
    : `Your bill is paid. ${amount} is available to spend.`;
  if (routed) {
    const remaining = (Math.round(saving.amount * 100) - Math.round(saving.routed_amount * 100)) / 100;
    const date = saving.payment_date && new Date(saving.payment_date + "T12:00:00");
    const when = date && Number.isFinite(date.getTime())
      ? " on " + date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
    body = `We added ${savingsMoney(saving.routed_amount)} to your ${saving.debt_name || "snowball"} payment${when}.`
      + (remaining > 0 ? ` ${savingsMoney(remaining)} is available to spend.` : "");
  }
  return {
    id: `bill-savings:${transaction.id}`,
    type: "bill_savings",
    title: `You saved ${amount} on ${name}`,
    body,
    timestamp: new Date(saving.created_at).toISOString(),
    route: "/(tabs)/transactions",
    params: { activityId: transaction.id, activityDate: transaction.date },
    tone: "safe",
    rolloverTransactionId: routed ? transaction.id : undefined,
  };
}

export type NotificationCenterState = {
  readIds: string[];
  dismissedIds: string[];
};

export const EMPTY_NOTIFICATION_STATE: NotificationCenterState = { readIds: [], dismissedIds: [] };

export function isBillEligibleForDueNotification(bill: { is_debt: boolean; balance: number }) {
  return isBillEligibleForUpcomingPlan(bill);
}

function uniqueStrings(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(item => typeof item === "string" && item.length <= 240))].slice(-500);
}

export function normalizeNotificationState(value: unknown): NotificationCenterState {
  const candidate = value && typeof value === "object" ? value as Partial<NotificationCenterState> : {};
  return {
    readIds: uniqueStrings(candidate.readIds),
    dismissedIds: uniqueStrings(candidate.dismissedIds),
  };
}

export function visibleNotifications(notifications: InAppNotification[], state: NotificationCenterState) {
  const dismissed = new Set(state.dismissedIds);
  const seen = new Set<string>();
  return notifications
    .filter(notification => {
      if (dismissed.has(notification.id) || seen.has(notification.id)) return false;
      seen.add(notification.id);
      return true;
    })
    .sort((left, right) => right.timestamp.localeCompare(left.timestamp));
}

export function unreadNotificationCount(notifications: InAppNotification[], state: NotificationCenterState) {
  const read = new Set(state.readIds);
  return visibleNotifications(notifications, state).filter(notification => !read.has(notification.id)).length;
}

export function markNotificationRead(state: NotificationCenterState, id: string): NotificationCenterState {
  const normalized = normalizeNotificationState(state);
  return { ...normalized, readIds: [...new Set([...normalized.readIds, id])] };
}

export function dismissNotification(state: NotificationCenterState, id: string): NotificationCenterState {
  const normalized = normalizeNotificationState(state);
  return { ...normalized, dismissedIds: [...new Set([...normalized.dismissedIds, id])] };
}

export function markAllNotificationsRead(state: NotificationCenterState, notifications: InAppNotification[]) {
  const normalized = normalizeNotificationState(state);
  return { ...normalized, readIds: [...new Set([...normalized.readIds, ...visibleNotifications(notifications, normalized).map(item => item.id)])] };
}
