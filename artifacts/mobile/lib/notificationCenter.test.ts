import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AutoBillSaving } from "./autoBillSavings";
import type { Transaction } from "./financialProjectionTypes";
import { maskMoneyText } from "./moneyPrivacy";
import test from "node:test";

import {
  billSavingsNotice,
  dismissNotification,
  isBillEligibleForDueNotification,
  markAllNotificationsRead,
  markNotificationRead,
  normalizeNotificationState,
  unreadNotificationCount,
  visibleNotifications,
  type InAppNotification,
} from "./notificationCenter";

test("closed debts never produce due notifications", () => {
  assert.equal(isBillEligibleForDueNotification({ is_debt: true, balance: 0 }), false);
  assert.equal(isBillEligibleForDueNotification({ is_debt: true, balance: 0.009 }), false);
  assert.equal(isBillEligibleForDueNotification({ is_debt: true, balance: 25 }), true);
  assert.equal(isBillEligibleForDueNotification({ is_debt: false, balance: 0 }), true);
});

const notifications: InAppNotification[] = [
  { id: "review:1", type: "review", title: "Review", body: "One item", timestamp: "2026-08-05T12:00:00.000Z", route: "/review", tone: "watch" },
  { id: "bill:1", type: "bill", title: "Bill", body: "Due", timestamp: "2026-08-06T12:00:00.000Z", route: "/bills", tone: "risk" },
  { id: "bill:1", type: "bill", title: "Duplicate", body: "Due", timestamp: "2026-08-06T12:00:00.000Z", route: "/bills", tone: "risk" },
];

test("notification state normalizes ids and limits unsafe values", () => {
  assert.deepEqual(normalizeNotificationState({ readIds: ["a", "a", 2], dismissedIds: ["b"] }), { readIds: ["a"], dismissedIds: ["b"] });
});

test("notification center deduplicates events and preserves dismissed ids", () => {
  const read = markNotificationRead({ readIds: [], dismissedIds: [] }, "bill:1");
  assert.equal(unreadNotificationCount(notifications, read), 1);
  const dismissed = dismissNotification(read, "bill:1");
  assert.equal(visibleNotifications(notifications, dismissed).length, 1);
  assert.equal(visibleNotifications(notifications, dismissed)[0].id, "review:1");
});

test("mark all reads every currently visible notification", () => {
  const next = markAllNotificationsRead({ readIds: [], dismissedIds: [] }, notifications);
  assert.equal(unreadNotificationCount(notifications, next), 0);
});

test("notification state persistence retries transient server failures", () => {
  const discovery = readFileSync("context/AppDiscoveryContext.tsx", "utf8");

  assert.match(discovery, /const delays = \[0, 250, 1_000\]/);
  assert.match(discovery, /saveNotificationCenterStateWithRetry\(householdId, next\)/);
  assert.match(discovery, /Notification state will remain on this device until server sync recovers/);
});

const billPayment: Transaction = {
  id: "payment", merchant_name: "Insurer", source: "plaid", date: "2026-12-21", amount: -275.56,
  note: "Insurance", category: "Insurance", review_status: "matched", review_resolution: "bill",
  auto_matched: true, linked_bill_id: "insurance",
};
const billSaving: AutoBillSaving = {
  transaction_id: "payment", household_id: "home", budget_id: "budget", bill_id: "insurance", bill_name: "Auto insurance",
  amount: 24.44, status: "routed", payment_id: "extra", payment_date: "2027-01-05", debt_id: "concert",
  debt_name: "Concert", routed_amount: 24.44, created_at: "2026-12-21T10:00:00Z", is_actor: true,
};

test("one savings notification links to the paid bill and keeps the same read state after release", () => {
  const routed = billSavingsNotice(billSaving, billPayment)!;
  assert.equal(routed.title, "You saved $24.44 on Insurer");
  assert.match(routed.body, /\$24\.44.*Concert.*Jan 5, 2027/);
  assert.doesNotMatch(maskMoneyText(routed.title + " " + routed.body, true), /24\.44/);
  assert.equal(routed.rolloverTransactionId, billPayment.id);
  assert.equal(routed.route, "/(tabs)/transactions");
  assert.deepEqual(routed.params, { activityId: billPayment.id, activityDate: billPayment.date });
  const read = markNotificationRead({ readIds: [], dismissedIds: [] }, routed.id);
  const released = billSavingsNotice({ ...billSaving, status: "released" }, billPayment)!;
  assert.equal(released.rolloverTransactionId, undefined);
  assert.equal(released.body, "$24.44 is now available to spend. Your bill stays paid.");
  assert.equal(unreadNotificationCount([released], read), 0);
});

test("partial routing identifies the unreserved amount and never offers to release an unrouted payment", () => {
  const partial = billSavingsNotice({ ...billSaving, routed_amount: 10 }, billPayment)!;
  assert.match(partial.body, /\$10\.00.*Concert.*\$14\.44 is available/);
  const available = billSavingsNotice({ ...billSaving, status: "available", routed_amount: 0 }, billPayment)!;
  assert.equal(available.rolloverTransactionId, undefined);
  assert.match(available.body, /\$24\.44 is available/);
  assert.equal(billSavingsNotice({ ...billSaving, status: "pending" }, billPayment), null);
  for (const changed of [
    { id: "different" }, { auto_matched: false }, { deleted_at: "2026-12-22" },
    { review_status: "needs_review" as const }, { review_resolution: "manual" as const },
  ]) assert.equal(billSavingsNotice(billSaving, { ...billPayment, ...changed }), null);
});
